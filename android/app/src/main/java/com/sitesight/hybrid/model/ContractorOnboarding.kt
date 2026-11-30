package com.sitesight.hybrid.model

data class ContractorOnboardingInput(
    val businessName: String,
    val trade: ServiceTrade,
    val phone: String = "",
    val neighborhood: String = "",
    val address: String = "",
    val name: String = "",
    val yearsExperience: Int? = null,
    val licenseNumber: String = "",
    val bio: String = "",
    val specialties: List<String> = emptyList(),
    val calloutCents: Long? = null,
    val hourlyCents: Long? = null,
    val typicalRange: String = "",
    val rateItems: List<RateItem> = emptyList(),
)

data class ContractorProfileDraft(
    val id: String,
    val fields: Map<String, Any>,
    val crewMember: CrewMember,
)

data class TradeRates(val calloutCents: Long, val hourlyCents: Long)

data class ContractorRatesEdit(
    val calloutCents: Long,
    val hourlyCents: Long,
    val typicalRange: String,
    val rateItems: List<RateItem>,
    val bio: String,
    val specialties: List<String>,
)

object ContractorProfiles {
    const val ID_PREFIX = "pro_"
    const val DEFAULT_ETA_MINUTES = 30
    const val DEFAULT_VISIT_HOURS = 2
    const val DEFAULT_CITY = "San Francisco"
    const val NAME_MAX = 120
    const val BUSINESS_MAX = 120
    const val LICENSE_MAX = 40
    const val BIO_MAX = 280
    const val RANGE_MAX = 40
    const val YEARS_MAX = 60
    const val SPECIALTIES_MAX = 6

    fun defaultRates(trade: ServiceTrade): TradeRates = when (trade) {
        ServiceTrade.HVAC -> TradeRates(calloutCents = 8900L, hourlyCents = 14500L)
        ServiceTrade.PLUMBING -> TradeRates(calloutCents = 9500L, hourlyCents = 13500L)
        ServiceTrade.ELECTRICAL -> TradeRates(calloutCents = 9900L, hourlyCents = 15500L)
    }

    fun specialtySuggestions(trade: ServiceTrade): List<String> = when (trade) {
        ServiceTrade.ELECTRICAL -> listOf("Panel upgrades", "EV chargers", "Outlets & switches", "Lighting", "Breaker repair", "Ceiling fans", "Rewiring")
        ServiceTrade.PLUMBING -> listOf("Leak repair", "Drain clearing", "Water heaters", "Faucets & fixtures", "Toilets", "Sewer lines", "Repiping")
        ServiceTrade.HVAC -> listOf("AC repair", "Furnace repair", "Heat pumps", "Thermostats", "Duct cleaning", "Tune-ups", "Mini-splits")
    }

    fun profileIdForUid(uid: String): String = ID_PREFIX + uid.trim().take(12)

    fun isOwnedProfileId(contractorId: String?): Boolean {
        val id = contractorId?.trim().orEmpty()
        return id.startsWith(ID_PREFIX) && id.length > ID_PREFIX.length
    }

    const val ADDRESS_MIN = 5
    const val ADDRESS_MAX = 160

