import Foundation
import FirebaseAILogic
#if canImport(FoundationModels)
import FoundationModels
#endif
import Observation
import SiteSightCore

/// Human-readable availability status for Apple's on-device `SystemLanguageModel.default`.
public enum AppleIntelligenceStatus: Equatable, Sendable {
    case available
    case deviceNotEligible
    case appleIntelligenceNotEnabled
    case modelNotReady
    case unavailable(String)

    public var isAvailable: Bool {
        if case .available = self { return true }
        return false
    }

    public var summary: String {
        switch self {
        case .available:
            return "Apple Intelligence Ready (On-Device)"
        case .deviceNotEligible:
            return "Device Not Eligible for Apple Intelligence"
        case .appleIntelligenceNotEnabled:
            return "Apple Intelligence Disabled in Settings"
        case .modelNotReady:
            return "Apple Foundation Model Downloading"
        case .unavailable(let detail):
            return "On-Device Unavailable: \(detail)"
        }
    }
}

public enum HybridEngineError: LocalizedError {
    case unavailable(String)
    case firebaseNotConfigured
    case invalidModelResponse(String)

    public var errorDescription: String? {
        switch self {
        case .unavailable(let reason):
            return reason
        case .firebaseNotConfigured:
            return "Firebase is not configured yet. Add GoogleService-Info.plist to enable cloud Gemini inference."
        case .invalidModelResponse(let detail):
            return "Model returned an unexpected payload: \(detail)"
        }
    }
}

/// Hybrid inference orchestrator combining Apple `FoundationModels` (`SystemLanguageModel.default`)
/// and `FirebaseAILogic` (`geminiLanguageModel` + `generativeModel`).
@MainActor
@Observable
public final class HybridAILogicEngine {
    public private(set) var appleStatus: AppleIntelligenceStatus = .unavailable("Checking...")
    public private(set) var lastExecutionMeta: HybridExecutionMeta?

    private let bootstrap: FirebaseBootstrap

    public init(bootstrap: FirebaseBootstrap) {
        self.bootstrap = bootstrap
        refreshAvailability()
    }

