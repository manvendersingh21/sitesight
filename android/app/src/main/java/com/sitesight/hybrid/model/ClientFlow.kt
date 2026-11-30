package com.sitesight.hybrid.model

import java.util.Locale
import kotlin.math.roundToLong
import kotlin.random.Random

object CallStatus {
    const val RINGING = "ringing"
    const val AI_TRIAGING = "ai_triaging"
    const val CONNECTED = "connected"
    const val ENDED = "ended"
    const val MISSED = "missed"
    private const val LEGACY_RINGING = "ringing_ai_answering"

    fun isRinging(status: String): Boolean = status == RINGING || status == LEGACY_RINGING

    fun isFinished(status: String): Boolean = status == ENDED || status == MISSED || status == "declined"
}

object CallMode {
    const val AI = "ai"
    const val DIRECT = "direct"
}

object FlowRoles {
    const val CUSTOMER = "customer"
    const val CONTRACTOR = "contractor"
    const val AI = "ai"
    const val AI_ASSISTANT = "ai_assistant"
}

private const val ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

fun shortRandomSuffix(random: Random = Random.Default, length: Int = 4): String =
    (1..length).map { ID_ALPHABET[random.nextInt(ID_ALPHABET.length)] }.joinToString("")

fun firstNameOf(name: String): String = name.trim().substringBefore(' ').ifBlank { name.trim() }

data class TranscriptEntry(
    val role: String,
    val text: String,
    val at: String,
) {
    fun toWireMap(): Map<String, Any> = mapOf("role" to role, "text" to text, "at" to at)

    companion object {
        const val MAX_ENTRIES = 60

        fun append(current: List<TranscriptEntry>, entry: TranscriptEntry): List<TranscriptEntry> =
            (current + entry).takeLast(MAX_ENTRIES)

        fun fromWire(raw: Any?): List<TranscriptEntry> =
            (raw as? List<*>).orEmpty().mapNotNull { item ->
                val map = item as? Map<*, *> ?: return@mapNotNull null
                val text = map["text"]?.toString()?.trim().orEmpty()
                if (text.isEmpty()) return@mapNotNull null
                TranscriptEntry(
                    role = map["role"]?.toString() ?: FlowRoles.AI,
                    text = text,
                    at = map["at"]?.toString().orEmpty(),
                )
            }
    }
}

data class CallerLocation(
    val lat: Double,
    val lng: Double,
    val accuracyM: Double,
    val label: String,
) {
    val mapsUrl: String
        get() = "https://maps.google.com/?q=${coordinateText(lat)},${coordinateText(lng)}"

    fun toWireMap(): Map<String, Any> = mapOf(
        "lat" to lat,
        "lng" to lng,
        "accuracy_m" to accuracyM,
        "label" to label,
        "maps_url" to mapsUrl,
    )

    companion object {
        fun coordinateText(value: Double): String = String.format(Locale.US, "%.6f", value)

        fun fallbackLabel(lat: Double, lng: Double): String =
            String.format(Locale.US, "%.5f, %.5f", lat, lng)

        fun fromWire(raw: Any?): CallerLocation? {
            val map = raw as? Map<*, *> ?: return null
            val lat = (map["lat"] as? Number)?.toDouble() ?: return null
            val lng = (map["lng"] as? Number)?.toDouble() ?: return null
            return CallerLocation(
                lat = lat,
                lng = lng,
                accuracyM = (map["accuracy_m"] as? Number)?.toDouble() ?: 0.0,
                label = map["label"]?.toString()?.ifBlank { null } ?: fallbackLabel(lat, lng),
            )
        }
    }
}