    fun cityFromAddress(address: String): String {
        val parts = address.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.size < 2) return DEFAULT_CITY
        val rest = parts.drop(1).joinToString(", ")
            .replace(Regex("\\s*\\b\\d{5}(?:-\\d{4})?\\b\\s*$"), "")
            .trim()
            .trimEnd(',')
            .trim()
        return rest.ifEmpty { DEFAULT_CITY }
    }

    fun cityFor(neighborhood: String): String {
        val area = neighborhood.trim()
        return when {
            area.isEmpty() -> DEFAULT_CITY
            area.lowercase().endsWith(DEFAULT_CITY.lowercase()) -> area
            else -> "$area, $DEFAULT_CITY"
        }
    }

    fun defaultBio(trade: ServiceTrade, city: String): String = "${trade.displayLabel} pro serving $city."

    fun toggleSpecialty(current: List<String>, specialty: String): List<String> {
        val clean = specialty.trim()
        if (clean.isEmpty()) return current
        return when {
            current.any { it.equals(clean, ignoreCase = true) } -> current.filterNot { it.equals(clean, ignoreCase = true) }
            current.size >= SPECIALTIES_MAX -> current
            else -> current + clean
        }
    }

    private fun validateRateFields(
        calloutCents: Long,
        hourlyCents: Long,
        typicalRange: String,
        rateItems: List<RateItem>,
        bio: String,
        specialties: List<String>,
    ): String? = when {
        calloutCents !in 0L..RateItems.PRICE_MAX_CENTS -> "Enter a visit fee up to ${RateItems.dollars(RateItems.PRICE_MAX_CENTS)}."
        hourlyCents !in 0L..RateItems.PRICE_MAX_CENTS -> "Enter an hourly rate up to ${RateItems.dollars(RateItems.PRICE_MAX_CENTS)}."
        typicalRange.trim().length > RANGE_MAX -> "Typical job range can be up to $RANGE_MAX characters."
        bio.trim().length > BIO_MAX -> "Bio can be up to $BIO_MAX characters."
        specialties.size > SPECIALTIES_MAX -> "Pick up to $SPECIALTIES_MAX specialties."
        else -> RateItems.validateList(rateItems)
    }

    fun validate(input: ContractorOnboardingInput): String? {
        val business = input.businessName.trim()
        if (input.name.trim().length > NAME_MAX) return "Name is too long."
        if (business.isEmpty()) return "Enter your business name."
        if (business.length > BUSINESS_MAX) return "Business name is too long."
        val phone = input.phone.trim()
        if (phone.isNotEmpty() && (phone.length < 7 || phone.length > 32)) return "Phone should be 7 to 32 characters."
        val years = input.yearsExperience
        if (years != null && years !in 0..YEARS_MAX) return "Years in the trade should be 0 to $YEARS_MAX."
        if (input.licenseNumber.trim().length > LICENSE_MAX) return "License number can be up to $LICENSE_MAX characters."
        val rates = defaultRates(input.trade)
        return validateRateFields(
            calloutCents = input.calloutCents ?: rates.calloutCents,
            hourlyCents = input.hourlyCents ?: rates.hourlyCents,
            typicalRange = input.typicalRange,
            rateItems = input.rateItems,
            bio = input.bio,
            specialties = input.specialties,
        )
    }

    fun validateRates(edit: ContractorRatesEdit): String? = validateRateFields(
        calloutCents = edit.calloutCents,
        hourlyCents = edit.hourlyCents,
        typicalRange = edit.typicalRange,
        rateItems = edit.rateItems,
        bio = edit.bio,
        specialties = edit.specialties,
    )

    private fun roundDollars(cents: Long): Long = (cents.coerceAtLeast(0L) + 50L) / 100L

    fun typicalRange(calloutCents: Long, hourlyCents: Long): String {
        val low = roundDollars(calloutCents + hourlyCents)
        val high = roundDollars(calloutCents + 2L * hourlyCents)
        return "\$$low–\$$high"
    }

    fun ratesEditFor(pro: CrewMember): ContractorRatesEdit = ContractorRatesEdit(
        calloutCents = pro.calloutCents,
        hourlyCents = pro.hourlyCents,
        typicalRange = pro.typicalRange,
        rateItems = pro.rateItems,
        bio = pro.bio,
        specialties = pro.specialties,
    )

    fun applyRates(pro: CrewMember, edit: ContractorRatesEdit): CrewMember {
        val callout = edit.calloutCents.coerceIn(0L, RateItems.PRICE_MAX_CENTS)
        val hourly = edit.hourlyCents.coerceIn(0L, RateItems.PRICE_MAX_CENTS)
        return pro.copy(
            calloutCents = callout,
            hourlyCents = hourly,
            typicalRange = edit.typicalRange.trim().take(RANGE_MAX).ifBlank { typicalRange(callout, hourly) },
            rateItems = edit.rateItems
                .map {
                    it.copy(
                        label = it.label.trim().take(RateItems.LABEL_MAX),
                        priceCents = it.priceCents.coerceIn(0L, RateItems.PRICE_MAX_CENTS),
                    )
                }
                .filter { it.label.isNotEmpty() }
                .take(RateItems.MAX_ITEMS),
            bio = edit.bio.trim().take(BIO_MAX),
            specialties = edit.specialties.map { it.trim() }.filter { it.isNotEmpty() }.distinct(),
        )
    }

    fun build(
        uid: String,
        email: String,
        displayName: String,
        input: ContractorOnboardingInput,
        nowIso: String,
    ): ContractorProfileDraft {
        val id = profileIdForUid(uid)
        val cleanEmail = email.trim().lowercase()
        val name = input.name.trim().ifBlank { displayName.trim() }.ifBlank { deriveDisplayNameFromEmail(cleanEmail) }
        val business = input.businessName.trim()
        val address = input.address.trim().take(ADDRESS_MAX)
        val city = if (address.isNotEmpty()) cityFromAddress(address) else cityFor(input.neighborhood)
        val defaults = defaultRates(input.trade)
        val callout = (input.calloutCents ?: defaults.calloutCents).coerceIn(0L, RateItems.PRICE_MAX_CENTS)
        val hourly = (input.hourlyCents ?: defaults.hourlyCents).coerceIn(0L, RateItems.PRICE_MAX_CENTS)
        val crew = CrewMember(
            id = id,
            name = name,
            roleTitle = business,
            businessName = business,
            city = city,
            streetAddress = address.ifEmpty { city },
            email = cleanEmail,
            phone = input.phone.trim(),
            primaryTrade = input.trade,
            status = CrewAvailabilityStatus.AVAILABLE,
            activeJobs = 0,
            etaMinutes = DEFAULT_ETA_MINUTES,
            hourlyCents = hourly,
            calloutCents = callout,
            licenseNumber = input.licenseNumber.trim().take(LICENSE_MAX),
            rating = 0.0,
            reviewCount = 0,
            distanceMiles = 1.0,
            typicalRange = input.typicalRange.trim().take(RANGE_MAX).ifBlank { typicalRange(callout, hourly) },
            bio = input.bio.trim().take(BIO_MAX).ifBlank { defaultBio(input.trade, city) },
            specialties = input.specialties.map { it.trim() }.filter { it.isNotEmpty() }.distinct().take(SPECIALTIES_MAX),
            yearsExperience = input.yearsExperience?.coerceIn(0, YEARS_MAX),
            rateItems = input.rateItems.filter { RateItems.validate(it) == null }.take(RateItems.MAX_ITEMS),
        )
        val fields = LinkedHashMap(crew.toWireMap(nowIso))
        fields["owner_uid"] = uid
        fields["created_at"] = nowIso
        return ContractorProfileDraft(id = id, fields = fields, crewMember = crew)
    }

    private fun stringList(raw: Any?): List<String> =
        (raw as? List<*>).orEmpty().mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }

    private fun number(raw: Any?): Number? = raw as? Number

    fun fromWire(id: String, data: Map<String, Any?>): CrewMember? {
        val name = data["name"] as? String ?: return null
        val bizName = data["business_name"] as? String ?: (data["role_title"] as? String).orEmpty()
        return CrewMember(
            id = id,
            name = name,
            roleTitle = bizName,
            city = (data["city"] as? String).orEmpty(),
            primaryTrade = ServiceTrade.fromWire(data["trade"] as? String),
            secondaryTrades = stringList(data["secondary_trades"]).map(ServiceTrade::fromWire),
            certifications = stringList(data["certifications"]),
            status = CrewAvailabilityStatus.fromWire(data["status"] as? String),
            activeJobs = number(data["active_jobs"])?.toInt() ?: 0,
            etaMinutes = number(data["eta_minutes"])?.toInt() ?: 18,
            firstTimeFixPct = number(data["first_time_fix_pct"])?.toInt() ?: 95,
            hourlyCents = (number(data["hourly_cents"]) ?: number(data["hourly_rate_cents"]))?.toLong() ?: 14500L,
            stockedSkus = stringList(data["stocked_skus"]),
            businessName = bizName,
            licenseNumber = data["license_number"] as? String ?: "CA-HVAC-981420",
            rating = number(data["rating"])?.toDouble() ?: 4.9,
            reviewCount = number(data["review_count"])?.toInt() ?: 160,
            calloutCents = number(data["callout_cents"])?.toLong() ?: 9500L,
            phone = data["phone"] as? String ?: "+1 415 555 0101",
            specialties = stringList(data["specialties"]),
            email = (data["email"] as? String).orEmpty(),
            streetAddress = (data["street_address"] as? String).orEmpty(),
            distanceMiles = number(data["distance_miles"])?.toDouble() ?: 1.2,
            typicalRange = data["typical_range"] as? String ?: "\$225–\$425",
            bio = (data["bio"] as? String).orEmpty(),
            yearsExperience = number(data["years_experience"])?.toLong()?.coerceIn(0L, YEARS_MAX.toLong())?.toInt(),
            rateItems = RateItems.parse(data[RateItems.FIELD]),
        )
    }
}

