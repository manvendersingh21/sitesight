import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition {
        fputs("FAILED: \(message)\n", stderr)
        exit(1)
    }
}

@main
struct VerifyAppleCore {
    static func main() {
        // 1. Triage JSON parser
        let triageRaw = """
        Sure! Here is the structured triage:
        ```json
        {"service":"electrical","urgency":"emergency","summary":"Sparking 200A subpanel breaker.","recommended_next_step":"Shut off main disconnect immediately.","safety_warning":"Do not touch wet panel cover."}
        ```
        """
        let triage = HybridParsers.parseTriageJSON(triageRaw)
        check(triage?.service == .electrical, "Expected electrical trade")
        check(triage?.urgency == .emergency, "Expected emergency urgency")
        check(triage?.summary == "Sparking 200A subpanel breaker.", "Unexpected triage summary")
        check(triage?.safetyWarning == "Do not touch wet panel cover.", "Expected safety warning")
        check(HybridParsers.parseTriageJSON(#"{"service":"roofing","summary":"Leak"}"#) == nil, "Invalid trade should return nil")

        // 2. Field report JSON parser
        let fieldRaw = """
        {"trade":"hvac","diagnosis":"Failed 45/5uF dual run capacitor.","parts_needed":["45/5uF 440V Capacitor"],"estimated_minutes":45,"safety_notes":["Pull 240V disconnect"],"follow_up_required":false}
        """
        let field = HybridParsers.parseFieldReportJSON(fieldRaw)
        check(field?.trade == .hvac, "Expected HVAC field trade")
        check(field?.partsNeeded == ["45/5uF 440V Capacitor"], "Expected parts list")
        check(field?.estimatedMinutes == 45, "Expected 45 minutes")
        check(field?.followUpRequired == false, "Expected followUpRequired false")

        // 3. Vision JSON parser
        let visionRaw = """
        {"equipment":"Carrier 24ACC636","issue":"Bulging capacitor top","uncertainty":"Verify winding ohms","recommended_actions":["Discharge and replace"],"review_required":true,"suggested_parts":["45/5uF Capacitor"],"estimated_labor_cents":16500,"good_tier_cents":24900,"better_tier_cents":42900,"best_tier_cents":74900}
        """
        let vision = HybridParsers.parseVisionJSON(visionRaw)
        check(vision?.equipment == "Carrier 24ACC636", "Expected Carrier equipment")
        check(vision?.goodTierCents == 24900, "Expected Good tier 24900")
        check(vision?.betterTierCents == 42900, "Expected Better tier 42900")
        check(vision?.bestTierCents == 74900, "Expected Best tier 74900")

        // 4. Privacy scrubber
        let dirty = "Phone 555-0148. Gate code is #4821, alarm pin 7734, wifi password: ColdAir2026, email alex@example.com, card 4111 1111 1111 1111."
        let scrub = PrivacyScrubber.scrubSensitiveHomeInfo(dirty)
        check(scrub.redactionCount == 5, "Expected 5 redactions, got \(scrub.redactionCount)")
        check(!scrub.scrubbedText.contains("4821"), "Gate code leaked")
        check(!scrub.scrubbedText.contains("7734"), "Alarm PIN leaked")
        check(!scrub.scrubbedText.contains("ColdAir2026"), "Wi-Fi password leaked")
        check(!scrub.scrubbedText.contains("alex@example.com"), "Email leaked")
        check(!scrub.scrubbedText.contains("4111 1111 1111 1111"), "Card number leaked")
        check(scrub.scrubbedText.contains("555-0148"), "Phone number should remain intact")
        check(PrivacyScrubber.scrubSensitiveHomeInfo("Serial 4111 2222 3333 4444").redactionCount == 0, "Non-Luhn serial should not be redacted as card")

        // 5. Hybrid routing policy
        let r1 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: true, promptLength: 200, threshold: 1200)
        check(r1.isAllowed && r1.target == .onDevice && !r1.requiresPrivacyScrub, "r1 should route on-device without scrub")

        let r2 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: true, promptLength: 1500, threshold: 1200)
        check(r2.isAllowed && r2.target == .inCloud && r2.requiresPrivacyScrub, "r2 should escalate to cloud with scrub")

        let r3 = HybridRoutingPolicy.selectRoute(mode: .preferOnDevice, appleIntelligenceAvailable: true, isOnline: false, promptLength: 1500, threshold: 1200)
        check(r3.isAllowed && r3.target == .onDevice, "r3 should stay on-device offline")

        let r4 = HybridRoutingPolicy.selectRoute(mode: .onlyOnDevice, appleIntelligenceAvailable: false, isOnline: true, promptLength: 100, threshold: 1200)
        check(!r4.isAllowed && r4.target == nil, "r4 should block when onlyOnDevice is unavailable")

        let r5 = HybridRoutingPolicy.selectRoute(mode: .onlyInCloud, appleIntelligenceAvailable: true, isOnline: false, promptLength: 100, threshold: 1200)
        check(!r5.isAllowed && r5.target == nil, "r5 should block when onlyInCloud is offline")

        let r6 = HybridRoutingPolicy.selectRoute(mode: .preferInCloud, appleIntelligenceAvailable: true, isOnline: false, promptLength: 100, threshold: 1200)
        check(r6.isAllowed && r6.target == .onDevice, "r6 should fall back on-device when offline")

        // 6. Model Codable round-trip
        let req = ServiceRequestRecord(
            id: "req-1",
            customerName: "Elena Vance",
            phone: "555-0148",
            serviceType: .hvac,
            description: "No cooling",
            urgency: .urgent,
            inferenceSource: .onDevice,
            hasPendingWrites: true
        )
        let encoded = try? JSONEncoder().encode(req)
        let decoded = encoded.flatMap { try? JSONDecoder().decode(ServiceRequestRecord.self, from: $0) }
        check(decoded == req, "ServiceRequestRecord Codable round-trip failed")

        // 7. TelemetrySavingsSummary.compute(from: [TelemetryRecord])
        let emptySavings = TelemetrySavingsSummary.compute(from: [])
        check(emptySavings.totalRuns == 0, "Expected 0 total runs for empty telemetry")
        check(emptySavings.zeroDollarLocalRuns == 0, "Expected 0 local runs for empty telemetry")
        check(emptySavings.onDeviceRatio == 0.0, "Expected 0.0 ratio for empty telemetry")
        check(emptySavings.averageOnDeviceLatencyMs == 0, "Expected 0ms local avg for empty telemetry")
        check(emptySavings.averageCloudLatencyMs == 0, "Expected 0ms cloud avg for empty telemetry")

        let sampleTelemetry = [
            TelemetryRecord(
                id: "t1",
                source: .onDevice,
                platform: "apple_macos",
                task: "triage",
                model: "Apple SystemLanguageModel.default",
                latencyMs: 110,
                mode: .preferOnDevice
            ),
            TelemetryRecord(
                id: "t2",
                source: .onDevice,
                platform: "apple_ios",
                task: "field_report",
                model: "Apple SystemLanguageModel.default",
                latencyMs: 130,
                mode: .preferOnDevice
            ),
            TelemetryRecord(
                id: "t3",
                source: .onDevice,
                platform: "apple_macos",
                task: "lab_repair_stream",
                model: "Apple SystemLanguageModel.default",
                latencyMs: 150,
                mode: .onlyOnDevice
            ),
            TelemetryRecord(
                id: "t4",
                source: .inCloud,
                platform: "apple_macos",
                task: "vision_quote",
                model: "gemini-3.5-flash",
                latencyMs: 650,
                mode: .preferOnDevice,
                redactionCount: 3
            ),
        ]
        let savings = TelemetrySavingsSummary.compute(from: sampleTelemetry)
        check(savings.totalRuns == 4, "Expected 4 total runs")
        check(savings.zeroDollarLocalRuns == 3, "Expected 3 $0 local runs")
        check(savings.onDeviceRuns == 3, "Expected 3 onDeviceRuns")
        check(savings.cloudRuns == 1, "Expected 1 cloud run")
        check(abs(savings.onDeviceRatio - 0.75) < 0.0001, "Expected 0.75 on-device ratio")
        check(savings.onDevicePercentage == 75, "Expected 75% on-device percentage")
        check(savings.averageOnDeviceLatencyMs == 130, "Expected 130ms avg on-device latency, got \(savings.averageOnDeviceLatencyMs)")
        check(savings.averageCloudLatencyMs == 650, "Expected 650ms avg cloud latency, got \(savings.averageCloudLatencyMs)")
        check(savings.latencySavedPerLocalRunMs == 520, "Expected 520ms saved per local run")
        check(savings.totalScrubbedRedactions == 3, "Expected 3 scrubbed redactions")
        check(savings.estimatedCloudSavingsUSD > 0.0, "Expected positive estimated cloud savings")

        // 8. Smart Manual Complexity Escalator & Offline Chunking
        let shortManual = String(repeating: "45/5uF 440V dual run capacitor check.\n", count: 8)
        let longManual = String(repeating: "Verify 240V disconnect lockout and bleed inverter DC bus below 12V before EEV stator ohmmeter check.\n", count: 24)
        check(shortManual.count <= 1200, "shortManual should be <= 1200 chars")
        check(longManual.count > 1200, "longManual should exceed 1200 chars")

        let shortPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: true,
            documentText: shortManual,
            threshold: 1200
        )
        check(shortPlan.strategy == .singlePassOnDevice && shortPlan.target == .onDevice, "Short manual should stay single-pass on-device")

