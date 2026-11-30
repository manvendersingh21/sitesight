package com.sitesight.hybrid.data

import com.google.firebase.Firebase
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentChange
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.firestore
import com.sitesight.hybrid.model.Bill
import com.sitesight.hybrid.model.Bills
import com.sitesight.hybrid.model.CallMode
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.CalendarLinkDoc
import com.sitesight.hybrid.model.CalendarLinks
import com.sitesight.hybrid.model.CallerLocation
import com.sitesight.hybrid.model.ChatMessage
import com.sitesight.hybrid.model.ChatThreads
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.InboxItem
import com.sitesight.hybrid.model.InventoryStockItem
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.model.ProPhoto
import com.sitesight.hybrid.model.ProPhotos
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.TranscriptEntry
import com.sitesight.hybrid.model.normalizeContractorId
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Instant

data class IceCandidateWire(
    val id: String,
    val from: String,
    val candidate: String,
    val sdpMid: String?,
    val sdpMLineIndex: Int?,
)

internal fun parseLiveCall(doc: DocumentSnapshot): LiveCallItem? {
    val contractorName = doc.getString("contractor_name") ?: return null
    val callerName = doc.getString("caller_name") ?: return null
    val offer = doc.get("rtc_offer") as? Map<*, *>
    val answer = doc.get("rtc_answer") as? Map<*, *>
    return LiveCallItem(
        id = doc.id,
        contractorId = doc.getString("contractor_id").orEmpty(),
        contractorName = contractorName,
        businessName = doc.getString("business_name").orEmpty(),
        trade = ServiceTrade.fromWire(doc.getString("trade")),
        callerName = callerName,
        callerEmail = doc.getString("caller_email").orEmpty(),
        callerPhone = "",
        status = doc.getString("status") ?: CallStatus.RINGING,
        urgency = doc.getString("urgency") ?: "urgent",
        aiSummary = doc.getString("ai_summary").orEmpty(),
        transcriptPreview = doc.getString("transcript_preview").orEmpty(),
        contractorResponse = doc.getString("contractor_response"),
        createdAt = doc.getString("created_at").orEmpty(),
        updatedAt = doc.getString("updated_at").orEmpty(),
        mode = doc.getString("mode") ?: CallMode.AI,
        callerRole = doc.getString("caller_role") ?: FlowRoles.CUSTOMER,
        transcript = TranscriptEntry.fromWire(doc.get("transcript")),
        callerLocation = CallerLocation.fromWire(doc.get("caller_location")),
        threadId = doc.getString("thread_id").orEmpty(),
        bookingId = doc.getString("booking_id"),
        endedAt = doc.getString("ended_at"),
        rtcOfferSdp = offer?.get("sdp")?.toString(),
        rtcAnswerSdp = answer?.get("sdp")?.toString(),
    )
}

internal fun parseBooking(doc: DocumentSnapshot): ContractorBooking? {
    val booking = ContractorBooking(
        id = doc.id,
        contractorId = doc.getString("contractor_id").orEmpty(),
        contractorName = doc.getString("contractor_name").orEmpty(),
        businessName = doc.getString("business_name").orEmpty(),
        trade = doc.getString("trade") ?: doc.getString("contractor_trade").orEmpty(),
        customerName = doc.getString("customer_name").orEmpty(),
        customerEmail = doc.getString("customer_email").orEmpty(),
        customerPhone = "",
        description = doc.getString("description").orEmpty(),
        address = doc.getString("address").orEmpty(),
        startsAt = doc.getString("starts_at").orEmpty(),
        endsAt = doc.getString("ends_at").orEmpty(),
        status = doc.getString("status") ?: ContractorCalendar.STATUS_BOOKED,
        source = doc.getString("source") ?: ContractorCalendar.SOURCE_IN_APP,
        selectionMode = doc.getString("selection_mode").orEmpty(),
        summary = doc.getString("summary").orEmpty(),
        createdAt = doc.getString("created_at").orEmpty(),
        currency = doc.getString("currency") ?: "USD",
        estimateCents = doc.getLong("estimate_cents") ?: 0L,
        callId = doc.getString("call_id"),
        threadId = doc.getString("thread_id"),
    )
    return booking.takeIf { it.startInstant() != null }
}