data class ChatMessage(
    val id: String,
    val threadId: String,
    val contractorId: String,
    val contractorName: String,
    val businessName: String,
    val trade: String,
    val customerName: String,
    val customerEmail: String,
    val senderRole: String,
    val senderName: String,
    val body: String,
    val quoteId: String? = null,
    val callId: String? = null,
    val bookingId: String? = null,
    val onBehalfOf: String? = null,
    val createdAt: String,
) {
    fun toWireMap(): Map<String, Any?> = mapOf(
        "id" to id,
        "thread_id" to threadId,
        "contractor_id" to contractorId,
        "contractor_name" to contractorName,
        "business_name" to businessName,
        "trade" to trade,
        "customer_name" to customerName,
        "customer_email" to customerEmail,
        "customer_phone" to "",
        "sender_role" to senderRole,
        "sender_name" to senderName,
        "body" to body,
        "quote_id" to quoteId,
        "call_id" to callId,
        "booking_id" to bookingId,
        "on_behalf_of" to onBehalfOf,
        "created_at" to createdAt,
    )
}

data class ChatThreadRef(
    val threadId: String,
    val contractorId: String,
    val contractorName: String,
    val businessName: String,
    val trade: String,
    val customerEmail: String,
    val customerName: String,
)

data class ChatThreadSummary(
    val ref: ChatThreadRef,
    val lastMessage: ChatMessage?,
    val pending: Boolean,
    val updatedAt: String,
)

object ChatThreads {
    const val GUEST_EMAIL = "guest@sitesight.app"
    const val MAX_BODY_CHARS = 2000

    fun emailKey(email: String): String =
        email.trim().lowercase().replace(Regex("[^a-z0-9@._+-]"), "_")

    fun threadId(contractorId: String, customerEmail: String): String {
        val email = customerEmail.ifBlank { GUEST_EMAIL }
        return "thread_${normalizeContractorId(contractorId)}_${emailKey(email)}"
    }

    fun contractorIdVariants(contractorId: String): List<String> {
        val normalized = normalizeContractorId(contractorId)
        return listOf(normalized, normalized.replace('_', '-'), contractorId.trim())
            .filter { it.isNotBlank() }
            .distinct()
    }

    fun newMessageId(epochMillis: Long, random: Random = Random.Default): String =
        "msg_${epochMillis}_${shortRandomSuffix(random)}"

    fun clampBody(body: String): String = body.trim().take(MAX_BODY_CHARS)

    fun refOf(message: ChatMessage): ChatThreadRef = ChatThreadRef(
        threadId = message.threadId,
        contractorId = message.contractorId,
        contractorName = message.contractorName,
        businessName = message.businessName,
        trade = message.trade,
        customerEmail = message.customerEmail,
        customerName = message.customerName,
    )

    fun messagesIn(threadId: String, messages: List<ChatMessage>): List<ChatMessage> =
        messages.filter { it.threadId == threadId }.sortedWith(compareBy({ it.createdAt }, { it.id }))

    fun summarize(
        messages: List<ChatMessage>,
        bookings: List<ContractorBooking>,
        viewerIsContractor: Boolean,
    ): List<ChatThreadSummary> =
        messages.groupBy { it.threadId }.map { (threadId, threadMessages) ->
            val ordered = threadMessages.sortedWith(compareBy({ it.createdAt }, { it.id }))
            val last = ordered.last()
            val requested = bookings.any {
                it.threadId == threadId && it.status == ContractorCalendar.STATUS_REQUESTED
            }
            val pending = viewerIsContractor && (last.senderRole == FlowRoles.CUSTOMER || requested)
            ChatThreadSummary(
                ref = refOf(ordered.lastOrNull { it.customerName.isNotBlank() } ?: last),
                lastMessage = last,
                pending = pending,
                updatedAt = last.createdAt,
            )
        }.sortedWith(compareByDescending<ChatThreadSummary> { it.pending }.thenByDescending { it.updatedAt })
}

object InboxKinds {
    const val NEW_REQUEST = "new_request"
    const val RESCHEDULED = "rescheduled"
    const val MESSAGE = "message"
    const val MISSED_CALL = "missed_call"
    const val BILL = "bill"
}

