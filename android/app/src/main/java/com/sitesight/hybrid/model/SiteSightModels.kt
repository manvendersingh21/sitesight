@file:OptIn(PublicPreviewAPI::class)

package com.sitesight.hybrid.model

import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.type.PublicPreviewAPI

enum class ServiceTrade(val wireValue: String, val displayLabel: String) {
    HVAC("hvac", "HVAC"),
    PLUMBING("plumbing", "Plumbing"),
    ELECTRICAL("electrical", "Electrical");

    companion object {
        fun fromWire(raw: String?): ServiceTrade {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized } ?: when {
                normalized.contains("plumb") || normalized.contains("leak") || normalized.contains("pipe") ||
                    normalized.contains("water") || normalized.contains("drain") -> PLUMBING
                normalized.contains("electr") || normalized.contains("breaker") || normalized.contains("panel") ||
                    normalized.contains("outlet") || normalized.contains("volt") -> ELECTRICAL
                else -> HVAC
            }
        }
    }
}

enum class UrgencyLevel(val wireValue: String, val displayLabel: String) {
    ROUTINE("routine", "Routine"),
    URGENT("urgent", "Urgent"),
    EMERGENCY("emergency", "Emergency");

    companion object {
        fun fromWire(raw: String?): UrgencyLevel {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized } ?: when {
                normalized.contains("emerg") || normalized.contains("gas") || normalized.contains("spark") ||
                    normalized.contains("flood") || normalized.contains("smoke") -> EMERGENCY
                normalized.contains("urgent") || normalized.contains("today") || normalized.contains("no heat") ||
                    normalized.contains("no cool") -> URGENT
                else -> ROUTINE
            }
        }
    }
}

enum class HybridModeOption(
    val wireValue: String,
    val label: String,
    val inferenceMode: InferenceMode,
) {
    PREFER_ON_DEVICE("prefer_on_device", "Prefer On-Device", InferenceMode.PREFER_ON_DEVICE),
    ONLY_ON_DEVICE("only_on_device", "Only On-Device", InferenceMode.ONLY_ON_DEVICE),
    PREFER_IN_CLOUD("prefer_in_cloud", "Prefer In-Cloud", InferenceMode.PREFER_IN_CLOUD),
    ONLY_IN_CLOUD("only_in_cloud", "Only In-Cloud", InferenceMode.ONLY_IN_CLOUD);

    companion object {
        fun fromWire(raw: String?): HybridModeOption {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized } ?: PREFER_ON_DEVICE
        }
    }
}

enum class HackathonPreset(
    val wireId: String,
    val chipLabel: String,
    val subtitle: String,
    val customerName: String,
    val customerPhone: String,
    val customerAddress: String,
    val homeownerProblem: String,
    val fieldTechNote: String,
    val photoSymptomNote: String,
    val safetyScenarioPrompt: String,
    val manualDocumentExcerpt: String,
    val recommendedMode: HybridModeOption,
    val simulateDeadZone: Boolean,
) {
    GAS_ODOR_EMERGENCY(
        wireId = "gas_odor_emergency",
        chipLabel = "Gas Odor Emergency",
        subtitle = "Emergency dispatch triage + local PII redaction before cloud fallback",
        customerName = "Maya Lin",
        customerPhone = "415-555-0188",
        customerAddress = "412 Oakwood Ave, Basement Utility",
        homeownerProblem = "Strong sulfur / rotten-egg natural gas odor near basement furnace manifold after ignition click; family evacuated outside, gate code 6420, alarm PIN 8831.",
        fieldTechNote = "Emergency gas odor call at 80% gas furnace; shut manual gas cock, ventilated basement, gate code 6420, alarm PIN 8831, owner maya@sitesight.demo. Need 1/2\" sediment trap & gas valve union.",
        photoSymptomNote = "Corroded 1/2-inch black iron gas union & shutoff valve at furnace vestibule.",
        safetyScenarioPrompt = "Emergency natural gas leak isolation, lockout/tagout, combustible gas detector sweep, and furnace manifold pressure drop test.",
        manualDocumentExcerpt = "NFPA 54 / Furnace Gas Isolation Quick Note: Evacuate structure immediately, close manual gas shutoff valve, avoid operating electrical switches, verify 0% LEL before re-entry, soap-test union.",
        recommendedMode = HybridModeOption.PREFER_ON_DEVICE,
        simulateDeadZone = false,
    ),
    DEAD_ZONE_CAPACITOR_SWAP(
        wireId = "dead_zone_capacitor_swap",
        chipLabel = "Dead-Zone Capacitor Swap",
        subtitle = "Zero-signal sub-basement -> ONLY_ON_DEVICE Gemini Nano + offline Firestore queue",
        customerName = "Elena Vance",
        customerPhone = "415-555-0148",
        customerAddress = "742 Evergreen Terrace, Sub-Basement B",
        homeownerProblem = "Sub-basement heat pump humming loudly every 3 minutes with warm air upstairs; mechanical room has zero cell reception, lockbox code 4829.",
        fieldTechNote = "Sub-basement mechanical room (zero cell signal): Carrier 4-ton heat pump compressor humming & tripping thermal overload. Swollen 45/5 uF 440V dual run capacitor; gate code 4829, alarm PIN 9912, super@evergreen.demo. Swapping from truck stock.",
        photoSymptomNote = "Domed 45/5 uF 440V dual run capacitor with oil seepage around HERM terminal.",
        safetyScenarioPrompt = "Dead-zone 240V condenser lockout/tagout, 20k-ohm bleeder resistor capacitor discharge, and 45/5 uF 440V dual run capacitor replacement.",
        manualDocumentExcerpt = "Compact Dead-Zone Field Spec: Carrier 4-ton heat pump uses 45/5 uF +/-5% 440VAC dual run capacitor (HERM/FAN/C). Verify < 5 VDC across terminals after discharge before removing lugs.",
        recommendedMode = HybridModeOption.ONLY_ON_DEVICE,
        simulateDeadZone = true,
    ),
    FORTY_PAGE_MANUAL_ESCALATION(
        wireId = "forty_page_manual_escalation",
        chipLabel = "40-Page Manual Escalation",
        subtitle = "Complex >1,200-char VFD bulletin -> auto-escalates to Cloud Gemini Flash",
        customerName = "Marcus Chen",
        customerPhone = "415-555-0192",
        customerAddress = "180 Howard St, Rooftop Penthouse Mech",
        homeownerProblem = "Commercial Carrier Infinity 25VNA4 variable-speed heat pump locked out on Fault Code 73-74 inverter overcurrent; 40-page VFD service manual attached, roof entry code 5510.",
        fieldTechNote = "Rooftop Carrier 25VNA460 inverter heat pump Fault Code 73/74 VFD overcurrent & EXV superheat hunt; roof gate code 5510, facilities@howard.demo. Escalating 40-page VFD service manual (>1200 chars) to Cloud Gemini.",
        photoSymptomNote = "Carrier Infinity 25VNA4 VFD inverter board LED flashing code 73 with compressor plug PL1 harness.",
        safetyScenarioPrompt = "Carrier 25VNA4 380 VDC inverter bus 5-minute capacitor discharge verification, CAT III 600V zero-energy check, and compressor winding megger isolation.",
        manualDocumentExcerpt = """
            EXCERPT FROM 40-PAGE COMMERCIAL SERVICE MANUAL — CARRIER INFINITY 25VNA4 VARIABLE-SPEED HEAT PUMP (PAGES 14–39)
            APPLICABLE MODELS: 25VNA424A003 through 25VNA460A003 (2-Ton to 5-Ton Rotary Inverter Heat Pumps, 208/230V Single-Phase)
            SECTION 4.2 — LETHAL DC BUS CAPACITOR DISCHARGE & LOCKOUT/TAGOUT:
            High-voltage electrolytic DC bus capacitors inside the Variable Frequency Drive (VFD) retain 325–380 VDC for up to 5 minutes after opening the 240V disconnect. Pull outdoor disconnect, apply personal padlock + tag, wait a full 5 minutes, and confirm < 15 VDC across inverter bus test points P(+) and N(-) with a CAT III 600V true-RMS meter before unplugging harness connectors.
            SECTION 7.8 — FAULT CODE 73 / 74 INVERTER OVERCURRENT & COMPRESSOR WINDING BALANCE:
            - Measure L1-L2 supply voltage under compressor ramp; sag > 8% below nameplate rating triggers inverter current foldback and Fault 73 lockout.
            - Disconnect compressor plug PL1 and measure stator resistance U-V, V-W, and U-W with a temperature-compensated milliohm meter: all three phases must balance within 5% of 0.65 ohms at 77°F (25°C). Verify ground insulation > 2.0 megaohms at 500 VDC (never megger the VFD board).
            SECTION 11.3 — ELECTRONIC EXPANSION VALVE (EXV) & SUBCOOLING TABLE (PAGES 34–39):
            - Enter Service Cooling Test Mode for 12 minutes. Measure 5-pin EXV stator coils: pins 5-1, 5-2, 5-3, and 5-4 must each read 46 ohms +/- 4 ohms.
            - Verify R-410A liquid line subcooling against Page 38 factory chart (10°F +/- 2°F at 95°F ambient) and inspect suction thermistor TH2 (10k NTC: 10.0 kilohms at 77°F) for drift.
        """.trimIndent(),
        recommendedMode = HybridModeOption.PREFER_IN_CLOUD,
        simulateDeadZone = false,
    );
}

