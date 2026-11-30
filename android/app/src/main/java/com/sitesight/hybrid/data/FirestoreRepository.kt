package com.sitesight.hybrid.data

import android.graphics.Bitmap
import com.google.android.gms.tasks.Task
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.Source
import com.google.firebase.firestore.firestore
import com.google.firebase.storage.storage
import com.sitesight.hybrid.model.AppUserRole
import com.sitesight.hybrid.model.CallMode
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.ChatThreads
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.TranscriptEntry
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.ContractorProfileDraft
import com.sitesight.hybrid.model.ContractorProfiles
import com.sitesight.hybrid.model.CrewAvailabilityStatus
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.InventoryStockItem
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.model.QuoteItem
import com.sitesight.hybrid.model.QuotePartItem
import com.sitesight.hybrid.model.QuoteTierLevel
import com.sitesight.hybrid.model.ServiceRequestItem
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.TelemetryRecord
import com.sitesight.hybrid.model.TokenUsage
import com.sitesight.hybrid.model.TokenUsageDay
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.buildQuoteTiers
import com.sitesight.hybrid.model.normalizeContractorId
import com.sitesight.hybrid.model.toWireMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

data class SyncedCollection<T>(
    val items: List<T> = emptyList(),
    val hasPendingWrites: Boolean = false,
    val fromCache: Boolean = false,
)

enum class WriteOutcome { SYNCED, QUEUED }

data class AuthSession(
    val uid: String,
    val email: String,
    val displayName: String,
)

data class ServiceRequestSubmission(
    val id: String,
    val outcome: WriteOutcome,
    val photoProblem: String? = null,
)

class FirebaseOperationException(message: String, cause: Throwable? = null) : Exception(message, cause)

fun describeFirebaseError(t: Throwable): String = when (t) {
    is FirebaseFirestoreException -> when (t.code) {
        FirebaseFirestoreException.Code.PERMISSION_DENIED ->
            "Firestore rejected this (permission denied). Sign in again or check the entered details."
        FirebaseFirestoreException.Code.UNAVAILABLE -> "Firestore is unreachable right now."
        FirebaseFirestoreException.Code.UNAUTHENTICATED -> "Your sign-in expired. Sign in again."
        else -> "Firestore ${t.code.name}: ${t.message.orEmpty()}"
    }
    is FirebaseAuthException -> t.message ?: "Firebase sign-in failed (${t.errorCode})."
    is FirebaseOperationException -> t.message.orEmpty()
    else -> t.message ?: t::class.java.simpleName
}

class FirestoreRepository {

    private val db get() = Firebase.firestore
    private val auth get() = Firebase.auth
    private val storage get() = Firebase.storage

    var onLateWriteFailure: ((String, Exception) -> Unit)? = null

    fun currentUserId(): String? = runCatching { auth.currentUser?.uid }.getOrNull()

    fun isSignedIn(): Boolean = runCatching { auth.currentUser != null }.getOrDefault(false)

    private class Holder<T>(val value: T)

    private suspend fun <T> withFirebaseTimeout(ms: Long, what: String, block: suspend () -> T): T {
        val holder = withTimeoutOrNull(ms) { Holder(block()) }
            ?: throw FirebaseOperationException("$what timed out. Check your connection and try again.")
        return holder.value
    }

    internal suspend fun awaitWrite(task: Task<Void>, label: String): WriteOutcome {
        val queued = AtomicBoolean(false)
        task.addOnFailureListener { err -> if (queued.get()) onLateWriteFailure?.invoke(label, err) }
        val acked = withTimeoutOrNull(WRITE_ACK_TIMEOUT_MS) {
            task.await()
            true
        }
        if (acked == true) return WriteOutcome.SYNCED
        queued.set(true)
        val earlyError = if (task.isComplete && !task.isSuccessful) task.exception else null
        if (earlyError != null) throw earlyError
        return WriteOutcome.QUEUED
    }