data class InboxItem(
    val id: String,
    val recipientRole: String,
    val contractorId: String,
    val customerEmail: String,
    val kind: String,
    val title: String,
    val body: String,
    val callId: String? = null,
    val bookingId: String? = null,
    val threadId: String,
    val read: Boolean = false,
    val createdAt: String,
) {
    fun toWireMap(): Map<String, Any?> = mapOf(
        "id" to id,
        "recipient_role" to recipientRole,
        "contractor_id" to contractorId,
        "customer_email" to customerEmail,
        "kind" to kind,
        "title" to title,
        "body" to body,
        "call_id" to callId,
        "booking_id" to bookingId,
        "thread_id" to threadId,
        "read" to read,
        "created_at" to createdAt,
    )

    companion object {
        fun newId(epochMillis: Long, random: Random = Random.Default): String =
            "inbox_${epochMillis}_${shortRandomSuffix(random)}"
    }
}

object BillStatus {
    const val DRAFT = "draft"
    const val SENT = "sent"
}

object LineKinds {
    const val LABOR = "labor"
    const val PART = "part"
    const val OTHER = "other"
}

data class BillLineItem(
    val label: String,
    val qty: Double,
    val unitCents: Long,
    val kind: String = LineKinds.OTHER,
    val sku: String? = null,
) {
    val lineCents: Long get() = (qty * unitCents).roundToLong()

    fun toWireMap(): Map<String, Any?> = mapOf(
        "label" to label,
        "qty" to qty,
        "unit_cents" to unitCents,
        "kind" to kind,
        "sku" to sku,
    )
}

data class Bill(
    val id: String,
    val contractorId: String,
    val contractorName: String,
    val businessName: String,
    val customerEmail: String,
    val customerName: String,
    val threadId: String,
    val callId: String?,
    val bookingId: String?,
    val lineItems: List<BillLineItem>,
    val notes: String,
    val totalCents: Long,
    val status: String,
    val createdAt: String,
    val sentAt: String? = null,
) {
    fun toWireMap(): Map<String, Any?> = mapOf(
        "id" to id,
        "kind" to "bill",
        "contractor_id" to contractorId,
        "contractor_name" to contractorName,
        "business_name" to businessName,
        "customer_email" to customerEmail,
        "customer_name" to customerName,
        "thread_id" to threadId,
        "call_id" to callId,
        "booking_id" to bookingId,
        "line_items" to lineItems.map { it.toWireMap() },
        "notes" to notes,
        "total_cents" to totalCents,
        "status" to status,
        "created_at" to createdAt,
        "sent_at" to sentAt,
    )
}

object Bills {
    const val DEFAULT_LABOR_RATE_CENTS = 12_500L

    fun totalCents(items: List<BillLineItem>): Long = items.sumOf { it.qty * it.unitCents }.roundToLong()

    fun quantityText(qty: Double): String =
        if (qty == qty.roundToLong().toDouble()) {
            qty.roundToLong().toString()
        } else {
            String.format(Locale.US, "%.2f", qty).trimEnd('0')
        }

    fun laborItem(hours: Double, hourlyCents: Long): BillLineItem =
        BillLineItem(label = "Labor", qty = hours, unitCents = hourlyCents, kind = LineKinds.LABOR)

    fun newId(epochMillis: Long, random: Random = Random.Default): String =
        "bill_${epochMillis}_${shortRandomSuffix(random)}"

    fun parseLineItems(raw: Any?): List<BillLineItem> =
        (raw as? List<*>).orEmpty().mapNotNull { item ->
            val map = item as? Map<*, *> ?: return@mapNotNull null
            BillLineItem(
                label = map["label"]?.toString().orEmpty(),
                qty = (map["qty"] as? Number)?.toDouble() ?: 1.0,
                unitCents = (map["unit_cents"] as? Number)?.toLong() ?: 0L,
                kind = map["kind"]?.toString() ?: LineKinds.OTHER,
                sku = map["sku"]?.toString()?.ifBlank { null },
            )
        }

