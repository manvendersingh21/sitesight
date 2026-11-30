package com.sitesight.hybrid

import com.sitesight.hybrid.ai.isAppCheckRejection
import com.sitesight.hybrid.model.ContractorOnboardingInput
import com.sitesight.hybrid.model.ContractorProfiles
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.DevAccounts
import com.sitesight.hybrid.model.DevLoginResult
import com.sitesight.hybrid.model.ServiceRequestRules
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.mergeRosterWithDefaults
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AuthAndOnboardingTest {

    private fun accepted(handle: String, pin: String): DevLoginResult.Accepted {
        val result = DevAccounts.resolve(handle, pin)
        assertTrue("expected $handle to be accepted but got $result", result is DevLoginResult.Accepted)
        return result as DevLoginResult.Accepted
    }

    @Test
    fun devLoginAcceptsKnownHandleWithPin() {
        val result = accepted("leo", "0000")
        assertEquals("crew_leo", result.account.contractorId)
        assertEquals("leo@sitesight.app", result.email)
        assertEquals("SiteSight2026!", result.firebasePassword)
    }

    @Test
    fun devLoginAcceptsEmailFormCaseInsensitively() {
        val result = accepted("  Leo@SiteSight.app ", "0000")
        assertEquals("crew_leo", result.account.contractorId)
        assertEquals("leo@sitesight.app", result.email)
        assertEquals("crew_andre", accepted("ANDRE", "0000").account.contractorId)
    }

    @Test
    fun devLoginRejectsWrongPin() {
        val result = DevAccounts.resolve("leo", "1234")
        assertEquals(DevLoginResult.Rejected("Wrong PIN."), result)
        assertTrue(DevAccounts.resolve("leo", "") is DevLoginResult.Rejected)
    }

    @Test
    fun devLoginRejectsUnknownHandleAndForeignDomain() {
        assertEquals(DevLoginResult.Rejected("Unknown developer handle."), DevAccounts.resolve("alex", "0000"))
        assertEquals(DevLoginResult.Rejected("Unknown developer handle."), DevAccounts.resolve("leo@gmail.com", "0000"))
        assertTrue(DevAccounts.resolve("   ", "0000") is DevLoginResult.Rejected)
    }

    @Test
    fun devAccountsMatchSharedContract() {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        var contract: File? = null
        while (dir != null && contract == null) {
            contract = File(dir, "tools/dev-accounts.json").takeIf { it.isFile }
            dir = dir.parentFile
        }
        assertNotNull("tools/dev-accounts.json not found", contract)
        val text = contract!!.readText()
        val pairs = Regex("\"handle\"\\s*:\\s*\"([^\"]+)\"\\s*,\\s*\"contractorId\"\\s*:\\s*\"([^\"]+)\"")
            .findAll(text)
            .map { it.groupValues[1] to it.groupValues[2] }
            .toList()
        assertEquals(9, pairs.size)
        assertEquals(pairs, DevAccounts.contractors.map { it.handle to it.contractorId })
        assertTrue(text.contains("\"pin\": \"${DevAccounts.PIN}\""))
        val rosterIds = CrewMember.defaultRoster().map { it.id }.toSet()
        assertTrue(DevAccounts.contractors.all { it.contractorId in rosterIds })
    }

    @Test
    fun contractorProfileBuilderFillsEveryDirectoryField() {
        val draft = ContractorProfiles.build(
            uid = "AbCdEfGhIjKlMnOpQrSt",
            email = " New.Pro@Example.com ",
            displayName = "Jamie Rivera",
            input = ContractorOnboardingInput(
                businessName = " Rivera Plumbing ",
                trade = ServiceTrade.PLUMBING,
                phone = "415-555-0199",
                neighborhood = "Noe Valley",
            ),
            nowIso = "2026-11-24T12:00:00Z",
        )
        assertEquals("pro_AbCdEfGhIjKl", draft.id)
        val required = listOf(
            "name", "business_name", "email", "phone", "city", "street_address", "distance_miles", "trade", "bio",
            "license_number", "rating", "review_count", "eta_minutes", "callout_cents", "hourly_cents", "visit_hours",
            "typical_range", "status", "specialties", "stocked_skus",
        )
        required.forEach { key -> assertTrue("missing $key", draft.fields.containsKey(key)) }
        assertEquals("Jamie Rivera", draft.fields["name"])
        assertEquals("Rivera Plumbing", draft.fields["business_name"])
        assertEquals("new.pro@example.com", draft.fields["email"])
        assertEquals("plumbing", draft.fields["trade"])
        assertEquals("Noe Valley, San Francisco", draft.fields["city"])
        assertEquals("Plumbing pro serving Noe Valley, San Francisco.", draft.fields["bio"])
        assertEquals("\$230–\$365", draft.fields["typical_range"])
        assertEquals(emptyList<Any>(), draft.fields["rate_items"])
        assertFalse(draft.fields.containsKey("years_experience"))
        assertEquals("", draft.fields["license_number"])
        assertEquals(0.0, draft.fields["rating"])
        assertEquals(0, draft.fields["review_count"])
        assertEquals(30, draft.fields["eta_minutes"])
        assertEquals("available", draft.fields["status"])
        assertEquals(emptyList<String>(), draft.fields["specialties"])
        assertEquals(emptyList<String>(), draft.fields["stocked_skus"])
        assertTrue((draft.fields["typical_range"] as String).startsWith("$"))
        assertTrue((draft.fields["bio"] as String).isNotBlank())
        assertEquals(draft.id, draft.crewMember.id)
        assertEquals(ServiceTrade.PLUMBING, draft.crewMember.primaryTrade)
        assertEquals(0, draft.crewMember.reviewCount)
    }

    @Test
    fun contractorProfileBuilderDefaultsNameAndCity() {
        val draft = ContractorProfiles.build(
            uid = "short",
            email = "sam.lee@example.com",
            displayName = " ",
            input = ContractorOnboardingInput(businessName = "Lee Electric", trade = ServiceTrade.ELECTRICAL),
            nowIso = "2026-11-24T12:00:00Z",
        )
        assertEquals("pro_short", draft.id)
        assertEquals("Sam Lee", draft.fields["name"])
        assertEquals(ContractorProfiles.DEFAULT_CITY, draft.fields["city"])
        assertEquals("", draft.fields["phone"])
        assertEquals("electrical", draft.fields["trade"])
    }

    @Test
    fun onlyOwnedProProfilesAreHonored() {
        assertTrue(ContractorProfiles.isOwnedProfileId("pro_AbCdEfGhIjKl"))
        assertFalse(ContractorProfiles.isOwnedProfileId("crew_leo"))
        assertFalse(ContractorProfiles.isOwnedProfileId("pro_"))
        assertFalse(ContractorProfiles.isOwnedProfileId(null))
    }

    @Test
    fun onboardingValidationRequiresBusinessNameAndSanePhone() {
        assertNotNull(ContractorProfiles.validate(ContractorOnboardingInput(" ", ServiceTrade.HVAC)))
        assertNotNull(ContractorProfiles.validate(ContractorOnboardingInput("Acme", ServiceTrade.HVAC, phone = "123")))
        assertNull(ContractorProfiles.validate(ContractorOnboardingInput("Acme", ServiceTrade.HVAC)))
        assertNull(ContractorProfiles.validate(ContractorOnboardingInput("Acme", ServiceTrade.HVAC, phone = "4155550199")))
    }

    @Test
    fun rosterMergeKeepsDefaultsAndAppendsNewProfiles() {
        val remote = listOf(
            CrewMember(id = "crew_leo", name = "Leo Updated"),
            CrewMember(id = "pro_abc", name = "New Pro"),
        )
        val merged = mergeRosterWithDefaults(remote)
        assertEquals(CrewMember.defaultRoster().size + 1, merged.size)
        assertEquals("Leo Updated", merged.first { it.id == "crew_leo" }.name)
        assertTrue(merged.any { it.id == "pro_abc" })
        assertEquals(CrewMember.defaultRoster().size, mergeRosterWithDefaults(emptyList()).size)
    }

    @Test
    fun serviceRequestValidationMirrorsFirestoreRules() {
        assertNull(ServiceRequestRules.validate("Jordan", "415-555-0177", "Leak under sink"))
        assertNotNull(ServiceRequestRules.validate("Jordan", "555", "Leak under sink"))
        assertNotNull(ServiceRequestRules.validate(" ", "415-555-0177", "Leak under sink"))
        assertNotNull(ServiceRequestRules.validate("Jordan", "415-555-0177", "  "))
        assertNotNull(ServiceRequestRules.validate("Jordan", "1".repeat(33), "Leak"))
    }

    @Test
    fun appCheckRejectionIsDetectedThroughCauseChain() {
        assertTrue(RuntimeException("Firebase App Check token is invalid.").isAppCheckRejection())
        assertTrue(IllegalStateException("wrapper", RuntimeException("AppCheck attestation failed")).isAppCheckRejection())
        assertFalse(RuntimeException("API key not valid").isAppCheckRejection())
    }
}
