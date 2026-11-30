package com.sitesight.hybrid.model

import java.util.Locale

enum class RateUnit(val wireValue: String, val displayLabel: String) {
    FLAT("flat", "Flat"),
    PER_HOUR("per_hour", "Per hour"),
    STARTING_AT("starting_at", "Starting at");

    companion object {
        fun fromWire(raw: String?): RateUnit? {
            val normalized = raw?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wireValue == normalized }
        }
    }
}

data class RateItem(
    val id: String,
    val label: String,
    val priceCents: Long,
    val unit: RateUnit = RateUnit.FLAT,
)

object RateItems {
    const val FIELD = "rate_items"
    const val MAX_ITEMS = 12
    const val LABEL_MAX = 60
    const val PRICE_MAX_CENTS = 10_000_000L

    fun newId(epochMillis: Long, index: Int): String = "rate_${epochMillis}_$index"

    fun newItem(label: String, priceCents: Long, unit: RateUnit, epochMillis: Long, index: Int): RateItem =
        RateItem(
            id = newId(epochMillis, index),
            label = label.trim().take(LABEL_MAX),
            priceCents = priceCents.coerceIn(0L, PRICE_MAX_CENTS),
            unit = unit,
        )

    fun dollars(cents: Long): String {
        val clamped = cents.coerceAtLeast(0L)
        val whole = clamped / 100L
        val rest = clamped % 100L
        return if (rest == 0L) String.format(Locale.US, "\$%,d", whole) else String.format(Locale.US, "\$%,d.%02d", whole, rest)
    }

    fun display(item: RateItem): String = when (item.unit) {
        RateUnit.FLAT -> dollars(item.priceCents)
        RateUnit.PER_HOUR -> "${dollars(item.priceCents)}/hr"
        RateUnit.STARTING_AT -> "from ${dollars(item.priceCents)}"
    }

    fun parseDollars(raw: String): Long? {
        val text = raw.trim().removePrefix("$").replace(",", "").trim()
        if (text.isEmpty()) return null
        if (!Regex("^\\d{1,6}(\\.\\d{0,2})?$").matches(text)) return null
        val whole = text.substringBefore('.').toLong()
        val fraction = text.substringAfter('.', "").padEnd(2, '0').take(2)
        val cents = whole * 100L + (fraction.toLongOrNull() ?: 0L)
        return cents.takeIf { it in 0L..PRICE_MAX_CENTS }
    }

    fun dollarsInput(cents: Long): String {
        val clamped = cents.coerceAtLeast(0L)
        val rest = clamped % 100L
        return if (rest == 0L) "${clamped / 100L}" else String.format(Locale.US, "%d.%02d", clamped / 100L, rest)
    }

    fun suggestions(trade: ServiceTrade): List<RateItem> {
        val rows = when (trade) {
            ServiceTrade.ELECTRICAL -> listOf(
                Triple("Outlet or switch install", 12000L, RateUnit.FLAT),
                Triple("Ceiling fan install", 18000L, RateUnit.FLAT),
                Triple("EV charger install", 65000L, RateUnit.STARTING_AT),
                Triple("Panel upgrade", 180000L, RateUnit.STARTING_AT),
            )
            ServiceTrade.PLUMBING -> listOf(
                Triple("Drain clearing", 15000L, RateUnit.FLAT),
                Triple("Faucet replacement", 18000L, RateUnit.FLAT),
                Triple("Leak repair", 16000L, RateUnit.STARTING_AT),
                Triple("Water heater install", 140000L, RateUnit.STARTING_AT),
            )
            ServiceTrade.HVAC -> listOf(
                Triple("AC tune-up", 12900L, RateUnit.FLAT),
                Triple("Thermostat install", 16000L, RateUnit.FLAT),
                Triple("Furnace repair", 18000L, RateUnit.STARTING_AT),
                Triple("Duct cleaning", 35000L, RateUnit.STARTING_AT),
            )
        }
        return rows.mapIndexed { index, (label, cents, unit) ->
            RateItem(id = "suggest_${trade.wireValue}_$index", label = label, priceCents = cents, unit = unit)
        }
    }

    fun unusedSuggestions(trade: ServiceTrade, current: List<RateItem>): List<RateItem> {
        val taken = current.map { it.label.trim().lowercase() }.toSet()
        return suggestions(trade).filter { it.label.lowercase() !in taken }
    }

    fun validate(item: RateItem): String? {
        val label = item.label.trim()
        return when {
            label.isEmpty() -> "Give each service a name."
            label.length > LABEL_MAX -> "Service names can be up to $LABEL_MAX characters."
            item.priceCents < 0L || item.priceCents > PRICE_MAX_CENTS -> "Prices must be between \$0 and ${dollars(PRICE_MAX_CENTS)}."
            else -> null
        }
    }

    fun validateList(items: List<RateItem>): String? {
        if (items.size > MAX_ITEMS) return "You can list up to $MAX_ITEMS services."
        return items.firstNotNullOfOrNull(::validate)
    }

    fun toWire(item: RateItem): Map<String, Any> = linkedMapOf(
        "id" to item.id,
        "label" to item.label.trim(),
        "price_cents" to item.priceCents,
        "unit" to item.unit.wireValue,
    )

    fun parse(raw: Any?): List<RateItem> {
        val list = raw as? List<*> ?: return emptyList()
        return list.mapIndexedNotNull { index, entry -> parseEntry(entry, index) }.take(MAX_ITEMS)
    }

    private fun parseEntry(entry: Any?, index: Int): RateItem? {
        val map = entry as? Map<*, *> ?: return null
        val label = (map["label"] as? String)?.trim().orEmpty().take(LABEL_MAX)
        if (label.isEmpty()) return null
        val price = (map["price_cents"] as? Number)?.toDouble() ?: return null
        if (price.isNaN()) return null
        val unit = RateUnit.fromWire(map["unit"] as? String) ?: return null
        val id = (map["id"] as? String)?.trim().orEmpty().ifEmpty { newId(0L, index) }
        return RateItem(
            id = id,
            label = label,
            priceCents = price.toLong().coerceIn(0L, PRICE_MAX_CENTS),
            unit = unit,
        )
    }
}
