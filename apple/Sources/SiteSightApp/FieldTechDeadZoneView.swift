import SiteSightCore
import SwiftUI

/// Contractor Tech Help: ask a question and get steps from Apple Foundation Models on the iPhone first, Cloud Gemini when needed.
struct FieldTechDeadZoneView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine
    @Environment(FirebaseBootstrap.self) private var bootstrap
    @State private var voiceReader = GeminiVoiceReader()
    @State private var showLiveCoach = false

    @State private var question = ""
    @State private var isAsking = false
    @State private var answerText = ""
    @State private var answerSource: HybridInferenceSource?
    @State private var answerMeta: HybridExecutionMeta?
    @State private var askTask: Task<Void, Never>?
    @State private var errorText: String?

    private var trade: ServiceTrade {
        let active = ContractorEmailAssigner.normalizeContractorId(uiState.activeContractorId)
        return dataStore.crewMembers.first {
            ContractorEmailAssigner.normalizeContractorId($0.id) == active
        }?.primaryTrade ?? .plumbing
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    Image(systemName: "sparkles")
                        .font(.title2)
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .background(LinearGradient(colors: SiteSightPalette.violetGradient, startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Tech Help")
                            .font(.title2.weight(.bold))
                            .foregroundStyle(SiteSightPalette.textPrimary)
                        Text(dataStore.effectiveIsOnline ? "Ask anything. On-device AI first." : "Offline · answers come from on-device AI")
                            .font(.subheadline)
                            .foregroundStyle(dataStore.effectiveIsOnline ? SiteSightPalette.textSecondary : Color.orange)
                    }
                }

                #if os(iOS)
                liveCoachCard
                #endif

                VStack(alignment: .leading, spacing: 12) {
                    ZStack(alignment: .topLeading) {
                        TextEditor(text: $question)
                            .font(.body)
                            .foregroundStyle(SiteSightPalette.textPrimary)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 110)
                            .padding(8)
                        if question.isEmpty {
                            Text("What are you stuck on?")
                                .font(.body)
                                .foregroundStyle(SiteSightPalette.textSecondary)
                                .padding(.horizontal, 13)
                                .padding(.vertical, 16)
                                .allowsHitTesting(false)
                        }
                    }
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(SiteSightPalette.borderMuted, lineWidth: 1)
                    )

                    if isAsking {
                        Button(role: .destructive) {
                            askTask?.cancel()
                            askTask = nil
                            isAsking = false
                        } label: {
                            HStack(spacing: 8) {
                                ProgressView().tint(SiteSightPalette.emerald)
                                Text("Thinking… tap to stop")
                            }
                        }
                        .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))
                    } else {
                        Button {
                            askAI()
                        } label: {
                            Label("Ask AI", systemImage: "sparkles")
                        }
                        .buttonStyle(GradientButtonStyle(colors: SiteSightPalette.violetGradient))
                        .disabled(question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }

                    if let errorText {
                        Text(errorText)
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.violet)

                if isAsking || !answerText.isEmpty {
                    answerCard
                }
            }
            .padding()
        }
        .navigationTitle("Tech Help")
        #if os(iOS)
        .fullScreenCover(isPresented: $showLiveCoach) {
            LiveCoachView(trade: trade, jobContext: question)
        }
        #endif
        .onDisappear {
            askTask?.cancel()
            voiceReader.stop()
        }
    }

    #if os(iOS)
    private var liveCoachCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: "video.badge.waveform.fill")
                    .font(.title2)
                    .foregroundStyle(SiteSightPalette.emerald)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Live coach")
                        .font(.headline)
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    Text("Point your camera at the equipment and talk. Gemini sees it and coaches you by voice.")
                        .font(.subheadline)
                        .foregroundStyle(SiteSightPalette.textSecondary)
                }
            }
            Button {
                showLiveCoach = true
            } label: {
                Label("Start live coach · camera + voice", systemImage: "camera.fill")
            }
            .buttonStyle(GradientButtonStyle())
            .disabled(!dataStore.effectiveIsOnline)
            if !dataStore.effectiveIsOnline {
                Text("Live coaching needs a connection. Offline, use the on-device repair steps below.")
                    .font(.caption2)
                    .foregroundStyle(.orange)
            }
        }
        .padding()
        .frostedSurface(cornerRadius: 14, accent: SiteSightPalette.emerald)
    }
    #endif

    @ViewBuilder
    private var listenControls: some View {
        if !answerText.isEmpty && !isAsking {
            HStack(spacing: 10) {
                Button {
                    if voiceReader.isSpeaking {
                        voiceReader.stop()
                    } else {
                        voiceReader.speak(answerText, bootstrap: bootstrap, isOnline: dataStore.effectiveIsOnline)
                    }
                } label: {
                    Label(voiceReader.isSpeaking ? "Stop" : "Listen", systemImage: voiceReader.isSpeaking ? "stop.fill" : "speaker.wave.2.fill")
                }
                .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))
                Text(listenStatusText)
                    .font(.footnote)
                    .foregroundStyle(SiteSightPalette.textSecondary)
            }
        }
    }

    private var listenStatusText: String {
        switch voiceReader.status {
        case .idle: return dataStore.effectiveIsOnline ? "Reads the steps in a Gemini voice" : "Offline: device voice"
        case .preparing: return "Getting Gemini voice…"
        case .speakingGemini: return "Speaking · Gemini voice (cloud)"
        case .speakingDevice(let reason): return "Speaking · device voice (\(reason))"
        case .failed(let reason): return reason
        }
    }

    private var answerCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let answerMeta, !isAsking {
                SourceBadge(source: answerMeta.source, latencyMs: answerMeta.latencyMs)
            } else if isAsking {
                Text(answerSource == .onDevice ? "Answering on this iPhone…" : "Answering…")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SiteSightPalette.textSecondary)
            }

            listenControls

            Text(answerText.isEmpty ? "…" : answerText)
                .font(.body)
                .foregroundStyle(SiteSightPalette.textPrimary)
                .lineSpacing(3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .padding()
        .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)
    }

    private func askAI() {
        askTask?.cancel()
        voiceReader.stop()
        isAsking = true
        answerText = ""
        answerSource = nil
        answerMeta = nil
        errorText = nil

        let activeMode: HybridInferenceMode = dataStore.effectiveIsOnline ? uiState.selectedMode : .onlyOnDevice
        let questionSnapshot = question
        let tradeSnapshot = trade
        let onlineSnapshot = dataStore.effectiveIsOnline

        askTask = Task {
            defer { isAsking = false }
            do {
                let result = try await aiEngine.streamRepairProcedure(
                    issueDescription: questionSnapshot,
                    trade: tradeSnapshot,
                    mode: activeMode,
                    isOnline: onlineSnapshot
                ) { partialText, source, _ in
                    answerText = partialText
                    answerSource = source
                }
                answerText = result.text
                answerMeta = result.meta
                dataStore.logTelemetry(task: "tech_help_text", meta: result.meta, mode: activeMode)
            } catch is CancellationError {
                errorText = nil
            } catch {
                errorText = error.localizedDescription
            }
        }
    }
}

private struct SourceBadge: View {
    let source: HybridInferenceSource
    let latencyMs: Int

    var body: some View {
        let onDevice = source == .onDevice
        Label(
            onDevice ? "ON-DEVICE · on this iPhone · \(latencyMs) ms" : "IN-CLOUD · Gemini · \(latencyMs) ms",
            systemImage: onDevice ? "iphone" : "cloud.fill"
        )
        .font(.footnote.weight(.bold))
        .foregroundStyle(.white)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(onDevice ? SiteSightPalette.emerald : Color.blue, in: Capsule())
    }
}
