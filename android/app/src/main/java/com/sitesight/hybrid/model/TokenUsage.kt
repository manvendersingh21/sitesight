package com.sitesight.hybrid.model

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

data class TokenUsageDay(
    val dayKey: String,
    val cloudTokens: Long = 0L,
    val onDeviceTokens: Long = 0L,
    val cloudRuns: Long = 0L,
    val onDeviceRuns: Long = 0L,
) {
    val savedTokens: Long get() = onDeviceTokens

    val totalRuns: Long get() = cloudRuns + onDeviceRuns
}

data class TokenCount(
    val total: Long,
    val estimated: Boolean,
)

object TokenUsage {
    const val COLLECTION = "token_usage"
    const val FIELD_CONTRACTOR_ID = "contractor_id"
    const val FIELD_DAY_KEY = "day_key"
    const val FIELD_UPDATED_AT = "updated_at"
    const val FIELD_CLOUD_TOKENS = "cloud_tokens"
    const val FIELD_ON_DEVICE_TOKENS = "on_device_tokens"
    const val FIELD_CLOUD_RUNS = "cloud_runs"
    const val FIELD_ON_DEVICE_RUNS = "on_device_runs"
    const val NO_SAVINGS_TEXT = "Gemini Nano is not available on your devices yet, so everything ran in the cloud."
    const val VOICE_NOT_INCLUDED = "Voice calls not included"
    const val CHARS_PER_TOKEN = 4

    val DAY_ZONE: ZoneId = ZoneId.of("America/Los_Angeles")
    private val dayFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.US)

    fun dayOf(instant: Instant): LocalDate = instant.atZone(DAY_ZONE).toLocalDate()

    fun dayKey(instant: Instant): String = dayFormatter.format(dayOf(instant))

    fun yesterdayKey(instant: Instant): String = dayFormatter.format(dayOf(instant).minusDays(1))

    fun docId(contractorId: String, dayKey: String): String = "${normalizeContractorId(contractorId)}_$dayKey"

    fun estimateTokens(promptChars: Int, outputChars: Int): Long {
        val chars = promptChars.coerceAtLeast(0).toLong() + outputChars.coerceAtLeast(0).toLong()
        return (chars + CHARS_PER_TOKEN - 1) / CHARS_PER_TOKEN
    }

    fun resolve(reportedTotal: Int?, promptChars: Int, outputChars: Int): TokenCount {
        val reported = reportedTotal?.takeIf { it > 0 }
        return if (reported != null) {
            TokenCount(total = reported.toLong(), estimated = false)
        } else {
            TokenCount(total = estimateTokens(promptChars, outputChars), estimated = true)
        }
    }

    fun counterDeltas(onDevice: Boolean, tokens: Long): Map<String, Long> {
        val safe = tokens.coerceAtLeast(0L)
        return linkedMapOf(
            FIELD_CLOUD_TOKENS to if (onDevice) 0L else safe,
            FIELD_ON_DEVICE_TOKENS to if (onDevice) safe else 0L,
            FIELD_CLOUD_RUNS to if (onDevice) 0L else 1L,
            FIELD_ON_DEVICE_RUNS to if (onDevice) 1L else 0L,
        )
    }

    fun fromFields(dayKey: String, fields: Map<String, Any?>?): TokenUsageDay {
        fun count(name: String): Long = (fields?.get(name) as? Number)?.toLong()?.coerceAtLeast(0L) ?: 0L
        return TokenUsageDay(
            dayKey = dayKey,
            cloudTokens = count(FIELD_CLOUD_TOKENS),
            onDeviceTokens = count(FIELD_ON_DEVICE_TOKENS),
            cloudRuns = count(FIELD_CLOUD_RUNS),
            onDeviceRuns = count(FIELD_ON_DEVICE_RUNS),
        )
    }

    fun formatCount(value: Long): String = String.format(Locale.US, "%,d", value)

    fun showsNoSavingsExplanation(days: List<TokenUsageDay?>): Boolean = days.all { (it?.savedTokens ?: 0L) == 0L }

    fun savedLine(day: TokenUsageDay?): String = "${formatCount(day?.savedTokens ?: 0L)} saved on-device"

    fun runsLine(day: TokenUsageDay?): String {
        val cloud = day?.cloudRuns ?: 0L
        val local = day?.onDeviceRuns ?: 0L
        return "${formatCount(cloud)} cloud · ${formatCount(local)} on-device ${if (cloud + local == 1L) "run" else "runs"}"
    }
}
