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
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Basement & Mechanical Room Copilot")
                            .font(.headline)
                        Text(dataStore.effectiveIsOnline ? "Online" : "Offline: using on-device AI and cached data")
                            .font(.caption)
                            .foregroundStyle(dataStore.effectiveIsOnline ? Color.secondary : Color.orange)
                    }
                    Spacer()
                    Toggle("Simulate Dead Zone", isOn: $bindableStore.simulateDeadZone)
                        .toggleStyle(.switch)
                        .labelsHidden()
                    Text("Dead-Zone")
                        .font(.caption.weight(.semibold))
                }
                .padding()
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))

                #if os(iOS)
                liveCoachCard
                #endif

                VStack(alignment: .leading, spacing: 12) {
                    Picker("Trade", selection: $selectedTrade) {
                        ForEach(ServiceTrade.allCases) { trade in
                            Text(trade.displayName).tag(trade)
                        }
                    }
                    .pickerStyle(.segmented)

                    TextEditor(text: $techNotes)
                        .frame(minHeight: 110)
                        .padding(6)
                        .overlay(
                            RoundedRectangle(cornerRadius: 8)
                                .stroke(.quaternary, lineWidth: 1)
                        )

                    HStack(spacing: 12) {
                        Button {
                            Task { await generateAndQueueReport() }
                        } label: {
                            if isGenerating {
                                ProgressView().controlSize(.small)
                            } else {
                                Label("Structure Field Report & Queue", systemImage: "cpu.fill")
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(isGenerating || techNotes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                        if isStreamingSteps {
                            Button(role: .destructive) {
                                streamTask?.cancel()
                                streamTask = nil
                                isStreamingSteps = false
                            } label: {
                                Label("Stop Stream", systemImage: "stop.circle.fill")
                            }
                            .buttonStyle(.bordered)
                        } else {
                            Button {
                                startSafetyStream()
                            } label: {
                                Label("Stream Safety & Shutoff Steps", systemImage: "bolt.horizontal.circle.fill")
                            }
                            .buttonStyle(.bordered)
                            .disabled(techNotes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }

                        Button {
                            uiState.showLiveVoiceSheet = true
                        } label: {
                            Label("Offline Voice Copilot", systemImage: "mic.fill")
                        }
                        .buttonStyle(.bordered)
                    }

                    if let statusBanner {
                        Text(statusBanner)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding()
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))

                if isStreamingSteps || !streamedSafetyText.isEmpty {
                    liveSafetyStreamCard
                }

                if let generatedReport, let reportMeta {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Label("Structured Field Report", systemImage: generatedReport.trade.symbolName)
                                .font(.headline)
                            Spacer()
                            Text("\(reportMeta.source.displayName) • \(reportMeta.latencyMs)ms")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(reportMeta.source == .onDevice ? SiteSightPalette.emerald : .blue)
                        }
                        Text(generatedReport.diagnosis)
                            .font(.body)

                        if !generatedReport.partsNeeded.isEmpty {
                            Text("Parts Needed: \(generatedReport.partsNeeded.joined(separator: ", "))")
                                .font(.subheadline)
                        }
                        if !generatedReport.safetyNotes.isEmpty {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Safety Lockout Notes")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.orange)
                                ForEach(generatedReport.safetyNotes, id: \.self) { note in
                                    Label(note, systemImage: "checkmark.shield.fill")
                                        .font(.caption)
                                }
                            }
                        }
                        Text("Estimated Time: \(generatedReport.estimatedMinutes) min • Follow-up: \(generatedReport.followUpRequired ? "Yes" : "No")")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding()
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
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
                    Text("Point your camera at the equipment and talk. Gemini sees it and coaches you by voice.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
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
                    .font(.caption2)
                    .foregroundStyle(.secondary)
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
            HStack {
                Label("Live Repair & Safety Shutoff Stream", systemImage: "bolt.shield.fill")
                    .font(.headline)
                Spacer()
                if isStreamingSteps {
                    HStack(spacing: 6) {
                        ProgressView().controlSize(.mini)
                        Text("Streaming (\(streamSnapshotCount) updates)")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(SiteSightPalette.violet)
                    }
                } else if let streamMeta {
                    Text("\(streamMeta.source.displayName) • \(streamMeta.latencyMs)ms")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(streamMeta.source == .onDevice ? SiteSightPalette.emerald : .blue)
                }
            }

            if let source = streamActiveSource, let modelName = streamModelName {
                Text("\(source == .onDevice ? "On-Device" : "Cloud") Session: \(modelName)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }

            listenControls

            Text(streamedSafetyText.isEmpty ? "Waiting for first token from LanguageModelSession.streamResponse(to:)..." : streamedSafetyText)
                .font(.callout)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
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
