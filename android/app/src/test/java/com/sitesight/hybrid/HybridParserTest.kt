package com.sitesight.hybrid

import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.model.CrewAvailabilityStatus
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.HackathonPreset
import com.sitesight.hybrid.model.HybridModeOption
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.QuoteItem
import com.sitesight.hybrid.model.QuotePartItem
import com.sitesight.hybrid.model.QuoteTierLevel
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.SiteSightJsonParser
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.buildQuoteTiers
import com.sitesight.hybrid.model.formatCentsUsd
import com.sitesight.hybrid.model.rankCrewMembers
import com.sitesight.hybrid.model.selectContractorIdForEmail
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HybridParserTest {

    @Test
    fun parseTriage_parsesWrappedJsonCleanly() {
        val raw = """
            ```json
            {
              "service_type": "plumbing",
              "urgency": "emergency",
              "summary": "Active pinhole leak on 3/4-inch copper cold water riser.",
              "recommended_next_step": "Shut off main isolation valve and dispatch plumbing tech."
            }
            ```
        """.trimIndent()

        val parsed = SiteSightJsonParser.parseTriage(
            raw,
            HybridResultMeta(
                source = HybridResultMeta.SOURCE_ON_DEVICE,
                model = "gemini-nano-aicore",
                latencyMs = 42L,
            ),
        )

        assertNotNull(parsed)
        assertEquals(ServiceTrade.PLUMBING, parsed!!.serviceType)
        assertEquals(UrgencyLevel.EMERGENCY, parsed.urgency)
        assertEquals("Active pinhole leak on 3/4-inch copper cold water riser.", parsed.summary)
        assertTrue(parsed.meta.isOnDevice)
    }

    @Test
    fun parseTriage_returnsNullOnInvalidJson() {
        assertNull(SiteSightJsonParser.parseTriage("no json here"))
        assertNull(SiteSightJsonParser.parseTriage("""{"service_type":"hvac","summary":""}"""))
    }

    @Test
    fun parseFieldNote_extractsPartsAndRedactsPii() {
        val raw = """
            Here is your structured note:
            {
              "equipment": "Carrier 4-Ton Heat Pump",
              "trade": "hvac",
              "urgency": "urgent",
              "parts_needed": ["45/5 uF Capacitor", "Contactor 2-Pole"],
              "customer_summary": "Swollen run capacitor causing compressor stall.",
              "redacted_text": "Gate code 4829 and email tech@example.com checked."
            }
        """.trimIndent()

        val parsed = SiteSightJsonParser.parseFieldNote(raw)
        assertNotNull(parsed)
        assertEquals(ServiceTrade.HVAC, parsed!!.trade)
        assertEquals(UrgencyLevel.URGENT, parsed.urgency)
        assertEquals(2, parsed.partsNeeded.size)
        assertEquals("45/5 uF Capacitor", parsed.partsNeeded.first())
        assertFalse(parsed.redactedText.contains("4829"))
        assertFalse(parsed.redactedText.contains("tech@example.com"))
    }

    @Test
    fun parseVisionDiagnosis_extractsTiersAndActions() {
        val raw = """
            {
              "equipment": "200A Square D Panel",
              "issue": "Scorched bus stab on 20A branch breaker",
              "uncertainty": "Confirm busbar pitting with thermal camera and torque check.",
              "recommended_actions": [
                "De-energize main breaker and verify zero voltage.",
                "Inspect bus stab oxidation and replace damaged breaker."
              ],
              "estimated_good_cents": 22500,
              "estimated_better_cents": 39500,
              "estimated_best_cents": 85000,
              "review_required": true
            }
        """.trimIndent()

        val parsed = SiteSightJsonParser.parseVisionDiagnosis(raw)
        assertNotNull(parsed)
        assertEquals("200A Square D Panel", parsed!!.equipment)
        assertEquals("gemini-3.5-flash", parsed.meta.model)
        assertEquals(2, parsed.recommendedActions.size)
        assertEquals(22500L, parsed.estimatedGoodCents)
        assertEquals(39500L, parsed.estimatedBetterCents)
        assertEquals(85000L, parsed.estimatedBestCents)
        assertTrue(parsed.reviewRequired)
    }

    @Test
    fun scrubSensitiveInfo_redactsGateCodesAlarmPinsEmailPhoneAndCards() {
        val input = "Gate code is 4829, alarm PIN #1928, call (415) 555-0199 or mail owner@sitesight.test, card 4111 1111 1111 1234."
        val scrubbed = SiteSightJsonParser.scrubSensitiveInfo(input)

        assertFalse(scrubbed.contains("4829"))
        assertFalse(scrubbed.contains("1928"))
        assertFalse(scrubbed.contains("555-0199"))
        assertFalse(scrubbed.contains("owner@sitesight.test"))
        assertFalse(scrubbed.contains("1234"))
        assertTrue(scrubbed.contains("[REDACTED_GATE_CODE]"))
        assertTrue(scrubbed.contains("[REDACTED_ALARM_PIN]"))
        assertTrue(scrubbed.contains("[REDACTED_PHONE]"))
        assertTrue(scrubbed.contains("[REDACTED_EMAIL]"))
        assertTrue(scrubbed.contains("[REDACTED_CARD]"))
    }

    @Test
    fun selectEscalationRoute_routesShortNotesToPreferOnDeviceAndBoundary1200StaysLocal() {
        val shortNote = "Carrier condenser fault 31 high-pressure lockout; verify fan capacitor."
        val shortDecision = SiteSightJsonParser.selectEscalationRoute(
            documentText = shortNote,
            thresholdChars = 1200,
            isOffline = false,
        )
        assertEquals(HybridModeOption.PREFER_ON_DEVICE, shortDecision.mode)
        assertFalse(shortDecision.escalatedToCloud)
        assertFalse(shortDecision.requiresOfflineChunking)
        assertEquals(shortNote.length, shortDecision.charCount)

        val boundaryNote = "A".repeat(1200)
        val boundaryDecision = SiteSightJsonParser.selectEscalationRoute(
            documentText = boundaryNote,
            thresholdChars = 1200,
            isOffline = false,
        )
        assertEquals(HybridModeOption.PREFER_ON_DEVICE, boundaryDecision.mode)
        assertFalse(boundaryDecision.escalatedToCloud)
    }

    @Test
    fun selectEscalationRoute_escalatesComplexManualAboveThresholdWhenOnline() {
        val manual = "M".repeat(1201)
        val decision = SiteSightJsonParser.selectEscalationRoute(
            documentText = manual,
            thresholdChars = 1200,
            isOffline = false,
        )
        assertEquals(HybridModeOption.PREFER_IN_CLOUD, decision.mode)
        assertTrue(decision.escalatedToCloud)
        assertFalse(decision.requiresOfflineChunking)
        assertEquals(1201, decision.charCount)
        assertEquals(1200, decision.thresholdChars)
    }

    @Test
    fun selectEscalationRoute_staysOnDeviceAndChunksWhenOfflineInDeadZone() {
        val longOfflineManual = ("Section 4 inverter bus discharge procedure.\n").repeat(45)
        assertTrue(longOfflineManual.trim().length > 1200)

        val offlineDecision = SiteSightJsonParser.selectEscalationRoute(
            documentText = longOfflineManual,
            thresholdChars = 1200,
            isOffline = true,
        )
        assertEquals(HybridModeOption.ONLY_ON_DEVICE, offlineDecision.mode)
        assertFalse(offlineDecision.escalatedToCloud)
        assertTrue(offlineDecision.requiresOfflineChunking)

        val chunks = SiteSightJsonParser.chunkDocumentForOnDevice(longOfflineManual, maxChunkChars = 600)
        assertTrue(chunks.size >= 3)
        assertTrue(chunks.all { it.length <= 600 })
    }

    @Test
    fun selectEscalationRoute_honorsCustomThresholdAndExplicitModeLocks() {
        val mediumDoc = "X".repeat(900)
        val customThresholdDecision = SiteSightJsonParser.selectEscalationRoute(
            documentText = mediumDoc,
            thresholdChars = 800,
            isOffline = false,
        )
        assertEquals(HybridModeOption.PREFER_IN_CLOUD, customThresholdDecision.mode)
        assertTrue(customThresholdDecision.escalatedToCloud)

        val lockedLocal = SiteSightJsonParser.selectEscalationRoute(
            documentText = mediumDoc,
            thresholdChars = 800,
            isOffline = false,
            requestedMode = HybridModeOption.ONLY_ON_DEVICE,
        )
        assertEquals(HybridModeOption.ONLY_ON_DEVICE, lockedLocal.mode)
        assertFalse(lockedLocal.escalatedToCloud)
        assertTrue(lockedLocal.requiresOfflineChunking)
    }

    @Test
    fun parseManualAnalysis_parsesStructuredEscalatorResponse() {
        val decision = SiteSightJsonParser.selectEscalationRoute("M".repeat(1500), thresholdChars = 1200, isOffline = false)
        val raw = """
            ```json
            {
              "title": "Carrier 25VNA4 VFD Inverter Service Bulletin",
              "trade": "hvac",
              "key_findings": ["Compressor windings balanced at 0.65 ohms", "EXV coil 46 ohms nominal"],
              "safety_warnings": ["Wait 5 minutes for 380 VDC bus discharge"],
              "recommended_procedure": ["Lock out 240V disconnect", "Verify < 15 VDC on P/N bus"]
            }
            ```
        """.trimIndent()

        val parsed = SiteSightJsonParser.parseManualAnalysis(raw, decision)
        assertNotNull(parsed)
        assertEquals("Carrier 25VNA4 VFD Inverter Service Bulletin", parsed!!.title)
        assertEquals(ServiceTrade.HVAC, parsed.trade)
        assertEquals(2, parsed.keyFindings.size)
        assertEquals(1, parsed.safetyWarnings.size)
        assertEquals(2, parsed.recommendedProcedure.size)
        assertTrue(parsed.decision.escalatedToCloud)
    }

    @Test
    fun hackathonPresets_coverEmergencyDeadZoneAndFortyPageManualEscalation() {
        val labels = HackathonPreset.entries.map { it.chipLabel }
        assertEquals(
            listOf(
                "Gas Odor Emergency",
                "Dead-Zone Capacitor Swap",
                "40-Page Manual Escalation",
            ),
            labels,
        )

        val gasScrubbed = SiteSightJsonParser.scrubSensitiveInfo(HackathonPreset.GAS_ODOR_EMERGENCY.homeownerProblem)
        assertFalse(gasScrubbed.contains("6420"))
        assertFalse(gasScrubbed.contains("8831"))
        assertTrue(gasScrubbed.contains("[REDACTED_GATE_CODE]"))
        assertTrue(gasScrubbed.contains("[REDACTED_ALARM_PIN]"))

        val deadZonePreset = HackathonPreset.DEAD_ZONE_CAPACITOR_SWAP
        assertTrue(deadZonePreset.simulateDeadZone)
        assertEquals(HybridModeOption.ONLY_ON_DEVICE, deadZonePreset.recommendedMode)
        val deadZoneRoute = SiteSightJsonParser.selectEscalationRoute(
            documentText = deadZonePreset.manualDocumentExcerpt,
            thresholdChars = 1200,
            isOffline = deadZonePreset.simulateDeadZone,
        )
        assertEquals(HybridModeOption.ONLY_ON_DEVICE, deadZoneRoute.mode)
        assertFalse(deadZoneRoute.escalatedToCloud)

        val manualPreset = HackathonPreset.FORTY_PAGE_MANUAL_ESCALATION
        assertFalse(manualPreset.simulateDeadZone)
        assertTrue(manualPreset.manualDocumentExcerpt.length > 1200)
        val manualRoute = SiteSightJsonParser.selectEscalationRoute(
            documentText = manualPreset.manualDocumentExcerpt,
            thresholdChars = 1200,
            isOffline = manualPreset.simulateDeadZone,
        )
        assertEquals(HybridModeOption.PREFER_IN_CLOUD, manualRoute.mode)
        assertTrue(manualRoute.escalatedToCloud)
    }

    @Test
    fun buildQuoteTiers_computesMonotonicIntegerCentOptionsAndConservesComponents() {
        val sampleCosts = listOf(
            0L to 0L,
            -5000L to -1200L,
            12500L to 4200L,
            24500L to 7800L,
            185000L to 64000L,
        )

        for ((labor, parts) in sampleCosts) {
            for (trade in ServiceTrade.entries) {
                val tiers = HybridAiService.buildQuoteTiers(
                    laborCents = labor,
                    partsCents = parts,
                    trade = trade,
                )
                assertEquals(3, tiers.size)
                assertEquals(
                    listOf(QuoteTierLevel.GOOD, QuoteTierLevel.BETTER, QuoteTierLevel.BEST),
                    tiers.map { it.tier },
                )

                val good = tiers[0]
                val better = tiers[1]
                val best = tiers[2]

                assertTrue(good.totalCents > 0L)
                assertTrue(good.totalCents < better.totalCents)
                assertTrue(better.totalCents < best.totalCents)

                assertEquals(good.totalCents, good.laborCents + good.partsCents)
                assertEquals(better.totalCents, better.laborCents + better.partsCents)
                assertEquals(best.totalCents, best.laborCents + best.partsCents)

                assertEquals(0L, good.deltaFromGoodCents)
                assertEquals(better.totalCents - good.totalCents, better.deltaFromGoodCents)
                assertEquals(best.totalCents - good.totalCents, best.deltaFromGoodCents)

                assertFalse(good.recommended)
                assertTrue(better.recommended)
                assertFalse(best.recommended)
                assertTrue(best.inclusions.size > better.inclusions.size)
            }
        }

        val quote = QuoteItem(
            id = "qt_01",
            customerName = "Elena Vance",
            serviceType = ServiceTrade.HVAC,
            totalCents = 44900L,
            laborCents = 18500L,
            goodCents = 24900L,
            betterCents = 44900L,
            bestCents = 78900L,
            parts = listOf(
                QuotePartItem(
                    inventoryId = "inv_cap",
                    name = "45/5 uF Capacitor",
                    sku = "HVAC-CAP-4505",
                    quantity = 1,
                    unitPriceCents = 4200L,
                ),
            ),
        )
        val quoteTiers = buildQuoteTiers(quote)
        assertEquals(24900L, quoteTiers[0].totalCents)
        assertEquals(44900L, quoteTiers[1].totalCents)
        assertEquals(78900L, quoteTiers[2].totalCents)
        assertEquals("$249.00", formatCentsUsd(quoteTiers[0].totalCents))
        assertTrue(quoteTiers[0].inclusions.any { it.contains("HVAC-CAP-4505") })
    }

    @Test
    fun rankCrewMembers_prioritizesTradeAvailabilityEmergencyEtaWorkloadAndTruckStock() {
        assertTrue(HybridAiService.rankCrewMembers(emptyList(), ServiceTrade.HVAC).isEmpty())

        val roster = CrewMember.defaultRoster()
        val hvacRanked = HybridAiService.rankCrewMembers(
            crew = roster,
            requiredTrade = ServiceTrade.HVAC,
            urgency = UrgencyLevel.EMERGENCY,
            requiredSkus = listOf("HVAC-CAP-4505"),
        )
        assertEquals(roster.size, hvacRanked.size)
        assertEquals(listOf(1, 2, 3, 4, 5, 6, 7, 8, 9), hvacRanked.map { it.rank })
        assertEquals("crew_elena", hvacRanked.first().member.id)
        assertTrue(hvacRanked.first().tradeMatched)
        assertEquals(1, hvacRanked.first().matchedSkuCount)
        assertTrue(hvacRanked[0].score > hvacRanked[1].score)

        val plumbingRanked = rankCrewMembers(
            crew = roster,
            requiredTrade = ServiceTrade.PLUMBING,
            urgency = UrgencyLevel.URGENT,
            requiredSkus = listOf("PLM-IGN-011"),
        )
        assertEquals("crew_marcus", plumbingRanked.first().member.id)

        val electricalRanked = rankCrewMembers(
            crew = roster,
            requiredTrade = ServiceTrade.ELECTRICAL,
            urgency = UrgencyLevel.ROUTINE,
            requiredSkus = listOf("ELC-AFCI-20"),
        )
        assertEquals("crew_devon", electricalRanked.first().member.id)

        val stockTieBreakCrew = listOf(
            CrewMember(
                id = "tech_b",
                name = "Tech Without Part",
                primaryTrade = ServiceTrade.HVAC,
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 0,
                etaMinutes = 15,
                stockedSkus = emptyList(),
            ),
            CrewMember(
                id = "tech_a",
                name = "Tech With Part",
                primaryTrade = ServiceTrade.HVAC,
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 0,
                etaMinutes = 15,
                stockedSkus = listOf("HVAC-CAP-455"),
            ),
            CrewMember(
                id = "tech_off",
                name = "Off Duty Lead",
                primaryTrade = ServiceTrade.HVAC,
                status = CrewAvailabilityStatus.OFF_DUTY,
                activeJobs = 0,
                etaMinutes = 5,
                stockedSkus = listOf("HVAC-CAP-455"),
            ),
        )
        val tieBreakRanked = rankCrewMembers(
            crew = stockTieBreakCrew,
            requiredTrade = ServiceTrade.HVAC,
            urgency = UrgencyLevel.URGENT,
            requiredSkus = listOf("hvac-cap-455"),
        )
        assertEquals(listOf("tech_a", "tech_b", "tech_off"), tieBreakRanked.map { it.member.id })
    }

    @Test
    fun selectContractorIdForEmail_assignsSequentialAndRemembersRepeatEmails() {
        val rosterIds = CrewMember.defaultRoster().map { it.id }
        val bindings = mutableMapOf<String, String>()
        val emails = listOf(
            "pro1@gmail.com",
            "pro2@gmail.com",
            "pro3@gmail.com",
            "pro4@gmail.com",
            "pro5@gmail.com",
            "pro6@gmail.com",
        )
        emails.forEachIndexed { idx, email ->
            val assigned = selectContractorIdForEmail(email, bindings, rosterIds)
            assertEquals(rosterIds[idx], assigned)
            bindings[email] = assigned
        }
        assertEquals(rosterIds[1], selectContractorIdForEmail("PRO2@GMAIL.COM", bindings, rosterIds))
        assertEquals(rosterIds[4], selectContractorIdForEmail("pro5@gmail.com", bindings, rosterIds))
    }
}