    fun sentMessage(bill: Bill): String {
        val count = bill.lineItems.size
        return "Bill sent: ${formatCentsUsd(bill.totalCents)} · $count item${if (count == 1) "" else "s"}"
    }

    fun parseDollarsToCents(text: String): Long? {
        val clean = text.trim().removePrefix("$").replace(",", "").trim()
        if (clean.isEmpty()) return null
        val value = clean.toDoubleOrNull() ?: return null
        if (value < 0) return null
        return (value * 100).roundToLong()
    }

    private val pricePattern = Regex("\\$\\s*(\\d+(?:\\.\\d{1,2})?)")
    private val trailingQtyPattern = Regex("(?:^|\\s|x)(\\d+(?:\\.\\d+)?)\\s*(?:x|pcs?|units?)?\\s*,?\\s*$", RegexOption.IGNORE_CASE)

    fun parseSpokenItems(text: String): List<BillLineItem> =
        text.split(';', '\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .mapNotNull { segment ->
                val price = pricePattern.find(segment) ?: return@mapNotNull null
                val unitCents = parseDollarsToCents(price.groupValues[1]) ?: return@mapNotNull null
                val rest = segment.removeRange(price.range).trim().trimEnd(',', ' ')
                val qtyMatch = trailingQtyPattern.find(rest)
                val qty = qtyMatch?.groupValues?.get(1)?.toDoubleOrNull() ?: 1.0
                val label = (if (qtyMatch != null) rest.removeRange(qtyMatch.range) else rest)
                    .trim().trimEnd(',').trim().replace(Regex("\\s+[xX]$"), "").trim()
                if (label.isEmpty()) return@mapNotNull null
                BillLineItem(label = label, qty = qty, unitCents = unitCents, kind = LineKinds.OTHER)
            }
}

object ClientFlowText {
    fun newRequestTitle(customerName: String): String = "New request: ${firstNameOf(customerName).ifBlank { "Customer" }}"

    fun newRequestBody(summary: String): String = "${summary.trim().take(140)} · be there ASAP"

    fun postCallSummary(
        summary: String,
        urgencyLabel: String,
        location: CallerLocation?,
        proposedTime: String?,
    ): String = buildList {
        add("AI receptionist · $urgencyLabel")
        add("Summary: ${summary.trim().ifBlank { "Not described yet" }.take(MAX_SUMMARY_CHARS)}")
        location?.let { add("Location: ${it.label} ${it.mapsUrl}") }
        proposedTime?.let { add("Proposed time: $it") }
    }.joinToString("\n").take(ChatThreads.MAX_BODY_CHARS)

    const val MAX_SUMMARY_CHARS = 160

    fun fallbackCallSummary(tradeLabel: String): String = "$tradeLabel request. Details are in the call transcript."

    fun callSummaryPrompt(callerWords: List<String>, tradeLabel: String, contractorName: String): String {
        val said = callerWords.map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("My location:") }
            .joinToString(" / ")
            .takeLast(1800)
        return """
            A caller phoned $contractorName, a ${tradeLabel.lowercase()} contractor, and spoke to the AI receptionist.
            Summarize the problem for the contractor in ONE short sentence (max 20 words): what is wrong and the key detail.
            Do not quote the caller, do not list everything they said, no greetings, no phone numbers, no addresses.
            Reply with ONLY JSON {"summary":"...","urgency":"routine"|"urgent"|"emergency"}.
            Caller words: $said
        """.trimIndent()
    }

    fun parseCallSummary(raw: String): Pair<String, String>? {
        val obj = SiteSightJsonParser.extractJsonObject(raw) ?: return null
        val summary = (obj["summary"] as? String).orEmpty().trim().replace(Regex("\\s+"), " ")
        if (summary.isEmpty()) return null
        val urgency = when (obj["urgency"] as? String) {
            "emergency" -> "emergency"
            "urgent" -> "urgent"
            else -> "routine"
        }
        val short = if (summary.length > MAX_SUMMARY_CHARS) summary.take(MAX_SUMMARY_CHARS - 3).trimEnd() + "..." else summary
        return short to urgency
    }

    fun rescheduleLine(whenLabel: String): String = "New visit time: $whenLabel"

    fun confirmLine(whenLabel: String): String = "Visit confirmed for $whenLabel"

    fun cancelLine(whenLabel: String): String =
        if (whenLabel.isBlank()) "Your visit was cancelled" else "Your visit on $whenLabel was cancelled"
}

