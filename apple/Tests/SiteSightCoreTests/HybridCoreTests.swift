import XCTest
@testable import SiteSightCore

final class HybridCoreTests: XCTestCase {
    func testParseTriageJSONWithMarkdownFences() {
        let raw = """
        Here is your triage result:
        ```json
        {"service":"electrical","urgency":"emergency","summary":"Sparking 200A subpanel breaker.","recommended_next_step":"Shut off main disconnect immediately.","safety_warning":"Do not touch wet panel cover."}
        ```
        """
        let parsed = HybridParsers.parseTriageJSON(raw)
        XCTAssertNotNil(parsed)
        XCTAssertEqual(parsed?.service, .electrical)
        XCTAssertEqual(parsed?.urgency, .emergency)
        XCTAssertEqual(parsed?.summary, "Sparking 200A subpanel breaker.")
        XCTAssertEqual(parsed?.safetyWarning, "Do not touch wet panel cover.")
    }

    func testParseTriageJSONRejectsInvalidTrade() {
        let raw = #"{"service":"roofing","urgency":"routine","summary":"Shingle leak"}"#
        XCTAssertNil(HybridParsers.parseTriageJSON(raw))
    }

    func testParseFieldReportJSON() {
        let raw = """
        {
          "trade": "hvac",
          "diagnosis": "Failed 45/5uF dual run capacitor on condenser.",
          "parts_needed": ["45/5uF 440V Capacitor", "Contactor"],
          "estimated_minutes": 45,
          "safety_notes": ["Lockout 240V disconnect", "Discharge capacitor"],
          "follow_up_required": false
        }
        """
        let report = HybridParsers.parseFieldReportJSON(raw)
        XCTAssertNotNil(report)
        XCTAssertEqual(report?.trade, .hvac)
        XCTAssertEqual(report?.partsNeeded.count, 2)
        XCTAssertEqual(report?.estimatedMinutes, 45)
        XCTAssertEqual(report?.followUpRequired, false)
    }

    func testParseVisionJSON() {
        let raw = """
        {
          "equipment": "Carrier 24ACC636 Condenser",
          "issue": "Swollen top on dual run capacitor",
          "uncertainty": "Verify compressor winding resistance on-site",
          "recommended_actions": ["Test capacitance under lockout", "Replace capacitor"],
          "review_required": true,
          "suggested_parts": ["45/5uF 440V Dual Capacitor"],
          "estimated_labor_cents": 16500,
          "good_tier_cents": 24900,
          "better_tier_cents": 42900,
          "best_tier_cents": 74900
        }
        """
        let vision = HybridParsers.parseVisionJSON(raw)
        XCTAssertNotNil(vision)
        XCTAssertEqual(vision?.equipment, "Carrier 24ACC636 Condenser")
        XCTAssertEqual(vision?.goodTierCents, 24900)
        XCTAssertEqual(vision?.betterTierCents, 42900)
        XCTAssertEqual(vision?.bestTierCents, 74900)
        XCTAssertEqual(vision?.reviewRequired, true)
    }

    func testPrivacyScrubberRedactsSensitiveHomeInfo() {
        let dirty = "Customer phone 555-0148. Gate code is #4821, alarm pin 7734, wifi password: ColdAir2026, email alex.mercer@example.com, card 4111 1111 1111 1111."
        let result = PrivacyScrubber.scrubSensitiveHomeInfo(dirty)

        XCTAssertEqual(result.redactionCount, 5)
        XCTAssertFalse(result.scrubbedText.contains("4821"))
        XCTAssertFalse(result.scrubbedText.contains("7734"))
        XCTAssertFalse(result.scrubbedText.contains("ColdAir2026"))
        XCTAssertFalse(result.scrubbedText.contains("alex.mercer@example.com"))
        XCTAssertFalse(result.scrubbedText.contains("4111 1111 1111 1111"))
        XCTAssertTrue(result.scrubbedText.contains("555-0148"))
        XCTAssertTrue(result.scrubbedText.contains("[REDACTED_GATE_CODE]"))
        XCTAssertTrue(result.scrubbedText.contains("[REDACTED_ALARM_PIN]"))
        XCTAssertTrue(result.scrubbedText.contains("[REDACTED_WIFI_PASSWORD]"))
        XCTAssertTrue(result.scrubbedText.contains("[REDACTED_EMAIL]"))
        XCTAssertTrue(result.scrubbedText.contains("[REDACTED_CARD]"))
    }