        let onlineLongPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: true,
            documentText: longManual,
            threshold: 1200
        )
        check(onlineLongPlan.strategy == .escalatedToCloud && onlineLongPlan.target == .inCloud && onlineLongPlan.requiresPrivacyScrub, "Long manual online should escalate to cloud with PII scrub")

        let offlineLongPlan = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: false,
            documentText: longManual,
            threshold: 1200
        )
        check(offlineLongPlan.strategy == .chunkedOnDeviceOffline && offlineLongPlan.target == .onDevice && offlineLongPlan.estimatedChunkCount >= 2, "Long manual offline should chunk across multiple on-device passes")

        let chunks = HybridRoutingPolicy.chunkServiceDocument(longManual, maxChunkChars: 960)
        check(chunks.count == offlineLongPlan.estimatedChunkCount, "Chunk count should match plan")
        check(chunks.allSatisfy { !$0.isEmpty && $0.count <= 960 }, "Every chunk must be non-empty and <= 960 chars")

        // 9. Document Analysis JSON Parser & Hybrid Race Evaluator
        let docRaw = """
        ```json
        {"summary":"Inverter heat pump lockout","key_specs":["380 VDC bus","46 ohms EEV"],"safety_warnings":["Wait 5 minutes after shutoff"],"recommended_procedure":["Pull 240V disconnect","Verify < 12 VDC"]}
        ```
        """
        let docParsed = HybridParsers.parseDocumentAnalysisJSON(docRaw)
        check(docParsed?.summary == "Inverter heat pump lockout", "Expected parsed document summary")
        check(docParsed?.keySpecs.count == 2, "Expected 2 key specs")
        check(docParsed?.safetyWarnings.count == 1, "Expected 1 safety warning")
        check(docParsed?.recommendedProcedure.count == 2, "Expected 2 procedure steps")

        if let triage {
            let localLane = HybridRaceLaneResult(
                source: .onDevice,
                modelName: "Apple SystemLanguageModel.default",
                assessment: triage,
                latencyMs: 128,
                networkBytesSent: 0,
                estimatedCostUSD: 0.0
            )
            let cloudLane = HybridRaceLaneResult(
                source: .inCloud,
                modelName: "gemini-3.5-flash-lite",
                assessment: triage,
                latencyMs: 392,
                networkBytesSent: 196,
                estimatedCostUSD: 0.00004,
                scrubbedRedactionCount: 1
            )
            let race = HybridRaceEvaluator.summarize(prompt: "Sparking subpanel", onDeviceLane: localLane, cloudLane: cloudLane)
            check(race.winnerSource == .onDevice, "Expected on-device lane to win latency race")
            check(race.speedupSummary.contains("$0.00"), "Expected $0.00 local cost in race summary")
        }

        // 10. Good / Better / Best integer-cent quote tiers (buildQuoteTiers)
        for (labor, parts) in [(0, 0), (-4000, -1000), (14500, 4200), (32000, 11800)] {
            for trade in ServiceTrade.allCases {
                let tiers = buildQuoteTiers(laborCents: labor, partsCents: parts, serviceType: trade)
                check(tiers.count == 3, "Expected 3 quote tiers")
                check(tiers.map(\.tier) == [.good, .better, .best], "Expected Good/Better/Best order")
                check(tiers[0].totalCents > 0, "Good tier must be positive integer cents")
                check(tiers[0].totalCents < tiers[1].totalCents, "Better tier must strictly exceed Good tier")
                check(tiers[1].totalCents < tiers[2].totalCents, "Best tier must strictly exceed Better tier")
                check(tiers[0].laborCents + tiers[0].partsCents == tiers[0].totalCents, "Good labor + parts must equal totalCents")
                check(tiers[1].laborCents + tiers[1].partsCents == tiers[1].totalCents, "Better labor + parts must equal totalCents")
                check(tiers[2].laborCents + tiers[2].partsCents == tiers[2].totalCents, "Best labor + parts must equal totalCents")
                check(tiers[0].deltaFromGoodCents == 0, "Good delta must be 0")
                check(tiers[1].deltaFromGoodCents == tiers[1].totalCents - tiers[0].totalCents, "Better delta mismatch")
                check(tiers[2].deltaFromGoodCents == tiers[2].totalCents - tiers[0].totalCents, "Best delta mismatch")
                check(!tiers[0].isRecommended && tiers[1].isRecommended && !tiers[2].isRecommended, "Better tier must be recommended")
            }
        }

        let record = QuoteRecord(
            id: "quote-verify-1",
            customerName: "Elena Vance",
            description: "Condenser dual run capacitor replacement",
            serviceType: .hvac,
            totalCents: 44900,
            laborCents: 18500,
            parts: [
                QuotePartLine(inventoryId: "inv-cap", name: "45/5uF Capacitor", sku: "HVAC-CAP-455", quantity: 1, unitPriceCents: 4200),
            ],
            goodCents: 24900,
            betterCents: 44900,
            bestTierCents: 78900
        )
        let recordTiers = buildQuoteTiers(for: record)
        check(recordTiers[0].totalCents == 24900 && recordTiers[1].totalCents == 44900 && recordTiers[2].totalCents == 78900, "QuoteRecord explicit tiers mismatch")
        check(formatCentsUSD(24900) == "$249.00" && formatCentsUSD(405) == "$4.05", "formatCentsUSD formatting mismatch")

        // 11. Autonomous Crew Ranker (rankCrewMembers)
        check(rankCrewMembers([], requiredTrade: .hvac).isEmpty, "Empty crew roster should return empty ranking")
        let hvacCrew = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .hvac,
            urgency: .emergency,
            requiredSkus: ["HVAC-CAP-455"]
        )
        check(hvacCrew.count == 9, "Expected 9 ranked crew members")
        check(hvacCrew.map(\.rank) == [1, 2, 3, 4, 5, 6, 7, 8, 9], "Expected 1-based sequential crew ranks")
        check(hvacCrew[0].member.id == "crew-elena", "Expected Elena Morales ranked #1 for emergency HVAC")
        check(hvacCrew[0].tradeMatched && hvacCrew[0].matchedSkuCount == 1, "Expected trade and SKU match on #1 crew")
        check(hvacCrew[0].score > hvacCrew[1].score, "Expected #1 crew score strictly greater than #2")

        let plumbingCrew = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .plumbing,
            urgency: .urgent,
            requiredSkus: ["PLM-IGN-011"]
        )
        check(plumbingCrew[0].member.id == "crew-marcus", "Expected Marcus Chen ranked #1 for plumbing")

        let electricalCrew = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .electrical,
            urgency: .routine,
            requiredSkus: ["ELC-AFCI-20"]
        )
        check(electricalCrew[0].member.id == "crew-devon", "Expected Devon Brooks ranked #1 for electrical")

        // 12. ContractorEmailAssigner sequential assignment & persistence
        let rosterIds = CrewMemberRecord.defaultRoster.map(\.id)
        var emailBindings: [String: String] = [:]
        for (idx, email) in ["a@gmail.com", "b@gmail.com", "c@gmail.com", "d@gmail.com", "e@gmail.com", "f@gmail.com"].enumerated() {
            let assigned = ContractorEmailAssigner.selectContractorId(forEmail: email, existingBindings: emailBindings, rosterIds: rosterIds)
            check(assigned == rosterIds[idx], "Expected sequential contractor assignment for \(email)")
            emailBindings[email] = assigned
        }
        check(ContractorEmailAssigner.selectContractorId(forEmail: "B@GMAIL.COM", existingBindings: emailBindings, rosterIds: rosterIds) == rosterIds[1], "Expected sticky recall for B@GMAIL.COM")

        var pacific = Calendar(identifier: .gregorian)
        pacific.timeZone = TimeZone(identifier: "America/Los_Angeles") ?? pacific.timeZone
        pacific.firstWeekday = 1
        let eveningFields: [String: Any] = [
            "contractor_id": "crew-marcus",
            "customer_email": "Home@Example.com",
            "starts_at": "2026-11-25T04:00:00.000Z",
            "ends_at": "2026-11-25T06:00:00Z",
            "source": "live_call_accept",
        ]
        let evening = ContractorBookingRecord(documentId: "bk_call_call_1", fields: eveningFields)
        check(evening?.contractorId == "crew_marcus", "Expected normalized booking contractor id")
        check(evening?.customerEmail == "home@example.com", "Expected lowercased booking email")
        check(evening?.sourceLabel == "Accepted live call", "Expected live call source label")
        let nov24 = pacific.date(from: DateComponents(year: 2026, month: 11, day: 24)) ?? Date()
        check(evening.map { ContractorCalendar.countsByDay([$0], calendar: pacific)[nov24] == 1 } ?? false, "Expected UTC-evening booking on the Pacific day before")
        check(ContractorBookingRecord(documentId: "bad", fields: ["starts_at": "soon"]) == nil, "Expected unparseable booking to be skipped")
        let novemberGrid = ContractorCalendar.monthGrid(containing: nov24, calendar: pacific)
        check(novemberGrid.flatMap { $0 }.compactMap { $0 }.count == 30, "Expected 30 November cells")
        let lateNow = pacific.date(from: DateComponents(year: 2026, month: 11, day: 23, hour: 17)) ?? Date()
        let lateDays = ContractorCalendar.bookableDays(now: lateNow, calendar: pacific)
        check(lateDays.first?.dayOffset == 1 && lateDays.first?.slots.count == 5, "Expected slots to roll to tomorrow after 4 PM")

        check(DevAccounts.contractors.count == 9, "Expected 9 developer contractors")
        check((try? DevAccounts.resolve(handle: "leo", pin: "0000").get())?.contractorId == "crew_leo", "Expected leo to map to crew_leo")
        check((try? DevAccounts.resolve(handle: " LEO@sitesight.app", pin: "0000").get())?.contractorId == "crew_leo", "Expected email form to resolve")
        check(DevAccounts.resolve(handle: "leo", pin: "1111") == .failure(.wrongPin), "Expected wrong PIN rejection")
        check(DevAccounts.resolve(handle: "maya", pin: "0000") == .failure(.unknownHandle), "Expected unknown handle rejection")
        let newPro = NewContractorProfile.make(
            uid: "uidABCDEFGHIJKLMNOP",
            displayName: "",
            email: "new.pro@example.com",
            businessName: "New Pro HVAC",
            trade: .hvac,
            phone: "",
            neighborhood: "Sunset"
        )
        check(newPro?.documentId == "pro_uidABCDEFGHI", "Expected pro_ document id from first 12 uid chars")
        check(newPro?.firestoreFields.count == 20, "Expected all 20 directory fields")
        check(newPro?.name == "New Pro", "Expected name derived from email")
        check(NewContractorProfile.isOwnProfileId("pro_uidABCDEFGHI"), "Expected pro_ binding to be honored")
        check(!NewContractorProfile.isOwnProfileId("crew_marcus"), "Expected legacy crew_ binding to be ignored for Google")
        check(NewContractorProfile.make(uid: "u", displayName: "", email: "", businessName: "", trade: .hvac, phone: "", neighborhood: "") == nil, "Expected blank business name rejection")

        print("ALL APPLE CORE HYBRID TESTS PASSED")
    }
}