private fun parseMessage(doc: DocumentSnapshot): ChatMessage? {
    val body = doc.getString("body") ?: return null
    val threadId = doc.getString("thread_id") ?: return null
    return ChatMessage(
        id = doc.id,
        threadId = threadId,
        contractorId = doc.getString("contractor_id").orEmpty(),
        contractorName = doc.getString("contractor_name").orEmpty(),
        businessName = doc.getString("business_name").orEmpty(),
        trade = doc.getString("trade").orEmpty(),
        customerName = doc.getString("customer_name").orEmpty(),
        customerEmail = doc.getString("customer_email").orEmpty(),
        senderRole = doc.getString("sender_role") ?: FlowRoles.CUSTOMER,
        senderName = doc.getString("sender_name").orEmpty(),
        body = body,
        quoteId = doc.getString("quote_id"),
        callId = doc.getString("call_id"),
        bookingId = doc.getString("booking_id"),
        onBehalfOf = doc.getString("on_behalf_of"),
        createdAt = doc.getString("created_at").orEmpty(),
    )
}

private fun parseProPhoto(doc: DocumentSnapshot): ProPhoto? {
    val imageData = doc.getString("image_data") ?: return null
    if (ProPhotos.base64Payload(imageData) == null) return null
    val createdAt = when (val raw = doc.get("created_at")) {
        is String -> raw
        is Number -> ContractorCalendar.wireTimestamp(Instant.ofEpochMilli(raw.toLong()))
        is Timestamp -> ContractorCalendar.wireTimestamp(raw.toDate().toInstant())
        else -> ""
    }
    return ProPhoto(
        id = doc.id,
        contractorId = doc.getString("contractor_id").orEmpty(),
        contractorName = doc.getString("contractor_name").orEmpty(),
        caption = doc.getString("caption").orEmpty(),
        imageData = imageData,
        width = (doc.getLong("width") ?: 0L).toInt(),
        height = (doc.getLong("height") ?: 0L).toInt(),
        createdAt = createdAt,
    )
}

private fun parseInbox(doc: DocumentSnapshot): InboxItem? {
    val kind = doc.getString("kind") ?: return null
    return InboxItem(
        id = doc.id,
        recipientRole = doc.getString("recipient_role") ?: FlowRoles.CONTRACTOR,
        contractorId = doc.getString("contractor_id").orEmpty(),
        customerEmail = doc.getString("customer_email").orEmpty(),
        kind = kind,
        title = doc.getString("title").orEmpty(),
        body = doc.getString("body").orEmpty(),
        callId = doc.getString("call_id"),
        bookingId = doc.getString("booking_id"),
        threadId = doc.getString("thread_id").orEmpty(),
        read = doc.getBoolean("read") ?: false,
        createdAt = doc.getString("created_at").orEmpty(),
    )
}

private fun parseBill(doc: DocumentSnapshot): Bill? {
    if (doc.getString("kind") != "bill") return null
    val lines = Bills.parseLineItems(doc.get("line_items"))
    return Bill(
        id = doc.id,
        contractorId = doc.getString("contractor_id").orEmpty(),
        contractorName = doc.getString("contractor_name").orEmpty(),
        businessName = doc.getString("business_name").orEmpty(),
        customerEmail = doc.getString("customer_email").orEmpty(),
        customerName = doc.getString("customer_name").orEmpty(),
        threadId = doc.getString("thread_id").orEmpty(),
        callId = doc.getString("call_id"),
        bookingId = doc.getString("booking_id"),
        lineItems = lines,
        notes = doc.getString("notes").orEmpty(),
        totalCents = doc.getLong("total_cents") ?: Bills.totalCents(lines),
        status = doc.getString("status") ?: "draft",
        createdAt = doc.getString("created_at").orEmpty(),
        sentAt = doc.getString("sent_at"),
    )
}

class ClientFlowStore(private val repository: FirestoreRepository) {

    private val db get() = Firebase.firestore

