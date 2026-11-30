@preconcurrency import AVFoundation
import FirebaseAILogic
import Foundation
import Observation

/// Reads repair guidance aloud with a Gemini text-to-speech voice (Firebase AI Logic,
/// `responseModalities: [.audio]`). Falls back to the device voice when Gemini can't be reached,
/// and says which voice is speaking.
@MainActor
@Observable
final class GeminiVoiceReader {
    enum Status: Equatable {
        case idle
        case preparing
        case speakingGemini
        case speakingDevice(String)
        case failed(String)
    }

    static let ttsModelName = "gemini-2.5-flash-preview-tts"

    private(set) var status: Status = .idle
    private var engine: AVAudioEngine?
    private var player: AVAudioPlayerNode?
    private let synthesizer = AVSpeechSynthesizer()
    private var task: Task<Void, Never>?

    var isSpeaking: Bool {
        switch status {
        case .preparing, .speakingGemini, .speakingDevice: return true
        case .idle, .failed: return false
        }
    }

    func speak(_ text: String, bootstrap: FirebaseBootstrap, isOnline: Bool) {
        stop()
        let script = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1500))
        guard !script.isEmpty else { return }
        guard isOnline, bootstrap.isConfigured else {
            speakOnDevice(script, reason: "offline")
            return
        }
        status = .preparing
        let voiceName = bootstrap.remoteConfig.liveVoiceName
        task = Task {
            do {
                let pcm = try await Self.synthesize(script, voiceName: voiceName)
                try Task.checkCancellation()
                try play(pcm)
                status = .speakingGemini
            } catch is CancellationError {
                status = .idle
            } catch {
                speakOnDevice(script, reason: error.localizedDescription)
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        player?.stop()
        engine?.stop()
        player = nil
        engine = nil
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        status = .idle
    }

    private static func synthesize(_ script: String, voiceName: String) async throws -> Data {
        let ai = FirebaseAI.firebaseAI(backend: .googleAI())
        let model = ai.generativeModel(
            modelName: ttsModelName,
            generationConfig: GenerationConfig(
                responseModalities: [.audio],
                speechConfig: SpeechConfig(voiceName: voiceName)
            )
        )
        let response = try await model.generateContent(
            "Read these repair steps aloud clearly and calmly, like a senior technician guiding a colleague:\n\(script)"
        )
        for part in response.candidates.first?.content.parts ?? [] {
            if let audio = part as? InlineDataPart, audio.mimeType.lowercased().hasPrefix("audio/") {
                return audio.data
            }
        }
        throw NSError(domain: "SiteSightTTS", code: 1, userInfo: [NSLocalizedDescriptionKey: "Gemini returned no audio."])
    }

    /// Gemini TTS returns 24 kHz mono 16-bit PCM.
    private func play(_ pcm: Data) throws {
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
        #endif
        guard let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1) else { return }
        let sampleCount = pcm.count / MemoryLayout<Int16>.size
        guard sampleCount > 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(sampleCount)),
              let channel = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(sampleCount)
        pcm.withUnsafeBytes { raw in
            guard let samples = raw.bindMemory(to: Int16.self).baseAddress else { return }
            for index in 0..<sampleCount {
                channel[index] = Float(samples[index]) / Float(Int16.max)
            }
        }
        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        try engine.start()
        player.scheduleBuffer(buffer, completionHandler: nil)
        player.play()
        self.engine = engine
        self.player = player
    }

    private func speakOnDevice(_ script: String, reason: String) {
        let utterance = AVSpeechUtterance(string: script)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synthesizer.speak(utterance)
        status = .speakingDevice(reason)
    }
}