    private fun sessionOf(user: FirebaseUser?): AuthSession {
        val signedIn = user ?: throw FirebaseOperationException("Firebase returned no user.")
        return AuthSession(
            uid = signedIn.uid,
            email = signedIn.email.orEmpty().trim().lowercase(),
            displayName = signedIn.displayName.orEmpty().trim(),
        )
    }

    suspend fun signInWithGoogleIdToken(idToken: String): AuthSession {
        val credential = GoogleAuthProvider.getCredential(idToken, null)
        val result = withFirebaseTimeout(AUTH_TIMEOUT_MS, "Google sign-in") {
            auth.signInWithCredential(credential).await()
        }
        return sessionOf(result.user)
    }

    suspend fun signInDeveloper(email: String, password: String): AuthSession {
        val result = withFirebaseTimeout(AUTH_TIMEOUT_MS, "Developer sign-in") {
            auth.signInWithEmailAndPassword(email.trim().lowercase(), password).await()
        }
        return sessionOf(result.user)
    }

    suspend fun signInAnonymously(): AuthSession {
        val result = withFirebaseTimeout(AUTH_TIMEOUT_MS, "Demo sign-in") {
            auth.signInAnonymously().await()
        }
        return sessionOf(result.user)
    }

    fun signOut() {
        runCatching { auth.signOut() }
    }

    private fun bindingKey(email: String): String =
        email.trim().lowercase().replace(Regex("[^a-z0-9@._+-]"), "_")

    suspend fun findOwnContractorProfile(uid: String, email: String): CrewMember? {
        var lastError: Throwable? = null
        repeat(LOOKUP_ATTEMPTS) {
            val attempt = runCatching {
                withFirebaseTimeout(LOOKUP_TIMEOUT_MS, "Contractor profile lookup") { lookupOwnContractor(uid, email) }
            }
            attempt.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            if (attempt.isSuccess) return attempt.getOrNull()
            lastError = attempt.exceptionOrNull()
        }
        throw lastError ?: FirebaseOperationException("Contractor profile lookup failed.")
    }

    private suspend fun lookupOwnContractor(uid: String, email: String): CrewMember? = coroutineScope {
        val cleanEmail = email.trim().lowercase()
        val ownId = ContractorProfiles.profileIdForUid(uid)
        val ownTask = async { db.collection(COL_CONTRACTORS).document(ownId).get(Source.DEFAULT).await() }
        val bindingTask = async {
            if (cleanEmail.isEmpty()) {
                null
            } else {
                db.collection(COL_ACCOUNT_BINDINGS).document(bindingKey(cleanEmail)).get(Source.DEFAULT).await()
            }
        }
        val ownDoc = ownTask.await()
        val own = if (ownDoc.exists()) parseCrewMember(ownDoc) else null
        if (own != null) {
            bindingTask.cancel()
            return@coroutineScope own
        }
        val boundId = bindingTask.await()?.getString("contractor_id")?.trim().orEmpty()
        if (!ContractorProfiles.isOwnedProfileId(boundId)) return@coroutineScope null
        val boundDoc = db.collection(COL_CONTRACTORS).document(boundId).get(Source.DEFAULT).await()
        if (boundDoc.exists()) parseCrewMember(boundDoc) else null
    }

    private fun bindingPayload(
        email: String,
        displayName: String,
        role: AppUserRole,
        contractor: CrewMember?,
    ): Map<String, Any?> = hashMapOf(
        "email" to email.trim().lowercase(),
        "display_name" to displayName,
        "last_role" to if (role == AppUserRole.CONTRACTOR) "contractor" else "customer",
        "contractor_id" to contractor?.id,
        "contractor_name" to contractor?.name,
        "business_name" to contractor?.let { it.businessName.ifBlank { it.roleTitle } },
        "trade" to contractor?.primaryTrade?.wireValue,
        "updated_at" to Instant.now().toString(),
    )