    private fun now(): String = ContractorCalendar.wireTimestamp(Instant.now())

    private fun byContractor(collection: String, contractorId: String): Query =
        db.collection(collection).whereIn("contractor_id", ChatThreads.contractorIdVariants(contractorId))

    private fun byCustomer(collection: String, field: String, email: String): Query =
        db.collection(collection).whereEqualTo(field, email.trim().lowercase())

    private fun <T> observeList(query: Query, parse: (DocumentSnapshot) -> T?): Flow<List<T>> = callbackFlow {
        val registration = query.addSnapshotListener { snapshot, error ->
            if (error != null) {
                close(error)
                return@addSnapshotListener
            }
            if (snapshot == null) return@addSnapshotListener
            trySend(snapshot.documents.mapNotNull(parse))
        }
        awaitClose { registration.remove() }
    }

    fun observeMessages(contractorId: String?, customerEmail: String?): Flow<List<ChatMessage>> =
        observeList(
            if (contractorId != null) byContractor(COL_MESSAGES, contractorId) else byCustomer(COL_MESSAGES, "customer_email", customerEmail.orEmpty()),
            ::parseMessage,
        )

    fun observeInbox(contractorId: String?, customerEmail: String?): Flow<List<InboxItem>> =
        observeList(
            if (contractorId != null) {
                db.collection(COL_INBOX)
                    .whereEqualTo("contractor_id", normalizeContractorId(contractorId))
                    .whereEqualTo("recipient_role", FlowRoles.CONTRACTOR)
            } else {
                byCustomer(COL_INBOX, "customer_email", customerEmail.orEmpty())
                    .whereEqualTo("recipient_role", FlowRoles.CUSTOMER)
            },
            ::parseInbox,
        )

    fun observeBookings(contractorId: String?, customerEmail: String?): Flow<List<ContractorBooking>> =
        observeList(
            if (contractorId != null) byContractor(COL_BOOKINGS, contractorId) else byCustomer(COL_BOOKINGS, "customer_email", customerEmail.orEmpty()),
            ::parseBooking,
        )

    fun observeBills(contractorId: String?, customerEmail: String?): Flow<List<Bill>> =
        observeList(
            if (contractorId != null) byContractor(COL_QUOTES, contractorId) else byCustomer(COL_QUOTES, "customer_email", customerEmail.orEmpty()),
            ::parseBill,
        )

    fun observeCalls(contractorId: String?, customerEmail: String?): Flow<List<LiveCallItem>> =
        observeList(
            if (contractorId != null) byContractor(COL_CALLS, contractorId) else byCustomer(COL_CALLS, "caller_email", customerEmail.orEmpty()),
            ::parseLiveCall,
        )

    fun observeCall(callId: String): Flow<LiveCallItem?> = callbackFlow {
        val registration = db.collection(COL_CALLS).document(callId).addSnapshotListener { snapshot, error ->
            if (error != null) {
                close(error)
                return@addSnapshotListener
            }
            trySend(snapshot?.let(::parseLiveCall))
        }
        awaitClose { registration.remove() }
    }

    suspend fun sendMessage(message: ChatMessage): WriteOutcome =
        repository.awaitWrite(
            db.collection(COL_MESSAGES).document(message.id).set(message.toWireMap()),
            "message",
        )

    suspend fun writeInbox(item: InboxItem): WriteOutcome =
        repository.awaitWrite(db.collection(COL_INBOX).document(item.id).set(item.toWireMap()), "alert")

    suspend fun markInboxRead(ids: Collection<String>) {
        if (ids.isEmpty()) return
        val batch = db.batch()
        ids.forEach { id -> batch.set(db.collection(COL_INBOX).document(id), mapOf("read" to true), SetOptions.merge()) }
        repository.awaitWrite(batch.commit(), "alerts")
    }

    suspend fun updateBooking(bookingId: String, fields: Map<String, Any?>): WriteOutcome =
        repository.awaitWrite(
            db.collection(COL_BOOKINGS).document(bookingId).set(fields, SetOptions.merge()),
            "booking",
        )