    /// Inspects `SystemLanguageModel.default.availability`.
    public func refreshAvailability() {
        #if canImport(FoundationModels)
        guard #available(iOS 26.0, macOS 26.0, *) else {
            appleStatus = .unavailable("Requires iOS 26+ / macOS 26+ for on-device Apple Intelligence (Cloud Gemini active).")
            return
        }
        switch SystemLanguageModel.default.availability {
        case .available:
            appleStatus = .available
        case .unavailable(.deviceNotEligible):
            appleStatus = .deviceNotEligible
        case .unavailable(.appleIntelligenceNotEnabled):
            appleStatus = .appleIntelligenceNotEnabled
        case .unavailable(.modelNotReady):
            appleStatus = .modelNotReady
        case .unavailable(let other):
            appleStatus = .unavailable(String(describing: other))
        @unknown default:
            appleStatus = .unavailable("Unknown availability state")
        }
        #else
        appleStatus = .unavailable("FoundationModels framework unavailable (Cloud Gemini active).")
        #endif
    }

    // MARK: - Customer Triage

    /// Runs customer triage using Apple's unified `LanguageModelSession` backed by `SystemLanguageModel.default` or `GeminiLanguageModel`.
    public func triageRequest(
        description: String,
        mode: HybridInferenceMode,
        isOnline: Bool
    ) async throws -> (assessment: TriageAssessment, meta: HybridExecutionMeta) {
        refreshAvailability()
        let remoteConfig = bootstrap.remoteConfig
        let decision = HybridRoutingPolicy.selectRoute(
            mode: mode,
            appleIntelligenceAvailable: appleStatus.isAvailable,
            isOnline: isOnline,
            promptLength: description.count,
            threshold: remoteConfig.complexPromptCharThreshold
        )

        guard decision.isAllowed, let target = decision.target else {
            throw HybridEngineError.unavailable(decision.reason)
        }

        let instructions = """
        You are SiteSight Dispatch Triage for residential HVAC, plumbing, and electrical service requests.
        Respond ONLY with valid JSON matching:
        {"service":"hvac|plumbing|electrical","urgency":"routine|urgent|emergency","summary":"one concise sentence","recommended_next_step":"actionable dispatch step","safety_warning":"optional safety warning or null"}
        """

        let start = ContinuousClock.now

        if target == .onDevice {
            #if canImport(FoundationModels)
            if #available(iOS 26.0, macOS 26.0, *) {
                do {
                    let session = LanguageModelSession(
                        model: SystemLanguageModel.default,
                        instructions: instructions
                    )
                    let response = try await session.respond(to: "Classify this customer request: \(description)")
                    if let parsed = HybridParsers.parseTriageJSON(response.content) {
                        let meta = HybridExecutionMeta(
                            source: .onDevice,
                            modelName: "Apple SystemLanguageModel.default",
                            latencyMs: elapsedMs(since: start),
                            scrubbedRedactionCount: 0,
                            fallbackReason: nil
                        )
                        lastExecutionMeta = meta
                        return (parsed, meta)
                    }
                    throw HybridEngineError.invalidModelResponse("On-device output was not valid triage JSON.")
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    guard mode == .preferOnDevice, isOnline, bootstrap.isConfigured else {
                        throw error
                    }
                    let (cloudAssessment, cloudMeta) = try await runCloudTriage(
                        rawDescription: description,
                        instructions: instructions,
                        fallbackReason: "On-device fallback: \(error.localizedDescription)",
                        startedAt: start
                    )
                    lastExecutionMeta = cloudMeta
                    return (cloudAssessment, cloudMeta)
                }
            }
            #endif
            guard isOnline, bootstrap.isConfigured else {
                throw HybridEngineError.unavailable("On-device FoundationModels requires iOS 26+ / macOS 26+.")
            }
        }

        let (cloudAssessment, cloudMeta) = try await runCloudTriage(
            rawDescription: description,
            instructions: instructions,
            fallbackReason: decision.reason,
            startedAt: start
        )
        lastExecutionMeta = cloudMeta
        return (cloudAssessment, cloudMeta)
    }

    private func runCloudTriage(
        rawDescription: String,
        instructions: String,
        fallbackReason: String?,
        startedAt: ContinuousClock.Instant
    ) async throws -> (TriageAssessment, HybridExecutionMeta) {
        guard bootstrap.isConfigured else {
            throw HybridEngineError.firebaseNotConfigured
        }
        let remoteConfig = bootstrap.remoteConfig
        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(rawDescription)
            : PrivacyScrubResult(scrubbedText: rawDescription, redactionCount: 0, redactedCategories: [])

        let responseText = try await respondWithCloudGemini(
            modelName: remoteConfig.cloudFastModel,
            instructions: instructions,
            prompt: "Classify this customer request: \(scrub.scrubbedText)"
        )
        guard let parsed = HybridParsers.parseTriageJSON(responseText) else {
            throw HybridEngineError.invalidModelResponse("Cloud Gemini did not return valid triage JSON.")
        }

        let meta = HybridExecutionMeta(
            source: .inCloud,
            modelName: remoteConfig.cloudFastModel,
            latencyMs: elapsedMs(since: startedAt),
            scrubbedRedactionCount: scrub.redactionCount,
            fallbackReason: fallbackReason
        )
        return (parsed, meta)
    }

    // MARK: - Field Technician Report

    /// Generates a structured field technician report from dead-zone notes using unified `LanguageModelSession`.
    public func generateFieldReport(
        notes: String,
        trade: ServiceTrade,
        mode: HybridInferenceMode,
        isOnline: Bool
    ) async throws -> (report: StructuredFieldReport, meta: HybridExecutionMeta) {
        refreshAvailability()
        let remoteConfig = bootstrap.remoteConfig
        let decision = HybridRoutingPolicy.selectRoute(
            mode: mode,
            appleIntelligenceAvailable: appleStatus.isAvailable,
            isOnline: isOnline,
            promptLength: notes.count,
            threshold: remoteConfig.complexPromptCharThreshold
        )

        guard decision.isAllowed, let target = decision.target else {
            throw HybridEngineError.unavailable(decision.reason)
        }

        let instructions = """
        You are SiteSight Field Copilot. Convert technician notes into a structured field report.
        Respond ONLY with valid JSON matching:
        {"trade":"\(trade.rawValue)","diagnosis":"concise technical diagnosis","parts_needed":["part 1"],"estimated_minutes":60,"safety_notes":["safety note"],"follow_up_required":false}
        """

        let start = ContinuousClock.now

        if target == .onDevice {
            #if canImport(FoundationModels)
            if #available(iOS 26.0, macOS 26.0, *) {
                do {
                    let session = LanguageModelSession(
                        model: SystemLanguageModel.default,
                        instructions: instructions
                    )
                    let response = try await session.respond(to: "Technician notes (\(trade.displayName)): \(notes)")
                    if let parsed = HybridParsers.parseFieldReportJSON(response.content) {
                        let meta = HybridExecutionMeta(
                            source: .onDevice,
                            modelName: "Apple SystemLanguageModel.default",
                            latencyMs: elapsedMs(since: start),
                            scrubbedRedactionCount: 0,
                            fallbackReason: nil
                        )
                        lastExecutionMeta = meta
                        return (parsed, meta)
                    }
                    throw HybridEngineError.invalidModelResponse("On-device field report was not valid JSON.")
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    guard mode == .preferOnDevice, isOnline, bootstrap.isConfigured else {
                        throw error
                    }
                    return try await runCloudFieldReport(
                        rawNotes: notes,
                        trade: trade,
                        instructions: instructions,
                        fallbackReason: "On-device fallback: \(error.localizedDescription)",
                        startedAt: start
                    )
                }
            }
            #endif
            guard isOnline, bootstrap.isConfigured else {
                throw HybridEngineError.unavailable("On-device FoundationModels requires iOS 26+ / macOS 26+.")
            }
        }

        return try await runCloudFieldReport(
            rawNotes: notes,
            trade: trade,
            instructions: instructions,
            fallbackReason: decision.reason,
            startedAt: start
        )
    }

    private func runCloudFieldReport(
        rawNotes: String,
        trade: ServiceTrade,
        instructions: String,
        fallbackReason: String?,
        startedAt: ContinuousClock.Instant
    ) async throws -> (StructuredFieldReport, HybridExecutionMeta) {
        guard bootstrap.isConfigured else {
            throw HybridEngineError.firebaseNotConfigured
        }
        let remoteConfig = bootstrap.remoteConfig
        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(rawNotes)
            : PrivacyScrubResult(scrubbedText: rawNotes, redactionCount: 0, redactedCategories: [])

        let responseText = try await respondWithCloudGemini(
            modelName: remoteConfig.cloudFastModel,
            instructions: instructions,
            prompt: "Technician notes (\(trade.displayName)): \(scrub.scrubbedText)"
        )
        guard let parsed = HybridParsers.parseFieldReportJSON(responseText) else {
            throw HybridEngineError.invalidModelResponse("Cloud Gemini did not return valid field report JSON.")
        }

        let meta = HybridExecutionMeta(
            source: .inCloud,
            modelName: remoteConfig.cloudFastModel,
            latencyMs: elapsedMs(since: startedAt),
            scrubbedRedactionCount: scrub.redactionCount,
            fallbackReason: fallbackReason
        )
        lastExecutionMeta = meta
        return (parsed, meta)
    }

    // MARK: - Multimodal Equipment Photo Diagnosis

    /// Diagnoses an equipment photo and assembles Good/Better/Best quote estimates using Gemini multimodal Vision (`InlineDataPart`).
    public func diagnoseEquipmentPhoto(
        imageData: Data,
        mimeType: String = "image/jpeg",
        notes: String,
        isOnline: Bool
    ) async throws -> (assessment: VisionAssessment, meta: HybridExecutionMeta) {
        guard isOnline else {
            throw HybridEngineError.unavailable("Multimodal equipment photo diagnosis requires network connectivity for Gemini Vision.")
        }
        guard bootstrap.isConfigured else {
            throw HybridEngineError.firebaseNotConfigured
        }

        let remoteConfig = bootstrap.remoteConfig
        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(notes)
            : PrivacyScrubResult(scrubbedText: notes, redactionCount: 0, redactedCategories: [])

        let start = ContinuousClock.now
        let ai = FirebaseAI.firebaseAI(backend: .googleAI())
        let visionModel = ai.generativeModel(modelName: remoteConfig.cloudVisionModel)

        let prompt = """
        Analyze this residential field-service equipment photo and technician/customer note.
        Note: \(scrub.scrubbedText)
        Respond ONLY with valid JSON:
        {"equipment":"unit name/model family","issue":"suspected fault","uncertainty":"what needs on-site meter verification","recommended_actions":["step 1","step 2"],"review_required":true,"suggested_parts":["part 1"],"estimated_labor_cents":18500,"good_tier_cents":24900,"better_tier_cents":44900,"best_tier_cents":78900}
        """

        let imagePart = InlineDataPart(data: imageData, mimeType: mimeType)
        let response = try await visionModel.generateContent(prompt, imagePart)
        guard let text = response.text, let parsed = HybridParsers.parseVisionJSON(text) else {
            throw HybridEngineError.invalidModelResponse("Gemini Vision did not return valid diagnostic JSON.")
        }

        let meta = HybridExecutionMeta(
            source: .inCloud,
            modelName: remoteConfig.cloudVisionModel,
            latencyMs: elapsedMs(since: start),
            scrubbedRedactionCount: scrub.redactionCount,
            fallbackReason: "Multimodal image analysis routed to Gemini Vision."
        )
        lastExecutionMeta = meta
        return (parsed, meta)
    }

    // MARK: - Live Token Streaming (`LanguageModelSession.streamResponse(to:)`)

    /// Streams step-by-step repair and emergency shutoff procedures using Apple's unified
    /// `LanguageModelSession.streamResponse(to:)` across on-device `SystemLanguageModel.default`
    /// and cloud `ai.geminiLanguageModel(name:)`.
    public func streamRepairProcedure(
        issueDescription: String,
        trade: ServiceTrade,
        mode: HybridInferenceMode,
        isOnline: Bool,
        onPartialUpdate: (String, HybridInferenceSource, String) -> Void
    ) async throws -> StreamingProcedureResult {
        refreshAvailability()
        let remoteConfig = bootstrap.remoteConfig
        let decision = HybridRoutingPolicy.selectRoute(
            mode: mode,
            appleIntelligenceAvailable: appleStatus.isAvailable,
            isOnline: isOnline,
            promptLength: issueDescription.count,
            threshold: remoteConfig.complexPromptCharThreshold
        )

        guard decision.isAllowed, let target = decision.target else {
            throw HybridEngineError.unavailable(decision.reason)
        }

        let instructions = """
        You are SiteSight Safety & Repair Copilot for \(trade.displayName) field service.
        Provide concise, numbered safety shutoff and repair verification steps:
        1. Immediate Hazard & Lockout/Shutoff Step
        2. Meter / Pressure / Visual Verification
        3. Repair & Parts Action
        4. Safe Re-energize / Leak Verification
        """

        let start = ContinuousClock.now

        if target == .onDevice {
            #if canImport(FoundationModels)
            if #available(iOS 26.0, macOS 26.0, *) {
                do {
                    let localModelName = "Apple SystemLanguageModel.default"
                    let (finalText, snapshotCount) = try await streamOnDeviceSession(
                        instructions: instructions,
                        prompt: "Stream safety shutoff and repair steps for (\(trade.displayName)): \(issueDescription)",
                        modelName: localModelName,
                        onPartialUpdate: onPartialUpdate
                    )
                    let meta = HybridExecutionMeta(
                        source: .onDevice,
                        modelName: localModelName,
                        latencyMs: elapsedMs(since: start),
                        scrubbedRedactionCount: 0,
                        fallbackReason: nil
                    )
                    lastExecutionMeta = meta
                    return StreamingProcedureResult(text: finalText, snapshotCount: snapshotCount, meta: meta)
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    guard mode == .preferOnDevice, isOnline, bootstrap.isConfigured else {
                        throw error
                    }
                    return try await streamInCloud(
                        rawIssue: issueDescription,
                        trade: trade,
                        instructions: instructions,
                        fallbackReason: "On-device stream fallback: \(error.localizedDescription)",
                        startedAt: start,
                        onPartialUpdate: onPartialUpdate
                    )
                }
            }
            #endif
            guard isOnline, bootstrap.isConfigured else {
                throw HybridEngineError.unavailable("On-device FoundationModels requires iOS 26+ / macOS 26+.")
            }
        }

        return try await streamInCloud(
            rawIssue: issueDescription,
            trade: trade,
            instructions: instructions,
            fallbackReason: decision.reason,
            startedAt: start,
            onPartialUpdate: onPartialUpdate
        )
    }

    #if canImport(FoundationModels)
    @available(iOS 26.0, macOS 26.0, *)
    private func streamOnDeviceSession(
        instructions: String,
        prompt: String,
        modelName: String,
        onPartialUpdate: (String, HybridInferenceSource, String) -> Void
    ) async throws -> (text: String, snapshotCount: Int) {
        #if compiler(>=6.4) && canImport(FoundationModels) && canImport(GeminiLanguageModel)
        if #available(iOS 27.0, macOS 27.0, *) {
            return try await streamUnifiedSession(
                model: SystemLanguageModel.default,
                instructions: instructions,
                prompt: prompt,
                source: .onDevice,
                modelName: modelName,
                onPartialUpdate: onPartialUpdate
            )
        }
        #endif
        let session = LanguageModelSession(
            model: SystemLanguageModel.default,
            instructions: instructions
        )
        let stream = session.streamResponse(to: prompt)
        var latestContent = ""
        var snapshotCount = 0
        for try await snapshot in stream {
            try Task.checkCancellation()
            latestContent = snapshot.content
            snapshotCount += 1
            onPartialUpdate(latestContent, .onDevice, modelName)
        }
        let trimmed = latestContent.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw HybridEngineError.invalidModelResponse("Streaming session completed without generating repair steps.")
        }
        return (trimmed, snapshotCount)
    }
    #endif

    private func streamInCloud(
        rawIssue: String,
        trade: ServiceTrade,
        instructions: String,
        fallbackReason: String?,
        startedAt: ContinuousClock.Instant,
        onPartialUpdate: (String, HybridInferenceSource, String) -> Void
    ) async throws -> StreamingProcedureResult {
        guard bootstrap.isConfigured else {
            throw HybridEngineError.firebaseNotConfigured
        }
        let remoteConfig = bootstrap.remoteConfig
        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(rawIssue)
            : PrivacyScrubResult(scrubbedText: rawIssue, redactionCount: 0, redactedCategories: [])
        let prompt = "Stream safety shutoff and repair steps for (\(trade.displayName)): \(scrub.scrubbedText)"
        let cloudModelName = remoteConfig.cloudFastModel

        let (finalText, snapshotCount): (String, Int)
        let ai = FirebaseAI.firebaseAI(backend: .googleAI())

        #if compiler(>=6.4) && canImport(FoundationModels) && canImport(GeminiLanguageModel)
        if #available(iOS 27.0, macOS 27.0, *) {
            let cloudModel = ai.geminiLanguageModel(name: cloudModelName)
            (finalText, snapshotCount) = try await streamUnifiedSession(
                model: cloudModel,
                instructions: instructions,
                prompt: prompt,
                source: .inCloud,
                modelName: cloudModelName,
                onPartialUpdate: onPartialUpdate
            )
        } else {
            let fallbackModel = ai.generativeModel(
                modelName: cloudModelName,
                systemInstruction: ModelContent(role: "system", parts: [TextPart(instructions)])
            )
            var accumulated = ""
            var chunks = 0
            let contentStream = try fallbackModel.generateContentStream(prompt)
            for try await chunk in contentStream {
                try Task.checkCancellation()
                if let piece = chunk.text, !piece.isEmpty {
                    accumulated += piece
                    chunks += 1
                    onPartialUpdate(accumulated, .inCloud, cloudModelName)
                }
            }
            let trimmed = accumulated.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else {
                throw HybridEngineError.invalidModelResponse("Cloud Gemini stream completed without output.")
            }
            (finalText, snapshotCount) = (trimmed, chunks)
        }
        #else
        let fallbackModel = ai.generativeModel(
            modelName: cloudModelName,
            systemInstruction: ModelContent(role: "system", parts: [TextPart(instructions)])
        )
        var accumulated = ""
        var chunks = 0
        let contentStream = try fallbackModel.generateContentStream(prompt)
        for try await chunk in contentStream {
            try Task.checkCancellation()
            if let piece = chunk.text, !piece.isEmpty {
                accumulated += piece
                chunks += 1
                onPartialUpdate(accumulated, .inCloud, cloudModelName)
            }
        }
        let trimmed = accumulated.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw HybridEngineError.invalidModelResponse("Cloud Gemini stream completed without output.")
        }
        (finalText, snapshotCount) = (trimmed, chunks)
        #endif

        let meta = HybridExecutionMeta(
            source: .inCloud,
            modelName: cloudModelName,
            latencyMs: elapsedMs(since: startedAt),
            scrubbedRedactionCount: scrub.redactionCount,
            fallbackReason: fallbackReason
        )
        lastExecutionMeta = meta
        return StreamingProcedureResult(text: finalText, snapshotCount: snapshotCount, meta: meta)
    }

    #if compiler(>=6.4) && canImport(FoundationModels) && canImport(GeminiLanguageModel)
    @available(iOS 27.0, macOS 27.0, *)
    private func streamUnifiedSession<M: LanguageModel>(
        model: M,
        instructions: String,
        prompt: String,
        source: HybridInferenceSource,
        modelName: String,
        onPartialUpdate: (String, HybridInferenceSource, String) -> Void
    ) async throws -> (text: String, snapshotCount: Int) {
        let session = LanguageModelSession(
            model: model,
            instructions: instructions
        )
        let stream = session.streamResponse(to: prompt)
        var latestContent = ""
        var snapshotCount = 0

        for try await snapshot in stream {
            try Task.checkCancellation()
            latestContent = snapshot.content
            snapshotCount += 1
            onPartialUpdate(latestContent, source, modelName)
        }

        let trimmed = latestContent.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw HybridEngineError.invalidModelResponse("Streaming session completed without generating repair steps.")
        }
        return (trimmed, snapshotCount)
    }
    #endif

    // MARK: - Side-by-Side On-Device vs Cloud Race Benchmark

    /// Races strict on-device `SystemLanguageModel.default` (`$0` cost, `0 B` network) against
    /// strict cloud `GeminiLanguageModel` (`gemini-3.5-flash-lite` via Remote Config) concurrently.
    public func runHybridRace(
        prompt: String,
        isOnline: Bool
    ) async -> HybridRaceBenchmarkResult {
        refreshAvailability()
        let remoteConfig = bootstrap.remoteConfig
        let isFirebaseReady = bootstrap.isConfigured
        let localAvailable = appleStatus.isAvailable
        let localUnavailableSummary = appleStatus.summary

        let instructions = """
        You are SiteSight Dispatch Triage for residential HVAC, plumbing, and electrical service requests.
        Respond ONLY with valid JSON matching:
        {"service":"hvac|plumbing|electrical","urgency":"routine|urgent|emergency","summary":"one concise sentence","recommended_next_step":"actionable dispatch step","safety_warning":"optional safety warning or null"}
        """

        async let onDeviceLane = runStrictOnDeviceRaceLane(
            prompt: prompt,
            instructions: instructions,
            isAvailable: localAvailable,
            unavailableSummary: localUnavailableSummary
        )
        async let cloudLane = runStrictCloudRaceLane(
            prompt: prompt,
            instructions: instructions,
            isOnline: isOnline,
            isFirebaseReady: isFirebaseReady,
            remoteConfig: remoteConfig
        )

        let (localResult, cloudResult) = await (onDeviceLane, cloudLane)

        if let localMs = localResult.latencyMs, localResult.isSuccess {
            lastExecutionMeta = HybridExecutionMeta(
                source: .onDevice,
                modelName: localResult.modelName,
                latencyMs: localMs,
                scrubbedRedactionCount: 0,
                fallbackReason: nil
            )
        } else if let cloudMs = cloudResult.latencyMs, cloudResult.isSuccess {
            lastExecutionMeta = HybridExecutionMeta(
                source: .inCloud,
                modelName: cloudResult.modelName,
                latencyMs: cloudMs,
                scrubbedRedactionCount: cloudResult.scrubbedRedactionCount,
                fallbackReason: nil
            )
        }

        return HybridRaceEvaluator.summarize(
            prompt: prompt,
            onDeviceLane: localResult,
            cloudLane: cloudResult
        )
    }

    private func runStrictOnDeviceRaceLane(
        prompt: String,
        instructions: String,
        isAvailable: Bool,
        unavailableSummary: String
    ) async -> HybridRaceLaneResult {
        let modelName = "Apple SystemLanguageModel.default"
        guard isAvailable else {
            return HybridRaceLaneResult(
                source: .onDevice,
                modelName: modelName,
                networkBytesSent: 0,
                estimatedCostUSD: 0.0,
                scrubbedRedactionCount: 0,
                errorMessage: unavailableSummary
            )
        }

        let start = ContinuousClock.now
        #if canImport(FoundationModels)
        if #available(iOS 26.0, macOS 26.0, *) {
            do {
                let session = LanguageModelSession(
                    model: SystemLanguageModel.default,
                    instructions: instructions
                )
                let response = try await session.respond(to: "Classify this customer request: \(prompt)")
                let ms = elapsedMs(since: start)
                guard let parsed = HybridParsers.parseTriageJSON(response.content) else {
                    return HybridRaceLaneResult(
                        source: .onDevice,
                        modelName: modelName,
                        latencyMs: ms,
                        networkBytesSent: 0,
                        estimatedCostUSD: 0.0,
                        scrubbedRedactionCount: 0,
                        errorMessage: "On-device output was not valid triage JSON."
                    )
                }
                return HybridRaceLaneResult(
                    source: .onDevice,
                    modelName: modelName,
                    assessment: parsed,
                    latencyMs: ms,
                    networkBytesSent: 0,
                    estimatedCostUSD: 0.0,
                    scrubbedRedactionCount: 0
                )
            } catch {
                return HybridRaceLaneResult(
                    source: .onDevice,
                    modelName: modelName,
                    latencyMs: elapsedMs(since: start),
                    networkBytesSent: 0,
                    estimatedCostUSD: 0.0,
                    scrubbedRedactionCount: 0,
                    errorMessage: error.localizedDescription
                )
            }
        }
        #endif
        return HybridRaceLaneResult(
            source: .onDevice,
            modelName: modelName,
            latencyMs: elapsedMs(since: start),
            networkBytesSent: 0,
            estimatedCostUSD: 0.0,
            scrubbedRedactionCount: 0,
            errorMessage: "On-device FoundationModels requires iOS 26+ / macOS 26+."
        )
    }

    private func runStrictCloudRaceLane(
        prompt: String,
        instructions: String,
        isOnline: Bool,
        isFirebaseReady: Bool,
        remoteConfig: RemoteConfigSnapshot
    ) async -> HybridRaceLaneResult {
        let cloudModelName = remoteConfig.cloudFastModel
        guard isOnline else {
            return HybridRaceLaneResult(
                source: .inCloud,
                modelName: cloudModelName,
                errorMessage: "Offline Dead-Zone active — Cloud Gemini lane unavailable."
            )
        }
        guard isFirebaseReady else {
            return HybridRaceLaneResult(
                source: .inCloud,
                modelName: cloudModelName,
                errorMessage: HybridEngineError.firebaseNotConfigured.localizedDescription
            )
        }

        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(prompt)
            : PrivacyScrubResult(scrubbedText: prompt, redactionCount: 0, redactedCategories: [])
        let requestPayload = "Classify this customer request: \(scrub.scrubbedText)"
        let payloadBytes = requestPayload.utf8.count
        let start = ContinuousClock.now

        do {
            let responseText = try await respondWithCloudGemini(
                modelName: cloudModelName,
                instructions: instructions,
                prompt: requestPayload
            )
            let ms = elapsedMs(since: start)
            let approxInputTokens = max(1, (instructions.count + requestPayload.count) / 4)
            let approxOutputTokens = max(1, responseText.count / 4)
            let estimatedCost = (Double(approxInputTokens) * 0.000_000_1) + (Double(approxOutputTokens) * 0.000_000_4)

            guard let parsed = HybridParsers.parseTriageJSON(responseText) else {
                return HybridRaceLaneResult(
                    source: .inCloud,
                    modelName: cloudModelName,
                    latencyMs: ms,
                    networkBytesSent: payloadBytes,
                    estimatedCostUSD: estimatedCost,
                    scrubbedRedactionCount: scrub.redactionCount,
                    errorMessage: "Cloud Gemini did not return valid triage JSON."
                )
            }
            return HybridRaceLaneResult(
                source: .inCloud,
                modelName: cloudModelName,
                assessment: parsed,
                latencyMs: ms,
                networkBytesSent: payloadBytes,
                estimatedCostUSD: estimatedCost,
                scrubbedRedactionCount: scrub.redactionCount
            )
        } catch {
            return HybridRaceLaneResult(
                source: .inCloud,
                modelName: cloudModelName,
                latencyMs: elapsedMs(since: start),
                networkBytesSent: payloadBytes,
                estimatedCostUSD: 0.0,
                scrubbedRedactionCount: scrub.redactionCount,
                errorMessage: error.localizedDescription
            )
        }
    }

    // MARK: - Smart Manual Complexity Escalator (`analyzeServiceDocument`)

    /// Analyzes technical service manuals and equipment bulletins:
    /// - `<= complexPromptCharThreshold`: runs single-pass on-device (`SystemLanguageModel.default`).
    /// - `> complexPromptCharThreshold` when online: escalates to Cloud Gemini (`gemini-3.5-flash`) with PII scrubbing.
    /// - `> complexPromptCharThreshold` when offline: chunks across bounded on-device `SystemLanguageModel.default` passes.
    public func analyzeServiceDocument(
        documentText: String,
        question: String = "Extract critical specs, safety lockouts, and troubleshooting steps.",
        mode: HybridInferenceMode,
        isOnline: Bool
    ) async throws -> DocumentAnalysisResult {
        refreshAvailability()
        let remoteConfig = bootstrap.remoteConfig
        let threshold = remoteConfig.complexPromptCharThreshold
        let trimmedDoc = documentText.trimmingCharacters(in: .whitespacesAndNewlines)

        guard !trimmedDoc.isEmpty else {
            throw HybridEngineError.unavailable("Provide service manual or spec sheet text to analyze.")
        }

        let plan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: mode,
            appleIntelligenceAvailable: appleStatus.isAvailable,
            isOnline: isOnline,
            documentText: trimmedDoc,
            threshold: threshold
        )

        guard plan.isAllowed else {
            throw HybridEngineError.unavailable(plan.reason)
        }

        let jsonInstructions = """
        You are SiteSight Engineering Manual Analyst for HVAC, plumbing, and electrical technicians.
        Respond ONLY with valid JSON matching:
        {"summary":"concise technical summary","key_specs":["spec/pressure/voltage 1"],"safety_warnings":["lockout/hazard warning 1"],"recommended_procedure":["step 1","step 2"]}
        """

        let start = ContinuousClock.now

        switch plan.strategy {
        case .singlePassOnDevice:
            #if canImport(FoundationModels)
            if #available(iOS 26.0, macOS 26.0, *) {
                do {
                    let session = LanguageModelSession(
                        model: SystemLanguageModel.default,
                        instructions: jsonInstructions
                    )
                    let response = try await session.respond(
                        to: "Focus: \(question)\n\nService Document:\n\(trimmedDoc)"
                    )
                    let parsed = try decodeDocumentPayload(from: response.content)
                    let meta = HybridExecutionMeta(
                        source: .onDevice,
                        modelName: "Apple SystemLanguageModel.default",
                        latencyMs: elapsedMs(since: start),
                        scrubbedRedactionCount: 0,
                        fallbackReason: nil
                    )
                    lastExecutionMeta = meta
                    return DocumentAnalysisResult(
                        summary: parsed.summary,
                        keySpecs: parsed.keySpecs,
                        safetyWarnings: parsed.safetyWarnings,
                        recommendedProcedure: parsed.recommendedProcedure,
                        strategy: .singlePassOnDevice,
                        chunkCount: 1,
                        characterCount: plan.characterCount,
                        threshold: threshold,
                        meta: meta
                    )
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    guard mode == .preferOnDevice, isOnline, bootstrap.isConfigured else {
                        throw error
                    }
                    return try await runCloudDocumentAnalysis(
                        rawDocument: trimmedDoc,
                        question: question,
                        instructions: jsonInstructions,
                        characterCount: plan.characterCount,
                        threshold: threshold,
                        fallbackReason: "On-device manual fallback: \(error.localizedDescription)",
                        startedAt: start
                    )
                }
            }
            #endif
            guard isOnline, bootstrap.isConfigured else {
                throw HybridEngineError.unavailable("On-device FoundationModels requires iOS 26+ / macOS 26+.")
            }
            return try await runCloudDocumentAnalysis(
                rawDocument: trimmedDoc,
                question: question,
                instructions: jsonInstructions,
                characterCount: plan.characterCount,
                threshold: threshold,
                fallbackReason: "iOS 18-25 Cloud Gemini fallback",
                startedAt: start
            )

        case .chunkedOnDeviceOffline:
            #if canImport(FoundationModels)
            if #available(iOS 26.0, macOS 26.0, *) {
                let maxChunk = HybridRoutingPolicy.recommendedChunkSize(forThreshold: threshold)
                let chunks = HybridRoutingPolicy.chunkServiceDocument(trimmedDoc, maxChunkChars: maxChunk)
                var digests: [String] = []

                for (idx, chunk) in chunks.enumerated() {
                    try Task.checkCancellation()
                    let chunkSession = LanguageModelSession(
                        model: SystemLanguageModel.default,
                        instructions: "Extract concise key specs, electrical/pressure ratings, safety lockouts, and troubleshooting steps from this manual section."
                    )
                    let chunkResponse = try await chunkSession.respond(
                        to: "Manual Section \(idx + 1) of \(chunks.count) (Focus: \(question)):\n\(chunk)"
                    )
                    let cleanedDigest = chunkResponse.content.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !cleanedDigest.isEmpty {
                        digests.append("Section \(idx + 1): \(cleanedDigest)")
                    }
                }

                let synthesisSession = LanguageModelSession(
                    model: SystemLanguageModel.default,
                    instructions: jsonInstructions
                )
                let combinedNotes = digests.joined(separator: "\n\n")
                let finalResponse = try await synthesisSession.respond(
                    to: "Synthesize these \(chunks.count) manual section digests for '\(question)':\n\n\(combinedNotes)"
                )
                let parsed = try decodeDocumentPayload(from: finalResponse.content)
                let meta = HybridExecutionMeta(
                    source: .onDevice,
                    modelName: "Apple SystemLanguageModel.default (Chunked ×\(chunks.count))",
                    latencyMs: elapsedMs(since: start),
                    scrubbedRedactionCount: 0,
                    fallbackReason: plan.reason
                )
                lastExecutionMeta = meta
                return DocumentAnalysisResult(
                    summary: parsed.summary,
                    keySpecs: parsed.keySpecs,
                    safetyWarnings: parsed.safetyWarnings,
                    recommendedProcedure: parsed.recommendedProcedure,
                    strategy: .chunkedOnDeviceOffline,
                    chunkCount: chunks.count,
                    characterCount: plan.characterCount,
                    threshold: threshold,
                    meta: meta
                )
            }
            #endif
            throw HybridEngineError.unavailable("Offline chunked on-device manual analysis requires iOS 26+ / macOS 26+.")

        case .escalatedToCloud:
            return try await runCloudDocumentAnalysis(
                rawDocument: trimmedDoc,
                question: question,
                instructions: jsonInstructions,
                characterCount: plan.characterCount,
                threshold: threshold,
                fallbackReason: plan.reason,
                startedAt: start
            )

        case .blocked:
            throw HybridEngineError.unavailable(plan.reason)
        }
    }

    private func runCloudDocumentAnalysis(
        rawDocument: String,
        question: String,
        instructions: String,
        characterCount: Int,
        threshold: Int,
        fallbackReason: String?,
        startedAt: ContinuousClock.Instant
    ) async throws -> DocumentAnalysisResult {
        guard bootstrap.isConfigured else {
            throw HybridEngineError.firebaseNotConfigured
        }
        let remoteConfig = bootstrap.remoteConfig
        let scrub = remoteConfig.privacyScrubOnDevice
            ? PrivacyScrubber.scrubSensitiveHomeInfo(rawDocument)
            : PrivacyScrubResult(scrubbedText: rawDocument, redactionCount: 0, redactedCategories: [])

        let cloudModelName = characterCount > threshold
            ? remoteConfig.cloudVisionModel
            : remoteConfig.cloudFastModel
        let responseText = try await respondWithCloudGemini(
            modelName: cloudModelName,
            instructions: instructions,
            prompt: "Focus: \(question)\n\nService Document:\n\(scrub.scrubbedText)"
        )
        let parsed = try decodeDocumentPayload(from: responseText)
        let meta = HybridExecutionMeta(
            source: .inCloud,
            modelName: cloudModelName,
            latencyMs: elapsedMs(since: startedAt),
            scrubbedRedactionCount: scrub.redactionCount,
            fallbackReason: fallbackReason
        )
        lastExecutionMeta = meta
        return DocumentAnalysisResult(
            summary: parsed.summary,
            keySpecs: parsed.keySpecs,
            safetyWarnings: parsed.safetyWarnings,
            recommendedProcedure: parsed.recommendedProcedure,
            strategy: .escalatedToCloud,
            chunkCount: 1,
            characterCount: characterCount,
            threshold: threshold,
            meta: meta
        )
    }

    // MARK: - Unified Cloud Session Helper

    private func respondWithCloudGemini(
        modelName: String,
        instructions: String,
        prompt: String
    ) async throws -> String {
        let ai = FirebaseAI.firebaseAI(backend: .googleAI())
        #if compiler(>=6.4) && canImport(FoundationModels) && canImport(GeminiLanguageModel)
        if #available(iOS 27.0, macOS 27.0, *) {
            let cloudModel = ai.geminiLanguageModel(name: modelName)
            let session = LanguageModelSession(
                model: cloudModel,
                instructions: instructions
            )
            let response = try await session.respond(to: prompt)
            return response.content
        }
        #endif
        let fallbackModel = ai.generativeModel(
            modelName: modelName,
            systemInstruction: ModelContent(role: "system", parts: [TextPart(instructions)])
        )
        let response = try await fallbackModel.generateContent(prompt)
        return response.text ?? ""
    }

    private func decodeDocumentPayload(from rawOutput: String) throws -> ParsedDocumentAnalysis {
        if let parsed = HybridParsers.parseDocumentAnalysisJSON(rawOutput) {
            return parsed
        }
        let cleaned = rawOutput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else {
            throw HybridEngineError.invalidModelResponse("Manual analysis returned an empty response.")
        }
        let lines = cleaned
            .components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        return ParsedDocumentAnalysis(
            summary: lines.first ?? cleaned,
            keySpecs: [],
            safetyWarnings: [],
            recommendedProcedure: Array(lines.dropFirst())
        )
    }

    private func elapsedMs(since start: ContinuousClock.Instant) -> Int {
        let duration = start.duration(to: .now)
        let secondsMs = Int(duration.components.seconds) * 1000
        let attoMs = Int(duration.components.attoseconds / 1_000_000_000_000_000)
        return max(1, secondsMs + attoMs)
    }
}
