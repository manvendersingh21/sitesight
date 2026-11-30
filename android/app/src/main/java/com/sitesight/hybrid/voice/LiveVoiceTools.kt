@file:OptIn(PublicPreviewAPI::class)

package com.sitesight.hybrid.voice

import com.google.firebase.ai.type.FunctionCallPart
import com.google.firebase.ai.type.FunctionDeclaration
import com.google.firebase.ai.type.FunctionResponsePart
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.Tool
import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.data.FirestoreRepository
import com.sitesight.hybrid.data.WriteOutcome
import com.sitesight.hybrid.data.describeFirebaseError
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.HybridModeOption
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.normalizeContractorId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.time.Duration
import java.time.Instant
import java.util.Locale
import java.util.UUID

object LiveVoiceTools {
    const val CREATE_SERVICE_REQUEST = "create_service_request"
    const val BOOK_SERVICE_VISIT = "book_service_visit"
    const val CHECK_TRUCK_INVENTORY = "check_truck_inventory"
    const val LOG_FIELD_TECH_NOTE = "log_field_tech_note"

    private val tradeValues: List<String> = ServiceTrade.entries.map { it.wireValue }

    val declarations: List<FunctionDeclaration> = listOf(
        FunctionDeclaration(
            CREATE_SERVICE_REQUEST,
            "Create a residential HVAC, plumbing, or electrical service request in Cloud Firestore.",
            mapOf(
                "customer_name" to Schema.string(description = "Caller full name"),
                "phone" to Schema.string(description = "Callback phone number"),
                "service_type" to Schema.enumeration(values = tradeValues),
                "description" to Schema.string(description = "Problem summary"),
                "address" to Schema.string(description = "Service street address if provided"),
            ),
            listOf("phone", "address"),
        ),
        FunctionDeclaration(
            BOOK_SERVICE_VISIT,
            "Reserve a diagnostic visit slot with a matching Bay Area contractor in Cloud Firestore.",
            mapOf(
                "customer_name" to Schema.string(),
                "phone" to Schema.string(),
                "email" to Schema.string(),
                "address" to Schema.string(),
                "service_type" to Schema.enumeration(values = tradeValues),
                "description" to Schema.string(),
            ),
            listOf("phone", "email"),
        ),
        FunctionDeclaration(
            CHECK_TRUCK_INVENTORY,
            "Check current truck inventory stock levels in Cloud Firestore for a trade or keyword.",
            mapOf(
                "query" to Schema.string(description = "Part name, SKU, or trade keyword"),
            ),
        ),
        FunctionDeclaration(
            LOG_FIELD_TECH_NOTE,
            "Log a field technician job diagnosis and parts list into Cloud Firestore.",
            mapOf(
                "customer_name" to Schema.string(),
                "notes" to Schema.string(),
            ),
        ),
    )

    fun tools(): List<Tool> = listOf(Tool.functionDeclarations(declarations))
}