    suspend fun saveContractorBinding(email: String, displayName: String, contractor: CrewMember): WriteOutcome {
        val cleanEmail = email.trim().lowercase()
        if (cleanEmail.isEmpty()) return WriteOutcome.SYNCED
        val task = db.collection(COL_ACCOUNT_BINDINGS).document(bindingKey(cleanEmail))
            .set(bindingPayload(cleanEmail, displayName, AppUserRole.CONTRACTOR, contractor), SetOptions.merge())
        return awaitWrite(task, "contractor binding")
    }

    suspend fun createContractorProfile(
        draft: ContractorProfileDraft,
        email: String,
        displayName: String,
    ): WriteOutcome {
        if (auth.currentUser == null) throw FirebaseOperationException("Sign in with Google first.")
        val cleanEmail = email.trim().lowercase()
        val batch = db.batch()
        batch.set(db.collection(COL_CONTRACTORS).document(draft.id), draft.fields)
        if (cleanEmail.isNotEmpty()) {
            batch.set(
                db.collection(COL_ACCOUNT_BINDINGS).document(bindingKey(cleanEmail)),
                bindingPayload(cleanEmail, displayName, AppUserRole.CONTRACTOR, draft.crewMember),
                SetOptions.merge(),
            )
        }
        return awaitWrite(batch.commit(), "contractor profile")
    }

