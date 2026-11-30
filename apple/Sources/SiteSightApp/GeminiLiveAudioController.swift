@preconcurrency import AVFoundation
import FirebaseAILogic
import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif
import Observation
import SiteSightCore
import Speech

/// Bidirectional voice dispatch controller powered by Gemini Live (`ai.liveModel`) with offline fallback to Speech + Apple Intelligence.
@MainActor
@Observable
public final class GeminiLiveAudioController {
    public enum SessionState: Equatable, Sendable {
        case idle
        case connecting
        case liveGemini
        case offlineLocalVoice
        case error(String)

        public var isActive: Bool {
            switch self {
            case .liveGemini, .offlineLocalVoice, .connecting:
                return true
            case .idle, .error:
                return false
            }
        }
    }

    public private(set) var state: SessionState = .idle
    public private(set) var statusHeadline: String = "Ready for SiteSight Live Voice Dispatch"
    public private(set) var transcriptLog: [String] = []
    public private(set) var isMicrophoneStreaming: Bool = false

    private let bootstrap: FirebaseBootstrap
    private var liveSession: LiveSession?
    private var responseListenerTask: Task<Void, Never>?

    private var captureEngine: AVAudioEngine?
    private var playbackEngine: AVAudioEngine?
    private var playerNode: AVAudioPlayerNode?
    private var playbackFormat: AVAudioFormat?

    /// Thread-safe microphone switch read from the real-time audio tap. The mic is closed while the
    /// user has muted, and while Gemini's reply is playing (plus a short tail) so it never hears itself.
    private final class MicGate: @unchecked Sendable {
        private let lock = NSLock()
        private var userOpen = true
        private var queuedBuffers = 0
        private var holdUntil = Date.distantPast
        var isOpen: Bool {
            lock.lock()
            defer { lock.unlock() }
            return userOpen && queuedBuffers == 0 && Date() >= holdUntil
        }
        func set(_ value: Bool) {
            lock.lock()
            userOpen = value
            lock.unlock()
        }
        func bufferScheduled() {
            lock.lock()
            queuedBuffers += 1
            lock.unlock()
        }
        func bufferFinished() {
            lock.lock()
            queuedBuffers = max(0, queuedBuffers - 1)
            if queuedBuffers == 0 {
                holdUntil = Date().addingTimeInterval(0.35)
            }
            lock.unlock()
        }
        func resetPlayback() {
            lock.lock()
            queuedBuffers = 0
            holdUntil = Date.distantPast
            lock.unlock()
        }
    }

    private let micGate = MicGate()
    private var callerTurnHandler: (@MainActor (String) -> Void)?
    private var aiTurnHandler: (@MainActor (String) -> Void)?
    private var callerTranscriptBuffer = ""
    private var aiTranscriptBuffer = ""

    /// True while a real Gemini Live audio session is connected.
    public var isLiveAudio: Bool { state == .liveGemini }

    // Offline local voice fallback components
    private let speechSynthesizer = AVSpeechSynthesizer()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var offlineTextBuffer: String = ""

    public init(bootstrap: FirebaseBootstrap) {
        self.bootstrap = bootstrap
    }

    /// Starts either Gemini Live bidirectional PCM audio or offline on-device Speech + Apple Intelligence fallback.
    public func startSession(isOnline: Bool, mode: HybridInferenceMode) async {
        stopSession()

        let shouldUseOfflineFallback = !isOnline || mode == .onlyOnDevice || !bootstrap.isConfigured
        if shouldUseOfflineFallback {
            await startOfflineLocalVoiceSession()
        } else {
            await startGeminiLiveSession()
        }
    }