class LiveVoiceToolExecutor(
    private val repository: FirestoreRepository,
    private val hybridAiService: HybridAiService,
) {

    fun executeBlocking(call: FunctionCallPart, usageContractorId: String?): FunctionResponsePart =
        try {
            runBlocking(Dispatchers.IO) {
                withTimeoutOrNull(TOOL_TIMEOUT_MS) { execute(call, usageContractorId) }
                    ?: FunctionResponsePart(call.name, errorBody("Firestore tool ${call.name} timed out."), call.id)
            }
        } catch (t: Throwable) {
            FunctionResponsePart(call.name, errorBody(describeFirebaseError(t)), call.id)
        }

    suspend fun execute(call: FunctionCallPart, usageContractorId: String?): FunctionResponsePart {
        val args = call.args
        val body = try {
            when (call.name) {
                LiveVoiceTools.CREATE_SERVICE_REQUEST -> createServiceRequest(args)
                LiveVoiceTools.BOOK_SERVICE_VISIT -> bookServiceVisit(args)
                LiveVoiceTools.CHECK_TRUCK_INVENTORY -> checkTruckInventory(args)
                LiveVoiceTools.LOG_FIELD_TECH_NOTE -> logFieldTechNote(args, usageContractorId)
                else -> errorBody("Unknown tool: ${call.name}")
            }
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            errorBody(describeFirebaseError(t))
        }
        return FunctionResponsePart(call.name, body, call.id)
    }

    private suspend fun createServiceRequest(args: Map<String, JsonElement>): JsonObject {
        val submission = repository.createServiceRequest(
            customerName = args.text("customer_name") ?: "Voice Caller",
            phone = args.text("phone").orEmpty(),
            trade = ServiceTrade.fromWire(args.text("service_type")),
            description = args.text("description") ?: "Reported over SiteSight Live voice call.",
            address = args.text("address").orEmpty(),
            urgency = UrgencyLevel.ROUTINE,
            inferenceSource = HybridResultMeta.SOURCE_IN_CLOUD,
        )
        return buildJsonObject {
            put("status", statusFor(submission.outcome, "created"))
            put("request_id", submission.id)
        }
    }

    private suspend fun bookServiceVisit(args: Map<String, JsonElement>): JsonObject {
        val trade = ServiceTrade.fromWire(args.text("service_type"))
        val contractor = HybridAiService.rankCrewMembers(repository.fetchCrew(), trade)
            .firstOrNull { it.tradeMatched }
            ?.member
            ?: return errorBody("No ${trade.displayLabel} contractor is listed in Firestore yet.")
        val now = Instant.now()
        val start = now.plus(Duration.ofHours(24))
        val end = start.plus(Duration.ofHours(2))
        val summary = "${contractor.name} reserved for tomorrow (${trade.displayLabel} triage)."
        val booking = ContractorBooking(
            id = "bk_${UUID.randomUUID().toString().take(8)}",
            contractorId = normalizeContractorId(contractor.id),
            contractorName = contractor.name,
            businessName = contractor.businessName,
            trade = trade.wireValue,
            customerName = args.text("customer_name") ?: "Voice Caller",
            customerEmail = args.text("email").orEmpty(),
            customerPhone = args.text("phone").orEmpty(),
            description = args.text("description") ?: "Booked via SiteSight Live.",
            address = args.text("address").orEmpty(),
            startsAt = ContractorCalendar.wireTimestamp(start),
            endsAt = ContractorCalendar.wireTimestamp(end),
            source = ContractorCalendar.SOURCE_VOICE,
            selectionMode = ContractorCalendar.SELECTION_AI_CALL,
            summary = summary,
            createdAt = ContractorCalendar.wireTimestamp(now),
            estimateCents = contractor.calloutCents,
        )
        val outcome = repository.upsertBooking(booking)
        return buildJsonObject {
            put("status", statusFor(outcome, "booked"))
            put("booking_id", booking.id)
            put("contractor_name", contractor.name)
            put("summary", summary)
        }
    }

    private suspend fun checkTruckInventory(args: Map<String, JsonElement>): JsonObject {
        val keyword = args.text("query").orEmpty().lowercase(Locale.US)
        val matches = repository.fetchInventory()
            .filter { item ->
                keyword.isEmpty() ||
                    item.name.lowercase(Locale.US).contains(keyword) ||
                    item.sku.lowercase(Locale.US).contains(keyword) ||
                    item.serviceType.wireValue.contains(keyword)
            }
            .take(MAX_INVENTORY_MATCHES)
        return buildJsonObject {
            putJsonArray("items") {
                matches.forEach { item ->
                    addJsonObject {
                        put("id", item.id)
                        put("name", item.name)
                        put("sku", item.sku)
                        put("quantity", item.quantity)
                        put("service_type", item.serviceType.wireValue)
                    }
                }
            }
        }
    }

    private suspend fun logFieldTechNote(args: Map<String, JsonElement>, usageContractorId: String?): JsonObject {
        val structured = hybridAiService.structureDeadZoneFieldNote(
            rawDictation = args.text("notes") ?: "Field inspection completed.",
            mode = HybridModeOption.PREFER_ON_DEVICE,
            simulateDeadZone = false,
            usageContractorId = usageContractorId,
        )
        val submission = repository.createServiceRequest(
            customerName = args.text("customer_name") ?: "Field Tech Voice Log",
            phone = "",
            trade = structured.trade,
            description = "${structured.equipment}: ${structured.customerSummary}\nRedacted Notes: ${structured.redactedText}",
            address = "On-Site Field Entry",
            urgency = structured.urgency,
            inferenceSource = structured.meta.source,
        )
        return buildJsonObject {
            put("status", statusFor(submission.outcome, "logged"))
            put("request_id", submission.id)
            put("summary", structured.customerSummary)
        }
    }

    private fun Map<String, JsonElement>.text(key: String): String? =
        (this[key] as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }

    private fun statusFor(outcome: WriteOutcome, synced: String): String =
        if (outcome == WriteOutcome.SYNCED) synced else "${synced}_offline_queued"

    private fun errorBody(message: String): JsonObject = buildJsonObject { put("error", message) }

    companion object {
        private const val TOOL_TIMEOUT_MS = 25_000L
        private const val MAX_INVENTORY_MATCHES = 6
    }
}
