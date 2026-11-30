import SiteSightCore
import SwiftUI

/// Hybrid AI telemetry, Live Token Streaming, Side-by-Side Race Benchmark, Smart Manual Escalator, and Privacy Sandbox.
struct HybridLabView: View {
    @Environment(FirebaseBootstrap.self) private var bootstrap
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine

    // Privacy scrubber sandbox
    @State private var scrubInput = "Gate code is #4821, alarm pin 7734, wifi password: ColdAir2026, contact jane.doe@example.com, card 4111 1111 1111 1111"

    // Live token streaming (`LanguageModelSession.streamResponse(to:)`)
    @State private var streamTrade: ServiceTrade = .electrical
    @State private var streamPrompt = "200A subpanel main breaker buzzing with warm lug smell near basement sump; gate code #4821."
    @State private var streamedRepairText = ""
    @State private var streamSnapshotCount = 0
    @State private var streamActiveSource: HybridInferenceSource?
    @State private var streamModelName: String?
    @State private var streamMeta: HybridExecutionMeta?
    @State private var isStreaming = false
    @State private var streamError: String?
    @State private var streamTask: Task<Void, Never>?

    // Side-by-Side On-Device vs Cloud Race Benchmark
    @State private var racePrompt = "Tankless water heater flashing error code 11 with cold water in basement; gate code #4821, email owner@example.com."
    @State private var isRunningRace = false
    @State private var raceResult: HybridRaceBenchmarkResult?

    // Smart Manual Complexity Escalator (`analyzeServiceDocument`)
    @State private var manualQuestion = "Extract critical operating pressures/voltages, lockout steps, and fault code remedies."
    @State private var manualText = Self.shortBulletinPreset
    @State private var isAnalyzingManual = false
    @State private var manualResult: DocumentAnalysisResult?
    @State private var manualError: String?