    /// Stops active audio engines, Gemini Live session, and speech recognition tasks.
    public func stopSession() {
        flushCallerTranscript()
        flushAiTranscript()
        callerTurnHandler = nil
        aiTurnHandler = nil
        micGate.set(true)
        micGate.resetPlayback()
        responseListenerTask?.cancel()
        responseListenerTask = nil

        if let session = liveSession {
            Task {
                await session.close()
            }
            liveSession = nil
        }

        captureEngine?.inputNode.removeTap(onBus: 0)
        captureEngine?.stop()
        captureEngine = nil

        playerNode?.stop()
        playbackEngine?.stop()
        playerNode = nil
        playbackEngine = nil

        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil

        if speechSynthesizer.isSpeaking {
            speechSynthesizer.stopSpeaking(at: .immediate)
        }

        isMicrophoneStreaming = false
        if case .error = state {
            // Preserve error state until next start if caller wants to read it.
        } else {
            state = .idle
            statusHeadline = "Voice session ended"
        }
    }

    /// Starts the AI receptionist voice call: Gemini Live answers with `instruction`, greets the caller,
    /// and reports each finished caller / AI turn (from Live audio transcription) to the handlers.
    public func startReceptionistCall(
        instruction: String,
        openingCue: String,
        onCallerText: @escaping @MainActor (String) -> Void,
        onAiText: @escaping @MainActor (String) -> Void
    ) async {
        stopSession()
        callerTurnHandler = onCallerText
        aiTurnHandler = onAiText
        guard bootstrap.isConfigured else {
            state = .error("Firebase is not configured in this build.")
            statusHeadline = "AI voice is unavailable here. Type your issue below."
            return
        }
        await startGeminiLiveSession(instruction: instruction, openingCue: openingCue, fallbackToOffline: false)
    }

    /// Sends one camera frame (JPEG) into the live session so Gemini can see what the contractor sees.
    public func sendCameraFrame(_ jpeg: Data) async {
        guard let session = liveSession, state == .liveGemini else { return }
        await session.sendVideoRealtime(jpeg, mimeType: "image/jpeg")
    }

    /// Mutes or unmutes the caller's microphone without dropping the Live session.
    public func setMicrophoneMuted(_ muted: Bool) {
        micGate.set(!muted)
    }

    /// Sends a typed caller turn into the receptionist call and asks Gemini to answer it.
    public func sendCallerText(_ text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let session = liveSession, state == .liveGemini else { return }
        let scrubbed = bootstrap.remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(trimmed).scrubbedText
            : trimmed
        await session.sendContent([ModelContent(role: "user", parts: [TextPart(scrubbed)])], turnComplete: true)
    }

    private func flushCallerTranscript() {
        let text = callerTranscriptBuffer.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        callerTranscriptBuffer = ""
        guard !text.isEmpty else { return }
        appendLog("Caller: \(text)")
        callerTurnHandler?(text)
    }

    private func flushAiTranscript() {
        let text = aiTranscriptBuffer.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        aiTranscriptBuffer = ""
        guard !text.isEmpty else { return }
        appendLog("Gemini Live: \(text)")
        aiTurnHandler?(text)
    }