    func testHybridRoutingPolicyAllModes() {
        // preferOnDevice short prompt with Apple Intelligence -> onDevice
        let d1 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: true, promptLength: 200, threshold: 1200)
        XCTAssertTrue(d1.isAllowed)
        XCTAssertEqual(d1.target, .onDevice)
        XCTAssertFalse(d1.requiresPrivacyScrub)

        // preferOnDevice long prompt online -> inCloud with privacy scrub
        let d2 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: true, promptLength: 1500, threshold: 1200)
        XCTAssertTrue(d2.isAllowed)
        XCTAssertEqual(d2.target, .inCloud)
        XCTAssertTrue(d2.requiresPrivacyScrub)

        // preferOnDevice offline dead-zone even if long prompt -> onDevice fallback
        let d3 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: false, promptLength: 1500, threshold: 1200)
        XCTAssertTrue(d3.isAllowed)
        XCTAssertEqual(d3.target, .onDevice)

        // onlyOnDevice without Apple Intelligence -> blocked
        let d4 = HybridRoutingPolicy.selectRoute(mode: .onlyOnDevice, appleIntelligenceAvailable: false, isOnline: true, promptLength: 100, threshold: 1200)
        XCTAssertFalse(d4.isAllowed)
        XCTAssertNil(d4.target)

        // onlyInCloud offline -> blocked
        let d5 = HybridRoutingPolicy.selectRoute(mode: .onlyInCloud, appleIntelligenceAvailable: true, isOnline: false, promptLength: 100, threshold: 1200)
        XCTAssertFalse(d5.isAllowed)
        XCTAssertNil(d5.target)

        // preferInCloud offline with Apple Intelligence -> onDevice fallback
        let d6 = HybridRoutingPolicy.selectRoute(mode: .preferInCloud, appleIntelligenceAvailable: true, isOnline: false, promptLength: 100, threshold: 1200)
        XCTAssertTrue(d6.isAllowed)
        XCTAssertEqual(d6.target, .onDevice)
    }

    func testTelemetrySavingsSummaryComputesRatiosLatenciesAndZeroDollarRuns() {
        let empty = TelemetrySavingsSummary.compute(from: [])
        XCTAssertEqual(empty.totalRuns, 0)
        XCTAssertEqual(empty.zeroDollarLocalRuns, 0)
        XCTAssertEqual(empty.onDeviceRatio, 0.0, accuracy: 0.0001)
        XCTAssertEqual(empty.averageOnDeviceLatencyMs, 0)
        XCTAssertEqual(empty.averageCloudLatencyMs, 0)

        let records = [
            TelemetryRecord(id: "t1", source: .onDevice, platform: "apple_macos", task: "triage", model: "Apple SystemLanguageModel.default", latencyMs: 110, mode: .preferOnDevice),
            TelemetryRecord(id: "t2", source: .onDevice, platform: "apple_ios", task: "field_report", model: "Apple SystemLanguageModel.default", latencyMs: 130, mode: .preferOnDevice),
            TelemetryRecord(id: "t3", source: .onDevice, platform: "apple_macos", task: "lab_repair_stream", model: "Apple SystemLanguageModel.default", latencyMs: 150, mode: .onlyOnDevice),
            TelemetryRecord(id: "t4", source: .inCloud, platform: "apple_macos", task: "vision_quote", model: "gemini-3.5-flash", latencyMs: 650, mode: .preferOnDevice, redactionCount: 3),
        ]

        let summary = TelemetrySavingsSummary.compute(from: records)
        XCTAssertEqual(summary.totalRuns, 4)
        XCTAssertEqual(summary.zeroDollarLocalRuns, 3)
        XCTAssertEqual(summary.onDeviceRuns, 3)
        XCTAssertEqual(summary.cloudRuns, 1)
        XCTAssertEqual(summary.onDeviceRatio, 0.75, accuracy: 0.0001)
        XCTAssertEqual(summary.onDevicePercentage, 75)
        XCTAssertEqual(summary.averageOnDeviceLatencyMs, 130)
        XCTAssertEqual(summary.averageCloudLatencyMs, 650)
        XCTAssertEqual(summary.latencySavedPerLocalRunMs, 520)
        XCTAssertEqual(summary.totalScrubbedRedactions, 3)
        XCTAssertGreaterThan(summary.estimatedCloudSavingsUSD, 0.0)
    }

    func testSmartManualEscalationAndOfflineChunking() {
        let shortManual = String(repeating: "Spec line: 45/5uF 440V capacitor.\n", count: 10)
        let longManual = String(repeating: "Section: Verify 240V lockout and measure 18 ohms across condenser fan windings.\n", count: 30)
        XCTAssertLessThanOrEqual(shortManual.count, 1200)
        XCTAssertGreaterThan(longManual.count, 1200)

        // Short manual online -> singlePassOnDevice
        let shortPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: true,
            documentText: shortManual,
            threshold: 1200
        )
        XCTAssertEqual(shortPlan.strategy, .singlePassOnDevice)
        XCTAssertEqual(shortPlan.target, .onDevice)
        XCTAssertEqual(shortPlan.estimatedChunkCount, 1)
        XCTAssertFalse(shortPlan.requiresPrivacyScrub)

        // Long manual online -> escalatedToCloud with PII scrub
        let cloudPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: true,
            documentText: longManual,
            threshold: 1200
        )
        XCTAssertEqual(cloudPlan.strategy, .escalatedToCloud)
        XCTAssertEqual(cloudPlan.target, .inCloud)
        XCTAssertTrue(cloudPlan.requiresPrivacyScrub)

        // Long manual offline -> chunkedOnDeviceOffline
        let offlineChunkPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: false,
            documentText: longManual,
            threshold: 1200
        )
        XCTAssertEqual(offlineChunkPlan.strategy, .chunkedOnDeviceOffline)
        XCTAssertEqual(offlineChunkPlan.target, .onDevice)
        XCTAssertGreaterThan(offlineChunkPlan.estimatedChunkCount, 1)

        let chunks = HybridRoutingPolicy.chunkServiceDocument(longManual, maxChunkChars: 960)
        XCTAssertEqual(chunks.count, offlineChunkPlan.estimatedChunkCount)
        XCTAssertTrue(chunks.allSatisfy { !$0.isEmpty && $0.count <= 960 })
    }

    func testDocumentAnalysisJSONAndRaceEvaluator() {
        let docJSON = """
        ```json
        {"summary":"Inverter lockout procedure","key_specs":["380 VDC bus","46 ohms EEV"],"safety_warnings":["Wait 5 minutes after breaker shutoff"],"recommended_procedure":["Open 240V disconnect","Measure DC bus < 12V"]}
        ```
        """
        let parsedDoc = HybridParsers.parseDocumentAnalysisJSON(docJSON)
        XCTAssertNotNil(parsedDoc)
        XCTAssertEqual(parsedDoc?.summary, "Inverter lockout procedure")
        XCTAssertEqual(parsedDoc?.keySpecs.count, 2)
        XCTAssertEqual(parsedDoc?.safetyWarnings.count, 1)
        XCTAssertEqual(parsedDoc?.recommendedProcedure.count, 2)

        let assessment = TriageAssessment(
            service: .plumbing,
            urgency: .urgent,
            summary: "Tankless code 11 ignition failure.",
            recommendedNextStep: "Inspect gas pressure and flame rod."
        )
        let localLane = HybridRaceLaneResult(
            source: .onDevice,
            modelName: "Apple SystemLanguageModel.default",
            assessment: assessment,
            latencyMs: 135,
            networkBytesSent: 0,
            estimatedCostUSD: 0.0
        )
        let cloudLane = HybridRaceLaneResult(
            source: .inCloud,
            modelName: "gemini-3.5-flash-lite",
            assessment: assessment,
            latencyMs: 415,
            networkBytesSent: 184,
            estimatedCostUSD: 0.00004,
            scrubbedRedactionCount: 2
        )
        let race = HybridRaceEvaluator.summarize(prompt: "Tankless fault", onDeviceLane: localLane, cloudLane: cloudLane)
        XCTAssertEqual(race.winnerSource, .onDevice)
        XCTAssertTrue(race.speedupSummary.contains("$0.00"))
    }

    func testBuildQuoteTiersMonotonicIntegerCentCalculation() {
        let testInputs: [(Int, Int)] = [(0, 0), (-2500, -900), (14500, 4200), (28000, 9600), (165000, 52000)]
        for (labor, parts) in testInputs {
            for trade in ServiceTrade.allCases {
                let tiers = buildQuoteTiers(laborCents: labor, partsCents: parts, serviceType: trade)
                XCTAssertEqual(tiers.map(\.tier), [.good, .better, .best])
                XCTAssertGreaterThan(tiers[0].totalCents, 0)
                XCTAssertLessThan(tiers[0].totalCents, tiers[1].totalCents)
                XCTAssertLessThan(tiers[1].totalCents, tiers[2].totalCents)

                XCTAssertEqual(tiers[0].laborCents + tiers[0].partsCents, tiers[0].totalCents)
                XCTAssertEqual(tiers[1].laborCents + tiers[1].partsCents, tiers[1].totalCents)
                XCTAssertEqual(tiers[2].laborCents + tiers[2].partsCents, tiers[2].totalCents)

                XCTAssertEqual(tiers[0].deltaFromGoodCents, 0)
                XCTAssertEqual(tiers[1].deltaFromGoodCents, tiers[1].totalCents - tiers[0].totalCents)
                XCTAssertEqual(tiers[2].deltaFromGoodCents, tiers[2].totalCents - tiers[0].totalCents)
                XCTAssertFalse(tiers[0].isRecommended)
                XCTAssertTrue(tiers[1].isRecommended)
                XCTAssertFalse(tiers[2].isRecommended)
                XCTAssertGreaterThan(tiers[2].inclusions.count, tiers[1].inclusions.count)
            }
        }

        let quote = QuoteRecord(
            id: "quote-test-1",
            customerName: "Elena Vance",
            description: "Carrier 3-Ton Condenser Service",
            serviceType: .hvac,
            totalCents: 44900,
            laborCents: 18500,
            parts: [
                QuotePartLine(inventoryId: "inv-cap-455", name: "Dual Run Capacitor", sku: "HVAC-CAP-455", quantity: 1, unitPriceCents: 4200),
            ],
            goodCents: 24900,
            betterCents: 44900,
            bestTierCents: 78900
        )
        let recordTiers = buildQuoteTiers(for: quote)
        XCTAssertEqual(recordTiers[0].totalCents, 24900)
        XCTAssertEqual(recordTiers[1].totalCents, 44900)
        XCTAssertEqual(recordTiers[2].totalCents, 78900)
        XCTAssertEqual(formatCentsUSD(24900), "$249.00")
        XCTAssertTrue(recordTiers[0].inclusions.contains(where: { $0.contains("HVAC-CAP-455") }))
    }

    func testRankCrewMembersOrdersByTradeAvailabilityEtaWorkloadAndTruckStock() {
        XCTAssertTrue(rankCrewMembers([], requiredTrade: .hvac).isEmpty)

        let hvacRanked = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .hvac,
            urgency: .emergency,
            requiredSkus: ["HVAC-CAP-455"]
        )
        XCTAssertEqual(hvacRanked.map(\.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9])
        XCTAssertEqual(hvacRanked.first?.member.id, "crew-elena")
        XCTAssertEqual(hvacRanked.first?.tradeMatched, true)
        XCTAssertEqual(hvacRanked.first?.matchedSkuCount, 1)
        XCTAssertGreaterThan(hvacRanked[0].score, hvacRanked[1].score)

        let plumbingRanked = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .plumbing,
            urgency: .urgent,
            requiredSkus: ["PLM-IGN-011"]
        )
        XCTAssertEqual(plumbingRanked.first?.member.id, "crew-marcus")

        let electricalRanked = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .electrical,
            urgency: .routine,
            requiredSkus: ["ELC-AFCI-20"]
        )
        XCTAssertEqual(electricalRanked.first?.member.id, "crew-devon")

        let tieCandidates = [
            CrewMemberRecord(id: "tech-b", name: "No SKU Tech", primaryTrade: .hvac, status: .available, activeJobs: 0, etaMinutes: 15, stockedSkus: []),
            CrewMemberRecord(id: "tech-a", name: "Stocked SKU Tech", primaryTrade: .hvac, status: .available, activeJobs: 0, etaMinutes: 15, stockedSkus: ["HVAC-CAP-455"]),
            CrewMemberRecord(id: "tech-off", name: "Off Duty Tech", primaryTrade: .hvac, status: .offDuty, activeJobs: 0, etaMinutes: 5, stockedSkus: ["HVAC-CAP-455"]),
        ]
        let tieRanked = rankCrewMembers(
            tieCandidates,
            requiredTrade: .hvac,
            urgency: .urgent,
            requiredSkus: ["hvac-cap-455"]
        )
        XCTAssertEqual(tieRanked.map(\.member.id), ["tech-a", "tech-b", "tech-off"])
    }
}
