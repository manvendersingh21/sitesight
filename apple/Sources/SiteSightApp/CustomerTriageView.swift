import PhotosUI
import SiteSightCore
import SwiftUI

/// Customer intake, on-device/cloud hybrid triage, privacy scrubbing preview, and Gemini Vision photo diagnosis.
struct CustomerTriageView: View {
    @Environment(FirebaseBootstrap.self) private var bootstrap
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine

    @State private var customerName = "Alex Mercer"
    @State private var phone = "555-0139"
    @State private var address = "912 Pinecrest Way"
    @State private var problemDescription = "Carrier AC blowing warm air; gate code is #4821 and alarm pin 7734. Email me at alex@example.com."
    @State private var selectedPhotoItem: PhotosPickerItem?
    @State private var selectedImageData: Data?

    @State private var isRunningTriage = false
    @State private var isRunningVision = false
    @State private var triageResult: TriageAssessment?
    @State private var triageMeta: HybridExecutionMeta?
    @State private var visionResult: VisionAssessment?
    @State private var visionMeta: HybridExecutionMeta?
    @State private var errorMessage: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                headerBanner
                intakeCard
                if let triageResult, let triageMeta {
                    triageResultCard(triageResult, meta: triageMeta)
                }
                if let visionResult, let visionMeta {
                    visionResultCard(visionResult, meta: visionMeta)
                }
                liveRequestsSection
            }
            .padding()
        }
        .navigationTitle("Customer Triage")
        .onChange(of: uiState.newRequestTrigger) { _, _ in
            resetForm()
        }
        .onChange(of: selectedPhotoItem) { _, newItem in
            Task {
                if let data = try? await newItem?.loadTransferable(type: Data.self) {
                    selectedImageData = data
                }
            }
        }
    }

    private var headerBanner: some View {
        let scrubPreview = PrivacyScrubber.scrubSensitiveHomeInfo(problemDescription)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label(uiState.selectedMode.displayName, systemImage: "sparkles")
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(SiteSightPalette.violet.opacity(0.14), in: Capsule())

                Spacer()

                if scrubPreview.redactionCount > 0 {
                    Label("\(scrubPreview.redactionCount) PII Items Auto-Scrubbed", systemImage: "lock.shield.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(SiteSightPalette.emerald)
                }
            }

            if let configNote = bootstrap.configurationMessage {
                Text(configNote)
                    .font(.caption)
                    .foregroundStyle(.orange)
            }
        }
    }

    private var intakeCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("New Service Request")
                .font(.headline)

            Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 10) {
                GridRow {
                    TextField("Customer Name", text: $customerName)
                        .textFieldStyle(.roundedBorder)
                    TextField("Phone", text: $phone)
                        .textFieldStyle(.roundedBorder)
                }
            }

            TextField("Service Address", text: $address)
                .textFieldStyle(.roundedBorder)

            TextEditor(text: $problemDescription)
                .frame(minHeight: 92)
                .padding(6)
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(.quaternary, lineWidth: 1)
                )

            HStack(spacing: 12) {
                PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                    if let data = selectedImageData {
                        Label("Photo Attached (\(max(1, data.count / 1024)) KB)", systemImage: "camera.fill")
                    } else {
                        Label("Attach Equipment Photo", systemImage: "camera.fill")
                    }
                }
                .buttonStyle(.bordered)

                Button("Use Sample Condenser Photo") {
                    selectedImageData = Data("SiteSight Sample Condenser Label 45/5uF".utf8)
                }
                .buttonStyle(.bordered)
                .font(.caption)
            }

            HStack(spacing: 12) {
                Button {
                    Task { await runHybridTriageAndSave() }
                } label: {
                    if isRunningTriage {
                        ProgressView().controlSize(.small)
                    } else {
                        Label("Run Hybrid Triage & Submit", systemImage: "bolt.shield.fill")
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(isRunningTriage || problemDescription.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                Button {
                    Task { await runVisionDiagnosis() }
                } label: {
                    if isRunningVision {
                        ProgressView().controlSize(.small)
                    } else {
                        Label("Diagnose Photo & Quote", systemImage: "photo.badge.checkmark")
                    }
                }
                .buttonStyle(.bordered)
                .disabled(isRunningVision || selectedImageData == nil)
            }

            if let errorMessage {
                Text(errorMessage)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func triageResultCard(_ result: TriageAssessment, meta: HybridExecutionMeta) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label(result.service.displayName, systemImage: result.service.symbolName)
                    .font(.headline)
                Text(result.urgency.displayName.uppercased())
                    .font(.caption2.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(urgencyColor(result.urgency).opacity(0.18), in: Capsule())
                    .foregroundStyle(urgencyColor(result.urgency))
                Spacer()
                executionBadge(meta)
            }

            Text(result.summary)
                .font(.body)
            Text("Next Step: \(result.recommendedNextStep)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            if let warning = result.safetyWarning {
                Label(warning, systemImage: "exclamationmark.triangle.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.orange)
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func visionResultCard(_ vision: VisionAssessment, meta: HybridExecutionMeta) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Gemini Equipment Diagnosis", systemImage: "camera.metering.center.weighted")
                    .font(.headline)
                Spacer()
                executionBadge(meta)
            }
            Text("\(vision.equipment) — \(vision.issue)")
                .font(.subheadline.weight(.semibold))
            Text("Uncertainty: \(vision.uncertainty)")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack(spacing: 12) {
                tierPill("Good", cents: vision.goodTierCents)
                tierPill("Better", cents: vision.betterTierCents)
                tierPill("Best", cents: vision.bestTierCents)
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private var liveRequestsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Live Firestore Requests (\(dataStore.requests.count))")
                    .font(.headline)
                Spacer()
                Button("Seed Demo") {
                    dataStore.seedDemoWorkspace()
                }
                .buttonStyle(.bordered)
                .font(.caption)
            }

            ForEach(dataStore.requests) { req in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Label(req.customerName, systemImage: req.serviceType.symbolName)
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                        if req.hasPendingWrites {
                            Label("Pending Sync", systemImage: "clock.arrow.circlepath")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.orange)
                        }
                        if let source = req.inferenceSource {
                            Text(source == .onDevice ? "On-Device" : "Gemini Cloud")
                                .font(.caption2.weight(.medium))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background((source == .onDevice ? SiteSightPalette.emerald : Color.blue).opacity(0.15), in: Capsule())
                        }
                    }
                    Text(req.triageSummary ?? req.description)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
            }
        }
    }

    private func executionBadge(_ meta: HybridExecutionMeta) -> some View {
        let isLocal = meta.source == .onDevice
        return Label("\(isLocal ? "On-Device" : "Cloud") • \(meta.latencyMs)ms", systemImage: isLocal ? "cpu" : "cloud.fill")
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background((isLocal ? SiteSightPalette.emerald : Color.blue).opacity(0.16), in: Capsule())
            .foregroundStyle(isLocal ? SiteSightPalette.emerald : .blue)
    }

    private func tierPill(_ title: String, cents: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text("$\(cents / 100)")
                .font(.subheadline.weight(.bold))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
    }

    private func urgencyColor(_ urgency: UrgencyLevel) -> Color {
        switch urgency {
        case .routine: return .blue
        case .urgent: return .orange
        case .emergency: return .red
        }
    }

    private func resetForm() {
        customerName = ""
        phone = ""
        address = ""
        problemDescription = ""
        selectedPhotoItem = nil
        selectedImageData = nil
        triageResult = nil
        triageMeta = nil
        visionResult = nil
        visionMeta = nil
        errorMessage = nil
    }

    private func runHybridTriageAndSave() async {
        errorMessage = nil
        isRunningTriage = true
        defer { isRunningTriage = false }

        let requestId = "req-\(UUID().uuidString.prefix(8))"
        do {
            let (assessment, meta) = try await aiEngine.triageRequest(
                description: problemDescription,
                mode: uiState.selectedMode,
                isOnline: dataStore.effectiveIsOnline
            )
            triageResult = assessment
            triageMeta = meta

            var uploadedUrl: String?
            if let imageData = selectedImageData {
                uploadedUrl = await dataStore.uploadRequestPhoto(requestId: requestId, imageData: imageData)
            }

            let record = ServiceRequestRecord(
                id: requestId,
                customerName: customerName.isEmpty ? "Walk-in Customer" : customerName,
                phone: phone.isEmpty ? "555-0100" : phone,
                serviceType: assessment.service,
                description: problemDescription,
                address: address.isEmpty ? nil : address,
                status: "triaged",
                urgency: assessment.urgency,
                createdAt: Date(),
                photoUrl: uploadedUrl,
                triageSummary: assessment.summary,
                inferenceSource: meta.source,
                hasPendingWrites: !dataStore.effectiveIsOnline
            )
            dataStore.submitRequest(record)
            dataStore.logTelemetry(task: "customer_triage", meta: meta, mode: uiState.selectedMode)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func runVisionDiagnosis() async {
        guard let imageData = selectedImageData else { return }
        errorMessage = nil
        isRunningVision = true
        defer { isRunningVision = false }

        do {
            let (assessment, meta) = try await aiEngine.diagnoseEquipmentPhoto(
                imageData: imageData,
                notes: problemDescription,
                isOnline: dataStore.effectiveIsOnline
            )
            visionResult = assessment
            visionMeta = meta

            dataStore.createQuoteFromVision(
                requestId: nil,
                customerName: customerName.isEmpty ? "Customer" : customerName,
                serviceType: triageResult?.service ?? .hvac,
                assessment: assessment
            )
            dataStore.logTelemetry(task: "vision_quote", meta: meta, mode: uiState.selectedMode)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