    /// Microphone tap for Gemini Live, built outside main-actor isolation because AVAudioEngine runs taps
    /// on its real-time thread (a main-actor closure there trips Swift 6's isolation check and crashes).
    private nonisolated static func makeLiveMicTap(
        gate: MicGate,
        converter: AVAudioConverter,
        inputFormat: AVAudioFormat,
        targetFormat: AVAudioFormat,
        session: LiveSession
    ) -> AVAudioNodeTapBlock {
        { buffer, _ in
            guard gate.isOpen else { return }
            let ratio = targetFormat.sampleRate / inputFormat.sampleRate
            let frameCapacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
            guard let convertedBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: frameCapacity) else {
                return
            }
            var error: NSError?
            var didSupplyInput = false
            converter.convert(to: convertedBuffer, error: &error) { _, outStatus in
                if didSupplyInput {
                    outStatus.pointee = .noDataNow
                    return nil
                }
                didSupplyInput = true
                outStatus.pointee = .haveData
                return buffer
            }
            guard error == nil,
                  convertedBuffer.frameLength > 0,
                  let channelData = convertedBuffer.int16ChannelData else {
                return
            }
            let byteCount = Int(convertedBuffer.frameLength) * MemoryLayout<Int16>.size
            let pcmData = Data(bytes: channelData[0], count: byteCount)
            Task {
                await session.sendAudioRealtime(pcmData)
            }
        }
    }

    /// Speech-recognition microphone tap, also built outside main-actor isolation.
    private nonisolated static func makeRecognitionTap(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in
            request.append(buffer)
        }
    }

    /// Built outside main-actor isolation: AVAudioPlayerNode calls this on its own audio thread, and a
    /// main-actor closure there trips Swift 6's isolation check and terminates the app.
    private nonisolated static func playbackFinishedHandler(_ gate: MicGate) -> @Sendable () -> Void {
        { gate.bufferFinished() }
    }

    private func interruptPlayback() {
        playerNode?.stop()
        micGate.resetPlayback()
        playerNode?.play()
    }

    /// Sends a quick text turn into the active Live session (or local Apple Intelligence offline).
    public func sendTextPrompt(_ text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        appendLog("Tech/Customer: \(trimmed)")

        if let session = liveSession, state == .liveGemini {
            let scrub = bootstrap.remoteConfig.privacyScrubOnDevice
                ? PrivacyScrubber.scrubSensitiveHomeInfo(trimmed).scrubbedText
                : trimmed
            await session.sendContent([ModelContent(role: "user", parts: [TextPart(scrub)])], turnComplete: true)
            return
        }

        await respondOfflineWithAppleIntelligence(userText: trimmed)
    }

    private static let dispatchInstruction =
        "You are SiteSight Live Dispatch, a concise voice assistant for HVAC, plumbing, and electrical issues. " +
        "Check for safety hazards first (gas smell, sparking, active leaks) and answer in short spoken turns."

    private func startGeminiLiveSession(
        instruction: String = GeminiLiveAudioController.dispatchInstruction,
        openingCue: String? = nil,
        fallbackToOffline: Bool = true
    ) async {
        state = .connecting
        statusHeadline = "Connecting to Gemini Live..."

        do {
            try configureAudioSessionIfNeeded()
            let remoteConfig = bootstrap.remoteConfig
            let ai = FirebaseAI.firebaseAI(backend: .googleAI())
            let liveModel = ai.liveModel(
                modelName: remoteConfig.liveVoiceModel,
                generationConfig: LiveGenerationConfig(
                    responseModalities: [.audio],
                    speech: SpeechConfig(voiceName: remoteConfig.liveVoiceName),
                    inputAudioTranscription: AudioTranscriptionConfig(),
                    outputAudioTranscription: AudioTranscriptionConfig()
                ),
                systemInstruction: ModelContent(role: "system", parts: [TextPart(instruction)])
            )
            let session = try await liveModel.connect()
            self.liveSession = session
            self.state = .liveGemini
            self.statusHeadline = "Live with Google Gemini (\(remoteConfig.liveVoiceName))"
            appendLog("System: Connected to Google Gemini Live native audio.")

            startListeningToGeminiResponses(session: session)
            try startDuplexAudio(to: session)
            if let openingCue {
                await session.sendContent([ModelContent(role: "user", parts: [TextPart(openingCue)])], turnComplete: true)
            }
        } catch {
            state = .error("Gemini Live failed: \(error.localizedDescription)")
            appendLog("System: \(error.localizedDescription)")
            if fallbackToOffline {
                statusHeadline = "Gemini Live unavailable — switching to offline fallback"
                await startOfflineLocalVoiceSession()
            } else {
                statusHeadline = "AI voice couldn't connect: \(error.localizedDescription). Type your issue below."
            }
        }
    }

    private func startListeningToGeminiResponses(session: LiveSession) {
        responseListenerTask = Task { [weak self] in
            guard let self else { return }
            do {
                for try await message in session.responses {
                    if Task.isCancelled { break }
                    if case let .content(content) = message.payload {
                        if content.wasInterrupted {
                            self.interruptPlayback()
                        }
                        if let heard = content.inputAudioTranscription?.text, !heard.isEmpty {
                            self.callerTranscriptBuffer += heard
                        }
                        if let spoken = content.outputAudioTranscription?.text, !spoken.isEmpty {
                            self.flushCallerTranscript()
                            self.aiTranscriptBuffer += spoken
                        }
                        if let parts = content.modelTurn?.parts {
                            for part in parts {
                                #if DEBUG
                                if let inline = part as? InlineDataPart {
                                    print("[SiteSightAudio] inline part mime=\(inline.mimeType) bytes=\(inline.data.count)")
                                } else {
                                    print("[SiteSightAudio] model part type=\(type(of: part))")
                                }
                                #endif
                                if let audioPart = part as? InlineDataPart,
                                   audioPart.mimeType.lowercased().hasPrefix("audio/") {
                                    self.play24kHzPCMChunk(audioPart.data)
                                } else if let textPart = part as? TextPart {
                                    self.appendLog("Gemini Live: \(textPart.text)")
                                }
                            }
                        }
                        if content.isTurnComplete || content.wasInterrupted {
                            self.flushCallerTranscript()
                            self.flushAiTranscript()
                        }
                    }
                }
            } catch {
                if !Task.isCancelled {
                    self.appendLog("Gemini Live stream ended: \(error.localizedDescription)")
                }
            }
        }
    }

    /// Runs microphone capture and Gemini audio playback on one engine at normal speaker volume.
    /// The mic gate pauses capture while Gemini is speaking so it never hears (and interrupts) itself.
    private func startDuplexAudio(to session: LiveSession) throws {
        let engine = AVAudioEngine()
        let inputNode = engine.inputNode

        let player = AVAudioPlayerNode()
        let outputFormat = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)
        engine.attach(player)
        if let outputFormat {
            engine.connect(player, to: engine.mainMixerNode, format: outputFormat)
        }

        let inputFormat = inputNode.outputFormat(forBus: 0)
        guard let targetFormat = AVAudioFormat(
            commonFormat: .pcmFormatInt16,
            sampleRate: 16_000,
            channels: 1,
            interleaved: true
        ) else {
            throw NSError(domain: "SiteSightAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "Cannot create 16kHz PCM format."])
        }
        guard let converter = AVAudioConverter(from: inputFormat, to: targetFormat) else {
            throw NSError(domain: "SiteSightAudio", code: 2, userInfo: [NSLocalizedDescriptionKey: "Cannot create audio converter."])
        }

        inputNode.installTap(
            onBus: 0,
            bufferSize: 2048,
            format: inputFormat,
            block: Self.makeLiveMicTap(
                gate: micGate,
                converter: converter,
                inputFormat: inputFormat,
                targetFormat: targetFormat,
                session: session
            )
        )

        #if os(iOS)
        // Voice processing can move output to the quiet earpiece; a call should play on the loudspeaker.
        // Route first: changing the route after start() reconfigures the engine and stops the player.
        try? AVAudioSession.sharedInstance().overrideOutputAudioPort(.speaker)
        #endif
        engine.prepare()
        try engine.start()
        engine.mainMixerNode.outputVolume = 1.0
        player.volume = 1.0
        player.play()
        #if DEBUG
        #if os(iOS)
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs.map { $0.portType.rawValue }
        print("[SiteSightAudio] engine started, output route=\(outputs), input=\(inputFormat.sampleRate)Hz, mode=\(AVAudioSession.sharedInstance().mode.rawValue), deviceVolume=\(AVAudioSession.sharedInstance().outputVolume)")
        #endif
        #endif
        captureEngine = engine
        playerNode = player
        playbackFormat = outputFormat
        isMicrophoneStreaming = true
    }

    private func play24kHzPCMChunk(_ data: Data) {
        #if DEBUG
        print("[SiteSightAudio] Gemini audio chunk \(data.count) bytes, player=\(playerNode != nil), playing=\(playerNode?.isPlaying ?? false)")
        #endif
        guard let playerNode, let playbackFormat else { return }
        if !playerNode.isPlaying {
            // iOS stops the engine on audio configuration or route changes; restart before scheduling.
            if let engine = captureEngine, !engine.isRunning {
                try? engine.start()
            }
            playerNode.play()
        }
        let sampleCount = data.count / MemoryLayout<Int16>.size
        guard sampleCount > 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: playbackFormat, frameCapacity: AVAudioFrameCount(sampleCount)),
              let floatChannel = buffer.floatChannelData?[0] else {
            return
        }
        buffer.frameLength = AVAudioFrameCount(sampleCount)

        data.withUnsafeBytes { rawBuffer in
            guard let int16Ptr = rawBuffer.bindMemory(to: Int16.self).baseAddress else { return }
            for index in 0..<sampleCount {
                floatChannel[index] = Float(int16Ptr[index]) / Float(Int16.max)
            }
        }
        micGate.bufferScheduled()
        playerNode.scheduleBuffer(buffer, completionHandler: Self.playbackFinishedHandler(micGate))
    }

    // MARK: - Offline Fallback (Speech + Apple SystemLanguageModel.default + AVSpeechSynthesizer)

    private func startOfflineLocalVoiceSession() async {
        state = .offlineLocalVoice
        statusHeadline = "Offline Dead-Zone Voice (On-Device Speech + Apple Intelligence)"
        appendLog("System: Running offline on-device voice dispatch via Speech + SystemLanguageModel.default.")

        let authStatus = await requestSpeechAuthorization()
        guard authStatus == .authorized,
              let recognizer = SFSpeechRecognizer(),
              recognizer.isAvailable else {
            appendLog("System: Microphone speech recognizer unavailable; type a quick voice prompt below to test on-device Apple Intelligence + AVSpeechSynthesizer.")
            return
        }

        do {
            try configureAudioSessionIfNeeded()
            let engine = AVAudioEngine()
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = true

            let inputNode = engine.inputNode
            let recordingFormat = inputNode.outputFormat(forBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat, block: Self.makeRecognitionTap(request))

            engine.prepare()
            try engine.start()
            captureEngine = engine
            recognitionRequest = request
            isMicrophoneStreaming = true

            recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                guard let self else { return }
                if let result {
                    let text = result.bestTranscription.formattedString
                    Task { @MainActor in
                        self.offlineTextBuffer = text
                        if result.isFinal {
                            self.appendLog("Heard (On-Device): \(text)")
                            await self.respondOfflineWithAppleIntelligence(userText: text)
                        }
                    }
                }
                if error != nil {
                    Task { @MainActor in
                        self.isMicrophoneStreaming = false
                    }
                }
            }
        } catch {
            appendLog("Offline mic capture note: \(error.localizedDescription)")
        }
    }

    private func respondOfflineWithAppleIntelligence(userText: String) async {
        let reply: String
        #if canImport(FoundationModels)
        if #available(iOS 26.0, macOS 26.0, *), case .available = SystemLanguageModel.default.availability {
            do {
                let session = LanguageModelSession(
                    model: SystemLanguageModel.default,
                    instructions: "You are SiteSight Offline Field Copilot. Reply in 1-2 short spoken sentences for a technician."
                )
                let response = try await session.respond(to: userText)
                reply = response.content
            } catch {
                reply = "Logged locally on-device. Verify power disconnect and inspect capacitor or breaker before proceeding."
            }
        } else {
            reply = "Logged locally on-device. Follow standard lockout-tagout safety and reconnect when online for Gemini Live."
        }
        #else
        reply = "Logged locally on-device. Follow standard lockout-tagout safety and reconnect when online for Gemini Live."
        #endif

        appendLog("On-Device Copilot: \(reply)")
        let utterance = AVSpeechUtterance(string: reply)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        speechSynthesizer.speak(utterance)
    }

    private func requestSpeechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await Self.speechAuthorizationStatus()
    }

    /// Nonisolated because Speech calls the authorization handler on a background queue.
    private nonisolated static func speechAuthorizationStatus() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status)
            }
        }
    }

    private func configureAudioSessionIfNeeded() throws {
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)
        #endif
    }

    private func appendLog(_ entry: String) {
        transcriptLog.append(entry)
    }
}