fun CrewMember.toWireMap(updatedAt: String): Map<String, Any> {
    val fields = linkedMapOf<String, Any>(
        "name" to name,
        "business_name" to businessName.ifBlank { roleTitle },
        "email" to email,
        "phone" to phone,
        "city" to city,
        "street_address" to streetAddress,
        "distance_miles" to distanceMiles,
        "trade" to primaryTrade.wireValue,
        "secondary_trades" to secondaryTrades.map { it.wireValue },
        "certifications" to certifications,
        "bio" to bio,
        "license_number" to licenseNumber,
        "rating" to rating,
        "review_count" to reviewCount,
        "eta_minutes" to etaMinutes,
        "active_jobs" to activeJobs,
        "first_time_fix_pct" to firstTimeFixPct,
        "callout_cents" to calloutCents,
        "hourly_cents" to hourlyCents,
        "visit_hours" to ContractorProfiles.DEFAULT_VISIT_HOURS,
        "typical_range" to typicalRange,
        "status" to status.wireValue,
        "specialties" to specialties,
        "stocked_skus" to stockedSkus,
        RateItems.FIELD to rateItems.take(RateItems.MAX_ITEMS).map(RateItems::toWire),
        "updated_at" to updatedAt,
    )
    yearsExperience?.let { fields["years_experience"] = it }
    return fields
}

fun mergeRosterWithDefaults(
    remote: List<CrewMember>,
    defaults: List<CrewMember> = CrewMember.defaultRoster(),
): List<CrewMember> {
    val byId = LinkedHashMap<String, CrewMember>()
    defaults.forEach { byId[normalizeContractorId(it.id)] = it }
    remote.forEach { byId[normalizeContractorId(it.id)] = it }
    return byId.values.toList()
}

object ServiceRequestRules {
    const val NAME_MAX = 120
    const val PHONE_MIN = 7
    const val PHONE_MAX = 32
    const val DESCRIPTION_MAX = 4000

    fun validate(customerName: String, phone: String, description: String): String? {
        val name = customerName.trim()
        val cleanPhone = phone.trim()
        val text = description.trim()
        return when {
            name.isEmpty() -> "Enter your name."
            name.length > NAME_MAX -> "Name is too long."
            cleanPhone.length < PHONE_MIN -> "Enter a phone number (at least $PHONE_MIN characters)."
            cleanPhone.length > PHONE_MAX -> "Phone number is too long."
            text.isEmpty() -> "Describe the problem."
            else -> null
        }
    }
}
