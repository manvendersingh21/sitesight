import SiteSightCore
import SwiftUI

/// Dead-zone field technician workflow powered by Apple `SystemLanguageModel.default` + Firestore `PersistentCacheSettings`.
struct FieldTechDeadZoneView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine
    @Environment(FirebaseBootstrap.self) private var bootstrap
    @State private var voiceReader = GeminiVoiceReader()
    @State private var showLiveCoach = false

    @State private var selectedTrade: ServiceTrade = .hvac
    @State private var techNotes = "Basement mechanical room, zero bars. Measured 45/5uF dual capacitor reading open on HERM terminal. Condenser fan motor windings test normal at 18 ohms. Need 45/5 440V cap from truck stock."
    @State private var generatedReport: StructuredFieldReport?
    @State private var reportMeta: HybridExecutionMeta?
    @State private var isGenerating = false
    @State private var isStreamingSteps = false
    @State private var streamedSafetyText = ""
    @State private var streamActiveSource: HybridInferenceSource?
    @State private var streamModelName: String?
    @State private var streamSnapshotCount = 0
    @State private var streamMeta: HybridExecutionMeta?
    @State private var streamTask: Task<Void, Never>?
    @State private var statusBanner: String?

    var body: some View {
        @Bindable var bindableStore = dataStore

        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Field helper")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(SiteSightPalette.textPrimary)
                        Label(
                            dataStore.effectiveIsOnline ? "Online · on-device AI first" : "Offline · on-device AI only",
                            systemImage: dataStore.effectiveIsOnline ? "wifi" : "wifi.slash"
                        )
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(dataStore.effectiveIsOnline ? SiteSightPalette.textSecondary : Color.orange)
                    }
                    Spacer()
                    VStack(spacing: 4) {
                        Toggle("Dead zone", isOn: $bindableStore.simulateDeadZone)
                            .toggleStyle(.switch)
                            .labelsHidden()
                            .tint(SiteSightPalette.emerald)
                        Text("Dead zone")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(SiteSightPalette.textPrimary)
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)

                #if os(iOS)
                liveCoachCard
                #endif

                VStack(alignment: .leading, spacing: 14) {
                    Text("What are you working on?")
                        .font(.headline)
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    Picker("Trade", selection: $selectedTrade) {
                        ForEach(ServiceTrade.allCases) { trade in
                            Text(trade.displayName).tag(trade)
                        }
                    }
                    .pickerStyle(.segmented)

                    ZStack(alignment: .topLeading) {
                        TextEditor(text: $techNotes)
                            .font(.body)
                            .foregroundStyle(SiteSightPalette.textPrimary)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 120)
                            .padding(8)
                        if techNotes.isEmpty {
                            Text("Example: water heater pilot light keeps going out")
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

                    VStack(spacing: 10) {
                        if isStreamingSteps {
                            Button(role: .destructive) {
                                streamTask?.cancel()
                                streamTask = nil
                                isStreamingSteps = false
                            } label: {
                                Label("Stop", systemImage: "stop.circle.fill")
                            }
                            .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))
                        } else {
                            Button {
                                startSafetyStream()
                            } label: {
                                Label("Get safety & repair steps", systemImage: "bolt.shield.fill")
                            }
                            .buttonStyle(GradientButtonStyle())
                            .disabled(techNotes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }

                        Button {
                            Task { await generateAndQueueReport() }
                        } label: {
                            if isGenerating {
                                ProgressView().controlSize(.small)
                            } else {
                                Label("Write field report", systemImage: "doc.text.fill")
                            }
                        }
                        .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))
                        .disabled(isGenerating || techNotes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                        Button {
                            uiState.showLiveVoiceSheet = true
                        } label: {
                            Label("Talk to voice helper", systemImage: "mic.fill")
                        }
                        .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))
                    }

                    if let statusBanner {
                        Text(statusBanner)
                            .font(.subheadline)
                            .foregroundStyle(SiteSightPalette.textSecondary)
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)

                if isStreamingSteps || !streamedSafetyText.isEmpty {
                    liveSafetyStreamCard
                }

                if let generatedReport, let reportMeta {
                    VStack(alignment: .leading, spacing: 10) {
                        Label("Field report", systemImage: generatedReport.trade.symbolName)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(SiteSightPalette.textPrimary)
                        SourceBadge(source: reportMeta.source, latencyMs: reportMeta.latencyMs)
                        Text(generatedReport.diagnosis)
                            .font(.body)
                            .foregroundStyle(SiteSightPalette.textPrimary)

                        if !generatedReport.partsNeeded.isEmpty {
                            Text("Parts needed: \(generatedReport.partsNeeded.joined(separator: ", "))")
                                .font(.body)
                                .foregroundStyle(SiteSightPalette.textPrimary)
                        }
                        if !generatedReport.safetyNotes.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Safety first")
                                    .font(.headline)
                                    .foregroundStyle(.orange)
                                ForEach(generatedReport.safetyNotes, id: \.self) { note in
                                    Label(note, systemImage: "checkmark.shield.fill")
                                        .font(.body)
                                        .foregroundStyle(SiteSightPalette.textPrimary)
                                }
                            }
                        }
                        Text("About \(generatedReport.estimatedMinutes) min · Follow-up: \(generatedReport.followUpRequired ? "Yes" : "No")")
                            .font(.subheadline)
                            .foregroundStyle(SiteSightPalette.textSecondary)
                    }
                    .padding()
                    .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)
                }
            }
            .padding()
        }
        .navigationTitle("Tech Help")
        #if os(iOS)
        .fullScreenCover(isPresented: $showLiveCoach) {
            LiveCoachView(trade: selectedTrade, jobContext: techNotes)
        }
        #endif
        .onDisappear {
            streamTask?.cancel()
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
        if !streamedSafetyText.isEmpty && !isStreamingSteps {
            HStack(spacing: 10) {
                Button {
                    if voiceReader.isSpeaking {
                        voiceReader.stop()
                    } else {
                        voiceReader.speak(streamedSafetyText, bootstrap: bootstrap, isOnline: dataStore.effectiveIsOnline)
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

    private var liveSafetyStreamCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Safety & repair steps", systemImage: "bolt.shield.fill")
                .font(.title3.weight(.bold))
                .foregroundStyle(SiteSightPalette.textPrimary)

            if isStreamingSteps {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text(streamActiveSource == .onDevice ? "Writing on this iPhone…" : "Writing…")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SiteSightPalette.textSecondary)
                }
            } else if let streamMeta {
                SourceBadge(source: streamMeta.source, latencyMs: streamMeta.latencyMs)
            }

            if let source = streamActiveSource, let modelName = streamModelName {
                Text("\(source == .onDevice ? "On-device" : "Cloud") model: \(modelName)")
                    .font(.footnote)
                    .foregroundStyle(SiteSightPalette.textSecondary)
            }

            listenControls

            Text(streamedSafetyText.isEmpty ? "Starting…" : streamedSafetyText)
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

    private func startSafetyStream() {
        streamTask?.cancel()
        isStreamingSteps = true
        streamedSafetyText = ""
        streamSnapshotCount = 0
        streamMeta = nil
        statusBanner = nil

        let activeMode: HybridInferenceMode = dataStore.effectiveIsOnline ? uiState.selectedMode : .onlyOnDevice
        let notesSnapshot = techNotes
        let tradeSnapshot = selectedTrade
        let onlineSnapshot = dataStore.effectiveIsOnline

        streamTask = Task {
            defer { isStreamingSteps = false }
            do {
                let result = try await aiEngine.streamRepairProcedure(
                    issueDescription: notesSnapshot,
                    trade: tradeSnapshot,
                    mode: activeMode,
                    isOnline: onlineSnapshot
                ) { partialText, source, modelName in
                    streamedSafetyText = partialText
                    streamActiveSource = source
                    streamModelName = modelName
                    streamSnapshotCount += 1
                }
                streamedSafetyText = result.text
                streamSnapshotCount = result.snapshotCount
                streamMeta = result.meta
                dataStore.logTelemetry(task: "field_safety_stream", meta: result.meta, mode: activeMode)
            } catch is CancellationError {
                statusBanner = "Safety procedure stream stopped."
            } catch {
                statusBanner = error.localizedDescription
            }
        }
    }

    private func generateAndQueueReport() async {
        isGenerating = true
        statusBanner = nil
        defer { isGenerating = false }

        let activeMode: HybridInferenceMode = dataStore.effectiveIsOnline ? uiState.selectedMode : .onlyOnDevice

        do {
            let (report, meta) = try await aiEngine.generateFieldReport(
                notes: techNotes,
                trade: selectedTrade,
                mode: activeMode,
                isOnline: dataStore.effectiveIsOnline
            )
            generatedReport = report
            reportMeta = meta

            let queuedRecord = ServiceRequestRecord(
                id: "field-\(UUID().uuidString.prefix(8))",
                customerName: "Field Report (\(report.trade.displayName))",
                phone: "555-0199",
                serviceType: report.trade,
                description: techNotes,
                status: "field_report_queued",
                urgency: report.followUpRequired ? .urgent : .routine,
                createdAt: Date(),
                triageSummary: report.diagnosis,
                inferenceSource: meta.source,
                hasPendingWrites: !dataStore.effectiveIsOnline
            )
            dataStore.submitRequest(queuedRecord)
            dataStore.logTelemetry(task: "field_report", meta: meta, mode: activeMode)
            statusBanner = dataStore.effectiveIsOnline
                ? "Structured report synced to Cloud Firestore."
                : "Saved offline in Firestore persistent cache (`hasPendingWrites = true`). Will auto-sync when signal returns."
        } catch {
            statusBanner = error.localizedDescription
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