    fun observeCalendarLink(contractorId: String): Flow<CalendarLinkDoc?> = callbackFlow {
        val registration = db.collection(CalendarLinks.COLLECTION).document(normalizeContractorId(contractorId))
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                val doc = snapshot?.takeIf { it.exists() }
                trySend(
                    doc?.let {
                        CalendarLinkDoc(
                            writer = it.getString("writer"),
                            webLinkedAt = it.get("web_linked_at")?.toString(),
                            androidLinkedAt = it.get("android_linked_at")?.toString(),
                        )
                    },
                )
            }
        awaitClose { registration.remove() }
    }

    suspend fun claimCalendarWriter(contractorId: String): WriteOutcome {
        val stamp = now()
        return repository.awaitWrite(
            db.collection(CalendarLinks.COLLECTION).document(normalizeContractorId(contractorId)).set(
                mapOf(
                    "contractor_id" to normalizeContractorId(contractorId),
                    "writer" to CalendarLinks.WRITER_ANDROID,
                    "android_linked_at" to stamp,
                    "updated_at" to stamp,
                ),
                SetOptions.merge(),
            ),
            "calendar link",
        )
    }

    suspend fun releaseCalendarLink(contractorId: String, link: CalendarLinkDoc?): WriteOutcome {
        val ref = db.collection(CalendarLinks.COLLECTION).document(normalizeContractorId(contractorId))
        if (link?.webLinkedAt.isNullOrBlank()) return repository.awaitWrite(ref.delete(), "calendar unlink")
        return repository.awaitWrite(
            ref.set(
                mapOf(
                    "contractor_id" to normalizeContractorId(contractorId),
                    "writer" to CalendarLinks.WRITER_WEB,
                    "android_linked_at" to FieldValue.delete(),
                    "updated_at" to now(),
                ),
                SetOptions.merge(),
            ),
            "calendar unlink",
        )
    }

    suspend fun fetchContractorBookings(contractorId: String): List<ContractorBooking> =
        withTimeoutOrNull(FETCH_TIMEOUT_MS) {
            byContractor(COL_BOOKINGS, contractorId).get().await().documents.mapNotNull(::parseBooking)
        }.orEmpty()

    suspend fun fetchProPhotos(contractorId: String): List<ProPhoto> {
        val docs = withTimeoutOrNull(FETCH_TIMEOUT_MS) {
            db.collection(ProPhotos.COLLECTION)
                .whereEqualTo("contractor_id", normalizeContractorId(contractorId))
                .limit(ProPhotos.QUERY_LIMIT.toLong())
                .get()
                .await()
                .documents
        } ?: throw FirebaseOperationException("Work photos took too long to load.")
        return ProPhotos.newest(docs.mapNotNull(::parseProPhoto))
    }

    suspend fun addProPhoto(photo: ProPhoto): WriteOutcome =
        repository.awaitWrite(
            db.collection(ProPhotos.COLLECTION).document(photo.id).set(photo.toWireMap()),
            "work photo",
        )

    suspend fun deleteProPhoto(id: String): WriteOutcome =
        repository.awaitWrite(db.collection(ProPhotos.COLLECTION).document(id).delete(), "work photo delete")

    suspend fun saveBill(bill: Bill): WriteOutcome =
        repository.awaitWrite(db.collection(COL_QUOTES).document(bill.id).set(bill.toWireMap()), "bill")

    suspend fun addIceCandidate(callId: String, candidate: IceCandidateWire): WriteOutcome =
        repository.awaitWrite(
            db.collection(COL_CALLS).document(callId).collection(COL_ICE).document(candidate.id).set(
                mapOf(
                    "from" to candidate.from,
                    "candidate" to candidate.candidate,
                    "sdpMid" to candidate.sdpMid,
                    "sdpMLineIndex" to candidate.sdpMLineIndex,
                    "created_at" to now(),
                ),
            ),
            "call candidate",
        )

    fun observeIceCandidates(callId: String, from: String): Flow<List<IceCandidateWire>> = callbackFlow {
        val registration = db.collection(COL_CALLS).document(callId).collection(COL_ICE)
            .whereEqualTo("from", from)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val added = snapshot.documentChanges
                    .filter { it.type == DocumentChange.Type.ADDED }
                    .mapNotNull { change ->
                        val doc = change.document
                        val candidate = doc.getString("candidate") ?: return@mapNotNull null
                        IceCandidateWire(
                            id = doc.id,
                            from = from,
                            candidate = candidate,
                            sdpMid = doc.getString("sdpMid"),
                            sdpMLineIndex = doc.getLong("sdpMLineIndex")?.toInt(),
                        )
                    }
                if (added.isNotEmpty()) trySend(added)
            }
        awaitClose { registration.remove() }
    }

    suspend fun fetchInventory(): List<InventoryStockItem> =
        withTimeoutOrNull(FETCH_TIMEOUT_MS) {
            db.collection(COL_INVENTORY).get().await().documents.mapNotNull { doc ->
                val name = doc.getString("name") ?: return@mapNotNull null
                InventoryStockItem(
                    id = doc.id,
                    name = name,
                    sku = doc.getString("sku").orEmpty(),
                    quantity = (doc.getLong("quantity") ?: 0L).toInt(),
                    serviceType = ServiceTrade.fromWire(doc.getString("service_type")),
                    unitPriceCents = doc.getLong("unit_price_cents") ?: 0L,
                )
            }
        }.orEmpty()

    suspend fun upsertInventoryItem(item: InventoryStockItem, contractorId: String?): WriteOutcome {
        val fields = hashMapOf<String, Any?>(
            "sku" to item.sku,
            "name" to item.name,
            "service_type" to item.serviceType.wireValue,
            "unit_price_cents" to item.unitPriceCents,
            "quantity" to item.quantity,
        )
        if (contractorId != null) fields["contractor_id"] = normalizeContractorId(contractorId)
        return repository.awaitWrite(
            db.collection(COL_INVENTORY).document(item.id).set(fields, SetOptions.merge()),
            "inventory item",
        )
    }

    suspend fun seedInventory(items: List<InventoryStockItem>) {
        if (items.isEmpty()) return
        val batch = db.batch()
        items.forEach { item ->
            batch.set(
                db.collection(COL_INVENTORY).document(item.id),
                mapOf(
                    "sku" to item.sku,
                    "name" to item.name,
                    "service_type" to item.serviceType.wireValue,
                    "unit_price_cents" to item.unitPriceCents,
                    "quantity" to item.quantity,
                ),
                SetOptions.merge(),
            )
        }
        repository.awaitWrite(batch.commit(), "inventory seed")
    }

    fun newDirectCall(
        contractor: CrewMember,
        customerName: String,
        customerEmail: String,
        callerRole: String,
        epochMillis: Long,
    ): LiveCallItem {
        val created = ContractorCalendar.wireTimestamp(Instant.ofEpochMilli(epochMillis))
        val cleanEmail = customerEmail.trim().lowercase()
        return LiveCallItem(
            id = "call_${epochMillis}_${com.sitesight.hybrid.model.shortRandomSuffix()}",
            contractorId = normalizeContractorId(contractor.id),
            contractorName = contractor.name,
            businessName = contractor.businessName.ifBlank { contractor.roleTitle },
            trade = contractor.primaryTrade,
            callerName = customerName.trim().ifBlank { "Customer" },
            callerEmail = cleanEmail,
            status = CallStatus.RINGING,
            urgency = "routine",
            aiSummary = "",
            transcriptPreview = "",
            createdAt = created,
            updatedAt = created,
            mode = CallMode.DIRECT,
            callerRole = callerRole,
            threadId = ChatThreads.threadId(contractor.id, cleanEmail),
        )
    }

    companion object {
        const val COL_MESSAGES = "messages"
        const val COL_INBOX = "inbox"
        const val COL_BOOKINGS = "bookings"
        const val COL_QUOTES = "quotes"
        const val COL_CALLS = "calls"
        const val COL_ICE = "ice"
        const val COL_INVENTORY = "inventory"
        const val FETCH_TIMEOUT_MS = 6_000L
    }
}