object InventoryCatalog {
    fun idForSku(sku: String): String = "inv_" + sku.trim().lowercase().replace(Regex("[^a-z0-9]"), "_")

    fun customSku(label: String): String =
        "CUSTOM-" + label.trim().uppercase().replace(Regex("[^A-Z0-9]+"), "-").trim('-').take(24).ifBlank { "ITEM" }

    fun merge(remote: List<InventoryStockItem>, bundled: List<InventoryStockItem>): List<InventoryStockItem> {
        val remoteSkus = remote.map { it.sku.trim().uppercase() }.filter { it.isNotEmpty() }.toSet()
        return remote + bundled.filter { it.sku.trim().uppercase() !in remoteSkus }
    }

    fun missingFromRemote(remote: List<InventoryStockItem>, bundled: List<InventoryStockItem>): List<InventoryStockItem> {
        val remoteSkus = remote.map { it.sku.trim().uppercase() }.toSet()
        return bundled.filter { it.sku.trim().uppercase() !in remoteSkus }
    }

    fun search(items: List<InventoryStockItem>, trade: ServiceTrade?, query: String): List<InventoryStockItem> {
        val q = query.trim().lowercase()
        return items
            .filter { trade == null || it.serviceType == trade }
            .filter { q.isEmpty() || it.name.lowercase().contains(q) || it.sku.lowercase().contains(q) }
            .sortedBy { it.name.lowercase() }
    }
}

data class ProPhoto(
    val id: String,
    val contractorId: String,
    val contractorName: String,
    val caption: String,
    val imageData: String,
    val width: Int,
    val height: Int,
    val createdAt: String,
) {
    fun toWireMap(): Map<String, Any> = mapOf(
        "id" to id,
        "contractor_id" to contractorId,
        "contractor_name" to contractorName,
        "caption" to caption,
        "image_data" to imageData,
        "width" to width,
        "height" to height,
        "created_at" to createdAt,
    )
}

data class PixelSize(val width: Int, val height: Int)

data class JpegAttempt(val maxEdge: Int, val quality: Int)

object ProPhotos {
    const val COLLECTION = "pro_photos"
    const val MAX_CAPTION_CHARS = 120
    const val MAX_EDGE_PX = 960
    const val MIN_EDGE_PX = 320
    const val JPEG_QUALITY = 70
    const val MAX_IMAGE_DATA_CHARS = 400_000
    const val QUERY_LIMIT = 24
    const val JPEG_DATA_PREFIX = "data:image/jpeg;base64,"

    private val EXAMPLE_TILES = mapOf(
        ServiceTrade.ELECTRICAL to listOf("Panel upgrade", "Outlet & GFCI repair", "EV charger install"),
        ServiceTrade.PLUMBING to listOf("Leak repair", "Water heater swap", "Drain clearing"),
        ServiceTrade.HVAC to listOf("AC tune-up", "Furnace repair", "Thermostat install"),
    )

    fun photoId(contractorId: String, epochMillis: Long): String =
        "ph_${normalizeContractorId(contractorId)}_${(9_999_999_999_999L - epochMillis).coerceAtLeast(0L).toString().padStart(13, '0')}"