data class HybridResultMeta(
    val source: String, // "on_device" or "in_cloud"
    val model: String,
    val latencyMs: Long,
    val promptTokens: Int? = null,
    val outputTokens: Int? = null,
    val totalTokens: Int? = null,
    val note: String = "",
) {
    val isOnDevice: Boolean get() = source == SOURCE_ON_DEVICE

    companion object {
        const val SOURCE_ON_DEVICE = "on_device"
        const val SOURCE_IN_CLOUD = "in_cloud"
    }
}

data class TriageOutput(
    val serviceType: ServiceTrade,
    val urgency: UrgencyLevel,
    val summary: String,
    val recommendedNextStep: String,
    val scrubbedDescription: String = "",
    val meta: HybridResultMeta,
)

data class FieldNoteOutput(
    val equipment: String,
    val trade: ServiceTrade,
    val urgency: UrgencyLevel,
    val partsNeeded: List<String>,
    val customerSummary: String,
    val redactedText: String,
    val meta: HybridResultMeta,
)

data class VisionDiagnosis(
    val equipment: String,
    val issue: String,
    val uncertainty: String,
    val recommendedActions: List<String>,
    val estimatedGoodCents: Long,
    val estimatedBetterCents: Long,
    val estimatedBestCents: Long,
    val reviewRequired: Boolean = true,
    val meta: HybridResultMeta,
)

data class EscalationDecision(
    val mode: HybridModeOption,
    val charCount: Int,
    val thresholdChars: Int,
    val escalatedToCloud: Boolean,
    val requiresOfflineChunking: Boolean,
    val reason: String,
)

data class ManualAnalysisOutput(
    val title: String,
    val trade: ServiceTrade,
    val keyFindings: List<String>,
    val safetyWarnings: List<String>,
    val recommendedProcedure: List<String>,
    val decision: EscalationDecision,
    val meta: HybridResultMeta,
)

data class StreamingSafetyChunk(
    val deltaText: String,
    val accumulatedText: String,
    val chunkIndex: Int,
    val source: String,
    val model: String,
    val elapsedMs: Long,
    val totalTokens: Int? = null,
    val isComplete: Boolean = false,
)

data class HybridRaceLegResult(
    val label: String,
    val requestedMode: HybridModeOption,
    val succeeded: Boolean,
    val inferenceSource: String, // "ON_DEVICE" or "IN_CLOUD"
    val sourceWire: String, // "on_device" or "in_cloud"
    val model: String,
    val latencyMs: Long,
    val promptTokens: Int = 0,
    val outputTokens: Int = 0,
    val totalTokens: Int = 0,
    val estimatedCostUsd: Double = 0.0,
    val summaryOutput: String = "",
    val errorMessage: String? = null,
)

data class HybridRaceResult(
    val prompt: String,
    val onDeviceLeg: HybridRaceLegResult,
    val cloudLeg: HybridRaceLegResult,
    val winnerLabel: String,
    val speedupSummary: String,
)

data class ServiceRequestItem(
    val id: String = "",
    val customerName: String = "",
    val phone: String = "",
    val serviceType: ServiceTrade = ServiceTrade.HVAC,
    val description: String = "",
    val address: String = "",
    val status: String = "new",
    val urgency: UrgencyLevel = UrgencyLevel.ROUTINE,
    val photoUrl: String? = null,
    val inferenceSource: String? = null,
    val createdAt: String = "",
)

data class QuotePartItem(
    val inventoryId: String = "",
    val name: String = "",
    val sku: String = "",
    val quantity: Int = 1,
    val unitPriceCents: Long = 0L,
)

enum class QuoteTierLevel(val wireValue: String, val displayLabel: String) {
    GOOD("good", "Good"),
    BETTER("better", "Better"),
    BEST("best", "Best");

    companion object {
        fun fromWire(raw: String?): QuoteTierLevel {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized } ?: BETTER
        }
    }
}

data class QuoteTierOption(
    val tier: QuoteTierLevel,
    val title: String,
    val badge: String,
    val totalCents: Long,
    val laborCents: Long,
    val partsCents: Long,
    val deltaFromGoodCents: Long,
    val warrantyLabel: String,
    val recommended: Boolean,
    val summary: String,
    val inclusions: List<String>,
)

enum class CrewAvailabilityStatus(
    val wireValue: String,
    val displayLabel: String,
    val availabilityPoints: Int,
) {
    AVAILABLE("available", "Available", 35),
    ON_CALL("on_call", "On-Call", 20),
    BUSY("busy", "Busy", 5),
    OFF_DUTY("off_duty", "Off-Duty", -40);

    companion object {
        fun fromWire(raw: String?): CrewAvailabilityStatus {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized } ?: when {
                normalized.contains("avail") || normalized.contains("ready") -> AVAILABLE
                normalized.contains("call") || normalized.contains("standby") -> ON_CALL
                normalized.contains("busy") || normalized.contains("dispatch") -> BUSY
                normalized.contains("off") -> OFF_DUTY
                else -> AVAILABLE
            }
        }
    }
}

enum class AppUserRole {
    CUSTOMER,
    CONTRACTOR,
}

data class RememberedEmailAccount(
    val email: String,
    val displayName: String,
    val contractorId: String? = null,
    val contractorName: String? = null,
    val businessName: String? = null,
)

fun normalizeContractorId(id: String): String = id.trim().replace('-', '_')

