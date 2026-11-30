import Foundation

/// Resilient JSON parsers for on-device (`FoundationModels`) and cloud (`Gemini`) model outputs.
public enum HybridParsers {
    /// Extracts the outermost JSON object from text that may include prose or markdown fences.
    public static func extractJSONObject(from rawText: String) -> String? {
        var cleaned = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.hasPrefix("```") {
            let lines = cleaned.components(separatedBy: .newlines)
            let stripped = lines.dropFirst().drop(while: { $0.trimmingCharacters(in: .whitespaces) == "" })
            cleaned = stripped.joined(separator: "\n")
            if let closingFence = cleaned.range(of: "```", options: .backwards) {
                cleaned = String(cleaned[..<closingFence.lowerBound])
            }
        }
        guard let start = cleaned.firstIndex(of: "{"),
              let end = cleaned.lastIndex(of: "}"),
              start < end else {
            return nil
        }
        return String(cleaned[start...end])
    }

    /// Parses a triage classification JSON object.
    public static func parseTriageJSON(_ rawText: String) -> TriageAssessment? {
        guard let jsonString = extractJSONObject(from: rawText),
              let data = jsonString.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return nil
        }

        let rawService = (object["service"] as? String ?? object["service_type"] as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        guard let service = ServiceTrade(rawValue: rawService) else {
            return nil
        }

        let summary = (object["summary"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !summary.isEmpty else {
            return nil
        }

        let rawUrgency = (object["urgency"] as? String ?? "routine")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let urgency = UrgencyLevel(rawValue: rawUrgency) ?? .routine

        let nextStep = (object["recommended_next_step"] as? String
            ?? object["recommendedNextStep"] as? String
            ?? "Dispatch a licensed \(service.displayName) technician for on-site inspection.")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let rawWarning = (object["safety_warning"] as? String ?? object["safetyWarning"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let safetyWarning = (rawWarning?.isEmpty == false) ? rawWarning : nil

        return TriageAssessment(
            service: service,
            urgency: urgency,
            summary: summary,
            recommendedNextStep: nextStep.isEmpty ? "Schedule inspection." : nextStep,
            safetyWarning: safetyWarning
        )
    }

    /// Parses a structured field technician dead-zone report JSON object.
    public static func parseFieldReportJSON(_ rawText: String) -> StructuredFieldReport? {
        guard let jsonString = extractJSONObject(from: rawText),
              let data = jsonString.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return nil
        }

        let rawTrade = (object["trade"] as? String ?? object["service"] as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        guard let trade = ServiceTrade(rawValue: rawTrade) else {
            return nil
        }

        let diagnosis = (object["diagnosis"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !diagnosis.isEmpty else {
            return nil
        }

        let partsRaw = (object["parts_needed"] as? [Any] ?? object["partsNeeded"] as? [Any] ?? [])
        let parts = partsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let estimatedMinutes: Int
        if let intMinutes = object["estimated_minutes"] as? Int ?? object["estimatedMinutes"] as? Int {
            estimatedMinutes = max(15, intMinutes)
        } else if let doubleMinutes = object["estimated_minutes"] as? Double ?? object["estimatedMinutes"] as? Double {
            estimatedMinutes = max(15, Int(doubleMinutes))
        } else {
            estimatedMinutes = 60
        }

        let safetyRaw = (object["safety_notes"] as? [Any] ?? object["safetyNotes"] as? [Any] ?? [])
        let safetyNotes = safetyRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let followUp = (object["follow_up_required"] as? Bool ?? object["followUpRequired"] as? Bool) ?? false

        return StructuredFieldReport(
            trade: trade,
            diagnosis: diagnosis,
            partsNeeded: parts,
            estimatedMinutes: estimatedMinutes,
            safetyNotes: safetyNotes,
            followUpRequired: followUp
        )
    }

    /// Parses a Gemini multimodal equipment photo diagnosis and quote JSON object.
    public static func parseVisionJSON(_ rawText: String) -> VisionAssessment? {
        guard let jsonString = extractJSONObject(from: rawText),
              let data = jsonString.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return nil
        }

        let equipment = (object["equipment"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let issue = (object["issue"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !equipment.isEmpty, !issue.isEmpty else {
            return nil
        }

        let uncertainty = (object["uncertainty"] as? String ?? "Verify model plate and electrical load on-site.")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let actionsRaw = (object["recommended_actions"] as? [Any] ?? object["recommendedActions"] as? [Any] ?? [])
        let actions = actionsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let partsRaw = (object["suggested_parts"] as? [Any] ?? object["suggestedParts"] as? [Any] ?? [])
        let suggestedParts = partsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let reviewRequired = (object["review_required"] as? Bool ?? object["reviewRequired"] as? Bool) ?? true
        let laborCents = max(0, intValue(object["estimated_labor_cents"] ?? object["estimatedLaborCents"]) ?? 18500)
        let goodCents = max(0, intValue(object["good_tier_cents"] ?? object["goodTierCents"]) ?? max(19900, laborCents + 6500))
        let betterCents = max(goodCents, intValue(object["better_tier_cents"] ?? object["betterTierCents"]) ?? (goodCents + 18500))
        let bestCents = max(betterCents, intValue(object["best_tier_cents"] ?? object["bestTierCents"]) ?? (betterCents + 32000))

        return VisionAssessment(
            equipment: equipment,
            issue: issue,
            uncertainty: uncertainty.isEmpty ? "Requires physical technician verification." : uncertainty,
            recommendedActions: actions.isEmpty ? ["Inspect unit safely on-site before repair."] : actions,
            reviewRequired: reviewRequired,
            suggestedParts: suggestedParts,
            estimatedLaborCents: laborCents,
            goodTierCents: goodCents,
            betterTierCents: betterCents,
            bestTierCents: bestCents
        )
    }

    /// Parses a service manual / technical spec sheet analysis JSON object.
    public static func parseDocumentAnalysisJSON(_ rawText: String) -> ParsedDocumentAnalysis? {
        guard let jsonString = extractJSONObject(from: rawText),
              let data = jsonString.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return nil
        }

        let summary = (object["summary"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !summary.isEmpty else {
            return nil
        }

        let specsRaw = (object["key_specs"] as? [Any] ?? object["keySpecs"] as? [Any] ?? [])
        let keySpecs = specsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let warningsRaw = (object["safety_warnings"] as? [Any] ?? object["safetyWarnings"] as? [Any] ?? [])
        let safetyWarnings = warningsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let stepsRaw = (object["recommended_procedure"] as? [Any]
            ?? object["recommendedProcedure"] as? [Any]
            ?? object["steps"] as? [Any]
            ?? [])
        let procedure = stepsRaw
            .compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        return ParsedDocumentAnalysis(
            summary: summary,
            keySpecs: keySpecs,
            safetyWarnings: safetyWarnings,
            recommendedProcedure: procedure
        )
    }

    private static func intValue(_ value: Any?) -> Int? {
        if let intVal = value as? Int {
            return intVal
        }
        if let doubleVal = value as? Double {
            return Int(doubleVal)
        }
        if let strVal = value as? String {
            return Int(strVal.trimmingCharacters(in: .whitespacesAndNewlines))
        }
        return nil
    }
}

/// Output of on-device PII scrubbing prior to optional cloud escalation.
public struct PrivacyScrubResult: Equatable, Sendable {
    public let scrubbedText: String
    public let redactionCount: Int
    public let redactedCategories: [String]

    public init(scrubbedText: String, redactionCount: Int, redactedCategories: [String]) {
        self.scrubbedText = scrubbedText
        self.redactionCount = redactionCount
        self.redactedCategories = redactedCategories
    }
}

/// On-device privacy scrubber that redacts gate codes, alarm PINs, Wi-Fi passwords, emails, and card numbers.
public enum PrivacyScrubber {
    private struct Rule: Sendable {
        let category: String
        let pattern: String
        let replacement: String
        let options: NSRegularExpression.Options
        let validateLuhn: Bool
    }

    private static let rules: [Rule] = [
        Rule(
            category: "gate_code",
            pattern: #"(?i)\b(?:gate|entry|access|door|lockbox|keypad)\s*(?:code|pin)?\s*(?:is|:|=)?\s*#?\d{3,8}#?"#,
            replacement: "[REDACTED_GATE_CODE]",
            options: [],
            validateLuhn: false
        ),
        Rule(
            category: "alarm_pin",
            pattern: #"(?i)\b(?:alarm|security|disarm|panel)\s*(?:code|pin)\s*(?:is|:|=)?\s*\d{3,8}"#,
            replacement: "[REDACTED_ALARM_PIN]",
            options: [],
            validateLuhn: false
        ),
        Rule(
            category: "wifi_password",
            pattern: #"(?i)\b(?:wi-?fi|wifi|network|ssid)\s*(?:password|passcode|passphrase|pass|key)\s*(?:is|:|=)?\s*["']?[^\s,;."']+["']?"#,
            replacement: "[REDACTED_WIFI_PASSWORD]",
            options: [],
            validateLuhn: false
        ),
        Rule(
            category: "email",
            pattern: #"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}"#,
            replacement: "[REDACTED_EMAIL]",
            options: [.caseInsensitive],
            validateLuhn: false
        ),
        Rule(
            category: "payment_card",
            pattern: #"\b(?:\d[ -]*?){13,19}\b"#,
            replacement: "[REDACTED_CARD]",
            options: [],
            validateLuhn: true
        ),
    ]

    public static func scrubSensitiveHomeInfo(_ text: String) -> PrivacyScrubResult {
        var current = text
        var totalCount = 0
        var categories: [String] = []

        for rule in rules {
            guard let regex = try? NSRegularExpression(pattern: rule.pattern, options: rule.options) else {
                continue
            }
            let nsString = current as NSString
            let matches = regex.matches(in: current, range: NSRange(location: 0, length: nsString.length))
            guard !matches.isEmpty else { continue }

            let mutable = NSMutableString(string: current)
            var matchedThisRule = 0

            for match in matches.reversed() {
                let matchedSubstring = nsString.substring(with: match.range)
                if rule.validateLuhn && !passesLuhnCheck(matchedSubstring) {
                    continue
                }
                mutable.replaceCharacters(in: match.range, with: rule.replacement)
                matchedThisRule += 1
            }

            if matchedThisRule > 0 {
                current = mutable as String
                totalCount += matchedThisRule
                if !categories.contains(rule.category) {
                    categories.append(rule.category)
                }
            }
        }

        return PrivacyScrubResult(
            scrubbedText: current,
            redactionCount: totalCount,
            redactedCategories: categories
        )
    }

    private static func passesLuhnCheck(_ raw: String) -> Bool {
        let digits = raw.compactMap { $0.wholeNumberValue }
        guard digits.count >= 13 && digits.count <= 19 else {
            return false
        }
        var sum = 0
        let reversed = digits.reversed()
        for (index, digit) in reversed.enumerated() {
            if index % 2 == 1 {
                let doubled = digit * 2
                sum += doubled > 9 ? doubled - 9 : doubled
            } else {
                sum += digit
            }
        }
        return sum % 10 == 0
    }
}

/// Deterministic routing output for hybrid Apple Intelligence + Gemini AI Logic execution.
public struct HybridRouteDecision: Equatable, Sendable {
    public let target: HybridInferenceSource?
    public let isAllowed: Bool
    public let reason: String
    public let requiresPrivacyScrub: Bool

    public init(
        target: HybridInferenceSource?,
        isAllowed: Bool,
        reason: String,
        requiresPrivacyScrub: Bool
    ) {
        self.target = target
        self.isAllowed = isAllowed
        self.reason = reason
        self.requiresPrivacyScrub = requiresPrivacyScrub
    }
}

/// Routing policy shared across iOS, iPadOS, and macOS clients.
public enum HybridRoutingPolicy {
    public static func selectRoute(
        mode: HybridInferenceMode,
        appleIntelligenceAvailable: Bool,
        isOnline: Bool,
        promptLength: Int,
        threshold: Int = 1200
    ) -> HybridRouteDecision {
        switch mode {
        case .onlyOnDevice:
            if appleIntelligenceAvailable {
                return HybridRouteDecision(
                    target: .onDevice,
                    isAllowed: true,
                    reason: "Strict on-device policy using Apple FoundationModels.",
                    requiresPrivacyScrub: false
                )
            }
            return HybridRouteDecision(
                target: nil,
                isAllowed: false,
                reason: "Only On-Device mode requested, but Apple Intelligence is unavailable on this device.",
                requiresPrivacyScrub: false
            )

        case .onlyInCloud:
            if isOnline {
                return HybridRouteDecision(
                    target: .inCloud,
                    isAllowed: true,
                    reason: "Strict in-cloud policy using Firebase AI Logic Gemini.",
                    requiresPrivacyScrub: true
                )
            }
            return HybridRouteDecision(
                target: nil,
                isAllowed: false,
                reason: "Only In-Cloud mode requested, but the device is offline.",
                requiresPrivacyScrub: false
            )

        case .preferOnDevice:
            if appleIntelligenceAvailable && promptLength <= threshold {
                return HybridRouteDecision(
                    target: .onDevice,
                    isAllowed: true,
                    reason: "Apple Intelligence available and prompt within threshold (\(promptLength)/\(threshold) chars).",
                    requiresPrivacyScrub: false
                )
            }
            if isOnline {
                let reason = appleIntelligenceAvailable
                    ? "Prompt length (\(promptLength) chars) exceeds threshold (\(threshold)); escalating to cloud Gemini."
                    : "Apple Intelligence unavailable; falling back to cloud Gemini."
                return HybridRouteDecision(
                    target: .inCloud,
                    isAllowed: true,
                    reason: reason,
                    requiresPrivacyScrub: true
                )
            }
            if appleIntelligenceAvailable {
                return HybridRouteDecision(
                    target: .onDevice,
                    isAllowed: true,
                    reason: "Offline dead-zone fallback to on-device Apple Intelligence.",
                    requiresPrivacyScrub: false
                )
            }
            return HybridRouteDecision(
                target: nil,
                isAllowed: false,
                reason: "Offline and Apple Intelligence is unavailable.",
                requiresPrivacyScrub: false
            )

        case .preferInCloud:
            if isOnline {
                return HybridRouteDecision(
                    target: .inCloud,
                    isAllowed: true,
                    reason: "Prefer In-Cloud policy routing to Firebase AI Logic Gemini.",
                    requiresPrivacyScrub: true
                )
            }
            if appleIntelligenceAvailable {
                return HybridRouteDecision(
                    target: .onDevice,
                    isAllowed: true,
                    reason: "Offline fallback from cloud preference to on-device Apple Intelligence.",
                    requiresPrivacyScrub: false
                )
            }
            return HybridRouteDecision(
                target: nil,
                isAllowed: false,
                reason: "Offline and Apple Intelligence is unavailable.",
                requiresPrivacyScrub: false
            )
        }
    }

    /// Computes a bounded on-device chunk character limit strictly below `threshold`.
    public static func recommendedChunkSize(forThreshold threshold: Int) -> Int {
        max(80, min(1000, (max(100, threshold) * 4) / 5))
    }

    /// Splits a long service manual or equipment spec document into bounded chunks along natural paragraph/line/word boundaries.
    public static func chunkServiceDocument(_ text: String, maxChunkChars: Int = 960) -> [String] {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        let limit = max(64, maxChunkChars)
        if trimmed.count <= limit {
            return [trimmed]
        }

        var chunks: [String] = []
        var remaining = Substring(trimmed)
        let minCutOffset = max(1, limit / 2)

        while !remaining.isEmpty {
            if remaining.count <= limit {
                let tail = remaining.trimmingCharacters(in: .whitespacesAndNewlines)
                if !tail.isEmpty {
                    chunks.append(tail)
                }
                break
            }

            let windowEnd = remaining.index(remaining.startIndex, offsetBy: limit)
            let window = remaining[..<windowEnd]
            let searchStart = remaining.index(remaining.startIndex, offsetBy: minCutOffset)
            let searchSlice = window[searchStart..<windowEnd]

            let splitIndex: String.Index
            if let paraRange = searchSlice.range(of: "\n\n", options: .backwards) {
                splitIndex = paraRange.lowerBound
            } else if let lineRange = searchSlice.range(of: "\n", options: .backwards) {
                splitIndex = lineRange.lowerBound
            } else if let sentenceRange = searchSlice.range(of: ". ", options: .backwards) {
                splitIndex = sentenceRange.upperBound
            } else if let spaceRange = searchSlice.range(of: " ", options: .backwards) {
                splitIndex = spaceRange.lowerBound
            } else {
                splitIndex = windowEnd
            }

            let piece = remaining[..<splitIndex].trimmingCharacters(in: .whitespacesAndNewlines)
            if !piece.isEmpty {
                chunks.append(piece)
            }
            let tail = remaining[splitIndex...].drop(while: { $0.isWhitespace || $0.isNewline })
            remaining = tail
        }

        return chunks
    }

    /// Selects the execution strategy for `analyzeServiceDocument` (single-pass local, cloud escalation, or offline local chunking).
    public static func selectDocumentEscalation(
        mode: HybridInferenceMode,
        appleIntelligenceAvailable: Bool,
        isOnline: Bool,
        documentText: String,
        threshold: Int = 1200
    ) -> DocumentEscalationPlan {
        let trimmed = documentText.trimmingCharacters(in: .whitespacesAndNewlines)
        let charCount = trimmed.count
        let chunkLimit = recommendedChunkSize(forThreshold: threshold)
        let localChunkCount = max(1, chunkServiceDocument(trimmed, maxChunkChars: chunkLimit).count)

        switch mode {
        case .onlyOnDevice:
            guard appleIntelligenceAvailable else {
                return DocumentEscalationPlan(
                    strategy: .blocked,
                    target: nil,
                    isAllowed: false,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 0,
                    requiresPrivacyScrub: false,
                    reason: "Only On-Device mode requested, but Apple Intelligence is unavailable."
                )
            }
            if charCount <= threshold {
                return DocumentEscalationPlan(
                    strategy: .singlePassOnDevice,
                    target: .onDevice,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: false,
                    reason: "Strict On-Device single pass (\(charCount)/\(threshold) chars)."
                )
            }
            return DocumentEscalationPlan(
                strategy: .chunkedOnDeviceOffline,
                target: .onDevice,
                isAllowed: true,
                characterCount: charCount,
                threshold: threshold,
                estimatedChunkCount: localChunkCount,
                requiresPrivacyScrub: false,
                reason: "Strict On-Device mode: chunking \(charCount)-char manual into \(localChunkCount) local passes."
            )

        case .onlyInCloud:
            guard isOnline else {
                return DocumentEscalationPlan(
                    strategy: .blocked,
                    target: nil,
                    isAllowed: false,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 0,
                    requiresPrivacyScrub: false,
                    reason: "Only In-Cloud mode requested, but the device is offline."
                )
            }
            return DocumentEscalationPlan(
                strategy: .escalatedToCloud,
                target: .inCloud,
                isAllowed: true,
                characterCount: charCount,
                threshold: threshold,
                estimatedChunkCount: 1,
                requiresPrivacyScrub: true,
                reason: "Strict In-Cloud mode routing \(charCount)-char manual to Cloud Gemini."
            )

        case .preferOnDevice:
            if appleIntelligenceAvailable && charCount <= threshold {
                return DocumentEscalationPlan(
                    strategy: .singlePassOnDevice,
                    target: .onDevice,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: false,
                    reason: "Manual within threshold (\(charCount)/\(threshold) chars); running single-pass on-device."
                )
            }
            if isOnline {
                let reason = appleIntelligenceAvailable
                    ? "Manual length (\(charCount) chars) exceeds \(threshold)-char threshold; escalating to Cloud Gemini."
                    : "Apple Intelligence unavailable; escalating manual to Cloud Gemini."
                return DocumentEscalationPlan(
                    strategy: .escalatedToCloud,
                    target: .inCloud,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: true,
                    reason: reason
                )
            }
            if appleIntelligenceAvailable {
                if charCount > threshold {
                    return DocumentEscalationPlan(
                        strategy: .chunkedOnDeviceOffline,
                        target: .onDevice,
                        isAllowed: true,
                        characterCount: charCount,
                        threshold: threshold,
                        estimatedChunkCount: localChunkCount,
                        requiresPrivacyScrub: false,
                        reason: "Offline dead-zone with \(charCount)-char manual (> \(threshold)); chunking into \(localChunkCount) on-device passes."
                    )
                }
                return DocumentEscalationPlan(
                    strategy: .singlePassOnDevice,
                    target: .onDevice,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: false,
                    reason: "Offline dead-zone single-pass on-device (\(charCount)/\(threshold) chars)."
                )
            }
            return DocumentEscalationPlan(
                strategy: .blocked,
                target: nil,
                isAllowed: false,
                characterCount: charCount,
                threshold: threshold,
                estimatedChunkCount: 0,
                requiresPrivacyScrub: false,
                reason: "Offline and Apple Intelligence is unavailable."
            )

        case .preferInCloud:
            if isOnline {
                return DocumentEscalationPlan(
                    strategy: .escalatedToCloud,
                    target: .inCloud,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: true,
                    reason: "Prefer In-Cloud routing \(charCount)-char manual to Cloud Gemini."
                )
            }
            if appleIntelligenceAvailable {
                if charCount > threshold {
                    return DocumentEscalationPlan(
                        strategy: .chunkedOnDeviceOffline,
                        target: .onDevice,
                        isAllowed: true,
                        characterCount: charCount,
                        threshold: threshold,
                        estimatedChunkCount: localChunkCount,
                        requiresPrivacyScrub: false,
                        reason: "Offline fallback from cloud preference: chunking \(charCount)-char manual into \(localChunkCount) on-device passes."
                    )
                }
                return DocumentEscalationPlan(
                    strategy: .singlePassOnDevice,
                    target: .onDevice,
                    isAllowed: true,
                    characterCount: charCount,
                    threshold: threshold,
                    estimatedChunkCount: 1,
                    requiresPrivacyScrub: false,
                    reason: "Offline fallback from cloud preference to single-pass on-device."
                )
            }
            return DocumentEscalationPlan(
                strategy: .blocked,
                target: nil,
                isAllowed: false,
                characterCount: charCount,
                threshold: threshold,
                estimatedChunkCount: 0,
                requiresPrivacyScrub: false,
                reason: "Offline and Apple Intelligence is unavailable."
            )
        }
    }
}

/// Deterministic plan emitted by `HybridRoutingPolicy.selectDocumentEscalation`.
public struct DocumentEscalationPlan: Equatable, Sendable {
    public let strategy: DocumentEscalationStrategy
    public let target: HybridInferenceSource?
    public let isAllowed: Bool
    public let characterCount: Int
    public let threshold: Int
    public let estimatedChunkCount: Int
    public let requiresPrivacyScrub: Bool
    public let reason: String

    public init(
        strategy: DocumentEscalationStrategy,
        target: HybridInferenceSource?,
        isAllowed: Bool,
        characterCount: Int,
        threshold: Int,
        estimatedChunkCount: Int,
        requiresPrivacyScrub: Bool,
        reason: String
    ) {
        self.strategy = strategy
        self.target = target
        self.isAllowed = isAllowed
        self.characterCount = characterCount
        self.threshold = threshold
        self.estimatedChunkCount = estimatedChunkCount
        self.requiresPrivacyScrub = requiresPrivacyScrub
        self.reason = reason
    }
}

/// Evaluates side-by-side latency, network payload, and $0 local execution results for `HybridRaceBenchmarkResult`.
public enum HybridRaceEvaluator {
    public static func summarize(
        prompt: String,
        onDeviceLane: HybridRaceLaneResult,
        cloudLane: HybridRaceLaneResult,
        completedAt: Date = Date()
    ) -> HybridRaceBenchmarkResult {
        let winnerSource: HybridInferenceSource?
        let summary: String

        if onDeviceLane.isSuccess && cloudLane.isSuccess {
            let localMs = max(1, onDeviceLane.latencyMs ?? 1)
            let cloudMs = max(1, cloudLane.latencyMs ?? 1)
            if localMs <= cloudMs {
                winnerSource = .onDevice
                let savedMs = cloudMs - localMs
                let speedup = Double(cloudMs) / Double(localMs)
                summary = String(
                    format: "On-Device won by %dms (%.1fx faster) with $0.00 cost and 0 B network payload.",
                    savedMs,
                    speedup
                )
            } else {
                winnerSource = .inCloud
                let fasterMs = localMs - cloudMs
                let speedup = Double(localMs) / Double(cloudMs)
                summary = String(
                    format: "Cloud Gemini won latency by %dms (%.1fx faster); On-Device used $0.00 cost and 0 B network.",
                    fasterMs,
                    speedup
                )
            }
        } else if onDeviceLane.isSuccess {
            winnerSource = .onDevice
            summary = "On-Device completed in \(onDeviceLane.latencyMs ?? 0)ms ($0.00 cost, 0 B network); Cloud lane unavailable."
        } else if cloudLane.isSuccess {
            winnerSource = .inCloud
            summary = "Cloud Gemini (\(cloudLane.modelName)) completed in \(cloudLane.latencyMs ?? 0)ms; On-Device lane unavailable."
        } else {
            winnerSource = nil
            summary = "Neither lane completed — verify Apple Intelligence availability or Firebase configuration."
        }

        return HybridRaceBenchmarkResult(
            prompt: prompt,
            onDeviceLane: onDeviceLane,
            cloudLane: cloudLane,
            winnerSource: winnerSource,
            speedupSummary: summary,
            completedAt: completedAt
        )
    }
}

/// Aggregated hybrid telemetry efficiency summary calculating on-device ratio, average latencies, and $0 local runs.
public struct TelemetrySavingsSummary: Codable, Equatable, Sendable {
    public let totalRuns: Int
    public let zeroDollarLocalRuns: Int
    public let cloudRuns: Int
    public let onDeviceRatio: Double
    public let onDevicePercentage: Int
    public let averageOnDeviceLatencyMs: Int
    public let averageCloudLatencyMs: Int
    public let latencySavedPerLocalRunMs: Int
    public let totalScrubbedRedactions: Int
    public let estimatedCloudSavingsUSD: Double

    public var onDeviceRuns: Int {
        zeroDollarLocalRuns
    }

    public init(
        totalRuns: Int,
        zeroDollarLocalRuns: Int,
        cloudRuns: Int,
        onDeviceRatio: Double,
        onDevicePercentage: Int,
        averageOnDeviceLatencyMs: Int,
        averageCloudLatencyMs: Int,
        latencySavedPerLocalRunMs: Int,
        totalScrubbedRedactions: Int,
        estimatedCloudSavingsUSD: Double
    ) {
        self.totalRuns = totalRuns
        self.zeroDollarLocalRuns = zeroDollarLocalRuns
        self.cloudRuns = cloudRuns
        self.onDeviceRatio = onDeviceRatio
        self.onDevicePercentage = onDevicePercentage
        self.averageOnDeviceLatencyMs = averageOnDeviceLatencyMs
        self.averageCloudLatencyMs = averageCloudLatencyMs
        self.latencySavedPerLocalRunMs = latencySavedPerLocalRunMs
        self.totalScrubbedRedactions = totalScrubbedRedactions
        self.estimatedCloudSavingsUSD = estimatedCloudSavingsUSD
    }

    /// Computes on-device ratio, average on-device latency vs cloud latency, and $0 local runs from `[TelemetryRecord]`.
    public static func compute(from records: [TelemetryRecord]) -> TelemetrySavingsSummary {
        guard !records.isEmpty else {
            return TelemetrySavingsSummary(
                totalRuns: 0,
                zeroDollarLocalRuns: 0,
                cloudRuns: 0,
                onDeviceRatio: 0.0,
                onDevicePercentage: 0,
                averageOnDeviceLatencyMs: 0,
                averageCloudLatencyMs: 0,
                latencySavedPerLocalRunMs: 0,
                totalScrubbedRedactions: 0,
                estimatedCloudSavingsUSD: 0.0
            )
        }

        let localRecords = records.filter { $0.source == .onDevice }
        let cloudRecords = records.filter { $0.source == .inCloud }

        let totalRuns = records.count
        let localCount = localRecords.count
        let cloudCount = cloudRecords.count
        let ratio = Double(localCount) / Double(totalRuns)
        let percentage = Int((ratio * 100.0).rounded())

        let avgOnDeviceMs: Int
        if localRecords.isEmpty {
            avgOnDeviceMs = 0
        } else {
            let sum = localRecords.reduce(0) { $0 + max(0, $1.latencyMs) }
            avgOnDeviceMs = Int((Double(sum) / Double(localRecords.count)).rounded())
        }

        let avgCloudMs: Int
        if cloudRecords.isEmpty {
            avgCloudMs = 0
        } else {
            let sum = cloudRecords.reduce(0) { $0 + max(0, $1.latencyMs) }
            avgCloudMs = Int((Double(sum) / Double(cloudRecords.count)).rounded())
        }

        let savedPerLocalRunMs: Int
        if !localRecords.isEmpty && !cloudRecords.isEmpty && avgCloudMs > avgOnDeviceMs {
            savedPerLocalRunMs = avgCloudMs - avgOnDeviceMs
        } else {
            savedPerLocalRunMs = 0
        }

        let totalRedactions = records.reduce(0) { $0 + max(0, $1.redactionCount) }
        let estimatedSavings = (Double(localCount) * 0.0015 * 10_000.0).rounded() / 10_000.0

        return TelemetrySavingsSummary(
            totalRuns: totalRuns,
            zeroDollarLocalRuns: localCount,
            cloudRuns: cloudCount,
            onDeviceRatio: ratio,
            onDevicePercentage: percentage,
            averageOnDeviceLatencyMs: avgOnDeviceMs,
            averageCloudLatencyMs: avgCloudMs,
            latencySavedPerLocalRunMs: savedPerLocalRunMs,
            totalScrubbedRedactions: totalRedactions,
            estimatedCloudSavingsUSD: estimatedSavings
        )
    }
}

/// Formats integer cents as a USD currency string without floating-point arithmetic.
public func formatCentsUSD(_ cents: Int) -> String {
    let clamped = max(0, cents)
    let dollars = clamped / 100
    let remainder = clamped % 100
    let centsPart = remainder < 10 ? "0\(remainder)" : "\(remainder)"
    return "$\(dollars).\(centsPart)"
}

private struct TradeTierCopy: Sendable {
    let goodSummary: String
    let betterSummary: String
    let bestSummary: String
    let betterAddons: [String]
    let bestAddons: [String]
}

private func tierCopy(for trade: ServiceTrade) -> TradeTierCopy {
    switch trade {
    case .hvac:
        return TradeTierCopy(
            goodSummary: "Essential code-compliant HVAC fault repair and amp-draw verification.",
            betterSummary: "Targeted repair plus contactor wear kit, coil rinse, and subcooling calibration.",
            bestSummary: "Full electrical and refrigerant reliability overhaul with surge guard.",
            betterAddons: [
                "Preventive contactor/relay wear kit & hard-start protection",
                "Condenser coil rinse & subcooling/superheat check",
            ],
            bestAddons: [
                "ICM voltage/surge monitor & full reliability overhaul",
                "Static pressure balancing & 2-visit seasonal tune-up",
            ]
        )
    case .plumbing:
        return TradeTierCopy(
            goodSummary: "Targeted plumbing leak or valve repair with static pressure test.",
            betterSummary: "Repair plus quarter-turn ball shutoffs, relief valve check, and flush.",
            bestSummary: "Commercial-grade valve and fixture renewal with smart leak shutoff protection.",
            betterAddons: [
                "3/4-inch brass relief/shutoff hardware & dielectric unions",
                "Expansion tank pressure check & flow calibration",
            ],
            bestAddons: [
                "Automatic pan leak shutoff sensor & anode renewal",
                "Whole-home water pressure regulator audit",
            ]
        )
    case .electrical:
        return TradeTierCopy(
            goodSummary: "Essential circuit/breaker repair with calibrated load and polarity test.",
            betterSummary: "Repair plus commercial self-test AFCI/GFCI protection and thermal scan.",
            bestSummary: "Dedicated Type 2 surge protection and full 200A busbar torque service.",
            betterAddons: [
                "Self-test AFCI/GFCI breaker upgrade & torque-calibrated lugs",
                "Thermal infrared scan across adjacent branch circuits",
            ],
            bestAddons: [
                "Whole-panel Type 2 SPD surge arrestor installation",
                "Panel load balancing & safety grounding certification",
            ]
        )
    }
}

private func assembleQuoteTierOptions(
    trade: ServiceTrade,
    partLabels: [String],
    goodLabor: Int,
    goodParts: Int,
    goodTotal: Int,
    betterLabor: Int,
    betterParts: Int,
    betterTotal: Int,
    bestLabor: Int,
    bestParts: Int,
    bestTotal: Int
) -> [QuoteTierOption] {
    let copy = tierCopy(for: trade)
    let baseItems = partLabels.isEmpty
        ? ["OEM \(trade.displayName) replacement hardware & truck consumables"]
        : partLabels

    return [
        QuoteTierOption(
            tier: .good,
            title: "Good • Essential Repair",
            badge: "ESSENTIAL FIX",
            totalCents: goodTotal,
            laborCents: goodLabor,
            partsCents: goodParts,
            deltaFromGoodCents: 0,
            warranty: "90-Day Parts & Labor Warranty",
            isRecommended: false,
            summary: copy.goodSummary,
            inclusions: baseItems + ["Lockout/Tagout safety isolation & operational verification"]
        ),
        QuoteTierOption(
            tier: .better,
            title: "Better • Preventive Bundle",
            badge: "RECOMMENDED",
            totalCents: betterTotal,
            laborCents: betterLabor,
            partsCents: betterParts,
            deltaFromGoodCents: betterTotal - goodTotal,
            warranty: "1-Year Parts & Labor + Priority Dispatch",
            isRecommended: true,
            summary: copy.betterSummary,
            inclusions: baseItems + copy.betterAddons
        ),
        QuoteTierOption(
            tier: .best,
            title: "Best • Full System Protection",
            badge: "MAX PROTECTION",
            totalCents: bestTotal,
            laborCents: bestLabor,
            partsCents: bestParts,
            deltaFromGoodCents: bestTotal - goodTotal,
            warranty: "3-Year Comprehensive Coverage & Annual Tune-Up",
            isRecommended: false,
            summary: copy.bestSummary,
            inclusions: baseItems + copy.betterAddons + copy.bestAddons
        ),
    ]
}

/// Computes monotonic Good / Better / Best quote options strictly in integer cents.
public func buildQuoteTiers(
    laborCents: Int,
    partsCents: Int,
    serviceType: ServiceTrade = .hvac,
    partLabels: [String] = []
) -> [QuoteTierOption] {
    let cleanLabor = max(0, laborCents)
    let cleanParts = max(0, partsCents)
    let goodLabor = (cleanLabor == 0 && cleanParts == 0) ? 9500 : cleanLabor
    let goodParts = cleanParts
    let goodTotal = goodLabor + goodParts

    let betterLabor = goodLabor + (goodLabor * 20) / 100 + 3000
    let betterParts = goodParts + (goodParts * 15) / 100 + 6500
    let betterTotal = betterLabor + betterParts

    let bestLabor = betterLabor + (goodLabor * 25) / 100 + 5000
    let bestParts = betterParts + (goodParts * 30) / 100 + 17000
    let bestTotal = bestLabor + bestParts

    return assembleQuoteTierOptions(
        trade: serviceType,
        partLabels: partLabels,
        goodLabor: goodLabor,
        goodParts: goodParts,
        goodTotal: goodTotal,
        betterLabor: betterLabor,
        betterParts: betterParts,
        betterTotal: betterTotal,
        bestLabor: bestLabor,
        bestParts: bestParts,
        bestTotal: bestTotal
    )
}

/// Computes monotonic Good / Better / Best integer-cent quote options for a `QuoteRecord`.
public func buildQuoteTiers(for quote: QuoteRecord) -> [QuoteTierOption] {
    let partsFromLines = quote.parts.reduce(0) { sum, part in
        sum + max(0, part.quantity) * max(0, part.unitPriceCents)
    }
    let partLabels: [String] = quote.parts
        .filter { !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        .map { part in
            let qty = max(1, part.quantity)
            let trimmedSku = part.sku.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmedSku.isEmpty ? "\(qty)x \(part.name)" : "\(qty)x \(part.name) (\(trimmedSku))"
        }

    if quote.goodCents > 0 {
        let goodTotal = max(9500, quote.goodCents)
        let betterTotal = max(goodTotal + 9500, quote.betterCents)
        let bestTotal = max(betterTotal + 14000, quote.bestCents)

        let goodParts = (partsFromLines >= 1 && partsFromLines <= goodTotal)
            ? partsFromLines
            : (goodTotal * 30) / 100
        let goodLabor = goodTotal - goodParts

        let betterDelta = betterTotal - goodTotal
        let betterLabor = goodLabor + (betterDelta * 45) / 100
        let betterParts = betterTotal - betterLabor

        let bestDelta = bestTotal - betterTotal
        let bestLabor = betterLabor + (bestDelta * 40) / 100
        let bestParts = bestTotal - bestLabor

        return assembleQuoteTierOptions(
            trade: quote.serviceType,
            partLabels: partLabels,
            goodLabor: goodLabor,
            goodParts: goodParts,
            goodTotal: goodTotal,
            betterLabor: betterLabor,
            betterParts: betterParts,
            betterTotal: betterTotal,
            bestLabor: bestLabor,
            bestParts: bestParts,
            bestTotal: bestTotal
        )
    }

    let baseParts = partsFromLines > 0 ? partsFromLines : max(0, quote.totalCents - quote.laborCents)
    let baseLabor: Int
    if quote.laborCents > 0 {
        baseLabor = quote.laborCents
    } else if quote.totalCents > baseParts {
        baseLabor = quote.totalCents - baseParts
    } else {
        baseLabor = 9500
    }

    return buildQuoteTiers(
        laborCents: baseLabor,
        partsCents: baseParts,
        serviceType: quote.serviceType,
        partLabels: partLabels
    )
}

public func buildQuoteTiers(_ quote: QuoteRecord) -> [QuoteTierOption] {
    buildQuoteTiers(for: quote)
}

/// Deterministically scores and ranks crew members by trade match, availability, ETA, urgency, truck stock, and workload.
public func rankCrewMembers(
    _ crew: [CrewMemberRecord],
    requiredTrade: ServiceTrade,
    urgency: UrgencyLevel = .routine,
    requiredSkus: [String] = []
) -> [RankedCrewCandidate] {
    guard !crew.isEmpty else { return [] }

    var seenSkus = Set<String>()
    var normalizedSkus: [String] = []
    for rawSku in requiredSkus {
        let cleaned = rawSku.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if !cleaned.isEmpty && !seenSkus.contains(cleaned) {
            seenSkus.insert(cleaned)
            normalizedSkus.append(cleaned)
        }
    }

    struct ScoredCandidate {
        let member: CrewMemberRecord
        let score: Int
        let isPrimaryMatch: Bool
        let isSecondaryMatch: Bool
        let matchedSkuCount: Int
    }

    let scored: [ScoredCandidate] = crew.map { member in
        let isPrimary = member.primaryTrade == requiredTrade
        let isSecondary = !isPrimary && member.secondaryTrades.contains(requiredTrade)
        let tradeScore: Int
        if isPrimary {
            tradeScore = 45
        } else if isSecondary {
            tradeScore = 22
        } else {
            tradeScore = 0
        }

        let availabilityScore = member.status.availabilityPoints
        let safeEta = max(0, member.etaMinutes)
        let etaScore = max(0, 30 - (safeEta / 2))

        let urgencyBonus: Int
        switch urgency {
        case .emergency:
            if member.status == .available && safeEta <= 20 {
                urgencyBonus = 15
            } else if member.status != .offDuty && safeEta <= 30 {
                urgencyBonus = 8
            } else {
                urgencyBonus = 0
            }
        case .urgent:
            urgencyBonus = (member.status == .available && safeEta <= 25) ? 8 : 0
        case .routine:
            urgencyBonus = 0
        }

        let memberSkuSet = Set(
            member.stockedSkus.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() }
        )
        let matchedSkus = normalizedSkus.filter { memberSkuSet.contains($0) }.count
        let stockBonus: Int
        if normalizedSkus.isEmpty {
            stockBonus = 0
        } else if matchedSkus == normalizedSkus.count {
            stockBonus = 15
        } else if matchedSkus > 0 {
            stockBonus = 8
        } else {
            stockBonus = 0
        }

        let clampedFixPct = min(100, max(0, member.firstTimeFixPct))
        let qualityBonus = max(0, clampedFixPct - 80) / 2
        let workloadPenalty = min(24, max(0, member.activeJobs) * 8)
        let totalScore = max(
            0,
            tradeScore + availabilityScore + etaScore + urgencyBonus + stockBonus + qualityBonus - workloadPenalty
        )

        return ScoredCandidate(
            member: member,
            score: totalScore,
            isPrimaryMatch: isPrimary,
            isSecondaryMatch: isSecondary,
            matchedSkuCount: matchedSkus
        )
    }.sorted { lhs, rhs in
        if lhs.score != rhs.score {
            return lhs.score > rhs.score
        }
        if lhs.member.status.availabilityPoints != rhs.member.status.availabilityPoints {
            return lhs.member.status.availabilityPoints > rhs.member.status.availabilityPoints
        }
        let lhsEta = max(0, lhs.member.etaMinutes)
        let rhsEta = max(0, rhs.member.etaMinutes)
        if lhsEta != rhsEta {
            return lhsEta < rhsEta
        }
        let lhsJobs = max(0, lhs.member.activeJobs)
        let rhsJobs = max(0, rhs.member.activeJobs)
        if lhsJobs != rhsJobs {
            return lhsJobs < rhsJobs
        }
        let lhsRate = max(0, lhs.member.hourlyCents)
        let rhsRate = max(0, rhs.member.hourlyCents)
        if lhsRate != rhsRate {
            return lhsRate < rhsRate
        }
        return lhs.member.id < rhs.member.id
    }

    return scored.enumerated().map { index, entry in
        let rank = index + 1
        let safeEta = max(0, entry.member.etaMinutes)
        let tradeNote: String
        if entry.isPrimaryMatch {
            tradeNote = "Primary \(requiredTrade.displayName)"
        } else if entry.isSecondaryMatch {
            tradeNote = "Cross-trained \(requiredTrade.displayName)"
        } else {
            tradeNote = "\(entry.member.primaryTrade.displayName) backup"
        }

        let stockNote = normalizedSkus.isEmpty
            ? ""
            : " • \(entry.matchedSkuCount)/\(normalizedSkus.count) SKU stocked"
        let badge = rank == 1
            ? "Recommended • \(entry.member.name) (\(safeEta)m ETA)"
            : "#\(rank) • \(entry.member.name) (\(safeEta)m ETA)"
        let rationale = "\(tradeNote) • \(entry.member.status.displayName) • \(safeEta)m ETA\(stockNote)"

        return RankedCrewCandidate(
            member: entry.member,
            rank: rank,
            score: entry.score,
            tradeMatched: entry.isPrimaryMatch || entry.isSecondaryMatch,
            matchedSkuCount: entry.matchedSkuCount,
            badgeLabel: badge,
            rationale: rationale
        )
    }
}
