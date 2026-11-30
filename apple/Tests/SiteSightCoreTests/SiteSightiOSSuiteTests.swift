import Foundation
import Testing
@testable import SiteSightCore

@Suite("SiteSight iPhone Hybrid AI & Dispatch Suite")
struct SiteSightiOSSuiteTests {
    @Test("Offline dead-zone routing prioritizes on-device Apple Intelligence")
    func deadZoneRoutingSelectsOnDevice() {
        let shortRoute = HybridRoutingPolicy.selectRoute(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: false,
            promptLength: 180,
            threshold: 1200
        )
        #expect(shortRoute.isAllowed)
        #expect(shortRoute.target == .onDevice)
        #expect(shortRoute.requiresPrivacyScrub == false)

        let manual = String(repeating: "Verify 45/5uF capacitor under 240V lockout.\n", count: 35)
        let escalation = HybridRoutingPolicy.selectDocumentEscalation(
            mode: .preferOnDevice,
            appleIntelligenceAvailable: true,
            isOnline: false,
            documentText: manual,
            threshold: 1200
        )
        #expect(escalation.strategy == .chunkedOnDeviceOffline)
        #expect(escalation.target == .onDevice)
        #expect(escalation.estimatedChunkCount > 1)
    }

    @Test("On-device privacy scrubber strips home secrets prior to cloud escalation")
    func privacyScrubberStripsPII() {
        let dirty = "Gate code is #4821, alarm pin 7734, wifi password: ColdAir2026, contact owner@example.com, card 4111 1111 1111 1111."
        let scrubbed = PrivacyScrubber.scrubSensitiveHomeInfo(dirty)
        #expect(scrubbed.redactionCount == 5)
        #expect(!scrubbed.scrubbedText.contains("4821"))
        #expect(!scrubbed.scrubbedText.contains("7734"))
        #expect(!scrubbed.scrubbedText.contains("ColdAir2026"))
        #expect(!scrubbed.scrubbedText.contains("owner@example.com"))
        #expect(!scrubbed.scrubbedText.contains("4111"))
    }

    @Test("Good Better Best quote tiers preserve monotonic integer-cent pricing")
    func goodBetterBestQuoteTiers() {
        let quote = QuoteRecord(
            id: "ios-q1",
            customerName: "Elena Vance",
            description: "Carrier heat pump dual run capacitor replacement",
            serviceType: .hvac,
            status: "pending_approval",
            totalCents: 44900,
            laborCents: 18500,
            parts: [
                QuotePartLine(
                    inventoryId: "inv-cap-455",
                    name: "Dual Run Capacitor 45/5 µF 440V",
                    sku: "HVAC-CAP-455",
                    quantity: 1,
                    unitPriceCents: 4200
                ),
            ],
            goodCents: 24900,
            betterCents: 44900,
            bestTierCents: 78900,
            selectedTier: .better
        )
        let tiers = buildQuoteTiers(for: quote)
        #expect(tiers.count == 3)
        #expect(tiers[0].tier == .good)
        #expect(tiers[1].tier == .better)
        #expect(tiers[2].tier == .best)
        #expect(tiers[0].totalCents < tiers[1].totalCents)
        #expect(tiers[1].totalCents < tiers[2].totalCents)
    }

    @Test("Autonomous crew ranker promotes trade match and truck stock")
    func crewRankingMatchesSkillAndStock() {
        let ranked = rankCrewMembers(
            CrewMemberRecord.defaultRoster,
            requiredTrade: .hvac,
            urgency: .emergency,
            requiredSkus: ["HVAC-CAP-455"]
        )
        #expect(ranked.count == 9)
        #expect(ranked[0].member.primaryTrade == .hvac)
        #expect(ranked[0].matchedSkuCount >= 1)
    }

    @Test("Unified mobile marketplace roles and live call session preserve Codable round-trip")
    func mobileRoleAndCallSessionCodable() throws {
        #expect(UserAppRole.allCases == [.customer, .contractor])
        let call = LiveCallSessionRecord(
            id: "call-ios-1",
            contractorId: "crew-elena",
            contractorName: "Elena Morales",
            businessName: "Bay Air & Heat",
            trade: .hvac,
            callerName: "Alex Mercer",
            callerEmail: "alex@gmail.com",
            status: "accepted_by_contractor",
            aiSummary: "AI Receptionist captured warm air condenser issue.",
            contractorResponse: "Elena is rolling out with a 45/5uF capacitor."
        )
        let data = try JSONEncoder().encode(call)
        let decoded = try JSONDecoder().decode(LiveCallSessionRecord.self, from: data)
        #expect(decoded == call)

        let rosterIds = CrewMemberRecord.defaultRoster.map(\.id)
        var bindings: [String: String] = [:]
        for (idx, email) in ["p1@gmail.com", "p2@gmail.com", "p3@gmail.com", "p4@gmail.com", "p5@gmail.com", "p6@gmail.com", "p7@gmail.com", "p8@gmail.com", "p9@gmail.com"].enumerated() {
            let assigned = ContractorEmailAssigner.selectContractorId(forEmail: email, existingBindings: bindings, rosterIds: rosterIds)
            #expect(assigned == rosterIds[idx])
            bindings[email] = assigned
        }
        #expect(ContractorEmailAssigner.selectContractorId(forEmail: "p3@gmail.com", existingBindings: bindings, rosterIds: rosterIds) == rosterIds[2])
    }

    @Test("Hybrid Race Arena & $0 telemetry savings summarize iOS local execution")
    func hybridRaceAndTelemetrySavings() {
        let local = HybridRaceLaneResult(
            source: .onDevice,
            modelName: "Apple SystemLanguageModel.default",
            assessment: TriageAssessment(
                service: .hvac,
                urgency: .urgent,
                summary: "Capacitor fault detected locally.",
                recommendedNextStep: "Dispatch HVAC tech with 45/5uF stock.",
                safetyWarning: "Isolate 240V disconnect first."
            ),
            latencyMs: 95,
            networkBytesSent: 0,
            estimatedCostUSD: 0.0,
            scrubbedRedactionCount: 0
        )
        let cloud = HybridRaceLaneResult(
            source: .inCloud,
            modelName: "gemini-3.5-flash-lite",
            assessment: TriageAssessment(
                service: .hvac,
                urgency: .urgent,
                summary: "Capacitor fault detected in cloud.",
                recommendedNextStep: "Dispatch HVAC tech with 45/5uF stock.",
                safetyWarning: nil
            ),
            latencyMs: 480,
            networkBytesSent: 240,
            estimatedCostUSD: 0.00025,
            scrubbedRedactionCount: 1
        )
        let race = HybridRaceEvaluator.summarize(prompt: "AC warm air", onDeviceLane: local, cloudLane: cloud)
        #expect(race.winnerSource == .onDevice)

        let savings = TelemetrySavingsSummary.compute(from: [
            TelemetryRecord(id: "i1", source: .onDevice, platform: "apple_ios", task: "triage", model: "SystemLanguageModel.default", latencyMs: 95, mode: .preferOnDevice),
            TelemetryRecord(id: "i2", source: .inCloud, platform: "apple_ios", task: "vision_quote", model: "gemini-3.5-flash", latencyMs: 480, mode: .preferOnDevice, redactionCount: 1),
        ])
        #expect(savings.zeroDollarLocalRuns == 1)
        #expect(savings.onDevicePercentage == 50)
    }
}