    fun exampleTiles(trade: ServiceTrade): List<String> = EXAMPLE_TILES.getValue(trade)

    fun clampCaption(caption: String): String = caption.trim().replace(Regex("\\s+"), " ").take(MAX_CAPTION_CHARS)

    fun scaledSize(width: Int, height: Int, maxEdge: Int): PixelSize {
        val longest = maxOf(width, height)
        if (longest <= maxEdge) return PixelSize(width.coerceAtLeast(1), height.coerceAtLeast(1))
        val scale = maxEdge.toDouble() / longest
        return PixelSize(
            (width * scale).toInt().coerceAtLeast(1),
            (height * scale).toInt().coerceAtLeast(1),
        )
    }

    fun sampleSizeFor(width: Int, height: Int, targetEdge: Int): Int {
        if (targetEdge <= 0) return 1
        var sample = 1
        while (maxOf(width, height) / (sample * 2) >= targetEdge) sample *= 2
        return sample
    }

    fun encodeAttempts(): List<JpegAttempt> {
        val qualities = listOf(JPEG_QUALITY, 60, 50, 40)
        val attempts = mutableListOf<JpegAttempt>()
        var edge = MAX_EDGE_PX
        while (edge >= MIN_EDGE_PX) {
            qualities.forEach { attempts += JpegAttempt(edge, it) }
            edge = (edge * 0.8).toInt()
        }
        return attempts
    }

    fun dataUrl(base64: String): String = JPEG_DATA_PREFIX + base64

    fun fitsLimit(imageData: String): Boolean =
        imageData.startsWith(JPEG_DATA_PREFIX) && imageData.length <= MAX_IMAGE_DATA_CHARS

    fun base64Payload(imageData: String): String? {
        if (!imageData.startsWith("data:image/")) return null
        val marker = imageData.indexOf(";base64,")
        if (marker < 0) return null
        return imageData.substring(marker + ";base64,".length).ifBlank { null }
    }

    fun newest(photos: List<ProPhoto>): List<ProPhoto> =
        photos.sortedWith(compareByDescending<ProPhoto> { it.createdAt }.thenByDescending { it.id }).take(QUERY_LIMIT)

    fun create(
        contractorId: String,
        contractorName: String,
        caption: String,
        imageData: String,
        width: Int,
        height: Int,
        epochMillis: Long,
        createdAt: String,
    ): ProPhoto = ProPhoto(
        id = photoId(contractorId, epochMillis),
        contractorId = normalizeContractorId(contractorId),
        contractorName = contractorName.trim(),
        caption = clampCaption(caption),
        imageData = imageData,
        width = width,
        height = height,
        createdAt = createdAt,
    )
}

object ProProfiles {
    fun aboutText(pro: CrewMember): String =
        pro.bio.trim().ifBlank {
            val area = pro.city.trim()
            if (area.isEmpty()) "${pro.primaryTrade.displayLabel} pro." else "${pro.primaryTrade.displayLabel} pro serving $area."
        }

    fun distanceLabel(miles: Double): String =
        if (miles < 10) String.format(Locale.US, "%.1f mi away", miles) else "${miles.roundToLong()} mi away"

    fun locationLine(pro: CrewMember): String =
        listOf(pro.city.trim(), distanceLabel(pro.distanceMiles)).filter { it.isNotEmpty() }.joinToString(" · ")

    fun ratingLine(pro: CrewMember): String =
        if (pro.reviewCount <= 0) "New on SiteSight" else String.format(Locale.US, "%.1f · %d reviews", pro.rating, pro.reviewCount)

    fun filledStars(rating: Double): Int = rating.roundToLong().toInt().coerceIn(0, 5)

    fun isOwner(pro: CrewMember, viewerIsContractor: Boolean, activeContractorId: String): Boolean =
        viewerIsContractor && normalizeContractorId(pro.id) == normalizeContractorId(activeContractorId)
}