    fun observeRequests(): Flow<SyncedCollection<ServiceRequestItem>> = callbackFlow {
        val registration = db.collection(COL_REQUESTS)
            .orderBy("created_at", Query.Direction.DESCENDING)
            .limit(40)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull { doc ->
                    val name = doc.getString("customer_name") ?: return@mapNotNull null
                    ServiceRequestItem(
                        id = doc.id,
                        customerName = name,
                        phone = doc.getString("phone").orEmpty(),
                        serviceType = ServiceTrade.fromWire(doc.getString("service_type")),
                        description = doc.getString("description").orEmpty(),
                        address = doc.getString("address").orEmpty(),
                        status = doc.getString("status") ?: "new",
                        urgency = UrgencyLevel.fromWire(doc.getString("urgency")),
                        photoUrl = doc.getString("photo_url"),
                        inferenceSource = doc.getString("inference_source"),
                        createdAt = doc.getString("created_at").orEmpty(),
                    )
                }
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    fun observeQuotes(): Flow<SyncedCollection<QuoteItem>> = callbackFlow {
        val registration = db.collection(COL_QUOTES)
            .orderBy("created_at", Query.Direction.DESCENDING)
            .limit(40)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull { doc ->
                    val name = doc.getString("customer_name") ?: return@mapNotNull null
                    val rawParts = doc.get("parts") as? List<*> ?: emptyList<Any>()
                    val parts = rawParts.mapNotNull { entry ->
                        val map = entry as? Map<*, *> ?: return@mapNotNull null
                        QuotePartItem(
                            inventoryId = map["inventory_id"]?.toString().orEmpty(),
                            name = map["name"]?.toString().orEmpty(),
                            sku = map["sku"]?.toString().orEmpty(),
                            quantity = (map["quantity"] as? Number)?.toInt() ?: 1,
                            unitPriceCents = (map["unit_price_cents"] as? Number)?.toLong() ?: 0L,
                        )
                    }
                    QuoteItem(
                        id = doc.id,
                        customerName = name,
                        description = doc.getString("description").orEmpty(),
                        serviceType = ServiceTrade.fromWire(doc.getString("service_type")),
                        status = doc.getString("status") ?: "draft",
                        totalCents = doc.getLong("total_cents") ?: 0L,
                        laborCents = doc.getLong("labor_cents") ?: 0L,
                        currency = doc.getString("currency") ?: "USD",
                        disclaimer = doc.getString("disclaimer")
                            ?: "Final price confirmed on site before work begins.",
                        estimateSource = doc.getString("estimate_source") ?: "hybrid_ai",
                        parts = parts,
                        goodCents = doc.getLong("good_cents") ?: 0L,
                        betterCents = doc.getLong("better_cents") ?: 0L,
                        bestCents = doc.getLong("best_cents") ?: 0L,
                        selectedTier = QuoteTierLevel.fromWire(doc.getString("selected_tier")),
                        recommendedCrewId = doc.getString("recommended_crew_id"),
                        createdAt = doc.getString("created_at").orEmpty(),
                    )
                }
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    fun observeCrew(): Flow<SyncedCollection<CrewMember>> = callbackFlow {
        val registration = db.collection(COL_CONTRACTORS)
            .limit(40)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull { doc -> parseCrewMember(doc) }
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    private fun parseCrewMember(doc: DocumentSnapshot): CrewMember? {
        val data = doc.data ?: return null
        return ContractorProfiles.fromWire(doc.id, data)
    }

    suspend fun saveContractorProfile(contractor: CrewMember, nowIso: String): WriteOutcome {
        if (auth.currentUser == null) throw FirebaseOperationException("Sign in first.")
        val task = db.collection(COL_CONTRACTORS).document(contractor.id)
            .set(contractor.toWireMap(nowIso), SetOptions.merge())
        return awaitWrite(task, "contractor rates")
    }

    fun observeInventory(): Flow<SyncedCollection<InventoryStockItem>> = callbackFlow {
        val registration = db.collection(COL_INVENTORY)
            .limit(60)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull(::parseInventoryItem)
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    private fun parseInventoryItem(doc: DocumentSnapshot): InventoryStockItem? {
        val name = doc.getString("name") ?: return null
        return InventoryStockItem(
            id = doc.id,
            name = name,
            sku = doc.getString("sku").orEmpty(),
            quantity = (doc.getLong("quantity") ?: 0L).toInt(),
            serviceType = ServiceTrade.fromWire(doc.getString("service_type")),
            unitPriceCents = doc.getLong("unit_price_cents") ?: 0L,
        )
    }

    suspend fun fetchInventory(): List<InventoryStockItem> =
        withFirebaseTimeout(LOOKUP_TIMEOUT_MS, "Inventory lookup") {
            db.collection(COL_INVENTORY).limit(60).get().await().documents.mapNotNull(::parseInventoryItem)
        }

    suspend fun fetchCrew(): List<CrewMember> =
        withFirebaseTimeout(LOOKUP_TIMEOUT_MS, "Contractor lookup") {
            db.collection(COL_CONTRACTORS).limit(40).get().await().documents.mapNotNull(::parseCrewMember)
        }

    fun observeTelemetry(): Flow<SyncedCollection<TelemetryRecord>> = callbackFlow {
        val registration = db.collection(COL_TELEMETRY)
            .orderBy("created_at", Query.Direction.DESCENDING)
            .limit(60)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull { doc ->
                    val task = doc.getString("task") ?: return@mapNotNull null
                    TelemetryRecord(
                        id = doc.id,
                        source = doc.getString("source") ?: HybridResultMeta.SOURCE_ON_DEVICE,
                        platform = doc.getString("platform") ?: "android",
                        task = task,
                        model = doc.getString("model").orEmpty(),
                        latencyMs = doc.getLong("latency_ms") ?: 0L,
                        mode = doc.getString("mode") ?: "prefer_on_device",
                        totalTokens = doc.getLong("total_tokens")?.toInt(),
                        createdAt = doc.getString("created_at").orEmpty(),
                    )
                }
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    suspend fun createServiceRequest(
        customerName: String,
        phone: String,
        trade: ServiceTrade,
        description: String,
        address: String,
        urgency: UrgencyLevel,
        inferenceSource: String?,
        photoBitmap: Bitmap? = null,
    ): ServiceRequestSubmission {
        val id = "req_${UUID.randomUUID().toString().take(8)}"
        var photoUrl: String? = null
        var photoProblem: String? = null
        if (photoBitmap != null) {
            val upload = runCatching {
                withFirebaseTimeout(PHOTO_UPLOAD_TIMEOUT_MS, "Photo upload") { uploadEquipmentPhoto(id, photoBitmap) }
            }
            photoUrl = upload.getOrNull()
            photoProblem = upload.exceptionOrNull()?.let { describeFirebaseError(it) }
        }
        val safePhone = phone.trim().ifBlank { "555-010-0000" }.take(32)
        val payload = hashMapOf<String, Any?>(
            "customer_name" to customerName.trim().ifBlank { "SiteSight Homeowner" }.take(120),
            "phone" to safePhone,
            "service_type" to trade.wireValue,
            "description" to description.trim().ifBlank { "Field service request" }.take(4000),
            "address" to address.trim().ifBlank { null },
            "status" to "new",
            "urgency" to urgency.wireValue,
            "photo_available" to (photoBitmap != null),
            "photo_url" to photoUrl,
            "inference_source" to inferenceSource,
            "created_at" to Instant.now().toString(),
        )
        val outcome = awaitWrite(db.collection(COL_REQUESTS).document(id).set(payload), "service request $id")
        return ServiceRequestSubmission(id = id, outcome = outcome, photoProblem = photoProblem)
    }

    suspend fun createDraftQuoteFromDiagnosis(
        customerName: String,
        description: String,
        trade: ServiceTrade,
        totalCents: Long,
        laborCents: Long,
        parts: List<QuotePartItem>,
        estimateSource: String,
    ): String {
        val id = "qt_${UUID.randomUUID().toString().take(8)}"
        val partsCents = parts.sumOf { it.quantity.coerceAtLeast(0).toLong() * it.unitPriceCents.coerceAtLeast(0L) }
        val tiers = buildQuoteTiers(
            laborCents = laborCents.coerceAtLeast(0L),
            partsCents = partsCents,
            trade = trade,
        )
        val goodCents = tiers[0].totalCents
        val betterCents = tiers[1].totalCents.coerceAtLeast(totalCents.coerceAtLeast(goodCents + 9500L))
        val bestCents = tiers[2].totalCents.coerceAtLeast(betterCents + 14000L)
        val payload = hashMapOf<String, Any?>(
            "customer_name" to customerName.trim().ifBlank { "Field Tech Draft" }.take(120),
            "description" to description.trim().take(2000),
            "service_type" to trade.wireValue,
            "status" to "draft",
            "total_cents" to totalCents.coerceAtLeast(0L),
            "labor_cents" to laborCents.coerceAtLeast(0L),
            "good_cents" to goodCents,
            "better_cents" to betterCents,
            "best_cents" to bestCents,
            "selected_tier" to QuoteTierLevel.BETTER.wireValue,
            "currency" to "USD",
            "disclaimer" to "Final price confirmed on site before work begins.",
            "estimate_source" to estimateSource,
            "parts" to parts.map {
                mapOf(
                    "inventory_id" to it.inventoryId,
                    "name" to it.name,
                    "sku" to it.sku,
                    "quantity" to it.quantity,
                    "unit_price_cents" to it.unitPriceCents,
                )
            },
            "created_at" to Instant.now().toString(),
        )
        awaitWrite(db.collection(COL_QUOTES).document(id).set(payload), "quote $id")
        return id
    }

    suspend fun approveQuote(
        quoteId: String,
        selectedTier: QuoteTierLevel? = null,
        totalCents: Long? = null,
        recommendedCrewId: String? = null,
    ): WriteOutcome {
        val updates = hashMapOf<String, Any>(
            "status" to "approved",
        )
        if (selectedTier != null) {
            updates["selected_tier"] = selectedTier.wireValue
        }
        if (totalCents != null && totalCents >= 0L) {
            updates["total_cents"] = totalCents
        }
        if (!recommendedCrewId.isNullOrBlank()) {
            updates["recommended_crew_id"] = recommendedCrewId
        }
        return awaitWrite(db.collection(COL_QUOTES).document(quoteId).update(updates), "quote $quoteId")
    }

    suspend fun adjustInventory(itemId: String, newQuantity: Int): WriteOutcome =
        awaitWrite(
            db.collection(COL_INVENTORY).document(itemId).update("quantity", newQuantity.coerceAtLeast(0)),
            "inventory $itemId",
        )

    suspend fun uploadEquipmentPhoto(requestId: String, bitmap: Bitmap): String {
        if (auth.currentUser == null) throw FirebaseOperationException("Sign in to attach photos.")
        val stream = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 82, stream)
        val bytes = stream.toByteArray()
        val ref = storage.reference.child("requests/$requestId/photo-${System.currentTimeMillis()}.jpg")
        ref.putBytes(bytes).await()
        return ref.downloadUrl.await().toString()
    }

    suspend fun logTelemetry(
        source: String,
        task: String,
        model: String,
        latencyMs: Long,
        mode: String,
        totalTokens: Int? = null,
        contractorId: String? = null,
        tokensEstimated: Boolean = false,
    ) {
        val validSource = if (source == HybridResultMeta.SOURCE_ON_DEVICE) {
            HybridResultMeta.SOURCE_ON_DEVICE
        } else {
            HybridResultMeta.SOURCE_IN_CLOUD
        }
        val payload = hashMapOf<String, Any?>(
            "source" to validSource,
            "platform" to "android",
            "task" to task,
            "model" to model,
            "latency_ms" to latencyMs.coerceAtLeast(0L),
            "mode" to mode,
            "created_at" to Instant.now().toString(),
        )
        if (totalTokens != null && totalTokens > 0) {
            payload["total_tokens"] = totalTokens
        }
        payload["tokens_estimated"] = tokensEstimated
        if (!contractorId.isNullOrBlank()) {
            payload["contractor_id"] = normalizeContractorId(contractorId)
        }
        db.collection(COL_TELEMETRY).add(payload)
    }

    fun recordTokenUsage(contractorId: String, onDevice: Boolean, tokens: Long, now: Instant = Instant.now()) {
        if (contractorId.isBlank()) return
        val dayKey = TokenUsage.dayKey(now)
        val fields = hashMapOf<String, Any>(
            TokenUsage.FIELD_CONTRACTOR_ID to normalizeContractorId(contractorId),
            TokenUsage.FIELD_DAY_KEY to dayKey,
            TokenUsage.FIELD_UPDATED_AT to ContractorCalendar.wireTimestamp(now),
        )
        TokenUsage.counterDeltas(onDevice, tokens).forEach { (name, delta) ->
            fields[name] = FieldValue.increment(delta)
        }
        db.collection(TokenUsage.COLLECTION)
            .document(TokenUsage.docId(contractorId, dayKey))
            .set(fields, SetOptions.merge())
    }

    fun observeTokenUsage(contractorId: String, dayKey: String): Flow<TokenUsageDay> = callbackFlow {
        val registration = db.collection(TokenUsage.COLLECTION)
            .document(TokenUsage.docId(contractorId, dayKey))
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                trySend(TokenUsage.fromFields(dayKey, snapshot?.takeIf { it.exists() }?.data))
            }
        awaitClose { registration.remove() }
    }

    suspend fun seedDemoWorkspace(): Result<WriteOutcome> = runCatching {
        if (auth.currentUser == null) throw FirebaseOperationException("Sign in first.")
        val now = Instant.now()
        val batch = db.batch()

        val req1 = db.collection(COL_REQUESTS).document("demo_req_hvac_01")
        batch.set(
            req1,
            mapOf(
                "customer_name" to "Elena Vance",
                "phone" to "415-555-0148",
                "service_type" to "hvac",
                "description" to "Carrier rooftop heat pump humming on startup, warm air inside suite 204.",
                "address" to "742 Evergreen Terrace, Mechanical Room B",
                "status" to "new",
                "urgency" to "urgent",
                "inference_source" to "on_device",
                "created_at" to now.toString(),
            ),
        )

        val req2 = db.collection(COL_REQUESTS).document("demo_req_plumb_02")
        batch.set(
            req2,
            mapOf(
                "customer_name" to "Marcus Chen",
                "phone" to "415-555-0192",
                "service_type" to "plumbing",
                "description" to "Pinhole leak on 3/4-inch copper cold supply riser above water heater.",
                "address" to "180 Howard St, Basement Utility",
                "status" to "dispatched",
                "urgency" to "emergency",
                "inference_source" to "in_cloud",
                "created_at" to now.minusSeconds(1200).toString(),
            ),
        )

        val inv1 = db.collection(COL_INVENTORY).document("inv_cap_45_5")
        batch.set(
            inv1,
            mapOf(
                "name" to "45/5 uF 440V Dual Run Capacitor",
                "sku" to "HVAC-CAP-4505",
                "quantity" to 6,
                "service_type" to "hvac",
                "unit_price_cents" to 4200L,
            ),
        )

        val inv2 = db.collection(COL_INVENTORY).document("inv_sharkbite_34")
        batch.set(
            inv2,
            mapOf(
                "name" to "3/4\" Copper Slip Coupling + Shutoff",
                "sku" to "PLM-CPL-075",
                "quantity" to 4,
                "service_type" to "plumbing",
                "unit_price_cents" to 3800L,
            ),
        )

        val inv3 = db.collection(COL_INVENTORY).document("inv_breaker_20a")
        batch.set(
            inv3,
            mapOf(
                "name" to "20A Dual-Function AFCI/GFCI Breaker",
                "sku" to "ELC-BRK-20DF",
                "quantity" to 5,
                "service_type" to "electrical",
                "unit_price_cents" to 6400L,
            ),
        )

        val quote1 = db.collection(COL_QUOTES).document("demo_quote_01")
        batch.set(
            quote1,
            mapOf(
                "customer_name" to "Elena Vance",
                "description" to "Better Option: Replace swollen 45/5 uF capacitor + install hard-start kit & clean condenser coils.",
                "service_type" to "hvac",
                "status" to "draft",
                "total_cents" to 43730L,
                "labor_cents" to 24500L,
                "good_cents" to 28700L,
                "better_cents" to 43730L,
                "best_cents" to 73115L,
                "selected_tier" to "better",
                "currency" to "USD",
                "disclaimer" to "Final price confirmed on site before work begins.",
                "estimate_source" to "hybrid_ai",
                "parts" to listOf(
                    mapOf(
                        "inventory_id" to "inv_cap_45_5",
                        "name" to "45/5 uF 440V Dual Run Capacitor",
                        "sku" to "HVAC-CAP-4505",
                        "quantity" to 1,
                        "unit_price_cents" to 4200L,
                    ),
                ),
                "created_at" to now.minusSeconds(600).toString(),
            ),
        )

        awaitWrite(batch.commit(), "demo data")
    }

    fun observeLiveCalls(): Flow<SyncedCollection<LiveCallItem>> = callbackFlow {
        val registration = db.collection(COL_CALLS)
            .orderBy("created_at", Query.Direction.DESCENDING)
            .limit(25)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull(::parseLiveCall)
                trySend(
                    SyncedCollection(
                        items = list,
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    fun newContractorCall(
        contractor: CrewMember,
        callerName: String,
        callerEmail: String,
    ): LiveCallItem {
        val id = "call_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(4)}"
        val now = ContractorCalendar.wireTimestamp(Instant.now())
        val safeCaller = callerName.trim().ifBlank { "Homeowner" }
        val business = contractor.businessName.ifBlank { contractor.roleTitle }
        val greeting = "Hi $safeCaller, this is ${contractor.name}'s AI receptionist at $business. What's going on with your ${contractor.primaryTrade.displayLabel.lowercase()} issue?"
        return LiveCallItem(
            id = id,
            contractorId = contractor.id,
            contractorName = contractor.name,
            businessName = business,
            trade = contractor.primaryTrade,
            callerName = safeCaller,
            callerEmail = callerEmail.trim().lowercase(),
            callerPhone = "",
            status = CallStatus.RINGING,
            mode = CallMode.AI,
            callerRole = FlowRoles.CUSTOMER,
            threadId = ChatThreads.threadId(contractor.id, callerEmail),
            urgency = "urgent",
            aiSummary = "${contractor.primaryTrade.displayLabel} call. AI receptionist is listening.",
            transcriptPreview = greeting,
            transcript = listOf(TranscriptEntry(FlowRoles.AI, greeting, now)),
            contractorResponse = null,
            createdAt = now,
            updatedAt = now,
        )
    }

    suspend fun publishContractorCall(call: LiveCallItem): WriteOutcome {
        val payload = hashMapOf<String, Any?>(
            "contractor_id" to call.contractorId,
            "contractor_name" to call.contractorName,
            "business_name" to call.businessName,
            "trade" to call.trade.wireValue,
            "caller_name" to call.callerName,
            "caller_email" to call.callerEmail,
            "caller_phone" to "",
            "status" to call.status,
            "mode" to call.mode,
            "caller_role" to call.callerRole,
            "urgency" to call.urgency,
            "ai_summary" to call.aiSummary,
            "transcript_preview" to call.transcriptPreview,
            "transcript" to call.transcript.map { it.toWireMap() },
            "thread_id" to call.threadId,
            "booking_id" to call.bookingId,
            "created_at" to call.createdAt,
            "updated_at" to call.updatedAt,
        )
        if (call.mode == CallMode.DIRECT) {
            payload["direction"] = if (call.callerRole == FlowRoles.CONTRACTOR) "contractor_to_customer" else "customer_to_contractor"
            payload["rtc_offer"] = null
            payload["rtc_answer"] = null
        }
        return awaitWrite(db.collection(COL_CALLS).document(call.id).set(payload), "call to ${call.contractorName}")
    }

    suspend fun mergeCall(call: LiveCallItem, fields: Map<String, Any?>): WriteOutcome {
        val payload = HashMap<String, Any?>(fields)
        payload["contractor_name"] = call.contractorName
        payload["caller_name"] = call.callerName
        payload["updated_at"] = ContractorCalendar.wireTimestamp(Instant.now())
        return awaitWrite(
            db.collection(COL_CALLS).document(call.id).set(payload, SetOptions.merge()),
            "call update",
        )
    }

    fun observeBookings(contractorId: String): Flow<SyncedCollection<ContractorBooking>> = callbackFlow {
        val normalizedId = normalizeContractorId(contractorId)
        val registration = db.collection(COL_BOOKINGS)
            .whereEqualTo("contractor_id", normalizedId)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener
                val list = snapshot.documents.mapNotNull(::parseBooking)
                trySend(
                    SyncedCollection(
                        items = ContractorCalendar.sortByStart(list),
                        hasPendingWrites = snapshot.metadata.hasPendingWrites(),
                        fromCache = snapshot.metadata.isFromCache,
                    ),
                )
            }
        awaitClose { registration.remove() }
    }

    suspend fun upsertBooking(booking: ContractorBooking): WriteOutcome =
        awaitWrite(db.collection(COL_BOOKINGS).document(booking.id).set(booking.toWireMap()), "booking")

    companion object {
        const val WRITE_ACK_TIMEOUT_MS = 8_000L
        const val AUTH_TIMEOUT_MS = 20_000L
        const val LOOKUP_TIMEOUT_MS = 20_000L
        const val LOOKUP_ATTEMPTS = 2
        const val PHOTO_UPLOAD_TIMEOUT_MS = 20_000L
        const val COL_REQUESTS = "requests"
        const val COL_QUOTES = "quotes"
        const val COL_INVENTORY = "inventory"
        const val COL_CONTRACTORS = "contractors"
        const val COL_TELEMETRY = "telemetry"
        const val COL_CALLS = "calls"
        const val COL_ACCOUNT_BINDINGS = "account_bindings"
        const val COL_BOOKINGS = "bookings"
    }
}
