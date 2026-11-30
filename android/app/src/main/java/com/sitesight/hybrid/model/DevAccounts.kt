package com.sitesight.hybrid.model

data class DevAccount(
    val handle: String,
    val contractorId: String,
    val name: String,
    val trade: String,
) {
    val email: String get() = "$handle@${DevAccounts.EMAIL_DOMAIN}"
    val serviceTrade: ServiceTrade get() = ServiceTrade.fromWire(trade)
}

sealed interface DevLoginResult {
    data class Accepted(val account: DevAccount, val email: String, val firebasePassword: String) : DevLoginResult
    data class Rejected(val message: String) : DevLoginResult
}

/**
 * Mirrors tools/dev-accounts.json. Firebase Auth requires 6+ character passwords, so the 4-digit PIN is an
 * app-level alias that maps to the shared seeded password; this path only ever signs in, never creates users.
 */
object DevAccounts {
    const val PIN = "0000"
    const val EMAIL_DOMAIN = "sitesight.app"
    const val FIREBASE_PASSWORD = "SiteSight2026!"

    val contractors: List<DevAccount> = listOf(
        DevAccount(handle = "marcus", contractorId = "crew_marcus", name = "Marcus Chen", trade = "plumbing"),
        DevAccount(handle = "carlos", contractorId = "crew_carlos", name = "Carlos Ramirez", trade = "plumbing"),
        DevAccount(handle = "leo", contractorId = "crew_leo", name = "Leo Gallagher", trade = "plumbing"),
        DevAccount(handle = "elena", contractorId = "crew_elena", name = "Elena Morales", trade = "hvac"),
        DevAccount(handle = "priya", contractorId = "crew_priya", name = "Priya Nair", trade = "hvac"),
        DevAccount(handle = "samir", contractorId = "crew_samir", name = "Samir Haddad", trade = "hvac"),
        DevAccount(handle = "devon", contractorId = "crew_devon", name = "Devon Brooks", trade = "electrical"),
        DevAccount(handle = "hannah", contractorId = "crew_hannah", name = "Hannah Kim", trade = "electrical"),
        DevAccount(handle = "andre", contractorId = "crew_andre", name = "Andre Washington", trade = "electrical"),
    )

    fun normalizeHandle(input: String): String? {
        val text = input.trim().lowercase()
        if (text.isEmpty()) return null
        if (!text.contains('@')) return text
        val local = text.substringBefore('@')
        val domain = text.substringAfter('@')
        return if (domain == EMAIL_DOMAIN && local.isNotEmpty()) local else null
    }

    fun find(input: String): DevAccount? {
        val handle = normalizeHandle(input) ?: return null
        return contractors.firstOrNull { it.handle == handle }
    }

    fun resolve(handleInput: String, pin: String): DevLoginResult {
        if (handleInput.isBlank()) return DevLoginResult.Rejected("Enter a developer handle.")
        val account = find(handleInput)
            ?: return DevLoginResult.Rejected("Unknown developer handle.")
        if (pin.trim() != PIN) return DevLoginResult.Rejected("Wrong PIN.")
        return DevLoginResult.Accepted(account, account.email, FIREBASE_PASSWORD)
    }
}