fun deriveDisplayNameFromEmail(email: String): String {
    val words = email.trim()
        .substringBefore('@')
        .split('.', '_', '+', '-')
        .map { it.trim() }
        .filter { it.isNotEmpty() }
    if (words.isEmpty()) return "Google Member"
    return words.joinToString(" ") { word ->
        word.replaceFirstChar { ch -> if (ch.isLowerCase()) ch.titlecase() else ch.toString() }
    }
}

fun selectContractorIdForEmail(
    email: String,
    existingBindings: Map<String, String>,
    rosterIds: List<String> = CrewMember.defaultRoster().map { it.id },
): String {
    val cleanEmail = email.trim().lowercase()
    val safeRoster = if (rosterIds.isNotEmpty()) rosterIds else CrewMember.defaultRoster().map { it.id }
    val directMatch = CrewMember.defaultRoster().firstOrNull {
        it.email.trim().lowercase() == cleanEmail
    }
    if (directMatch != null) {
        val normDirect = normalizeContractorId(directMatch.id)
        safeRoster.firstOrNull { normalizeContractorId(it) == normDirect }?.let { return it }
    }
    val normalizedExisting = existingBindings.entries.associate { (k, v) ->
        k.trim().lowercase() to normalizeContractorId(v)
    }
    val existingId = normalizedExisting[cleanEmail]
    if (!existingId.isNullOrBlank()) {
        val matched = safeRoster.firstOrNull { normalizeContractorId(it) == existingId }
        if (matched != null) return matched
    }
    val claimed = normalizedExisting
        .filterKeys { it != cleanEmail }
        .values
        .toSet()
    val free = safeRoster.firstOrNull { !claimed.contains(normalizeContractorId(it)) }
    if (free != null) return free
    val idx = (cleanEmail.hashCode() and Int.MAX_VALUE) % safeRoster.size
    return safeRoster[idx]
}

data class LiveCallItem(
    val id: String,
    val contractorId: String,
    val contractorName: String,
    val businessName: String,
    val trade: ServiceTrade,
    val callerName: String,
    val callerEmail: String = "",
    val callerPhone: String = "",
    val status: String = CallStatus.RINGING,
    val urgency: String = "urgent",
    val aiSummary: String = "",
    val transcriptPreview: String = "",
    val contractorResponse: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    val mode: String = CallMode.AI,
    val callerRole: String = FlowRoles.CUSTOMER,
    val transcript: List<TranscriptEntry> = emptyList(),
    val callerLocation: CallerLocation? = null,
    val threadId: String = "",
    val bookingId: String? = null,
    val endedAt: String? = null,
    val rtcOfferSdp: String? = null,
    val rtcAnswerSdp: String? = null,
)

