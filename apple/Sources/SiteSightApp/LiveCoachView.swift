#if os(iOS)
@preconcurrency import AVFoundation
import CoreImage
import SiteSightCore
import SwiftUI
import UIKit

/// Back-camera frames for Gemini Live: about one JPEG per second, built off the main actor because
/// AVFoundation delivers sample buffers on its own queue.
final class CameraFrameSource: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "com.sitesight.coach.camera")
    private let ciContext = CIContext()
    private let lock = NSLock()
    private var lastSent = Date.distantPast
    private var handler: (@Sendable (Data) -> Void)?
    private var configured = false

    func setFrameHandler(_ newHandler: (@Sendable (Data) -> Void)?) {
        lock.lock()
        handler = newHandler
        lock.unlock()
    }

    func configure() throws {
        guard !configured else { return }
        session.beginConfiguration()
        session.sessionPreset = .vga640x480
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            session.commitConfiguration()
            throw NSError(domain: "SiteSightCoach", code: 1, userInfo: [NSLocalizedDescriptionKey: "No back camera found."])
        }
        let input = try AVCaptureDeviceInput(device: device)
        if session.canAddInput(input) { session.addInput(input) }
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: queue)
        if session.canAddOutput(output) { session.addOutput(output) }
        session.commitConfiguration()
        configured = true
    }

    func start() {
        queue.async { self.session.startRunning() }
    }

    func stop() {
        setFrameHandler(nil)
        queue.async { self.session.stopRunning() }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        let now = Date()
        lock.lock()
        let current = handler
        let due = now.timeIntervalSince(lastSent) >= 1.0
        if due && current != nil { lastSent = now }
        lock.unlock()
        guard due, let current, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let image = CIImage(cvPixelBuffer: pixels).oriented(.right)
        guard let cgImage = ciContext.createCGImage(image, from: image.extent),
              let jpeg = UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.6) else { return }
        current(jpeg)
    }
}

/// Full-screen camera preview layer.
struct CameraPreviewView: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewUIView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer {
            // layerClass above guarantees the backing layer type.
            layer as! AVCaptureVideoPreviewLayer
        }
    }

    func makeUIView(context: Context) -> PreviewUIView {
        let view = PreviewUIView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewUIView, context: Context) {}
}

/// Live voice + camera coaching for contractors: Gemini Live sees the camera (≈1 frame/s),
/// hears the contractor, and coaches by voice with a live transcript.
struct LiveCoachView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(GeminiLiveAudioController.self) private var voiceController
    let trade: ServiceTrade
    let jobContext: String

    @State private var camera = CameraFrameSource()
    @State private var lines: [(speaker: String, text: String)] = []
    @State private var notice: String?
    @State private var isMuted = false
    @State private var sendingVideo = true
    @State private var cameraReady = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if cameraReady {
                CameraPreviewView(session: camera.session)
                    .ignoresSafeArea()
            }
            VStack(spacing: 12) {
                HStack {
                    StatusPill(
                        text: voiceController.isLiveAudio ? "● LIVE COACH · Gemini sees your camera" : "Connecting coach…",
                        background: Color.white.opacity(0.9),
                        foreground: SiteSightPalette.emerald
                    )
                    Spacer()
                }
                if let notice {
                    Text(notice)
                        .font(.caption)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.white.opacity(0.92), in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(SiteSightPalette.textPrimary)
                }
                Spacer()
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(lines.suffix(4).enumerated()), id: \.offset) { _, line in
                        Text("\(line.speaker): \(line.text)")
                            .font(.callout)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(
                                line.speaker == "Coach" ? Color.white.opacity(0.92) : SiteSightPalette.emerald.opacity(0.9),
                                in: RoundedRectangle(cornerRadius: 12)
                            )
                            .foregroundStyle(line.speaker == "Coach" ? SiteSightPalette.textPrimary : .white)
                    }
                }
                HStack(spacing: 28) {
                    coachButton(icon: isMuted ? "mic.slash.fill" : "mic.fill", label: isMuted ? "Unmute" : "Mute", active: isMuted) {
                        isMuted.toggle()
                        voiceController.setMicrophoneMuted(isMuted)
                    }
                    coachButton(icon: sendingVideo ? "video.fill" : "video.slash.fill", label: sendingVideo ? "Camera on" : "Camera off", active: !sendingVideo) {
                        sendingVideo.toggle()
                        camera.setFrameHandler(sendingVideo ? Self.frameForwarder(voiceController) : nil)
                    }
                    Button {
                        endCoaching()
                    } label: {
                        VStack(spacing: 4) {
                            Image(systemName: "xmark")
                                .font(.title2.weight(.bold))
                                .foregroundStyle(.white)
                                .frame(width: 64, height: 64)
                                .background(SiteSightPalette.emerald, in: Circle())
                            Text("End")
                                .font(.caption2)
                                .foregroundStyle(.white)
                        }
                    }
                    .buttonStyle(.plain)
                }
                .padding(.bottom, 8)
            }
            .padding()
        }
        .task { await startCoaching() }
        .onDisappear {
            camera.stop()
            voiceController.stopSession()
        }
    }

    private func coachButton(icon: String, label: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: icon)
                    .font(.headline)
                    .frame(width: 54, height: 54)
                    .background(active ? Color.orange.opacity(0.9) : Color.white.opacity(0.9), in: Circle())
                    .foregroundStyle(active ? .white : SiteSightPalette.emerald)
                Text(label)
                    .font(.caption2)
                    .foregroundStyle(.white)
            }
        }
        .buttonStyle(.plain)
    }

    private var coachInstruction: String {
        "You are SiteSight Tech Coach, a senior \(trade.displayName.lowercased()) technician coaching a contractor live on a job. " +
            "You can see their phone camera and hear them. Speak in short, clear steps. Safety first: lockout/tagout, gas, live voltage, water shutoff. " +
            "Ask them to point the camera at specific parts, labels or meter readings when that helps. Never invent readings or part numbers you cannot see. " +
            (jobContext.isEmpty ? "" : "Job notes from the contractor: \(jobContext.prefix(600))")
    }

    private func startCoaching() async {
        let granted = await AVCaptureDevice.requestAccess(for: .video)
        if granted {
            do {
                try camera.configure()
                camera.start()
                cameraReady = true
            } catch {
                notice = "Camera unavailable: \(error.localizedDescription). Voice coaching still works."
            }
        } else {
            notice = "Camera permission is off. Turn it on in Settings › SiteSight to let the coach see. Voice coaching still works."
        }
        await voiceController.startReceptionistCall(
            instruction: coachInstruction,
            openingCue: "Introduce yourself in one short sentence as the contractor's live coach, then ask what they are working on and to show you the equipment.",
            onCallerText: { text in lines.append((speaker: "You", text: text)) },
            onAiText: { text in lines.append((speaker: "Coach", text: text)) }
        )
        if case let .error(message) = voiceController.state {
            notice = "Live coach couldn't connect: \(message)"
            return
        }
        if cameraReady {
            camera.setFrameHandler(Self.frameForwarder(voiceController))
        }
    }

    private func endCoaching() {
        camera.stop()
        voiceController.stopSession()
        dismiss()
    }

    /// Built outside main-actor isolation: the camera queue calls it, then hops to the main actor to send.
    private nonisolated static func frameForwarder(_ controller: GeminiLiveAudioController) -> @Sendable (Data) -> Void {
        { jpeg in
            Task { @MainActor in
                await controller.sendCameraFrame(jpeg)
            }
        }
    }
}
#endif