    var body: some View {
        @Bindable var bindableUI = uiState
        @Bindable var bindableStore = dataStore

        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                modeAndCapabilityCard($bindableUI.selectedMode, deadZoneBinding: $bindableStore.simulateDeadZone)
                liveStreamingCard
                raceBenchmarkCard
                manualEscalatorCard
                privacyScrubberCard
                remoteConfigCard
                telemetryStreamCard
            }
            .padding()
        }
        .navigationTitle("Hybrid Lab")
        .onDisappear {
            streamTask?.cancel()
        }
    }

    // MARK: - 1. Mode & Capability Card

    private func modeAndCapabilityCard(
        _ modeBinding: Binding<HybridInferenceMode>,
        deadZoneBinding: Binding<Bool>
    ) -> some View {
        let simulatedDecision = HybridRoutingPolicy.selectRoute(
            mode: uiState.selectedMode,
            appleIntelligenceAvailable: aiEngine.appleStatus.isAvailable,
            isOnline: dataStore.effectiveIsOnline,
            promptLength: scrubInput.count,
            threshold: bootstrap.remoteConfig.complexPromptCharThreshold
        )

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Hybrid Inference Mode & Routing")
                    .font(.headline)
                Spacer()
                Toggle("Simulate Dead-Zone", isOn: deadZoneBinding)
                    .toggleStyle(.switch)
                    .font(.caption.weight(.semibold))
            }

            Picker("Hybrid Mode", selection: modeBinding) {
                ForEach(HybridInferenceMode.allCases) { mode in
                    Text(mode.displayName).tag(mode)
                }
            }
            .pickerStyle(.segmented)

            HStack {
                Label(aiEngine.appleStatus.summary, systemImage: "apple.intelligence")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(aiEngine.appleStatus.isAvailable ? SiteSightPalette.emerald : .orange)
                Spacer()
                Button("Re-check") {
                    aiEngine.refreshAvailability()
                }
                .buttonStyle(.bordered)
                .font(.caption)
            }

            Text("Simulated Route: \(simulatedDecision.target?.displayName ?? "Blocked") — \(simulatedDecision.reason)")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack(spacing: 12) {
                Button("Seed sample data") {
                    dataStore.seedDemoWorkspace()
                }
                .buttonStyle(.borderedProminent)
            }

            if let status = dataStore.statusMessage {
                Text(status)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 2. Live Token Streaming Card (`LanguageModelSession.streamResponse(to:)`)

    private var liveStreamingCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Live Repair & Shutoff Streaming", systemImage: "bolt.horizontal.circle.fill")
                    .font(.headline)
                Spacer()
                if isStreaming {
                    HStack(spacing: 6) {
                        ProgressView().controlSize(.mini)
                        Text("\(streamSnapshotCount) chunks")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(SiteSightPalette.violet)
                    }
                } else if let streamMeta {
                    Text("\(streamMeta.source == .onDevice ? "On-Device" : "Cloud") • \(streamMeta.latencyMs)ms")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(streamMeta.source == .onDevice ? SiteSightPalette.emerald : .blue)
                }
            }

            Text("Streams a reply on-device, or from \(bootstrap.remoteConfig.cloudFastModel) in the cloud.")
                .font(.caption)
                .foregroundStyle(.secondary)

            Picker("Trade", selection: $streamTrade) {
                ForEach(ServiceTrade.allCases) { trade in
                    Text(trade.displayName).tag(trade)
                }
            }
            .pickerStyle(.segmented)

            TextField("Describe safety or repair issue to stream...", text: $streamPrompt, axis: .vertical)
                .textFieldStyle(.roundedBorder)

            HStack(spacing: 12) {
                if isStreaming {
                    Button(role: .destructive) {
                        streamTask?.cancel()
                        streamTask = nil
                        isStreaming = false
                    } label: {
                        Label("Stop Streaming", systemImage: "stop.circle.fill")
                    }
                    .buttonStyle(.borderedProminent)
                } else {
                    Button {
                        startLabRepairStream()
                    } label: {
                        Label("Stream Repair & Safety Steps", systemImage: "play.fill")
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(streamPrompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }

                if let source = streamActiveSource, let modelName = streamModelName {
                    Text("\(source == .onDevice ? "Local" : "Cloud"): \(modelName)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            if let streamError {
                Text(streamError)
                    .font(.caption)
                    .foregroundStyle(.red)
            }

            if isStreaming || !streamedRepairText.isEmpty {
                Text(streamedRepairText.isEmpty ? "Streaming tokens..." : streamedRepairText)
                    .font(.callout)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 3. Side-by-Side Race Benchmark Card

    private var raceBenchmarkCard: some View {
        let fastCloudModel = bootstrap.remoteConfig.cloudFastModel
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Side-by-Side Hybrid Race Arena", systemImage: "flag.checkered.2.crossed")
                    .font(.headline)
                Spacer()
                Text("On-Device vs \(fastCloudModel)")
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(SiteSightPalette.violet.opacity(0.14), in: Capsule())
            }

            Text("Runs on-device and \(fastCloudModel) side by side. Private details are redacted.")
                .font(.caption)
                .foregroundStyle(.secondary)

            TextField("Triage prompt to race across On-Device and Cloud...", text: $racePrompt, axis: .vertical)
                .textFieldStyle(.roundedBorder)

            Button {
                Task { await executeRaceBenchmark() }
            } label: {
                if isRunningRace {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Racing On-Device vs Cloud...")
                    }
                } else {
                    Label("Run Side-by-Side Race", systemImage: "bolt.horizontal.fill")
                }
            }
            .buttonStyle(.borderedProminent)
            .tint(SiteSightPalette.violet)
            .disabled(isRunningRace || racePrompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

            if let raceResult {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 12) {
                        raceLaneCard(title: "On-Device Lane", lane: raceResult.onDeviceLane, isWinner: raceResult.winnerSource == .onDevice)
                        raceLaneCard(title: "Cloud Gemini Lane", lane: raceResult.cloudLane, isWinner: raceResult.winnerSource == .inCloud)
                    }
                    VStack(spacing: 12) {
                        raceLaneCard(title: "On-Device Lane", lane: raceResult.onDeviceLane, isWinner: raceResult.winnerSource == .onDevice)
                        raceLaneCard(title: "Cloud Gemini Lane", lane: raceResult.cloudLane, isWinner: raceResult.winnerSource == .inCloud)
                    }
                }

                Label(raceResult.speedupSummary, systemImage: "gauge.with.dots.needle.67percent")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.primary)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SiteSightPalette.violet.opacity(0.10), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func raceLaneCard(title: String, lane: HybridRaceLaneResult, isWinner: Bool) -> some View {
        let isLocal = lane.source == .onDevice
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(title, systemImage: isLocal ? "cpu" : "cloud.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(isLocal ? SiteSightPalette.emerald : .blue)
                Spacer()
                if isWinner {
                    Text("FASTEST")
                        .font(.caption2.weight(.bold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(SiteSightPalette.emerald.opacity(0.2), in: Capsule())
                        .foregroundStyle(SiteSightPalette.emerald)
                }
            }

            Text(lane.modelName)
                .font(.caption2.monospaced())
                .foregroundStyle(.secondary)

            HStack(spacing: 10) {
                Text(lane.latencyMs.map { "\($0)ms" } ?? "—")
                    .font(.subheadline.monospacedDigit().weight(.bold))
                Text(isLocal ? "$0.00" : String(format: "$%.5f", lane.estimatedCostUSD))
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(isLocal ? SiteSightPalette.emerald : Color.secondary)
                Text("\(lane.networkBytesSent) B net")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }

            if lane.scrubbedRedactionCount > 0 {
                Text("\(lane.scrubbedRedactionCount) PII items scrubbed before upload")
                    .font(.caption2)
                    .foregroundStyle(SiteSightPalette.emerald)
            }

            if let assessment = lane.assessment {
                Text("\(assessment.service.displayName) • \(assessment.urgency.displayName)")
                    .font(.caption.weight(.semibold))
                Text(assessment.summary)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else if let errorMessage = lane.errorMessage {
                Text(errorMessage)
                    .font(.caption)
                    .foregroundStyle(.orange)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }

    // MARK: - 4. Smart Manual Complexity Escalator Card

    private var manualEscalatorCard: some View {
        let threshold = bootstrap.remoteConfig.complexPromptCharThreshold
        let plan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: uiState.selectedMode,
            appleIntelligenceAvailable: aiEngine.appleStatus.isAvailable,
            isOnline: dataStore.effectiveIsOnline,
            documentText: manualText,
            threshold: threshold
        )

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Smart Manual Complexity Escalator", systemImage: "doc.text.below.ecg")
                    .font(.headline)
                Spacer()
                Text("\(plan.characterCount) / \(threshold) chars")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .foregroundStyle(plan.characterCount > threshold ? SiteSightPalette.violet : SiteSightPalette.emerald)
            }

            Text("Up to \(threshold) characters runs on-device. Longer manuals go to the cloud, or are split into chunks offline.")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack(spacing: 8) {
                Button("Load Short Spec (<1,200 chars)") {
                    manualText = Self.shortBulletinPreset
                }
                .buttonStyle(.bordered)
                .font(.caption)

                Button("Load Full Service Manual (>1,200 chars)") {
                    manualText = Self.longServiceManualPreset
                }
                .buttonStyle(.bordered)
                .font(.caption)
            }

            TextField("Question / Focus", text: $manualQuestion)
                .textFieldStyle(.roundedBorder)

            TextEditor(text: $manualText)
                .frame(minHeight: 110)
                .font(.caption.monospaced())
                .padding(6)
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(.quaternary, lineWidth: 1)
                )

            HStack {
                Label("\(plan.strategy.displayName) — \(plan.reason)", systemImage: plan.target == .onDevice ? "cpu" : "cloud.fill")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Spacer()
            }

            Button {
                Task { await runManualAnalysis() }
            } label: {
                if isAnalyzingManual {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Analyzing Manual (\(plan.strategy.displayName))...")
                    }
                } else {
                    Label("Analyze Service Document", systemImage: "sparkle.magnifyingglass")
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(isAnalyzingManual || manualText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

            if let manualError {
                Text(manualError)
                    .font(.caption)
                    .foregroundStyle(.red)
            }

            if let manualResult {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(manualResult.strategy.displayName)
                            .font(.caption.weight(.bold))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background((manualResult.meta.source == .onDevice ? SiteSightPalette.emerald : Color.blue).opacity(0.16), in: Capsule())
                        Text("\(manualResult.meta.modelName) • \(manualResult.chunkCount) pass(es) • \(manualResult.meta.latencyMs)ms")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        Spacer()
                    }

                    Text(manualResult.summary)
                        .font(.callout.weight(.medium))

                    if !manualResult.keySpecs.isEmpty {
                        Text("Key Specs: \(manualResult.keySpecs.joined(separator: " • "))")
                            .font(.caption)
                    }

                    if !manualResult.safetyWarnings.isEmpty {
                        ForEach(manualResult.safetyWarnings, id: \.self) { warning in
                            Label(warning, systemImage: "exclamationmark.triangle.fill")
                                .font(.caption)
                                .foregroundStyle(.orange)
                        }
                    }

                    if !manualResult.recommendedProcedure.isEmpty {
                        VStack(alignment: .leading, spacing: 3) {
                            ForEach(Array(manualResult.recommendedProcedure.enumerated()), id: \.offset) { idx, step in
                                Text("\(idx + 1). \(step)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 5. Privacy Scrubber Card

    private var privacyScrubberCard: some View {
        let result = PrivacyScrubber.scrubSensitiveHomeInfo(scrubInput)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("On-Device Privacy Scrubber", systemImage: "lock.shield.fill")
                    .font(.headline)
                Spacer()
                Text("\(result.redactionCount) redacted")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(SiteSightPalette.emerald)
            }

            TextField("Test dirty home input...", text: $scrubInput, axis: .vertical)
                .textFieldStyle(.roundedBorder)

            Text(result.scrubbedText)
                .font(.caption.monospaced())
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 6. Remote Config Card

    private var remoteConfigCard: some View {
        let rc = bootstrap.remoteConfig
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("Firebase Remote Config")
                    .font(.headline)
                Spacer()
                Button("Fetch") {
                    Task { await bootstrap.refreshRemoteConfig() }
                }
                .buttonStyle(.bordered)
                .font(.caption)
            }
            Text("Fast Model: \(rc.cloudFastModel) • Vision / Escalation: \(rc.cloudVisionModel)")
                .font(.caption)
            Text("Live Audio: \(rc.liveVoiceModel) (\(rc.liveVoiceName))")
                .font(.caption)
            Text("Scrub PII: \(rc.privacyScrubOnDevice ? "true" : "false") • Escalation Threshold: \(rc.complexPromptCharThreshold) chars")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 7. Telemetry Savings & Live Stream Card

    private var telemetryStreamCard: some View {
        let savings = TelemetrySavingsSummary.compute(from: dataStore.telemetry)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Hybrid Telemetry & $0 Local Savings (\(savings.totalRuns))")
                    .font(.headline)
                Spacer()
                Text("\(savings.onDevicePercentage)% On-Device")
                    .font(.caption.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(SiteSightPalette.emerald.opacity(0.16), in: Capsule())
                    .foregroundStyle(SiteSightPalette.emerald)
            }

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    savingsMetricTile(title: "$0 Local Runs", value: "\(savings.zeroDollarLocalRuns)", subtitle: "Zero cloud token spend")
                    savingsMetricTile(title: "On-Device Avg", value: "\(savings.averageOnDeviceLatencyMs)ms", subtitle: "Apple Intelligence")
                    savingsMetricTile(title: "Cloud Avg", value: "\(savings.averageCloudLatencyMs)ms", subtitle: "Gemini AI Logic")
                    savingsMetricTile(title: "Latency Saved", value: "\(savings.latencySavedPerLocalRunMs)ms", subtitle: "\(savings.totalScrubbedRedactions) PII scrubbed")
                }
                VStack(spacing: 8) {
                    HStack(spacing: 8) {
                        savingsMetricTile(title: "$0 Local Runs", value: "\(savings.zeroDollarLocalRuns)", subtitle: "Zero cloud spend")
                        savingsMetricTile(title: "On-Device Avg", value: "\(savings.averageOnDeviceLatencyMs)ms", subtitle: "Apple Intelligence")
                    }
                    HStack(spacing: 8) {
                        savingsMetricTile(title: "Cloud Avg", value: "\(savings.averageCloudLatencyMs)ms", subtitle: "Gemini AI Logic")
                        savingsMetricTile(title: "Latency Saved", value: "\(savings.latencySavedPerLocalRunMs)ms", subtitle: "\(savings.totalScrubbedRedactions) PII scrubbed")
                    }
                }
            }

            ForEach(dataStore.telemetry) { event in
                HStack {
                    Image(systemName: event.source == .onDevice ? "cpu" : "cloud.fill")
                        .foregroundStyle(event.source == .onDevice ? SiteSightPalette.emerald : .blue)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(event.task) • \(event.model)")
                            .font(.caption.weight(.semibold))
                        Text("\(event.platform) • \(event.mode.rawValue) • \(event.redactionCount) scrubbed")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    if event.hasPendingWrites {
                        Image(systemName: "clock.arrow.circlepath")
                            .foregroundStyle(.orange)
                    }
                    Text("\(event.latencyMs)ms")
                        .font(.caption.monospacedDigit().weight(.bold))
                }
                .padding(8)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func savingsMetricTile(title: String, value: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.subheadline.monospacedDigit().weight(.bold))
            Text(subtitle)
                .font(.caption2)
                .foregroundStyle(.tertiary)
                .lineLimit(1)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }

    // MARK: - Actions

    private func startLabRepairStream() {
        streamTask?.cancel()
        isStreaming = true
        streamError = nil
        streamedRepairText = ""
        streamSnapshotCount = 0
        streamMeta = nil

        let promptSnapshot = streamPrompt
        let tradeSnapshot = streamTrade
        let modeSnapshot = uiState.selectedMode
        let onlineSnapshot = dataStore.effectiveIsOnline

        streamTask = Task {
            defer { isStreaming = false }
            do {
                let result = try await aiEngine.streamRepairProcedure(
                    issueDescription: promptSnapshot,
                    trade: tradeSnapshot,
                    mode: modeSnapshot,
                    isOnline: onlineSnapshot
                ) { partial, source, modelName in
                    streamedRepairText = partial
                    streamActiveSource = source
                    streamModelName = modelName
                    streamSnapshotCount += 1
                }
                streamedRepairText = result.text
                streamSnapshotCount = result.snapshotCount
                streamMeta = result.meta
                dataStore.logTelemetry(task: "lab_repair_stream", meta: result.meta, mode: modeSnapshot)
            } catch is CancellationError {
                // User cancelled stream
            } catch {
                streamError = error.localizedDescription
            }
        }
    }

    private func executeRaceBenchmark() async {
        isRunningRace = true
        defer { isRunningRace = false }

        let result = await aiEngine.runHybridRace(
            prompt: racePrompt,
            isOnline: dataStore.effectiveIsOnline
        )
        raceResult = result

        if let localMs = result.onDeviceLane.latencyMs, result.onDeviceLane.isSuccess {
            let localMeta = HybridExecutionMeta(
                source: .onDevice,
                modelName: result.onDeviceLane.modelName,
                latencyMs: localMs,
                scrubbedRedactionCount: 0
            )
            dataStore.logTelemetry(task: "hybrid_race", meta: localMeta, mode: .onlyOnDevice)
        }
        if let cloudMs = result.cloudLane.latencyMs, result.cloudLane.isSuccess {
            let cloudMeta = HybridExecutionMeta(
                source: .inCloud,
                modelName: result.cloudLane.modelName,
                latencyMs: cloudMs,
                scrubbedRedactionCount: result.cloudLane.scrubbedRedactionCount
            )
            dataStore.logTelemetry(task: "hybrid_race", meta: cloudMeta, mode: .onlyInCloud)
        }
    }

    private func runManualAnalysis() async {
        isAnalyzingManual = true
        manualError = nil
        defer { isAnalyzingManual = false }

        do {
            let result = try await aiEngine.analyzeServiceDocument(
                documentText: manualText,
                question: manualQuestion,
                mode: uiState.selectedMode,
                isOnline: dataStore.effectiveIsOnline
            )
            manualResult = result
            dataStore.logTelemetry(task: "service_manual_escalator", meta: result.meta, mode: uiState.selectedMode)
        } catch {
            manualError = error.localizedDescription
        }
    }

    // MARK: - Manual Presets

    private static let shortBulletinPreset = """
    CARRIER 24ACC636 FIELD SPEC BULLETIN:
    - Dual Run Capacitor: 45/5 µF ±5%, 440 VAC, 50/60 Hz.
    - Condenser Fan Motor Winding Resistance: 16–22 Ω at 75°F.
    - Lockout Safety: Pull 240V exterior disconnect and bleed capacitor terminals HERM-C and FAN-C with 20kΩ 5W resistor before ohmmeter check.
    """

    private static let longServiceManualPreset = """
    NAVIEN NPE-240A2 / CARRIER 25VNA4 COMBINED MECHANICAL ROOM SERVICE MANUAL EXCERPT
    Customer Site Note: Basement mechanical room access gate code is #4821, contact dispatch@example.com.

    SECTION 1 — GAS SUPPLY & IGNITION FAULT CODE E003 / CODE 11
    1.1 Natural Gas Manifold Pressure: Verify static inlet gas pressure between 3.5" WC minimum and 10.5" WC maximum using a calibrated digital manometer at the inlet test port. When firing at 199,900 BTU/h high fire, pressure drop must not exceed 1.0" WC.
    1.2 Flame Rod Microamp Check: Normal flame rectification current must read >= 3.5 µA DC steady after 4-second trial for ignition. Clean sinter-metal burner surface and alumina flame rod insulator with fine scotch-brite if current drops below 1.8 µA DC.
    1.3 Safety Shutoff: Close manual quarter-turn gas cock and open dedicated 120V service switch before removing front sealed combustion chamber cover. Verify 0 ppm CO flue gas leakage at condensate trap prime upon restart.

    SECTION 2 — VARIABLE-SPEED INVERTER HEAT PUMP HIGH-PRESSURE LOCKOUT (CODE 83 / E1)
    2.1 Electrical Lockout-Tagout: De-energize 240 VAC 60A two-pole breaker and wait a mandatory 5 minutes for inverter DC bus capacitors (380 VDC nominal) to bleed below 12 VDC measured across P(+) and N(-) test pads before touching inverter board harnesses.
    2.2 Refrigerant Subcooling & Airflow: Design R-410A subcooling is 10°F ± 2°F at 400 CFM per ton indoor airflow. Total external static pressure across air handler must not exceed 0.80" WC.
    2.3 EEV Stepper Coil Resistance: Disconnect 5-pin stator plug and verify 46 Ω ± 3 Ω across red/white/orange/yellow/blue phases. Replace stator harness if open circuit or shorted to copper valve body.
    """
}
