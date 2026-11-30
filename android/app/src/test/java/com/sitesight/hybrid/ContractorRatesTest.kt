package com.sitesight.hybrid

import com.sitesight.hybrid.model.ContractorOnboardingInput
import com.sitesight.hybrid.model.ContractorProfiles
import com.sitesight.hybrid.model.ContractorRatesEdit
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.RateItem
import com.sitesight.hybrid.model.RateItems
import com.sitesight.hybrid.model.RateUnit
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.toWireMap
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ContractorRatesTest {

    private fun contractText(): String {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        var contract: File? = null
        while (dir != null && contract == null) {
            contract = File(dir, "tools/client-flow-contract.json").takeIf { it.isFile }
            dir = dir.parentFile
        }
        assertNotNull("tools/client-flow-contract.json not found", contract)
        return contract!!.readText()
    }

    private fun section(text: String, key: String): String = text.substringAfter("\"$key\"")

    private fun item(label: String, cents: Long, unit: RateUnit) = RateItem("rate_1_0", label, cents, unit)

    @Test
    fun displayFormatsMatchTheContract() {
        assertEquals("\$120", RateItems.display(item("Outlet", 12000L, RateUnit.FLAT)))
        assertEquals("\$95/hr", RateItems.display(item("Labor", 9500L, RateUnit.PER_HOUR)))
        assertEquals("from \$650", RateItems.display(item("EV charger", 65000L, RateUnit.STARTING_AT)))
        assertEquals("\$129.50", RateItems.display(item("Tune-up", 12950L, RateUnit.FLAT)))
        assertEquals("from \$1,800", RateItems.display(item("Panel", 180000L, RateUnit.STARTING_AT)))
        assertEquals("\$0", RateItems.dollars(-5L))
        val displayLine = Regex("\"display\"\\s*:\\s*\"([^\"]+)\"").find(section(contractText(), "rate_items"))?.groupValues?.get(1).orEmpty()
        listOf("'\$120'", "'\$95/hr'", "'from \$650'").forEach { assertTrue("contract display mentions $it", displayLine.contains(it)) }
    }

    @Test
    fun dollarInputParsesToCents() {
        assertEquals(9500L, RateItems.parseDollars("95"))
        assertEquals(9550L, RateItems.parseDollars("95.5"))
        assertEquals(9505L, RateItems.parseDollars("\$95.05"))
        assertEquals(120000L, RateItems.parseDollars("1,200"))
        assertEquals(0L, RateItems.parseDollars("0"))
        assertNull(RateItems.parseDollars(""))
        assertNull(RateItems.parseDollars("abc"))
        assertNull(RateItems.parseDollars("-5"))
        assertNull(RateItems.parseDollars("9.999"))
        assertEquals("95", RateItems.dollarsInput(9500L))
        assertEquals("95.50", RateItems.dollarsInput(9550L))
    }

    @Test
    fun serviceSuggestionsMatchTheContractFile() {
        val block = section(contractText(), "service_suggestions")
        val entry = Regex("\\{\\s*\"label\"\\s*:\\s*\"([^\"]+)\"\\s*,\\s*\"price_cents\"\\s*:\\s*(\\d+)\\s*,\\s*\"unit\"\\s*:\\s*\"([^\"]+)\"\\s*\\}")
        ServiceTrade.entries.forEach { trade ->
            val array = Regex("\"${trade.wireValue}\"\\s*:\\s*\\[(.*?)\\]", RegexOption.DOT_MATCHES_ALL).find(block)?.groupValues?.get(1).orEmpty()
            val expected = entry.findAll(array).map { Triple(it.groupValues[1], it.groupValues[2].toLong(), it.groupValues[3]) }.toList()
            assertTrue("contract lists services for ${trade.wireValue}", expected.isNotEmpty())
            val actual = RateItems.suggestions(trade).map { Triple(it.label, it.priceCents, it.unit.wireValue) }
            assertEquals(expected, actual)
        }
    }

    @Test
    fun specialtySuggestionsAndDefaultRatesMatchTheContractFile() {
        val text = contractText()
        val specialties = section(text, "specialty_suggestions")
        val rates = section(text, "trade_default_rates_cents")
        ServiceTrade.entries.forEach { trade ->
            val array = Regex("\"${trade.wireValue}\"\\s*:\\s*\\[([^\\]]*)\\]").find(specialties)?.groupValues?.get(1).orEmpty()
            val labels = Regex("\"([^\"]+)\"").findAll(array).map { it.groupValues[1] }.toList()
            assertEquals(labels, ContractorProfiles.specialtySuggestions(trade))
            val pair = Regex("\"${trade.wireValue}\"\\s*:\\s*\\{\\s*\"callout\"\\s*:\\s*(\\d+)\\s*,\\s*\"hourly\"\\s*:\\s*(\\d+)").find(rates)
            assertNotNull(pair)
            val defaults = ContractorProfiles.defaultRates(trade)
            assertEquals(pair!!.groupValues[1].toLong(), defaults.calloutCents)
            assertEquals(pair.groupValues[2].toLong(), defaults.hourlyCents)
        }
        val max = Regex("\"max\"\\s*:\\s*(\\d+)").find(section(text, "rate_items"))?.groupValues?.get(1)?.toInt()
        assertEquals(max, RateItems.MAX_ITEMS)
    }

    @Test
    fun typicalRangeRoundsPerTheRule() {
        assertEquals("\$234–\$379", ContractorProfiles.typicalRange(8900L, 14500L))
        assertEquals("\$254–\$409", ContractorProfiles.typicalRange(9900L, 15500L))
        assertEquals("\$185–\$281", ContractorProfiles.typicalRange(8950L, 9550L))
        assertEquals("\$1–\$1", ContractorProfiles.typicalRange(50L, 0L))
    }

    @Test
    fun rateItemValidationEnforcesLimits() {
        assertNull(RateItems.validate(item("A", 0L, RateUnit.FLAT)))
        assertNull(RateItems.validate(item("x".repeat(60), RateItems.PRICE_MAX_CENTS, RateUnit.FLAT)))
        assertNotNull(RateItems.validate(item("  ", 100L, RateUnit.FLAT)))
        assertNotNull(RateItems.validate(item("x".repeat(61), 100L, RateUnit.FLAT)))
        assertNotNull(RateItems.validate(item("A", -1L, RateUnit.FLAT)))
        assertNotNull(RateItems.validate(item("A", RateItems.PRICE_MAX_CENTS + 1, RateUnit.FLAT)))
        assertNull(RateItems.validateList(List(12) { item("Job $it", 100L, RateUnit.FLAT) }))
        assertNotNull(RateItems.validateList(List(13) { item("Job $it", 100L, RateUnit.FLAT) }))
        assertEquals("rate_1700000000000_3", RateItems.newId(1700000000000L, 3))
        val made = RateItems.newItem("  Drain  ", 99_000_000L, RateUnit.STARTING_AT, 5L, 1)
        assertEquals("rate_5_1", made.id)
        assertEquals("Drain", made.label)
        assertEquals(RateItems.PRICE_MAX_CENTS, made.priceCents)
    }

    @Test
    fun profileValidationEnforcesLimits() {
        val ok = ContractorOnboardingInput(businessName = "Acme", trade = ServiceTrade.HVAC, name = "Sam")
        assertNull(ContractorProfiles.validate(ok))
        assertNull(ContractorProfiles.validate(ok.copy(yearsExperience = 0, bio = "b".repeat(280), licenseNumber = "L".repeat(40), typicalRange = "r".repeat(40))))
        assertNotNull(ContractorProfiles.validate(ok.copy(yearsExperience = 61)))
        assertNotNull(ContractorProfiles.validate(ok.copy(yearsExperience = -1)))
        assertNotNull(ContractorProfiles.validate(ok.copy(bio = "b".repeat(281))))
        assertNotNull(ContractorProfiles.validate(ok.copy(licenseNumber = "L".repeat(41))))
        assertNotNull(ContractorProfiles.validate(ok.copy(typicalRange = "r".repeat(41))))
        assertNotNull(ContractorProfiles.validate(ok.copy(specialties = List(7) { "S$it" })))
        assertNotNull(ContractorProfiles.validate(ok.copy(rateItems = List(13) { item("Job $it", 100L, RateUnit.FLAT) })))
        assertNotNull(ContractorProfiles.validate(ok.copy(calloutCents = RateItems.PRICE_MAX_CENTS + 1)))
        assertNotNull(ContractorProfiles.validate(ok.copy(businessName = "b".repeat(121))))
        val edit = ContractorProfiles.ratesEditFor(CrewMember.defaultRoster().first())
        assertNull(ContractorProfiles.validateRates(edit))
        assertNotNull(ContractorProfiles.validateRates(edit.copy(hourlyCents = -1L)))
    }

    @Test
    fun specialtyToggleCapsAtSix() {
        var picked = emptyList<String>()
        ContractorProfiles.specialtySuggestions(ServiceTrade.PLUMBING).forEach { picked = ContractorProfiles.toggleSpecialty(picked, it) }
        assertEquals(ContractorProfiles.SPECIALTIES_MAX, picked.size)
        picked = ContractorProfiles.toggleSpecialty(picked, "leak repair")
        assertFalse(picked.contains("Leak repair"))
        assertEquals(5, picked.size)
    }

    @Test
    fun buildWritesEveryProfileFieldIncludingRates() {
        val items = listOf(RateItems.newItem("Drain clearing", 15000L, RateUnit.FLAT, 42L, 0))
        val draft = ContractorProfiles.build(
            uid = "AbCdEfGhIjKlMnOp",
            email = "pro@example.com",
            displayName = "Google Name",
            input = ContractorOnboardingInput(
                businessName = "Rivera Plumbing",
                trade = ServiceTrade.PLUMBING,
                name = "Jamie Rivera",
                yearsExperience = 12,
                licenseNumber = "CA-PLM-1",
                specialties = listOf("Leak repair", "Toilets"),
                calloutCents = 10000L,
                hourlyCents = 12000L,
                rateItems = items,
            ),
            nowIso = "2026-11-27T10:00:00Z",
        )
        assertEquals("pro_AbCdEfGhIjKl", draft.id)
        assertEquals("Jamie Rivera", draft.fields["name"])
        assertEquals("San Francisco", draft.fields["city"])
        assertEquals(12, draft.fields["years_experience"])
        assertEquals("CA-PLM-1", draft.fields["license_number"])
        assertEquals(10000L, draft.fields["callout_cents"])
        assertEquals("\$220–\$340", draft.fields["typical_range"])
        assertEquals(listOf("Leak repair", "Toilets"), draft.fields["specialties"])
        assertEquals(
            listOf(mapOf("id" to "rate_42_0", "label" to "Drain clearing", "price_cents" to 15000L, "unit" to "flat")),
            draft.fields["rate_items"],
        )
        assertEquals("AbCdEfGhIjKlMnOp", draft.fields["owner_uid"])
        assertEquals("2026-11-27T10:00:00Z", draft.fields["created_at"])
        assertEquals(draft.crewMember, ContractorProfiles.fromWire(draft.id, draft.fields))
    }

    @Test
    fun sampleProsRoundTripThroughTheWireMap() {
        CrewMember.defaultRoster().forEach { pro ->
            val withRates = pro.copy(yearsExperience = 9, rateItems = RateItems.suggestions(pro.primaryTrade))
            assertEquals(pro, ContractorProfiles.fromWire(pro.id, pro.toWireMap("2026-11-27T10:00:00Z")))
            assertEquals(withRates, ContractorProfiles.fromWire(pro.id, withRates.toWireMap("2026-11-27T10:00:00Z")))
        }
    }

    @Test
    fun applyRatesKeepsTheRestOfTheProfile() {
        val devon = CrewMember.defaultRoster().first { it.id == "crew_devon" }
        val edit = ContractorRatesEdit(
            calloutCents = 12000L,
            hourlyCents = 16000L,
            typicalRange = " ",
            rateItems = listOf(item(" Panel upgrade ", 180000L, RateUnit.STARTING_AT), item("   ", 100L, RateUnit.FLAT)),
            bio = "  Licensed electrician.  ",
            specialties = listOf("EV chargers", "EV chargers"),
        )
        val updated = ContractorProfiles.applyRates(devon, edit)
        assertEquals("\$280–\$440", updated.typicalRange)
        assertEquals(listOf("Panel upgrade"), updated.rateItems.map { it.label })
        assertEquals("Licensed electrician.", updated.bio)
        assertEquals(listOf("EV chargers"), updated.specialties)
        assertEquals(devon.certifications, updated.certifications)
        assertEquals(devon.licenseNumber, updated.licenseNumber)
        val wire = updated.toWireMap("2026-11-27T10:00:00Z")
        listOf("name", "business_name", "trade", "callout_cents", "hourly_cents", "typical_range", "rate_items", "bio", "specialties", "certifications", "updated_at")
            .forEach { assertTrue("missing $it", wire.containsKey(it)) }
    }

    @Test
    fun parseToleratesMissingAndInvalidEntries() {
        val raw = listOf(
            mapOf("id" to "rate_1_0", "label" to "Drain clearing", "price_cents" to 15000L, "unit" to "flat"),
            mapOf("label" to "No id", "price_cents" to 12.0, "unit" to "per_hour"),
            mapOf("id" to "bad_unit", "label" to "Thing", "price_cents" to 100L, "unit" to "weekly"),
            mapOf("id" to "blank", "label" to "  ", "price_cents" to 100L, "unit" to "flat"),
            mapOf("id" to "no_price", "label" to "Thing", "unit" to "flat"),
            mapOf("id" to "huge", "label" to "y".repeat(80), "price_cents" to 99_999_999_999L, "unit" to "starting_at"),
            mapOf("id" to "neg", "label" to "Neg", "price_cents" to -40L, "unit" to "flat"),
            "not a map",
            null,
        )
        val parsed = RateItems.parse(raw)
        assertEquals(listOf("rate_1_0", "rate_0_1", "huge", "neg"), parsed.map { it.id })
        assertEquals(RateUnit.PER_HOUR, parsed[1].unit)
        assertEquals(12L, parsed[1].priceCents)
        assertEquals(RateItems.LABEL_MAX, parsed[2].label.length)
        assertEquals(RateItems.PRICE_MAX_CENTS, parsed[2].priceCents)
        assertEquals(0L, parsed[3].priceCents)
        assertEquals(emptyList<RateItem>(), RateItems.parse("nope"))
        assertEquals(emptyList<RateItem>(), RateItems.parse(null))
        val many = List(20) { mapOf("label" to "Job $it", "price_cents" to 100L, "unit" to "flat") }
        assertEquals(RateItems.MAX_ITEMS, RateItems.parse(many).size)
    }

    @Test
    fun fromWireToleratesSparseDocsAndClampsYears() {
        assertNull(ContractorProfiles.fromWire("x", mapOf("trade" to "hvac")))
        val sparse = ContractorProfiles.fromWire(
            "pro_abc",
            mapOf(
                "name" to "Sam",
                "years_experience" to 99L,
                "rate_items" to "garbage",
                "rating" to 5L,
                "callout_cents" to 8900.0,
                "specialties" to listOf("A", "", null),
            ),
        )
        assertNotNull(sparse)
        assertEquals(60, sparse!!.yearsExperience)
        assertEquals(emptyList<RateItem>(), sparse.rateItems)
        assertEquals(5.0, sparse.rating, 0.0)
        assertEquals(8900L, sparse.calloutCents)
        assertEquals(listOf("A"), sparse.specialties)
        assertEquals(0, ContractorProfiles.fromWire("p", mapOf("name" to "N", "years_experience" to -3L))!!.yearsExperience)
        assertNull(ContractorProfiles.fromWire("p", mapOf("name" to "N"))!!.yearsExperience)
    }

    @Test
    fun businessAddress_showsCustomersOnlyTheCity() {
        assertEquals("San Francisco, CA", ContractorProfiles.cityFromAddress("2415 Valencia St, San Francisco, CA 94110"))
        assertEquals("Oakland", ContractorProfiles.cityFromAddress("18 Main Street, Oakland"))
        assertEquals("San Francisco", ContractorProfiles.cityFromAddress("418 Willow Glen Way"))
        val draft = ContractorProfiles.build(
            uid = "u123456789012345",
            email = "a@b.co",
            displayName = "A",
            input = ContractorOnboardingInput(
                businessName = "B",
                trade = ServiceTrade.HVAC,
                address = "2415 Valencia St, San Francisco, CA 94110",
            ),
            nowIso = "2026-11-27T10:00:00Z",
        )
        assertEquals("San Francisco, CA", draft.crewMember.city)
        assertEquals("2415 Valencia St, San Francisco, CA 94110", draft.crewMember.streetAddress)
    }
}