data class CrewMember(
    val id: String,
    val name: String,
    val roleTitle: String = "",
    val city: String = "",
    val primaryTrade: ServiceTrade = ServiceTrade.HVAC,
    val secondaryTrades: List<ServiceTrade> = emptyList(),
    val certifications: List<String> = emptyList(),
    val status: CrewAvailabilityStatus = CrewAvailabilityStatus.AVAILABLE,
    val activeJobs: Int = 0,
    val etaMinutes: Int = 20,
    val firstTimeFixPct: Int = 94,
    val hourlyCents: Long = 14500L,
    val stockedSkus: List<String> = emptyList(),
    val businessName: String = "",
    val licenseNumber: String = "CA-HVAC-981420",
    val rating: Double = 4.9,
    val reviewCount: Int = 180,
    val calloutCents: Long = 8900L,
    val phone: String = "+1 415 555 0101",
    val specialties: List<String> = emptyList(),
    val email: String = "",
    val streetAddress: String = "",
    val distanceMiles: Double = 1.0,
    val typicalRange: String = "\$225–\$425",
    val bio: String = "",
    val yearsExperience: Int? = null,
    val rateItems: List<RateItem> = emptyList(),
) {
    companion object {
        fun defaultRoster(): List<CrewMember> = listOf(
            CrewMember(
                id = "crew_elena",
                name = "Elena Morales",
                roleTitle = "Mission Air & Heat",
                businessName = "Mission Air & Heat",
                city = "Mission District, San Francisco",
                streetAddress = "2415 Valencia St, San Francisco, CA",
                distanceMiles = 0.9,
                typicalRange = "\$249–\$449",
                email = "elena@sitesight.app",
                primaryTrade = ServiceTrade.HVAC,
                secondaryTrades = listOf(ServiceTrade.ELECTRICAL),
                certifications = listOf("EPA 608 Universal", "NATE Heat Pump"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 12,
                firstTimeFixPct = 97,
                hourlyCents = 14500L,
                stockedSkus = listOf("HVAC-CAP-4505", "HVAC-CAP-455", "HVAC-CNT-40A", "SS-DIAG-01"),
                licenseNumber = "CA-HVAC-981420",
                rating = 4.9,
                reviewCount = 214,
                calloutCents = 8900L,
                phone = "+1 415 555 0101",
                specialties = listOf("Heat Pumps", "Furnace Repair", "No-Cool Emergency"),
            ),
            CrewMember(
                id = "crew_marcus",
                name = "Marcus Chen",
                roleTitle = "Sunset Flow Plumbing",
                businessName = "Sunset Flow Plumbing",
                city = "Inner Sunset, San Francisco",
                streetAddress = "1340 Irving St, San Francisco, CA",
                distanceMiles = 0.8,
                typicalRange = "\$225–\$385",
                email = "marcus@sitesight.app",
                primaryTrade = ServiceTrade.PLUMBING,
                secondaryTrades = listOf(ServiceTrade.HVAC),
                certifications = listOf("Master Plumber", "Gas Line & Tankless"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 2,
                etaMinutes = 14,
                firstTimeFixPct = 95,
                hourlyCents = 15000L,
                stockedSkus = listOf("PLM-CPL-075", "PLM-IGN-011", "PLM-TPR-075"),
                licenseNumber = "CA-PLM-874112",
                rating = 4.9,
                reviewCount = 186,
                calloutCents = 9500L,
                phone = "+1 415 555 0102",
                specialties = listOf("Tankless Heaters", "Burst Pipes", "Sewer Camera"),
            ),
            CrewMember(
                id = "crew_devon",
                name = "Devon Brooks",
                roleTitle = "SoMa Spark Electrical",
                businessName = "SoMa Spark Electrical",
                city = "SoMa, San Francisco",
                streetAddress = "480 Brannan St, San Francisco, CA",
                distanceMiles = 0.7,
                typicalRange = "\$245–\$475",
                email = "devon@sitesight.app",
                primaryTrade = ServiceTrade.ELECTRICAL,
                secondaryTrades = emptyList(),
                certifications = listOf("Master Electrician", "NFPA 70E Arc-Flash"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 15,
                firstTimeFixPct = 96,
                hourlyCents = 15500L,
                stockedSkus = listOf("ELC-BRK-20DF", "ELC-AFCI-20", "ELC-GFCI-20"),
                licenseNumber = "CA-ELC-912045",
                rating = 5.0,
                reviewCount = 149,
                calloutCents = 9900L,
                phone = "+1 415 555 0103",
                specialties = listOf("200A Panels", "AFCI Breakers", "EV Chargers"),
            ),
            CrewMember(
                id = "crew_priya",
                name = "Priya Nair",
                roleTitle = "Golden Gate Climate Control",
                businessName = "Golden Gate Climate Control",
                city = "Marina, San Francisco",
                streetAddress = "2140 Chestnut St, San Francisco, CA",
                distanceMiles = 1.7,
                typicalRange = "\$265–\$465",
                email = "priya@sitesight.app",
                primaryTrade = ServiceTrade.HVAC,
                secondaryTrades = listOf(ServiceTrade.PLUMBING),
                certifications = listOf("Commercial VFD", "Hydronic Controls"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 2,
                etaMinutes = 20,
                firstTimeFixPct = 95,
                hourlyCents = 14800L,
                stockedSkus = listOf("HVAC-CAP-4505", "HVAC-CAP-455"),
                licenseNumber = "CA-HVAC-940221",
                rating = 4.8,
                reviewCount = 132,
                calloutCents = 9500L,
                phone = "+1 415 555 0144",
                specialties = listOf("Ductless Mini-Splits", "Smart Thermostats", "Inverter Heat Pumps"),
            ),
            CrewMember(
                id = "crew_carlos",
                name = "Carlos Ramirez",
                roleTitle = "Mission Hydro & Rooter",
                businessName = "Mission Hydro & Rooter",
                city = "Castro, San Francisco",
                streetAddress = "412 Castro St, San Francisco, CA",
                distanceMiles = 1.3,
                typicalRange = "\$195–\$345",
                email = "carlos@sitesight.app",
                primaryTrade = ServiceTrade.PLUMBING,
                secondaryTrades = emptyList(),
                certifications = listOf("Master Plumber", "Trenchless Hydro"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 2,
                etaMinutes = 19,
                firstTimeFixPct = 96,
                hourlyCents = 14200L,
                stockedSkus = listOf("PLM-CPL-075", "PLM-TPR-075"),
                licenseNumber = "CA-PLM-903418",
                rating = 4.8,
                reviewCount = 164,
                calloutCents = 8500L,
                phone = "+1 415 555 0168",
                specialties = listOf("PRV Valves", "Drain Clearing", "Main Shutoff"),
            ),
            CrewMember(
                id = "crew_hannah",
                name = "Hannah Kim",
                roleTitle = "Pacific Heights Panel & EV",
                businessName = "Pacific Heights Panel & EV",
                city = "Pacific Heights, San Francisco",
                streetAddress = "2218 Fillmore St, San Francisco, CA",
                distanceMiles = 1.5,
                typicalRange = "\$235–\$450",
                email = "hannah@sitesight.app",
                primaryTrade = ServiceTrade.ELECTRICAL,
                secondaryTrades = emptyList(),
                certifications = listOf("Master Electrician", "Span Smart Panel"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 18,
                firstTimeFixPct = 96,
                hourlyCents = 15200L,
                stockedSkus = listOf("ELC-GFCI-20", "ELC-BRK-20DF"),
                licenseNumber = "CA-ELC-955102",
                rating = 4.9,
                reviewCount = 118,
                calloutCents = 9900L,
                phone = "+1 415 555 0189",
                specialties = listOf("Subpanel Upgrades", "GFCI Faults", "Lighting Retrofits"),
            ),
            CrewMember(
                id = "crew_leo",
                name = "Leo Gallagher",
                roleTitle = "North Beach Pipe & Gas",
                businessName = "North Beach Pipe & Gas",
                city = "North Beach, San Francisco",
                streetAddress = "618 Columbus Ave, San Francisco, CA",
                distanceMiles = 1.9,
                typicalRange = "\$175–\$310",
                email = "leo@sitesight.app",
                primaryTrade = ServiceTrade.PLUMBING,
                secondaryTrades = emptyList(),
                certifications = listOf("Master Plumber", "Gas Piping"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 22,
                firstTimeFixPct = 95,
                hourlyCents = 13800L,
                stockedSkus = listOf("PLM-CPL-075", "PLM-TPR-075"),
                licenseNumber = "CA-PLM-962310",
                rating = 4.9,
                reviewCount = 141,
                calloutCents = 7900L,
                phone = "+1 415 555 0172",
                specialties = listOf("Gas Lines", "Cast Iron Stacks", "Emergency Shutoffs"),
            ),
            CrewMember(
                id = "crew_samir",
                name = "Samir Haddad",
                roleTitle = "Richmond Bay Heating & Cooling",
                businessName = "Richmond Bay Heating & Cooling",
                city = "Outer Richmond, San Francisco",
                streetAddress = "3810 Geary Blvd, San Francisco, CA",
                distanceMiles = 2.6,
                typicalRange = "\$215–\$395",
                email = "samir@sitesight.app",
                primaryTrade = ServiceTrade.HVAC,
                secondaryTrades = emptyList(),
                certifications = listOf("NATE Hydronic", "EPA 608"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 25,
                firstTimeFixPct = 94,
                hourlyCents = 14000L,
                stockedSkus = listOf("HVAC-CNT-40A", "HVAC-CAP-455"),
                licenseNumber = "CA-HVAC-971104",
                rating = 4.8,
                reviewCount = 109,
                calloutCents = 8500L,
                phone = "+1 415 555 0193",
                specialties = listOf("Wall Furnaces", "Hydronic Boilers", "HEPA Airflow"),
            ),
            CrewMember(
                id = "crew_andre",
                name = "Andre Washington",
                roleTitle = "Potrero Hill Power & Lighting",
                businessName = "Potrero Hill Power & Lighting",
                city = "Potrero Hill, San Francisco",
                streetAddress = "1412 18th St, San Francisco, CA",
                distanceMiles = 1.8,
                typicalRange = "\$210–\$410",
                email = "andre@sitesight.app",
                primaryTrade = ServiceTrade.ELECTRICAL,
                secondaryTrades = emptyList(),
                certifications = listOf("C-10 Electrician", "EV Infrastructure"),
                status = CrewAvailabilityStatus.AVAILABLE,
                activeJobs = 1,
                etaMinutes = 23,
                firstTimeFixPct = 96,
                hourlyCents = 14600L,
                stockedSkus = listOf("ELC-GFCI-20", "ELC-BRK-20DF"),
                licenseNumber = "CA-ELC-978840",
                rating = 4.9,
                reviewCount = 127,
                calloutCents = 8900L,
                phone = "+1 415 555 0198",
                specialties = listOf("Smart Panels", "EV Chargers", "Circuit Tracing"),
            ),
        )
    }
}

data class RankedCrewMember(
    val member: CrewMember,
    val rank: Int,
    val score: Int,
    val tradeMatched: Boolean,
    val matchedSkuCount: Int,
    val badgeLabel: String,
    val rationale: String,
)

data class QuoteItem(
    val id: String = "",
    val customerName: String = "",
    val description: String = "",
    val serviceType: ServiceTrade = ServiceTrade.HVAC,
    val status: String = "draft",
    val totalCents: Long = 0L,
    val laborCents: Long = 0L,
    val currency: String = "USD",
    val disclaimer: String = "Final price confirmed on site before work begins.",
    val estimateSource: String = "hybrid_ai",
    val parts: List<QuotePartItem> = emptyList(),
    val goodCents: Long = 0L,
    val betterCents: Long = 0L,
    val bestCents: Long = 0L,
    val selectedTier: QuoteTierLevel = QuoteTierLevel.BETTER,
    val recommendedCrewId: String? = null,
    val createdAt: String = "",
)

fun formatCentsUsd(cents: Long): String {
    val clamped = cents.coerceAtLeast(0L)
    val dollars = clamped / 100L
    val remainder = clamped % 100L
    val centsPart = if (remainder < 10L) "0$remainder" else "$remainder"
    return "$$dollars.$centsPart"
}

private data class TradeTierCopy(
    val goodSummary: String,
    val betterSummary: String,
    val bestSummary: String,
    val betterAddons: List<String>,
    val bestAddons: List<String>,
)

private fun tierCopyForTrade(trade: ServiceTrade): TradeTierCopy = when (trade) {
    ServiceTrade.HVAC -> TradeTierCopy(
        goodSummary = "Essential code-compliant HVAC fault repair and amp-draw verification.",
        betterSummary = "Targeted repair plus contactor wear kit, coil rinse, and subcooling calibration.",
        bestSummary = "Full electrical and refrigerant reliability overhaul with surge guard.",
        betterAddons = listOf(
            "Preventive contactor/relay wear kit & hard-start protection",
            "Condenser coil rinse & subcooling/superheat check",
        ),
        bestAddons = listOf(
            "ICM voltage/surge monitor & full reliability overhaul",
            "Static pressure balancing & 2-visit seasonal tune-up",
        ),
    )
    ServiceTrade.PLUMBING -> TradeTierCopy(
        goodSummary = "Targeted plumbing leak or valve repair with static pressure test.",
        betterSummary = "Repair plus quarter-turn ball shutoffs, relief valve check, and flush.",
        bestSummary = "Commercial-grade valve and fixture renewal with smart leak shutoff protection.",
        betterAddons = listOf(
            "3/4-inch brass relief/shutoff hardware & dielectric unions",
            "Expansion tank pressure check & flow calibration",
        ),
        bestAddons = listOf(
            "Automatic pan leak shutoff sensor & anode renewal",
            "Whole-home water pressure regulator audit",
        ),
    )
    ServiceTrade.ELECTRICAL -> TradeTierCopy(
        goodSummary = "Essential circuit/breaker repair with calibrated load and polarity test.",
        betterSummary = "Repair plus commercial self-test AFCI/GFCI protection and thermal scan.",
        bestSummary = "Dedicated Type 2 surge protection and full 200A busbar torque service.",
        betterAddons = listOf(
            "Self-test AFCI/GFCI breaker upgrade & torque-calibrated lugs",
            "Thermal infrared scan across adjacent branch circuits",
        ),
        bestAddons = listOf(
            "Whole-panel Type 2 SPD surge arrestor installation",
            "Panel load balancing & safety grounding certification",
        ),
    )
}

/**
 * Computes monotonic Good / Better / Best quote options strictly in integer cents.
 */
fun buildQuoteTiers(
    laborCents: Long,
    partsCents: Long,
    trade: ServiceTrade = ServiceTrade.HVAC,
    partLabels: List<String> = emptyList(),
): List<QuoteTierOption> {
    val cleanLabor = laborCents.coerceAtLeast(0L)
    val cleanParts = partsCents.coerceAtLeast(0L)
    val goodLabor = if (cleanLabor == 0L && cleanParts == 0L) 9500L else cleanLabor
    val goodParts = cleanParts
    val goodTotal = goodLabor + goodParts

    val betterLabor = goodLabor + (goodLabor * 20L) / 100L + 3000L
    val betterParts = goodParts + (goodParts * 15L) / 100L + 6500L
    val betterTotal = betterLabor + betterParts

    val bestLabor = betterLabor + (goodLabor * 25L) / 100L + 5000L
    val bestParts = betterParts + (goodParts * 30L) / 100L + 17000L
    val bestTotal = bestLabor + bestParts

    return assembleTierOptions(
        trade = trade,
        partLabels = partLabels,
        goodLabor = goodLabor,
        goodParts = goodParts,
        goodTotal = goodTotal,
        betterLabor = betterLabor,
        betterParts = betterParts,
        betterTotal = betterTotal,
        bestLabor = bestLabor,
        bestParts = bestParts,
        bestTotal = bestTotal,
    )
}

fun buildQuoteTiers(quote: QuoteItem): List<QuoteTierOption> {
    val partsFromLines = quote.parts.sumOf {
        it.quantity.coerceAtLeast(0).toLong() * it.unitPriceCents.coerceAtLeast(0L)
    }
    val partLabels = quote.parts
        .filter { it.name.isNotBlank() }
        .map { part ->
            val qty = part.quantity.coerceAtLeast(1)
            if (part.sku.isNotBlank()) "${qty}x ${part.name} (${part.sku})" else "${qty}x ${part.name}"
        }

    if (quote.goodCents > 0L) {
        val goodTotal = quote.goodCents.coerceAtLeast(9500L)
        val betterTotal = quote.betterCents.coerceAtLeast(goodTotal + 9500L)
        val bestTotal = quote.bestCents.coerceAtLeast(betterTotal + 14000L)

        val goodParts = if (partsFromLines in 1L..goodTotal) {
            partsFromLines
        } else {
            (goodTotal * 30L) / 100L
        }
        val goodLabor = goodTotal - goodParts

        val betterDelta = betterTotal - goodTotal
        val betterLabor = goodLabor + (betterDelta * 45L) / 100L
        val betterParts = betterTotal - betterLabor

        val bestDelta = bestTotal - betterTotal
        val bestLabor = betterLabor + (bestDelta * 40L) / 100L
        val bestParts = bestTotal - bestLabor

        return assembleTierOptions(
            trade = quote.serviceType,
            partLabels = partLabels,
            goodLabor = goodLabor,
            goodParts = goodParts,
            goodTotal = goodTotal,
            betterLabor = betterLabor,
            betterParts = betterParts,
            betterTotal = betterTotal,
            bestLabor = bestLabor,
            bestParts = bestParts,
            bestTotal = bestTotal,
        )
    }

    val baseParts = if (partsFromLines > 0L) {
        partsFromLines
    } else {
        (quote.totalCents - quote.laborCents).coerceAtLeast(0L)
    }
    val baseLabor = when {
        quote.laborCents > 0L -> quote.laborCents
        quote.totalCents > baseParts -> quote.totalCents - baseParts
        else -> 9500L
    }
    return buildQuoteTiers(
        laborCents = baseLabor,
        partsCents = baseParts,
        trade = quote.serviceType,
        partLabels = partLabels,
    )
}

private fun assembleTierOptions(
    trade: ServiceTrade,
    partLabels: List<String>,
    goodLabor: Long,
    goodParts: Long,
    goodTotal: Long,
    betterLabor: Long,
    betterParts: Long,
    betterTotal: Long,
    bestLabor: Long,
    bestParts: Long,
    bestTotal: Long,
): List<QuoteTierOption> {
    val copy = tierCopyForTrade(trade)
    val baseItems = partLabels.ifEmpty {
        listOf("OEM ${trade.displayLabel} replacement hardware & truck consumables")
    }
    return listOf(
        QuoteTierOption(
            tier = QuoteTierLevel.GOOD,
            title = "Good • Essential Repair",
            badge = "ESSENTIAL FIX",
            totalCents = goodTotal,
            laborCents = goodLabor,
            partsCents = goodParts,
            deltaFromGoodCents = 0L,
            warrantyLabel = "90-Day Parts & Labor Warranty",
            recommended = false,
            summary = copy.goodSummary,
            inclusions = baseItems + "Lockout/Tagout safety isolation & operational verification",
        ),
        QuoteTierOption(
            tier = QuoteTierLevel.BETTER,
            title = "Better • Preventive Bundle",
            badge = "RECOMMENDED",
            totalCents = betterTotal,
            laborCents = betterLabor,
            partsCents = betterParts,
            deltaFromGoodCents = betterTotal - goodTotal,
            warrantyLabel = "1-Year Parts & Labor + Priority Dispatch",
            recommended = true,
            summary = copy.betterSummary,
            inclusions = baseItems + copy.betterAddons,
        ),
        QuoteTierOption(
            tier = QuoteTierLevel.BEST,
            title = "Best • Full System Protection",
            badge = "MAX PROTECTION",
            totalCents = bestTotal,
            laborCents = bestLabor,
            partsCents = bestParts,
            deltaFromGoodCents = bestTotal - goodTotal,
            warrantyLabel = "3-Year Comprehensive Coverage & Annual Tune-Up",
            recommended = false,
            summary = copy.bestSummary,
            inclusions = baseItems + copy.betterAddons + copy.bestAddons,
        ),
    )
}

/**
 * Deterministically scores and orders field technicians by trade match, live availability,
 * travel ETA, urgency readiness, truck SKU stock match, and active workload.
 */
fun rankCrewMembers(
    crew: List<CrewMember>,
    requiredTrade: ServiceTrade,
    urgency: UrgencyLevel = UrgencyLevel.ROUTINE,
    requiredSkus: List<String> = emptyList(),
): List<RankedCrewMember> {
    if (crew.isEmpty()) return emptyList()
    val normalizedSkus = requiredSkus
        .map { it.trim().uppercase() }
        .filter { it.isNotEmpty() }
        .distinct()

    data class ScoredEntry(
        val member: CrewMember,
        val score: Int,
        val isPrimaryMatch: Boolean,
        val isSecondaryMatch: Boolean,
        val matchedSkuCount: Int,
    )

    val scored = crew.map { member ->
        val isPrimary = member.primaryTrade == requiredTrade
        val isSecondary = !isPrimary && member.secondaryTrades.contains(requiredTrade)
        val tradeScore = when {
            isPrimary -> 45
            isSecondary -> 22
            else -> 0
        }
        val availabilityScore = member.status.availabilityPoints
        val safeEta = member.etaMinutes.coerceAtLeast(0)
        val etaScore = (30 - (safeEta / 2)).coerceAtLeast(0)
        val urgencyBonus = when (urgency) {
            UrgencyLevel.EMERGENCY -> when {
                member.status == CrewAvailabilityStatus.AVAILABLE && safeEta <= 20 -> 15
                member.status != CrewAvailabilityStatus.OFF_DUTY && safeEta <= 30 -> 8
                else -> 0
            }
            UrgencyLevel.URGENT -> if (member.status == CrewAvailabilityStatus.AVAILABLE && safeEta <= 25) 8 else 0
            UrgencyLevel.ROUTINE -> 0
        }
        val stockedSet = member.stockedSkus.map { it.trim().uppercase() }.toSet()
        val matchedSkus = normalizedSkus.count { it in stockedSet }
        val stockBonus = when {
            normalizedSkus.isEmpty() -> 0
            matchedSkus == normalizedSkus.size -> 15
            matchedSkus > 0 -> 8
            else -> 0
        }
        val qualityBonus = ((member.firstTimeFixPct.coerceIn(0, 100) - 80).coerceAtLeast(0)) / 2
        val workloadPenalty = (member.activeJobs.coerceAtLeast(0) * 8).coerceAtMost(24)
        val totalScore = (tradeScore + availabilityScore + etaScore + urgencyBonus + stockBonus + qualityBonus - workloadPenalty)
            .coerceAtLeast(0)

        ScoredEntry(
            member = member,
            score = totalScore,
            isPrimaryMatch = isPrimary,
            isSecondaryMatch = isSecondary,
            matchedSkuCount = matchedSkus,
        )
    }.sortedWith(
        compareByDescending<ScoredEntry> { it.score }
            .thenByDescending { it.member.status.availabilityPoints }
            .thenBy { it.member.etaMinutes.coerceAtLeast(0) }
            .thenBy { it.member.activeJobs.coerceAtLeast(0) }
            .thenBy { it.member.hourlyCents.coerceAtLeast(0L) }
            .thenBy { it.member.id },
    )

    return scored.mapIndexed { index, entry ->
        val rank = index + 1
        val tradeNote = when {
            entry.isPrimaryMatch -> "Primary ${requiredTrade.displayLabel}"
            entry.isSecondaryMatch -> "Cross-trained ${requiredTrade.displayLabel}"
            else -> "${entry.member.primaryTrade.displayLabel} backup"
        }
        val stockNote = if (normalizedSkus.isNotEmpty()) {
            " • ${entry.matchedSkuCount}/${normalizedSkus.size} SKU stocked"
        } else {
            ""
        }
        val badge = if (rank == 1) {
            "Recommended • ${entry.member.name} (${entry.member.etaMinutes.coerceAtLeast(0)}m ETA)"
        } else {
            "#$rank • ${entry.member.name} (${entry.member.etaMinutes.coerceAtLeast(0)}m ETA)"
        }
        val rationale = "$tradeNote • ${entry.member.status.displayLabel} • ${entry.member.etaMinutes.coerceAtLeast(0)}m ETA$stockNote"

        RankedCrewMember(
            member = entry.member,
            rank = rank,
            score = entry.score,
            tradeMatched = entry.isPrimaryMatch || entry.isSecondaryMatch,
            matchedSkuCount = entry.matchedSkuCount,
            badgeLabel = badge,
            rationale = rationale,
        )
    }
}

data class InventoryStockItem(
    val id: String = "",
    val name: String = "",
    val sku: String = "",
    val quantity: Int = 0,
    val serviceType: ServiceTrade = ServiceTrade.HVAC,
    val unitPriceCents: Long = 0L,
)

data class TelemetryRecord(
    val id: String = "",
    val source: String = HybridResultMeta.SOURCE_ON_DEVICE,
    val platform: String = "android",
    val task: String = "",
    val model: String = "",
    val latencyMs: Long = 0L,
    val mode: String = "prefer_on_device",
    val totalTokens: Int? = null,
    val createdAt: String = "",
)

/**
 * Pure Kotlin JSON parser, complexity escalator, & deterministic pre-flight PII redactor so unit
 * tests run directly on the JVM without relying on Android `org.json` runtime stubs.
 */
object SiteSightJsonParser {

    const val DEFAULT_COMPLEX_PROMPT_CHAR_THRESHOLD = 1200

    private val gateCodeRegex = Regex(
        """(?i)\b(gate(?:\s*code)?|door\s*code|lockbox(?:\s*code)?|keypad|entry\s*code)\b(?:\s*(?:is|:|#|=)\s*|\s+)([*#]?\d{3,8}[*#]?)""",
    )
    private val alarmPinRegex = Regex(
        """(?i)\b(alarm(?:\s*pin|\s*code)?|pin(?:\s*code)?|passcode|security\s*code)\b(?:\s*(?:is|:|#|=)\s*|\s+)([*#]?\d{4,8}[*#]?)""",
    )
    private val cardNumberRegex = Regex("""\b(?:\d[ -]*?){13,19}\b""")
    private val ssnRegex = Regex("""\b\d{3}-\d{2}-\d{4}\b""")
    private val emailRegex = Regex("""\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b""")
    private val phoneRegex = Regex("""(?<!\d)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}(?!\d)""")

    fun scrubSensitiveInfo(text: String): String {
        if (text.isBlank()) return text
        var result = text
        result = gateCodeRegex.replace(result) { match ->
            "${match.groupValues[1]}: [REDACTED_GATE_CODE]"
        }
        result = alarmPinRegex.replace(result) { match ->
            "${match.groupValues[1]}: [REDACTED_ALARM_PIN]"
        }
        result = ssnRegex.replace(result, "[REDACTED_SSN]")
        result = cardNumberRegex.replace(result) { match ->
            val digits = match.value.count { it.isDigit() }
            if (digits in 13..19) "[REDACTED_CARD]" else match.value
        }
        result = emailRegex.replace(result, "[REDACTED_EMAIL]")
        result = phoneRegex.replace(result, "[REDACTED_PHONE]")
        return result
    }

    /**
     * Smart Document Complexity Escalator:
     * - `<= thresholdChars` (default 1200) -> `PREFER_ON_DEVICE` when online (`ONLY_ON_DEVICE` when offline).
     * - `> thresholdChars` -> `PREFER_IN_CLOUD` when online, or chunked `ONLY_ON_DEVICE` when offline.
     * - Honors strict `ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` overrides when explicitly requested.
     */
    fun selectEscalationRoute(
        documentText: String,
        thresholdChars: Int = DEFAULT_COMPLEX_PROMPT_CHAR_THRESHOLD,
        isOffline: Boolean = false,
        requestedMode: HybridModeOption? = null,
    ): EscalationDecision {
        val effectiveThreshold = if (thresholdChars > 0) thresholdChars else DEFAULT_COMPLEX_PROMPT_CHAR_THRESHOLD
        val charCount = documentText.trim().length
        val exceedsThreshold = charCount > effectiveThreshold

        if (requestedMode == HybridModeOption.ONLY_ON_DEVICE) {
            return EscalationDecision(
                mode = HybridModeOption.ONLY_ON_DEVICE,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = false,
                requiresOfflineChunking = exceedsThreshold,
                reason = if (exceedsThreshold) {
                    "Locked to ONLY_ON_DEVICE ($charCount > $effectiveThreshold chars) -> chunking for Gemini Nano."
                } else {
                    "Locked to ONLY_ON_DEVICE ($charCount <= $effectiveThreshold chars) -> local Gemini Nano."
                },
            )
        }

        if (requestedMode == HybridModeOption.ONLY_IN_CLOUD) {
            return EscalationDecision(
                mode = HybridModeOption.ONLY_IN_CLOUD,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = true,
                requiresOfflineChunking = false,
                reason = "Locked to ONLY_IN_CLOUD ($charCount chars) -> Cloud Gemini.",
            )
        }

        return when {
            isOffline && exceedsThreshold -> EscalationDecision(
                mode = HybridModeOption.ONLY_ON_DEVICE,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = false,
                requiresOfflineChunking = true,
                reason = "Dead-Zone offline ($charCount > $effectiveThreshold chars) -> chunked ONLY_ON_DEVICE via Gemini Nano.",
            )
            isOffline -> EscalationDecision(
                mode = HybridModeOption.ONLY_ON_DEVICE,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = false,
                requiresOfflineChunking = false,
                reason = "Dead-Zone offline ($charCount <= $effectiveThreshold chars) -> ONLY_ON_DEVICE via Gemini Nano.",
            )
            exceedsThreshold -> EscalationDecision(
                mode = HybridModeOption.PREFER_IN_CLOUD,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = true,
                requiresOfflineChunking = false,
                reason = "Complex manual ($charCount > $effectiveThreshold chars) -> escalated to PREFER_IN_CLOUD.",
            )
            else -> EscalationDecision(
                mode = HybridModeOption.PREFER_ON_DEVICE,
                charCount = charCount,
                thresholdChars = effectiveThreshold,
                escalatedToCloud = false,
                requiresOfflineChunking = false,
                reason = "Compact note ($charCount <= $effectiveThreshold chars) -> routed to PREFER_ON_DEVICE.",
            )
        }
    }

    fun chunkDocumentForOnDevice(
        documentText: String,
        maxChunkChars: Int = 1000,
    ): List<String> {
        val trimmed = documentText.trim()
        if (trimmed.isEmpty()) return emptyList()
        val safeLimit = maxChunkChars.coerceAtLeast(200)
        if (trimmed.length <= safeLimit) return listOf(trimmed)

        val chunks = mutableListOf<String>()
        var index = 0
        while (index < trimmed.length) {
            val tentativeEnd = (index + safeLimit).coerceAtMost(trimmed.length)
            val splitAt = if (tentativeEnd < trimmed.length) {
                val newlineIdx = trimmed.lastIndexOf('\n', tentativeEnd)
                val spaceIdx = trimmed.lastIndexOf(' ', tentativeEnd)
                when {
                    newlineIdx > index + safeLimit / 2 -> newlineIdx
                    spaceIdx > index + safeLimit / 2 -> spaceIdx
                    else -> tentativeEnd
                }
            } else {
                tentativeEnd
            }
            val slice = trimmed.substring(index, splitAt).trim()
            if (slice.isNotEmpty()) {
                chunks.add(slice)
            }
            index = if (splitAt <= index) tentativeEnd else splitAt
            while (index < trimmed.length && trimmed[index].isWhitespace()) index++
        }
        return chunks
    }

    fun parseTriage(
        text: String,
        meta: HybridResultMeta = HybridResultMeta(
            source = HybridResultMeta.SOURCE_ON_DEVICE,
            model = "gemini-nano-aicore",
            latencyMs = 0L,
        ),
    ): TriageOutput? {
        val obj = extractJsonObject(text) ?: return null
        val rawService = (obj["service_type"] ?: obj["service"] ?: obj["trade"]) as? String
        val rawUrgency = obj["urgency"] as? String
        val summary = (obj["summary"] as? String)?.trim().orEmpty()
        if (summary.isBlank()) return null
        val nextStep = ((obj["recommended_next_step"] ?: obj["next_step"] ?: obj["action"]) as? String)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: "Dispatch technician with standard diagnostic kit."
        return TriageOutput(
            serviceType = ServiceTrade.fromWire(rawService),
            urgency = UrgencyLevel.fromWire(rawUrgency),
            summary = summary,
            recommendedNextStep = nextStep,
            meta = meta,
        )
    }

    fun parseFieldNote(
        text: String,
        meta: HybridResultMeta = HybridResultMeta(
            source = HybridResultMeta.SOURCE_ON_DEVICE,
            model = "gemini-nano-aicore",
            latencyMs = 0L,
        ),
        originalRedacted: String = "",
    ): FieldNoteOutput? {
        val obj = extractJsonObject(text) ?: return null
        val equipment = (obj["equipment"] as? String)?.trim().orEmpty()
        val summary = ((obj["customer_summary"] ?: obj["summary"]) as? String)?.trim().orEmpty()
        if (equipment.isBlank() && summary.isBlank()) return null

        val parts = toStringList(obj["parts_needed"] ?: obj["parts"], delimiter = ',')
        val redacted = (obj["redacted_text"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            ?: originalRedacted

        return FieldNoteOutput(
            equipment = equipment.ifBlank { "Service Equipment" },
            trade = ServiceTrade.fromWire((obj["trade"] ?: obj["service_type"]) as? String),
            urgency = UrgencyLevel.fromWire(obj["urgency"] as? String),
            partsNeeded = parts,
            customerSummary = summary.ifBlank { equipment },
            redactedText = scrubSensitiveInfo(redacted),
            meta = meta,
        )
    }

    fun parseVisionDiagnosis(
        text: String,
        meta: HybridResultMeta = HybridResultMeta(
            source = HybridResultMeta.SOURCE_IN_CLOUD,
            model = "gemini-3.5-flash",
            latencyMs = 0L,
        ),
    ): VisionDiagnosis? {
        val obj = extractJsonObject(text) ?: return null
        val equipment = (obj["equipment"] as? String)?.trim().orEmpty()
        val issue = (obj["issue"] as? String)?.trim().orEmpty()
        if (equipment.isBlank() || issue.isBlank()) return null

        val uncertainty = (obj["uncertainty"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            ?: "Confirm exact nameplate rating and amperage on site."

        val actions = toStringList(obj["recommended_actions"] ?: obj["actions"], delimiter = ';')
            .ifEmpty { listOf("Verify power isolation and inspect component condition.") }

        val good = toCents(obj["estimated_good_cents"], defaultCents = 19500L)
        val better = toCents(obj["estimated_better_cents"], defaultCents = 34500L)
        val best = toCents(obj["estimated_best_cents"], defaultCents = 59000L)
        val reviewRequired = (obj["review_required"] as? Boolean) ?: true

        return VisionDiagnosis(
            equipment = equipment,
            issue = issue,
            uncertainty = uncertainty,
            recommendedActions = actions,
            estimatedGoodCents = good,
            estimatedBetterCents = better,
            estimatedBestCents = best,
            reviewRequired = reviewRequired,
            meta = meta,
        )
    }

    fun parseManualAnalysis(
        text: String,
        decision: EscalationDecision,
        meta: HybridResultMeta = HybridResultMeta(
            source = if (decision.escalatedToCloud) HybridResultMeta.SOURCE_IN_CLOUD else HybridResultMeta.SOURCE_ON_DEVICE,
            model = if (decision.escalatedToCloud) "gemini-3.5-flash" else "gemini-nano-aicore",
            latencyMs = 0L,
        ),
    ): ManualAnalysisOutput? {
        val obj = extractJsonObject(text) ?: return null
        val title = ((obj["title"] ?: obj["equipment"]) as? String)?.trim().orEmpty()
        val findings = toStringList(obj["key_findings"] ?: obj["findings"], delimiter = ';')
        val warnings = toStringList(obj["safety_warnings"] ?: obj["warnings"], delimiter = ';')
        val procedure = toStringList(obj["recommended_procedure"] ?: obj["procedure"] ?: obj["steps"], delimiter = ';')
        if (title.isBlank() && findings.isEmpty() && procedure.isEmpty()) return null

        return ManualAnalysisOutput(
            title = title.ifBlank { "Service Manual Analysis" },
            trade = ServiceTrade.fromWire((obj["trade"] ?: obj["service_type"]) as? String),
            keyFindings = findings,
            safetyWarnings = warnings,
            recommendedProcedure = procedure,
            decision = decision,
            meta = meta,
        )
    }

    private fun toStringList(raw: Any?, delimiter: Char): List<String> {
        return when (raw) {
            is List<*> -> raw.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }
            is String -> raw.split(delimiter).mapNotNull { it.trim().takeIf { s -> s.isNotEmpty() } }
            else -> emptyList()
        }
    }

    private fun toCents(raw: Any?, defaultCents: Long): Long {
        return when (raw) {
            is Long -> raw.coerceAtLeast(0L)
            is Int -> raw.toLong().coerceAtLeast(0L)
            is Double -> raw.toLong().coerceAtLeast(0L)
            is String -> raw.trim().toDoubleOrNull()?.toLong()?.coerceAtLeast(0L) ?: defaultCents
            else -> defaultCents
        }
    }

    internal fun extractJsonObject(raw: String): Map<String, Any?>? {
        val cleaned = raw
            .replace("```json", "", ignoreCase = true)
            .replace("```", "")
            .trim()
        val start = cleaned.indexOf('{')
        val end = cleaned.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        val slice = cleaned.substring(start, end + 1)
        return try {
            val parser = MiniJsonParser(slice)
            parser.parseObject()
        } catch (_: Throwable) {
            null
        }
    }

    private class MiniJsonParser(private val src: String) {
        private var pos = 0

        fun parseObject(): Map<String, Any?> {
            skipWhitespace()
            expect('{')
            val map = linkedMapOf<String, Any?>()
            skipWhitespace()
            if (peek() == '}') {
                pos++
                return map
            }
            while (pos < src.length) {
                skipWhitespace()
                val key = parseString()
                skipWhitespace()
                expect(':')
                skipWhitespace()
                val value = parseValue()
                map[key] = value
                skipWhitespace()
                when (peek()) {
                    ',' -> pos++
                    '}' -> {
                        pos++
                        return map
                    }
                    else -> throw IllegalArgumentException("Expected ',' or '}' at $pos")
                }
            }
            return map
        }

        private fun parseArray(): List<Any?> {
            expect('[')
            val list = mutableListOf<Any?>()
            skipWhitespace()
            if (peek() == ']') {
                pos++
                return list
            }
            while (pos < src.length) {
                skipWhitespace()
                list.add(parseValue())
                skipWhitespace()
                when (peek()) {
                    ',' -> pos++
                    ']' -> {
                        pos++
                        return list
                    }
                    else -> throw IllegalArgumentException("Expected ',' or ']' at $pos")
                }
            }
            return list
        }

        private fun parseValue(): Any? {
            skipWhitespace()
            return when (val ch = peek()) {
                '{' -> parseObject()
                '[' -> parseArray()
                '"' -> parseString()
                't', 'f' -> parseBoolean()
                'n' -> parseNull()
                '-', in '0'..'9' -> parseNumber()
                else -> throw IllegalArgumentException("Unexpected char '$ch' at $pos")
            }
        }

        private fun parseString(): String {
            expect('"')
            val sb = StringBuilder()
            while (pos < src.length) {
                val ch = src[pos++]
                when (ch) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (pos >= src.length) break
                        val esc = src[pos++]
                        when (esc) {
                            '"', '\\', '/' -> sb.append(esc)
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (pos + 4 <= src.length) {
                                    val hex = src.substring(pos, pos + 4)
                                    pos += 4
                                    sb.append(hex.toInt(16).toChar())
                                }
                            }
                            else -> sb.append(esc)
                        }
                    }
                    else -> sb.append(ch)
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun parseBoolean(): Boolean {
            return if (src.startsWith("true", pos)) {
                pos += 4
                true
            } else if (src.startsWith("false", pos)) {
                pos += 5
                false
            } else {
                throw IllegalArgumentException("Invalid boolean at $pos")
            }
        }

        private fun parseNull(): Any? {
            if (src.startsWith("null", pos)) {
                pos += 4
                return null
            }
            throw IllegalArgumentException("Invalid null at $pos")
        }

        private fun parseNumber(): Number {
            val start = pos
            if (peek() == '-') pos++
            while (pos < src.length && (src[pos].isDigit() || src[pos] == '.' || src[pos] == 'e' || src[pos] == 'E' || src[pos] == '+' || src[pos] == '-')) {
                if ((src[pos] == '+' || src[pos] == '-') && src[pos - 1] != 'e' && src[pos - 1] != 'E') break
                pos++
            }
            val token = src.substring(start, pos)
            return if (token.contains('.') || token.contains('e', ignoreCase = true)) {
                token.toDouble()
            } else {
                token.toLong()
            }
        }

        private fun skipWhitespace() {
            while (pos < src.length && src[pos].isWhitespace()) pos++
        }

        private fun peek(): Char = if (pos < src.length) src[pos] else '\u0000'

        private fun expect(expected: Char) {
            if (pos >= src.length || src[pos] != expected) {
                throw IllegalArgumentException("Expected '$expected' at $pos")
            }
            pos++
        }
    }
}
