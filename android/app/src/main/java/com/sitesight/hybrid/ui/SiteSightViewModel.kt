package com.sitesight.hybrid.ui

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.sitesight.hybrid.ai.HybridAiException
import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.ai.OnDeviceModelMonitor
import com.sitesight.hybrid.alerts.AlertSession
import com.sitesight.hybrid.alerts.SessionAlerts
import com.sitesight.hybrid.data.ClientFlowStore
import com.sitesight.hybrid.data.DeviceCalendarSync
import com.sitesight.hybrid.data.FirestoreRepository
import com.sitesight.hybrid.data.ProPhotoCodec
import com.sitesight.hybrid.data.ServiceRequestSubmission
import com.sitesight.hybrid.data.SyncedCollection
import com.sitesight.hybrid.data.WriteOutcome
import com.sitesight.hybrid.data.describeFirebaseError
import com.sitesight.hybrid.location.CallerLocator
import com.sitesight.hybrid.location.LocateResult
import com.sitesight.hybrid.model.AppUserRole
import com.sitesight.hybrid.model.Bill
import com.sitesight.hybrid.model.BillLineItem
import com.sitesight.hybrid.model.BillStatus
import com.sitesight.hybrid.model.Bills
import com.sitesight.hybrid.model.BookingEditPlan
import com.sitesight.hybrid.model.BookingSlot
import com.sitesight.hybrid.model.CalendarLinks
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.CallerLocation
import com.sitesight.hybrid.model.ChatMessage
import com.sitesight.hybrid.model.ChatThreadRef
import com.sitesight.hybrid.model.ChatThreadSummary
import com.sitesight.hybrid.model.ChatThreads
import com.sitesight.hybrid.model.ClientFlowText
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.ContractorOnboardingInput
import com.sitesight.hybrid.model.ContractorRatesEdit
import com.sitesight.hybrid.model.ContractorProfiles
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.DevAccounts
import com.sitesight.hybrid.model.DevLoginResult
import com.sitesight.hybrid.model.DeviceCalendar
import com.sitesight.hybrid.model.EscalationDecision
import com.sitesight.hybrid.model.FieldNoteOutput
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.GoogleCalendarLinkUi
import com.sitesight.hybrid.model.HackathonPreset
import com.sitesight.hybrid.model.HybridModeOption
import com.sitesight.hybrid.model.HybridRaceResult
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.InboxItem
import com.sitesight.hybrid.model.InboxKinds
import com.sitesight.hybrid.model.InventoryCatalog
import com.sitesight.hybrid.model.InventoryStockItem
import com.sitesight.hybrid.model.LineKinds
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.model.ManualAnalysisOutput
import com.sitesight.hybrid.model.OnDeviceReadiness
import com.sitesight.hybrid.model.ProPhoto
import com.sitesight.hybrid.model.ProPhotos
import com.sitesight.hybrid.model.ProProfiles
import com.sitesight.hybrid.model.QuoteItem
import com.sitesight.hybrid.model.QuotePartItem
import com.sitesight.hybrid.model.QuoteTierLevel
import com.sitesight.hybrid.model.ServiceRequestItem
import com.sitesight.hybrid.model.ServiceRequestRules
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.SiteSightJsonParser
import com.sitesight.hybrid.model.TelemetryRecord
import com.sitesight.hybrid.model.TokenUsage
import com.sitesight.hybrid.model.TokenUsageDay
import com.sitesight.hybrid.model.TranscriptEntry
import com.sitesight.hybrid.model.TriageOutput
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.VisionDiagnosis
import com.sitesight.hybrid.model.deriveDisplayNameFromEmail
import com.sitesight.hybrid.model.firstNameOf
import com.sitesight.hybrid.model.formatCentsUsd
import com.sitesight.hybrid.model.mergeRosterWithDefaults
import com.sitesight.hybrid.model.normalizeContractorId
import com.sitesight.hybrid.voice.CallTones
import com.sitesight.hybrid.voice.CallVoiceHooks
import com.sitesight.hybrid.voice.DirectCallController
import com.sitesight.hybrid.voice.DirectCallPhase
import com.sitesight.hybrid.voice.DirectCallUi
import com.sitesight.hybrid.voice.GeminiLiveVoiceManager
import com.sitesight.hybrid.voice.LiveVoiceToolExecutor
import com.sitesight.hybrid.voice.LiveVoiceUiState
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

enum class SiteSightTab(val label: String) {
    CONTRACTORS("Pros"),
    FIELD_TECH("Field Tech"),
    HOMEOWNER_TRIAGE("Requests"),
    QUOTES_STOCK("Quotes & Stock"),
    HYBRID_BENCHMARK("AI Lab"),
    CALENDAR("Calendar"),
    ALERTS("Alerts"),
    CHATS("Chats"),
    BILLS("Bills"),
    TECH_HELP("Tech Help"),
    VISITS("Visits"),
}

enum class AiCallPhase { RINGING, LIVE }

data class PendingContractorOnboarding(
    val uid: String,
    val email: String,
    val displayName: String,
)

data class BillDraft(
    val id: String,
    val ref: ChatThreadRef,
    val callId: String?,
    val bookingId: String?,
    val lines: List<BillLineItem>,
    val notes: String,
    val createdAt: String,
    val isParsing: Boolean = false,
    val parseError: String? = null,
) {
    val totalCents: Long get() = Bills.totalCents(lines)
}

data class SiteSightUiState(
    val selectedRole: AppUserRole? = null,
    val hasSession: Boolean = false,
    val pendingOnboarding: PendingContractorOnboarding? = null,
    val signedInDisplayName: String = "",
    val signedInEmail: String = "",
    val activeContractorId: String = "crew_elena",
    val selectedTradeFilter: ServiceTrade? = null,
    val bookings: SyncedCollection<ContractorBooking> = SyncedCollection(),
    val localBookings: Map<String, ContractorBooking> = emptyMap(),
    val activeCustomerCall: LiveCallItem? = null,
    val aiCallPhase: AiCallPhase = AiCallPhase.RINGING,
    val callTranscript: List<TranscriptEntry> = emptyList(),
    val callNotice: String? = null,
    val callMuted: Boolean = false,
    val isLocating: Boolean = false,
    val selectedTab: SiteSightTab = SiteSightTab.CONTRACTORS,
    val selectedPreset: HackathonPreset? = null,
    val hybridMode: HybridModeOption = HybridModeOption.PREFER_ON_DEVICE,
    val simulateDeadZone: Boolean = false,
    val isSignedIn: Boolean = false,
    val authUid: String? = null,
    val isBusy: Boolean = false,
    val isSubmittingRequest: Boolean = false,
    val bannerMessage: String? = null,
    val errorMessage: String? = null,
    val showLiveVoiceSheet: Boolean = false,

    val messages: List<ChatMessage> = emptyList(),
    val visitBookings: List<ContractorBooking> = emptyList(),
    val bills: List<Bill> = emptyList(),
    val inbox: List<InboxItem> = emptyList(),
    val myCalls: List<LiveCallItem> = emptyList(),
    val bundledInventory: List<InventoryStockItem> = emptyList(),
    val laborRates: Map<String, Long> = emptyMap(),
    val openThread: ChatThreadRef? = null,
    val openAlertId: String? = null,
    val pendingThreadId: String? = null,
    val pendingAlertId: String? = null,
    val agentDraft: String? = null,
    val isDraftingAgent: Boolean = false,
    val billDraft: BillDraft? = null,
    val techPhotos: List<Bitmap> = emptyList(),
    val techQuestion: String = "",
    val techContext: String? = null,
    val techAnswer: String? = null,
    val techAnswerLabel: String? = null,
    val isTechBusy: Boolean = false,
    val profilePro: CrewMember? = null,
    val proPhotos: List<ProPhoto> = emptyList(),
    val proPhotoThumbs: Map<String, Bitmap> = emptyMap(),
    val isLoadingProPhotos: Boolean = false,
    val proPhotoDraft: Bitmap? = null,
    val isSavingProPhoto: Boolean = false,
    val isSavingRates: Boolean = false,
    val tokenUsageToday: TokenUsageDay? = null,
    val tokenUsageYesterday: TokenUsageDay? = null,
    val googleCalendar: GoogleCalendarLinkUi = GoogleCalendarLinkUi(),

    val requests: SyncedCollection<ServiceRequestItem> = SyncedCollection(),
    val quotes: SyncedCollection<QuoteItem> = SyncedCollection(),
    val inventory: SyncedCollection<InventoryStockItem> = SyncedCollection(),
    val telemetry: SyncedCollection<TelemetryRecord> = SyncedCollection(),
    val crewMembers: List<CrewMember> = CrewMember.defaultRoster(),
    val selectedQuoteTiers: Map<String, QuoteTierLevel> = emptyMap(),

    val fieldNoteInput: String = "Carrier heat pump humming on startup; gate code 4829, alarm PIN 9912, owner elena@example.com. Need 45/5 capacitor.",
    val latestFieldNote: FieldNoteOutput? = null,
    val capturedBitmap: Bitmap? = null,
    val photoNoteInput: String = "Swollen dual run capacitor in outdoor condenser cabinet.",
    val latestVisionDiagnosis: VisionDiagnosis? = null,

    val customerNameInput: String = "Jordan Rivera",
    val customerPhoneInput: String = "",
    val customerAddressInput: String = "820 Valencia St, Apt 3B",
    val problemDescriptionInput: String = "Water dripping from ceiling shutoff valve under upstairs bathroom, alarm code 7741.",
    val latestTriage: TriageOutput? = null,

    val racePromptInput: String = "Heat pump blowing lukewarm air in basement utility room, dual run capacitor bulging, urgent.",
    val latestRaceResult: HybridRaceResult? = null,
    val benchmarkOnDeviceMs: Long? = null,
    val benchmarkInCloudMs: Long? = null,
    val benchmarkSummary: String? = null,

    val manualDocumentInput: String = SAMPLE_COMPACT_NOTE,
    val liveEscalationDecision: EscalationDecision = SiteSightJsonParser.selectEscalationRoute(SAMPLE_COMPACT_NOTE),
    val latestManualAnalysis: ManualAnalysisOutput? = null,

    val safetyPromptInput: String = "240V split-system outdoor condenser lockout/tagout and swollen 45/5 uF dual run capacitor discharge & replacement.",
    val isStreamingSafety: Boolean = false,
    val streamingSafetyText: String = "",
    val streamingSafetyChunkCount: Int = 0,
    val streamingSafetySource: String? = null,
    val streamingSafetyModel: String? = null,
    val streamingSafetyElapsedMs: Long? = null,
    val streamingSafetyTokens: Int? = null,
) {
    val isContractor: Boolean get() = selectedRole == AppUserRole.CONTRACTOR

    val hasPendingWrites: Boolean
        get() = requests.hasPendingWrites || quotes.hasPendingWrites || inventory.hasPendingWrites || bookings.hasPendingWrites

    val calendarBookings: List<ContractorBooking>
        get() = ContractorCalendar.mergeBookings(
            synced = bookings.items,
            local = localBookings.values.toList(),
            contractorId = activeContractorId,
        )

    val activePro: CrewMember?
        get() = crewMembers.firstOrNull { normalizeContractorId(it.id) == normalizeContractorId(activeContractorId) }

    val isOwnProfile: Boolean
        get() = profilePro?.let { ProProfiles.isOwner(it, isContractor, activeContractorId) } == true

    fun withoutProfile(): SiteSightUiState = copy(
        profilePro = null,
        proPhotos = emptyList(),
        proPhotoThumbs = emptyMap(),
        isLoadingProPhotos = false,
        proPhotoDraft = null,
        isSavingProPhoto = false,
    )

    val threadSummaries: List<ChatThreadSummary>
        get() = ChatThreads.summarize(
            messages,
            ContractorCalendar.withCustomers(if (isContractor) bookings.items else visitBookings),
            isContractor,
        )

    val unreadAlerts: Int get() = inbox.count { !it.read }

    val inventoryCatalog: List<InventoryStockItem>
        get() = InventoryCatalog.merge(inventory.items, bundledInventory)

    val contractorClients: List<ChatThreadRef>
        get() {
            val fromThreads = threadSummaries.map { it.ref }
            val known = fromThreads.map { it.threadId }.toSet()
            val fromBookings = bookings.items
                .filter { it.customerEmail.isNotBlank() }
                .map { b ->
                    ChatThreadRef(
                        threadId = b.threadId ?: ChatThreads.threadId(b.contractorId, b.customerEmail),
                        contractorId = b.contractorId,
                        contractorName = b.contractorName,
                        businessName = b.businessName,
                        trade = b.trade,
                        customerEmail = b.customerEmail,
                        customerName = b.customerName,
                    )
                }
                .filter { it.threadId !in known }
                .distinctBy { it.threadId }
            return fromThreads + fromBookings
        }

    companion object {
        const val SAMPLE_COMPACT_NOTE =
            "Carrier 25VNA8 condenser fault code 31: high-pressure switch open. Outdoor fan motor warm, coil airflow restricted. Verify subcooling and clean condenser fins."

        val SAMPLE_COMPLEX_MANUAL = """
            SECTION 4.2 — CARRIER INFINITY 25VNA4 VARIABLE-SPEED HEAT PUMP DIAGNOSTIC & SERVICE BULLETIN
            APPLICABLE UNITS: 25VNA424A003 through 25VNA460A003 (2-Ton to 5-Ton Inverter Heat Pumps, 208/230V Single-Phase)
            1. ELECTRICAL & INVERTER DC BUS HAZARD WARNING:
            High-voltage DC bus capacitors inside the Variable Frequency Drive (VFD) retain lethal 325–380 VDC charge for up to 5 minutes after opening the 240V outdoor disconnect. Always pull disconnect, apply personal lockout/tagout padlock, wait a full 5 minutes, and verify < 15 VDC across inverter bus terminals P(+) and N(-) with a CAT III 600V true-RMS meter before touching harness connectors.
            2. FAULT CODE 73 / 74 — INVERTER OVERCURRENT & COMPRESSOR PHASE IMBALANCE:
            - Measure line-to-line supply voltage under idle and startup demand; voltage drop exceeding 8% below nameplate rating triggers protective inverter derating.
            - Disconnect compressor plug PL1 and measure winding resistance U-V, V-W, and U-W using a milliohm meter. All three phase windings must read within 5% of 0.65 ohms at 77°F (25°C). Check insulation resistance to ground with a 500V megohmmeter (minimum acceptable > 2.0 megaohms; never megger the inverter PCB itself).
            3. ELECTRONIC EXPANSION VALVE (EXV) & REFRIGERANT SUBCOOLING VERIFICATION:
            - Place system in Service Test Cooling Mode via Infinity System Control. Allow 12 minutes for superheat stabilization.
            - Measure EXV stator coil windings (5-pin connector): pins 5-1, 5-2, 5-3, and 5-4 should each measure 46 ohms +/- 4 ohms. If open or shorted, replace EXV stator assembly and inspect brass valve body for moisture corrosion.
            - Confirm liquid line subcooling matches factory charging chart (typically 10°F +/- 2°F) using calibrated R-410A digital manifold gauges and clamped pipe thermistors.
        """.trimIndent()
    }
}

class SiteSightViewModel(application: Application) : AndroidViewModel(application) {

    private val repository = FirestoreRepository()
    private val store = ClientFlowStore(repository)
    private val aiService = HybridAiService(repository)
    private val voiceManager = GeminiLiveVoiceManager(
        context = application.applicationContext,
        hybridAiService = aiService,
        toolExecutor = LiveVoiceToolExecutor(repository, aiService),
    ) { usageContractorId() }
    private val locator = CallerLocator(application.applicationContext)
    private val directCalls = DirectCallController(
        context = application.applicationContext,
        repository = repository,
        store = store,
        scope = viewModelScope,
        onMissed = ::onDirectCallMissed,
    )
    private var safetyStreamJob: Job? = null
    private var sessionJob: Job? = null
    private var publicQuotesObserved = false
    private var ringbackJob: Job? = null
    private var proPhotosJob: Job? = null
    private var usageJob: Job? = null
    private var googleMonthJob: Job? = null
    private val calendarSync = DeviceCalendarSync(application.applicationContext)

    private val _uiState = MutableStateFlow(
        SiteSightUiState(
            hybridMode = aiService.defaultModeFromRemoteConfig(),
            liveEscalationDecision = aiService.selectEscalationRoute(
                documentText = SiteSightUiState.SAMPLE_COMPACT_NOTE,
                simulateDeadZone = false,
            ),
        ),
    )
    val uiState: StateFlow<SiteSightUiState> = _uiState.asStateFlow()
    val liveVoiceState: StateFlow<LiveVoiceUiState> = voiceManager.state
    val directCall: StateFlow<DirectCallUi?> = directCalls.state
    val onDeviceReadiness: StateFlow<OnDeviceReadiness> = OnDeviceModelMonitor.state

    private var ttsEngine: TextToSpeech? = null
    private var ttsReady = false
    private val ttsCallbacks = mutableMapOf<String, () -> Unit>()

    init {
        repository.onLateWriteFailure = { label, err ->
            _uiState.update { it.copy(errorMessage = "Couldn't save $label: ${describeFirebaseError(err)}") }
        }
        OnDeviceModelMonitor.start()
        loadBundledInventory()
        startPublicListeners()
        restoreSession()
    }

    private fun app(): Application = getApplication()

    private fun nowWire(): String = ContractorCalendar.wireTimestamp(Instant.now())

    private fun surfaceSyncError(label: String, t: Throwable) {
        if (t is CancellationException) throw t
        _uiState.update { it.copy(errorMessage = "Live $label updates stopped: ${describeFirebaseError(t)}") }
    }

    private fun reportWriteFailure(prefix: String, err: Throwable) {
        if (err is CancellationException) throw err
        _uiState.update { it.copy(errorMessage = "$prefix: ${describeFirebaseError(err)}") }
    }

    private fun loadBundledInventory() {
        viewModelScope.launch {
            val parsed = withContext(Dispatchers.IO) {
                runCatching {
                    val text = app().assets.open(BUNDLED_INVENTORY_ASSET).bufferedReader().use { it.readText() }
                    val root = JSONObject(text)
                    val rates = root.optJSONObject("labor_rates_cents_per_hour")
                    val rateMap = rates?.let { r -> r.keys().asSequence().associateWith { key -> r.optLong(key) } }.orEmpty()
                    val items = root.optJSONArray("items")
                    val list = (0 until (items?.length() ?: 0)).mapNotNull { i ->
                        val obj = items?.optJSONObject(i) ?: return@mapNotNull null
                        val sku = obj.optString("sku").trim()
                        if (sku.isEmpty()) return@mapNotNull null
                        InventoryStockItem(
                            id = InventoryCatalog.idForSku(sku),
                            name = obj.optString("name"),
                            sku = sku,
                            quantity = obj.optInt("quantity"),
                            serviceType = ServiceTrade.fromWire(obj.optString("service_type")),
                            unitPriceCents = obj.optLong("unit_price_cents"),
                        )
                    }
                    rateMap to list
                }.getOrNull()
            }
            if (parsed != null) {
                _uiState.update { it.copy(laborRates = parsed.first, bundledInventory = parsed.second) }
            }
        }
    }

    private fun observeQuotesInto(scope: CoroutineScope) {
        scope.launch {
            repository.observeQuotes()
                .catch { surfaceSyncError("quote", it) }
                .collect { col -> _uiState.update { it.copy(quotes = col) } }
        }
    }

    private fun startPublicListeners() {
        // Listing quotes requires sign-in (firestore.rules), so signed-out launches wait for startSessionListeners.
        if (repository.isSignedIn()) {
            publicQuotesObserved = true
            observeQuotesInto(viewModelScope)
        }
        viewModelScope.launch {
            repository.observeTelemetry()
                .catch { surfaceSyncError("telemetry", it) }
                .collect { col -> _uiState.update { it.copy(telemetry = col) } }
        }
        viewModelScope.launch {
            repository.observeCrew()
                .catch { surfaceSyncError("contractor", it) }
                .collect { col ->
                    _uiState.update { state ->
                        val merged = mergeRosterWithDefaults(col.items)
                        val activeNormId = normalizeContractorId(state.activeContractorId)
                        val active = state.crewMembers.firstOrNull { normalizeContractorId(it.id) == activeNormId }
                        val missingActive = active != null && merged.none { normalizeContractorId(it.id) == activeNormId }
                        state.copy(crewMembers = if (missingActive && active != null) merged + active else merged)
                    }
                }
        }
        viewModelScope.launch {
            SessionAlerts.inbox.collect { items ->
                _uiState.update { it.copy(inbox = items) }
                resolvePendingLinks()
                markOpenThreadRead()
            }
        }
        viewModelScope.launch {
            SessionAlerts.errors.collect { message -> if (message != null) _uiState.update { it.copy(errorMessage = message) } }
        }
        viewModelScope.launch {
            SessionAlerts.incomingCall.collect { call ->
                val current = directCalls.state.value
                if (call != null) {
                    directCalls.showIncoming(call, peerNameFor(call))
                } else if (current?.phase == DirectCallPhase.INCOMING) {
                    directCalls.dismiss()
                }
            }
        }
    }

    private fun sessionPrefs() = app().getSharedPreferences(SESSION_PREFS, Context.MODE_PRIVATE)

    private fun rememberSession(role: AppUserRole, email: String, name: String, contractor: CrewMember?) {
        sessionPrefs().edit()
            .putString("role", if (role == AppUserRole.CONTRACTOR) "contractor" else "customer")
            .putString("email", email)
            .putString("name", name)
            .putString("contractor_id", contractor?.id)
            .putString("contractor_name", contractor?.name)
            .putString("contractor_trade", contractor?.primaryTrade?.wireValue)
            .putString("contractor_business", contractor?.let { it.businessName.ifBlank { it.roleTitle } })
            .apply()
    }

    private fun restoreSession() {
        val prefs = sessionPrefs()
        val uid = repository.currentUserId()
        if (uid == null) {
            prefs.edit().clear().apply()
            return
        }
        val role = prefs.getString("role", null)
        val email = prefs.getString("email", null).orEmpty()
        val name = prefs.getString("name", null).orEmpty()
        when (role) {
            "contractor" -> {
                val id = prefs.getString("contractor_id", null)
                if (id.isNullOrBlank()) {
                    repository.signOut()
                    prefs.edit().clear().apply()
                    return
                }
                val business = prefs.getString("contractor_business", null).orEmpty()
                val contractor = _uiState.value.crewMembers.firstOrNull { normalizeContractorId(it.id) == normalizeContractorId(id) }
                    ?: CrewMember(
                        id = id,
                        name = prefs.getString("contractor_name", null).orEmpty().ifBlank { name },
                        roleTitle = business,
                        businessName = business,
                        primaryTrade = ServiceTrade.fromWire(prefs.getString("contractor_trade", null)),
                        email = email,
                    )
                _uiState.update { it.copy(selectedRole = AppUserRole.CONTRACTOR) }
                openWorkspace(AppUserRole.CONTRACTOR, uid, email, name, contractor)
            }
            "customer" -> {
                _uiState.update { it.copy(selectedRole = AppUserRole.CUSTOMER) }
                openWorkspace(AppUserRole.CUSTOMER, uid, email, name, null)
            }
            else -> repository.signOut()
        }
    }

    private fun startSessionListeners(role: AppUserRole, contractorId: String?, email: String) {
        sessionJob?.cancel()
        val isContractor = role == AppUserRole.CONTRACTOR && contractorId != null
        val proId = contractorId.takeIf { isContractor }
        val customerEmail = email.takeUnless { isContractor }
        SessionAlerts.start(app(), store, AlertSession(isContractor = isContractor, contractorId = proId, email = email))
        sessionJob = viewModelScope.launch {
            if (!publicQuotesObserved) observeQuotesInto(this)
            launch {
                repository.observeInventory()
                    .catch { surfaceSyncError("inventory", it) }
                    .collect { col -> _uiState.update { it.copy(inventory = col) } }
            }
            launch {
                store.observeMessages(proId, customerEmail)
                    .catch { surfaceSyncError("chat", it) }
                    .collect { list ->
                        _uiState.update { it.copy(messages = list) }
                        resolvePendingLinks()
                    }
            }
            launch {
                store.observeBills(proId, customerEmail)
                    .catch { surfaceSyncError("bill", it) }
                    .collect { list -> _uiState.update { it.copy(bills = list.sortedByDescending { b -> b.createdAt }) } }
            }
            if (proId != null) {
                launch {
                    repository.observeBookings(proId)
                        .catch { surfaceSyncError("calendar", it) }
                        .collect { col ->
                            _uiState.update { it.copy(bookings = col) }
                            pushBookingsToGoogle()
                        }
                }
                launch {
                    store.observeCalendarLink(proId)
                        .catch { surfaceSyncError("calendar link", it) }
                        .collect { link ->
                            _uiState.update { it.copy(googleCalendar = it.googleCalendar.copy(link = link)) }
                            pushBookingsToGoogle()
                        }
                }
                launch {
                    store.observeCalls(proId, null)
                        .catch { surfaceSyncError("call", it) }
                        .collect { list -> _uiState.update { it.copy(myCalls = list) } }
                }
            } else {
                launch {
                    store.observeBookings(null, email)
                        .catch { surfaceSyncError("visit", it) }
                        .collect { list -> _uiState.update { it.copy(visitBookings = ContractorCalendar.sortByStart(list)) } }
                }
            }
        }
        if (proId != null) seedInventory(proId)
    }

    private fun usageContractorId(): String? {
        val state = _uiState.value
        return if (state.isContractor) state.activePro?.id ?: state.activeContractorId else null
    }

    private fun seedInventory(contractorId: String) {
        viewModelScope.launch {
            val bundled = withTimeoutOrNull(BUNDLE_WAIT_MS) {
                _uiState.first { it.bundledInventory.isNotEmpty() }.bundledInventory
            } ?: return@launch
            val remote = store.fetchInventory()
            val missing = InventoryCatalog.missingFromRemote(remote, bundled)
            if (missing.isNotEmpty() && contractorId.isNotBlank()) {
                runCatching { store.seedInventory(missing) }
            }
        }
    }

    private fun openWorkspace(
        role: AppUserRole,
        uid: String,
        email: String,
        displayName: String,
        contractor: CrewMember?,
    ) {
        val cleanEmail = email.trim().lowercase()
        val name = if (role == AppUserRole.CONTRACTOR) {
            contractor?.name ?: displayName
        } else {
            displayName.trim().ifBlank { deriveDisplayNameFromEmail(cleanEmail) }
        }
        _uiState.update { current ->
            val normId = contractor?.id?.let(::normalizeContractorId)
            val roster = if (contractor != null && current.crewMembers.none { normalizeContractorId(it.id) == normId }) {
                current.crewMembers + contractor
            } else {
                current.crewMembers
            }
            current.copy(
                isBusy = false,
                hasSession = true,
                isSignedIn = true,
                authUid = uid,
                pendingOnboarding = null,
                signedInDisplayName = name,
                signedInEmail = cleanEmail,
                customerNameInput = if (role == AppUserRole.CUSTOMER) name else current.customerNameInput,
                activeContractorId = contractor?.id ?: current.activeContractorId,
                crewMembers = roster,
                selectedTab = if (role == AppUserRole.CONTRACTOR) SiteSightTab.ALERTS else SiteSightTab.CONTRACTORS,
                errorMessage = null,
            )
        }
        rememberSession(role, cleanEmail, name, contractor)
        restoreGoogleCalendarLink(if (role == AppUserRole.CONTRACTOR) contractor?.id else null)
        startSessionListeners(role, contractor?.id, cleanEmail)
    }

    private fun failSignIn(prefix: String, err: Throwable) {
        if (err is CancellationException) throw err
        repository.signOut()
        _uiState.update { it.copy(isBusy = false, errorMessage = "$prefix: ${describeFirebaseError(err)}") }
    }

    fun showError(message: String) {
        _uiState.update { it.copy(isBusy = false, errorMessage = message) }
    }

    fun signInWithGoogleIdToken(idToken: String) {
        val role = _uiState.value.selectedRole ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            val session = try {
                repository.signInWithGoogleIdToken(idToken)
            } catch (t: Throwable) {
                failSignIn("Google sign-in failed", t)
                return@launch
            }
            if (role == AppUserRole.CUSTOMER) {
                openWorkspace(role, session.uid, session.email, session.displayName, null)
                return@launch
            }
            val contractor = try {
                repository.findOwnContractorProfile(session.uid, session.email)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                val ownId = normalizeContractorId(ContractorProfiles.profileIdForUid(session.uid))
                _uiState.value.crewMembers.firstOrNull { normalizeContractorId(it.id) == ownId }
                    ?: run {
                        failSignIn("Couldn't reach SiteSight to load your contractor profile. Check your internet and tap Continue with Google again", t)
                        return@launch
                    }
            }
            if (contractor == null) {
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        pendingOnboarding = PendingContractorOnboarding(
                            uid = session.uid,
                            email = session.email,
                            displayName = session.displayName,
                        ),
                    )
                }
                return@launch
            }
            openWorkspace(role, session.uid, session.email, session.displayName, contractor)
        }
    }

    fun signInDeveloper(handleInput: String, pin: String) {
        if (_uiState.value.selectedRole != AppUserRole.CONTRACTOR) return
        when (val resolved = DevAccounts.resolve(handleInput, pin)) {
            is DevLoginResult.Rejected -> _uiState.update { it.copy(errorMessage = resolved.message) }
            is DevLoginResult.Accepted -> viewModelScope.launch {
                _uiState.update { it.copy(isBusy = true, errorMessage = null) }
                val session = try {
                    repository.signInDeveloper(resolved.email, resolved.firebasePassword)
                } catch (t: Throwable) {
                    failSignIn("Developer sign-in failed", t)
                    return@launch
                }
                val account = resolved.account
                val contractor = _uiState.value.crewMembers.firstOrNull {
                    normalizeContractorId(it.id) == normalizeContractorId(account.contractorId)
                } ?: CrewMember(
                    id = account.contractorId,
                    name = account.name,
                    primaryTrade = account.serviceTrade,
                    email = account.email,
                )
                openWorkspace(AppUserRole.CONTRACTOR, session.uid, resolved.email, account.name, contractor)
                try {
                    repository.saveContractorBinding(resolved.email, account.name, contractor)
                } catch (t: Throwable) {
                    if (t is CancellationException) throw t
                    _uiState.update { it.copy(errorMessage = "Couldn't save sign-in binding: ${describeFirebaseError(t)}") }
                }
            }
        }
    }

    fun signInJudgeDemo() {
        when (_uiState.value.selectedRole) {
            AppUserRole.CONTRACTOR -> signInDeveloper(JUDGE_DEMO_CONTRACTOR_HANDLE, DevAccounts.PIN)
            AppUserRole.CUSTOMER -> viewModelScope.launch {
                _uiState.update { it.copy(isBusy = true, errorMessage = null) }
                val session = try {
                    repository.signInAnonymously()
                } catch (t: Throwable) {
                    failSignIn("Demo sign-in failed", t)
                    return@launch
                }
                openWorkspace(AppUserRole.CUSTOMER, session.uid, JUDGE_DEMO_CUSTOMER_EMAIL, JUDGE_DEMO_CUSTOMER_NAME, null)
            }
            null -> Unit
        }
    }

    fun completeContractorOnboarding(input: ContractorOnboardingInput) {
        val pending = _uiState.value.pendingOnboarding ?: return
        ContractorProfiles.validate(input)?.let { problem ->
            _uiState.update { it.copy(errorMessage = problem) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            val draft = ContractorProfiles.build(
                uid = pending.uid,
                email = pending.email,
                displayName = pending.displayName,
                input = input.copy(phone = ""),
                nowIso = Instant.now().toString(),
            )
            val outcome = try {
                repository.createContractorProfile(draft, pending.email, draft.crewMember.name)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                _uiState.update { it.copy(isBusy = false, errorMessage = "Couldn't create your profile: ${describeFirebaseError(t)}") }
                return@launch
            }
            openWorkspace(AppUserRole.CONTRACTOR, pending.uid, pending.email, draft.crewMember.name, draft.crewMember)
            if (outcome == WriteOutcome.QUEUED) {
                _uiState.update { it.copy(bannerMessage = "Profile saved on this device. It will sync when you're online.") }
            }
        }
    }

    fun cancelContractorOnboarding() {
        repository.signOut()
        _uiState.update { it.copy(pendingOnboarding = null, isBusy = false, errorMessage = null) }
    }

    fun chooseUserRole(role: AppUserRole) {
        _uiState.update {
            it.copy(
                selectedRole = role,
                selectedTab = if (role == AppUserRole.CONTRACTOR) SiteSightTab.ALERTS else SiteSightTab.CONTRACTORS,
                errorMessage = null,
            )
        }
    }

    private fun ensureTts(onReady: (TextToSpeech?) -> Unit) {
        val existing = ttsEngine
        if (existing != null) {
            onReady(if (ttsReady) existing else null)
            return
        }
        var instance: TextToSpeech? = null
        instance = TextToSpeech(app()) { status ->
            val engine = instance
            if (status == TextToSpeech.SUCCESS && engine != null) {
                ttsReady = true
                engine.language = Locale.US
                engine.setOnUtteranceProgressListener(
                    object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) = finishUtterance(utteranceId)

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) = finishUtterance(utteranceId)
                    },
                )
                onReady(engine)
            } else {
                onReady(null)
            }
        }
        ttsEngine = instance
    }

    private fun finishUtterance(utteranceId: String?) {
        val id = utteranceId ?: return
        viewModelScope.launch(Dispatchers.Main) {
            ttsCallbacks.remove(id)?.invoke()
        }
    }

    private fun speakAiLine(text: String, onDone: () -> Unit = {}) {
        val clean = text.trim()
        if (clean.isEmpty()) {
            onDone()
            return
        }
        ensureTts { engine ->
            if (engine == null) {
                onDone()
                return@ensureTts
            }
            val id = "sitesight_${System.nanoTime()}"
            ttsCallbacks[id] = onDone
            val result = runCatching { engine.speak(clean, TextToSpeech.QUEUE_FLUSH, null, id) }.getOrDefault(TextToSpeech.ERROR)
            if (result != TextToSpeech.SUCCESS) ttsCallbacks.remove(id)?.invoke()
        }
    }

    fun clearUserRole() {
        sessionJob?.cancel()
        sessionJob = null
        usageJob?.cancel()
        usageJob = null
        googleMonthJob?.cancel()
        googleMonthJob = null
        ringbackJob?.cancel()
        CallTones.stopRingback()
        runCatching { ttsEngine?.stop() }
        voiceManager.stopConversation()
        directCalls.release()
        SessionAlerts.stop(app())
        sessionPrefs().edit().clear().apply()
        repository.signOut()
        _uiState.update {
            it.copy(
                selectedRole = null,
                hasSession = false,
                pendingOnboarding = null,
                isSignedIn = false,
                authUid = null,
                isBusy = false,
                isSubmittingRequest = false,
                signedInDisplayName = "",
                signedInEmail = "",
                activeCustomerCall = null,
                callTranscript = emptyList(),
                callNotice = null,
                requests = SyncedCollection(),
                inventory = SyncedCollection(),
                bookings = SyncedCollection(),
                localBookings = emptyMap(),
                messages = emptyList(),
                visitBookings = emptyList(),
                bills = emptyList(),
                inbox = emptyList(),
                myCalls = emptyList(),
                openThread = null,
                openAlertId = null,
                billDraft = null,
                agentDraft = null,
                techContext = null,
                techAnswer = null,
                techPhotos = emptyList(),
                errorMessage = null,
                bannerMessage = null,
                tokenUsageToday = null,
                tokenUsageYesterday = null,
                googleCalendar = GoogleCalendarLinkUi(),
            ).withoutProfile()
        }
    }

    fun setTradeFilter(trade: ServiceTrade?) {
        _uiState.update { it.copy(selectedTradeFilter = trade) }
    }

    fun selectTab(tab: SiteSightTab) {
        _uiState.update { it.copy(selectedTab = tab, openThread = if (tab == SiteSightTab.CHATS) it.openThread else null, openAlertId = null).withoutProfile() }
    }

    private fun proFor(contractorId: String): CrewMember? =
        _uiState.value.crewMembers.firstOrNull { normalizeContractorId(it.id) == normalizeContractorId(contractorId) }

    private fun peerNameFor(call: LiveCallItem): String =
        if (_uiState.value.isContractor) call.callerName else call.contractorName

    private fun refForPro(pro: CrewMember): ChatThreadRef {
        val state = _uiState.value
        return ChatThreadRef(
            threadId = ChatThreads.threadId(pro.id, state.signedInEmail),
            contractorId = normalizeContractorId(pro.id),
            contractorName = pro.name,
            businessName = pro.businessName.ifBlank { pro.roleTitle },
            trade = pro.primaryTrade.wireValue,
            customerEmail = state.signedInEmail,
            customerName = state.signedInDisplayName,
        )
    }

    private fun refForCall(call: LiveCallItem): ChatThreadRef = ChatThreadRef(
        threadId = call.threadId.ifBlank { ChatThreads.threadId(call.contractorId, call.callerEmail) },
        contractorId = normalizeContractorId(call.contractorId),
        contractorName = call.contractorName,
        businessName = call.businessName,
        trade = call.trade.wireValue,
        customerEmail = call.callerEmail,
        customerName = call.callerName,
    )

    fun refForBooking(booking: ContractorBooking): ChatThreadRef = ChatThreadRef(
        threadId = booking.threadId ?: ChatThreads.threadId(booking.contractorId, booking.customerEmail),
        contractorId = normalizeContractorId(booking.contractorId),
        contractorName = booking.contractorName,
        businessName = booking.businessName,
        trade = booking.trade,
        customerEmail = booking.customerEmail,
        customerName = booking.customerName,
    )

    private suspend fun postMessage(
        ref: ChatThreadRef,
        senderRole: String,
        senderName: String,
        body: String,
        quoteId: String? = null,
        callId: String? = null,
        bookingId: String? = null,
        onBehalfOf: String? = null,
        id: String? = null,
    ): String? {
        val clean = ChatThreads.clampBody(body)
        if (clean.isEmpty()) return null
        val message = ChatMessage(
            id = id ?: ChatThreads.newMessageId(System.currentTimeMillis()),
            threadId = ref.threadId,
            contractorId = normalizeContractorId(ref.contractorId),
            contractorName = ref.contractorName,
            businessName = ref.businessName,
            trade = ref.trade,
            customerName = ref.customerName,
            customerEmail = ref.customerEmail.trim().lowercase(),
            senderRole = senderRole,
            senderName = senderName,
            body = clean,
            quoteId = quoteId,
            callId = callId,
            bookingId = bookingId,
            onBehalfOf = onBehalfOf,
            createdAt = nowWire(),
        )
        runCatching { store.sendMessage(message) }.onFailure { reportWriteFailure("Couldn't send message", it) }
        return message.id
    }

    private suspend fun writeInbox(
        ref: ChatThreadRef,
        toContractor: Boolean,
        kind: String,
        title: String,
        body: String,
        callId: String? = null,
        bookingId: String? = null,
        id: String? = null,
    ) {
        val item = InboxItem(
            id = id ?: InboxItem.newId(System.currentTimeMillis()),
            recipientRole = if (toContractor) FlowRoles.CONTRACTOR else FlowRoles.CUSTOMER,
            contractorId = normalizeContractorId(ref.contractorId),
            customerEmail = ref.customerEmail.trim().lowercase(),
            kind = kind,
            title = title.take(80),
            body = body.take(200),
            callId = callId,
            bookingId = bookingId,
            threadId = ref.threadId,
            createdAt = nowWire(),
        )
        runCatching { store.writeInbox(item) }.onFailure { reportWriteFailure("Couldn't send alert", it) }
    }

    fun startAiCall(pro: CrewMember, micGranted: Boolean) {
        val state = _uiState.value
        if (!state.hasSession || state.activeCustomerCall != null) return
        val call = repository.newContractorCall(
            contractor = pro,
            callerName = state.signedInDisplayName,
            callerEmail = state.signedInEmail,
        )
        _uiState.update {
            it.copy(
                activeCustomerCall = call,
                aiCallPhase = AiCallPhase.RINGING,
                callTranscript = call.transcript,
                callNotice = if (micGranted) null else "Mic is off. Type your issue below.",
                callMuted = !micGranted,
                errorMessage = null,
            )
        }
        viewModelScope.launch {
            runCatching { repository.publishContractorCall(call) }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    _uiState.update { it.copy(callNotice = "Couldn't reach SiteSight: ${describeFirebaseError(err)}") }
                }
        }
        ringbackJob?.cancel()
        ringbackJob = viewModelScope.launch {
            CallTones.playRingback(rings = 2)
            if (_uiState.value.activeCustomerCall?.id != call.id) return@launch
            _uiState.update { it.copy(aiCallPhase = AiCallPhase.LIVE) }
            speakAiLine(call.transcriptPreview) {
                if (_uiState.value.activeCustomerCall?.id == call.id && !_uiState.value.callMuted) startCallVoice(call, pro)
            }
        }
    }

    private fun receptionistInstruction(call: LiveCallItem, pro: CrewMember?): String {
        val trade = call.trade.displayLabel.lowercase()
        val business = call.businessName.ifBlank { pro?.businessName.orEmpty() }
        return "You are the AI receptionist answering for ${call.contractorName}" +
            (if (business.isNotBlank()) " at $business" else "") +
            ", a $trade contractor. The caller is ${call.callerName}. In short spoken turns: ask what is wrong, where it is, and how urgent it is; " +
            "give one safety tip if there is any danger; then tell them ${firstNameOf(call.contractorName)} gets the request right away and they will see a proposed visit time in chat after they hang up. " +
            "Never ask for or give phone numbers. Do not quote prices."
    }

    private fun startCallVoice(call: LiveCallItem, pro: CrewMember?) {
        voiceManager.startCallConversation(
            simulateDeadZone = _uiState.value.simulateDeadZone,
            hooks = CallVoiceHooks(
                systemInstruction = receptionistInstruction(call, pro),
                onCallerText = { text -> handleCallerTurn(text, fromLiveAudio = voiceManager.isLiveAudio) },
                onAiText = { text -> recordAiLine(text) },
            ),
        )
    }

    private fun appendTranscript(callId: String, entry: TranscriptEntry): List<TranscriptEntry>? {
        var result: List<TranscriptEntry>? = null
        _uiState.update { cur ->
            if (cur.activeCustomerCall?.id != callId) {
                cur
            } else {
                val next = TranscriptEntry.append(cur.callTranscript, entry)
                result = next
                cur.copy(callTranscript = next)
            }
        }
        return result
    }

    private fun persistTranscript(call: LiveCallItem, transcript: List<TranscriptEntry>, extra: Map<String, Any?> = emptyMap()) {
        viewModelScope.launch {
            val fields = HashMap<String, Any?>(extra)
            fields["transcript"] = transcript.map { it.toWireMap() }
            fields["transcript_preview"] = transcript.lastOrNull()?.text.orEmpty().take(400)
            runCatching { repository.mergeCall(call, fields) }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    _uiState.update { it.copy(callNotice = "Couldn't save the call: ${describeFirebaseError(err)}") }
                }
        }
    }

    private fun recordAiLine(text: String) {
        val call = _uiState.value.activeCustomerCall ?: return
        val transcript = appendTranscript(call.id, TranscriptEntry(FlowRoles.AI, text.trim(), nowWire())) ?: return
        persistTranscript(call, transcript)
    }

    fun sendInAppCallTurn(message: String) {
        handleCallerTurn(message, fromLiveAudio = false)
    }

    private fun handleCallerTurn(message: String, fromLiveAudio: Boolean) {
        val text = message.trim()
        val call = _uiState.value.activeCustomerCall ?: return
        if (text.isEmpty()) return
        val earlier = _uiState.value.callTranscript.filter { it.role == FlowRoles.CUSTOMER }.map { it.text }
        val transcript = appendTranscript(call.id, TranscriptEntry(FlowRoles.CUSTOMER, text, nowWire())) ?: return
        persistTranscript(call, transcript, mapOf("status" to CallStatus.AI_TRIAGING))
        viewModelScope.launch {
            val state = _uiState.value
            val attempt = runCatching {
                aiService.triageHomeProblem(
                    description = text,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    calledTrade = call.trade,
                    earlierCallerTurns = earlier,
                    usageContractorId = call.contractorId,
                )
            }
            val aiError = attempt.exceptionOrNull()
            if (aiError is CancellationException) throw aiError
            val result = attempt.getOrNull()
            val current = _uiState.value.activeCustomerCall
            if (current == null || current.id != call.id) return@launch
            if (result != null) {
                val updated = current.copy(aiSummary = result.summary, urgency = result.urgency.wireValue)
                _uiState.update { it.copy(activeCustomerCall = updated) }
            }
            if (fromLiveAudio) {
                if (result != null) {
                    runCatching {
                        repository.mergeCall(call, mapOf("ai_summary" to result.summary, "urgency" to result.urgency.wireValue))
                    }
                }
                return@launch
            }
            val reply = if (result != null) {
                "Got it: ${result.summary} ${result.recommendedNextStep} I've sent this to ${firstNameOf(call.contractorName)}; you'll see a proposed time in chat when you hang up."
            } else {
                "Thanks, I've noted that for ${firstNameOf(call.contractorName)}. Anything else I should tell them?"
            }
            if (aiError != null) _uiState.update { it.copy(callNotice = "AI unavailable: ${aiFailureText(aiError)}") }
            val withReply = appendTranscript(call.id, TranscriptEntry(FlowRoles.AI, reply, nowWire())) ?: return@launch
            val extra = if (result != null) mapOf("ai_summary" to result.summary, "urgency" to result.urgency.wireValue) else emptyMap()
            persistTranscript(call, withReply, extra)
            speakAiLine(reply) { voiceManager.resumeCallListening() }
        }
    }

    fun toggleCallMute() {
        val state = _uiState.value
        val call = state.activeCustomerCall ?: return
        val nextMuted = !state.callMuted
        _uiState.update { it.copy(callMuted = nextMuted) }
        if (nextMuted) {
            voiceManager.stopConversation()
        } else if (state.aiCallPhase == AiCallPhase.LIVE) {
            startCallVoice(call, proFor(call.contractorId))
        }
    }

    fun onMicPermissionResult(granted: Boolean) {
        if (granted) {
            toggleCallMute()
        } else {
            _uiState.update { it.copy(callNotice = "Microphone permission is off. Type instead.") }
        }
    }

    fun shareCallerLocation() {
        val call = _uiState.value.activeCustomerCall ?: return
        if (_uiState.value.isLocating) return
        _uiState.update { it.copy(isLocating = true, callNotice = "Finding your location…") }
        viewModelScope.launch {
            when (val result = locator.locate()) {
                is LocateResult.Failed -> _uiState.update { it.copy(isLocating = false, callNotice = result.message) }
                is LocateResult.Found -> {
                    val location = result.location
                    val current = _uiState.value.activeCustomerCall
                    if (current == null || current.id != call.id) return@launch
                    _uiState.update {
                        it.copy(
                            isLocating = false,
                            callNotice = null,
                            activeCustomerCall = current.copy(callerLocation = location),
                        )
                    }
                    val line = "Shared location: ${location.label} ${location.mapsUrl}"
                    val transcript = appendTranscript(call.id, TranscriptEntry(FlowRoles.CUSTOMER, line, nowWire())) ?: return@launch
                    persistTranscript(call, transcript, mapOf("caller_location" to location.toWireMap()))
                }
            }
        }
    }

    fun locationPermissionDenied() {
        _uiState.update { it.copy(callNotice = "Location permission denied. Tell the receptionist your address instead.") }
    }

    fun endInAppCall() {
        if (_uiState.value.activeCustomerCall == null) return
        ringbackJob?.cancel()
        CallTones.stopRingback()
        runCatching { ttsEngine?.stop() }
        voiceManager.stopConversation()
        val state = _uiState.value
        val call = state.activeCustomerCall ?: return
        val transcript = state.callTranscript
        _uiState.update { it.copy(activeCustomerCall = null, callTranscript = emptyList(), callNotice = null, isLocating = false) }
        val callerWords = transcript.filter { it.role == FlowRoles.CUSTOMER }.map { it.text }
        val ref = refForCall(call)
        viewModelScope.launch {
            val endedAt = nowWire()
            if (callerWords.isEmpty() && call.callerLocation == null) {
                runCatching {
                    repository.mergeCall(
                        call,
                        mapOf("status" to CallStatus.ENDED, "ended_at" to endedAt, "transcript" to transcript.map { it.toWireMap() }, "thread_id" to ref.threadId),
                    )
                }.onFailure { reportWriteFailure("Couldn't end the call", it) }
                return@launch
            }
            val triaged = call.aiSummary.takeUnless { it.isBlank() || it.endsWith("AI receptionist is listening.") }
            val whole = withTimeoutOrNull(CALL_SUMMARY_TIMEOUT_MS) {
                runCatching {
                    aiService.summarizeCall(callerWords, call.trade, call.contractorName, state.hybridMode, state.simulateDeadZone, call.contractorId)
                }.getOrNull()
            }
            val summary = whole?.first ?: triaged ?: ClientFlowText.fallbackCallSummary(call.trade.displayLabel)
            val urgency = UrgencyLevel.fromWire(whole?.second ?: call.urgency)
            val zone = ZoneId.systemDefault()
            val existing = store.fetchContractorBookings(call.contractorId)
            val slot = ContractorCalendar.nextFreeSlot(ZonedDateTime.now(zone), existing)
            val start = slot?.start?.toInstant() ?: ContractorCalendar.callBookingStart(Instant.now(), proFor(call.contractorId)?.etaMinutes)
            val end = slot?.end?.toInstant() ?: start.plus(ContractorCalendar.SLOT_LENGTH)
            val whenLabel = ContractorCalendar.formatWhen(start, zone)
            val bookingId = ContractorCalendar.callBookingId(call.id)
            runCatching {
                repository.mergeCall(
                    call,
                    buildMap<String, Any?> {
                        put("status", CallStatus.ENDED)
                        put("ended_at", endedAt)
                        put("ai_summary", summary)
                        put("urgency", urgency.wireValue)
                        put("transcript", transcript.map { it.toWireMap() })
                        put("thread_id", ref.threadId)
                        put("booking_id", bookingId)
                        put("caller_phone", "")
                        call.callerLocation?.let { put("caller_location", it.toWireMap()) }
                    },
                )
            }.onFailure { reportWriteFailure("Couldn't end the call", it) }
            val booking = ContractorBooking(
                id = bookingId,
                contractorId = normalizeContractorId(call.contractorId),
                contractorName = call.contractorName,
                businessName = call.businessName,
                trade = call.trade.wireValue,
                customerName = call.callerName,
                customerEmail = call.callerEmail,
                description = summary,
                address = call.callerLocation?.label.orEmpty(),
                startsAt = ContractorCalendar.wireTimestamp(start),
                endsAt = ContractorCalendar.wireTimestamp(end),
                status = ContractorCalendar.STATUS_REQUESTED,
                source = ContractorCalendar.SOURCE_AI_CALL,
                selectionMode = ContractorCalendar.SELECTION_AI_CALL,
                summary = "${call.trade.displayLabel} request from ${call.callerName}: $summary",
                createdAt = endedAt,
                estimateCents = proFor(call.contractorId)?.calloutCents ?: 0L,
                callId = call.id,
                threadId = ref.threadId,
            )
            runCatching { repository.upsertBooking(booking) }.onFailure { reportWriteFailure("Couldn't create the visit", it) }
            writeInbox(
                ref = ref,
                toContractor = true,
                kind = InboxKinds.NEW_REQUEST,
                title = ClientFlowText.newRequestTitle(call.callerName),
                body = ClientFlowText.newRequestBody(summary),
                callId = call.id,
                bookingId = bookingId,
                id = "inbox_new_request_${call.id}",
            )
            postMessage(
                ref = ref,
                senderRole = FlowRoles.AI_ASSISTANT,
                senderName = "${firstNameOf(call.contractorName)}'s AI receptionist",
                body = ClientFlowText.postCallSummary(summary, urgency.displayLabel, call.callerLocation, whenLabel),
                callId = call.id,
                bookingId = bookingId,
                onBehalfOf = call.contractorName,
                id = "msg_postcall_${call.id}",
            )
            _uiState.update { it.copy(selectedTab = SiteSightTab.CHATS, openThread = ref, bannerMessage = "Request sent to ${call.contractorName} · $whenLabel").withoutProfile() }
        }
    }

    fun startDirectCallToPro(pro: CrewMember) {
        val state = _uiState.value
        if (!state.hasSession) return
        val call = store.newDirectCall(pro, state.signedInDisplayName, state.signedInEmail, FlowRoles.CUSTOMER, System.currentTimeMillis())
        directCalls.startOutgoing(call, pro.name)
    }

    fun startDirectCallInThread(ref: ChatThreadRef) {
        val state = _uiState.value
        if (state.isContractor) {
            val pro = state.activePro ?: return
            val call = store.newDirectCall(pro, ref.customerName, ref.customerEmail, FlowRoles.CONTRACTOR, System.currentTimeMillis())
            directCalls.startOutgoing(call, ref.customerName.ifBlank { ref.customerEmail })
        } else {
            val pro = proFor(ref.contractorId) ?: CrewMember(
                id = ref.contractorId,
                name = ref.contractorName,
                businessName = ref.businessName,
                roleTitle = ref.businessName,
                primaryTrade = ServiceTrade.fromWire(ref.trade),
            )
            startDirectCallToPro(pro)
        }
    }

    fun answerDirectCall() {
        SessionAlerts.silenceRinging(app())
        directCalls.answer()
    }

    fun declineDirectCall() {
        SessionAlerts.silenceRinging(app())
        directCalls.hangUp()
    }

    fun hangUpDirectCall() = directCalls.hangUp()

    fun toggleDirectMute() = directCalls.toggleMute()

    fun dismissDirectCall() = directCalls.dismiss()

    fun switchToAiReceptionist(micGranted: Boolean) {
        val call = directCalls.state.value?.call ?: return
        directCalls.dismiss()
        val pro = proFor(call.contractorId) ?: CrewMember(
            id = call.contractorId,
            name = call.contractorName,
            businessName = call.businessName,
            roleTitle = call.businessName,
            primaryTrade = call.trade,
        )
        startAiCall(pro, micGranted)
    }

    private fun onDirectCallMissed(call: LiveCallItem, iAmCaller: Boolean) {
        if (!iAmCaller) return
        val calleeIsContractor = call.callerRole == FlowRoles.CUSTOMER
        val ref = refForCall(call)
        viewModelScope.launch {
            writeInbox(
                ref = ref,
                toContractor = calleeIsContractor,
                kind = InboxKinds.MISSED_CALL,
                title = if (calleeIsContractor) "Missed call: ${firstNameOf(call.callerName)}" else "Missed call from ${firstNameOf(call.contractorName)}",
                body = "Reply in chat or call back in the app.",
                callId = call.id,
                id = "inbox_missed_${call.id}",
            )
        }
    }

    fun openThread(ref: ChatThreadRef) {
        _uiState.update { it.copy(selectedTab = SiteSightTab.CHATS, openThread = ref, openAlertId = null, agentDraft = null).withoutProfile() }
        markOpenThreadRead()
    }

    fun openThreadWithPro(pro: CrewMember) = openThread(refForPro(pro))

    fun openProProfile(pro: CrewMember) {
        _uiState.update { it.withoutProfile().copy(profilePro = pro, isLoadingProPhotos = true) }
        loadProPhotos(pro.id)
        if (_uiState.value.isOwnProfile) watchTokenUsage(pro.id)
    }

    fun openMyProfile() {
        val pro = _uiState.value.activePro ?: return
        openProProfile(pro)
    }

    private fun withContractor(state: SiteSightUiState, contractor: CrewMember): SiteSightUiState {
        val normId = normalizeContractorId(contractor.id)
        val roster = if (state.crewMembers.any { normalizeContractorId(it.id) == normId }) {
            state.crewMembers.map { if (normalizeContractorId(it.id) == normId) contractor else it }
        } else {
            state.crewMembers + contractor
        }
        val profile = state.profilePro?.takeIf { normalizeContractorId(it.id) == normId }?.let { contractor } ?: state.profilePro
        return state.copy(crewMembers = roster, profilePro = profile)
    }

    fun saveContractorRates(edit: ContractorRatesEdit): Boolean {
        val state = _uiState.value
        val pro = state.activePro ?: return false
        if (!state.isContractor || state.isSavingRates) return false
        ContractorProfiles.validateRates(edit)?.let { problem ->
            _uiState.update { it.copy(errorMessage = problem) }
            return false
        }
        val updated = ContractorProfiles.applyRates(pro, edit)
        _uiState.update { withContractor(it, updated).copy(isSavingRates = true, errorMessage = null) }
        viewModelScope.launch {
            val attempt = runCatching { repository.saveContractorProfile(updated, Instant.now().toString()) }
            val error = attempt.exceptionOrNull()
            if (error is CancellationException) throw error
            if (error != null) {
                _uiState.update {
                    withContractor(it, pro).copy(
                        isSavingRates = false,
                        errorMessage = "Couldn't save your rates: ${describeFirebaseError(error)}",
                    )
                }
                return@launch
            }
            _uiState.update {
                it.copy(
                    isSavingRates = false,
                    bannerMessage = if (attempt.getOrNull() == WriteOutcome.QUEUED) {
                        "Rates saved on this device. They will sync when you're online."
                    } else {
                        "Rates & services updated."
                    },
                )
            }
        }
        return true
    }

    fun closeProProfile() {
        proPhotosJob?.cancel()
        usageJob?.cancel()
        usageJob = null
        _uiState.update { it.withoutProfile() }
    }

    private fun watchTokenUsage(contractorId: String) {
        usageJob?.cancel()
        val now = Instant.now()
        val todayKey = TokenUsage.dayKey(now)
        val yesterdayKey = TokenUsage.yesterdayKey(now)
        _uiState.update { it.copy(tokenUsageToday = null, tokenUsageYesterday = null) }
        usageJob = viewModelScope.launch {
            launch {
                repository.observeTokenUsage(contractorId, todayKey)
                    .catch { surfaceSyncError("AI usage", it) }
                    .collect { day -> _uiState.update { it.copy(tokenUsageToday = day) } }
            }
            launch {
                repository.observeTokenUsage(contractorId, yesterdayKey)
                    .catch { surfaceSyncError("AI usage", it) }
                    .collect { day -> _uiState.update { it.copy(tokenUsageYesterday = day) } }
            }
        }
    }

    private fun isProfileOf(state: SiteSightUiState, contractorId: String): Boolean =
        state.profilePro?.let { normalizeContractorId(it.id) == normalizeContractorId(contractorId) } == true

    private suspend fun thumbsFor(photos: List<ProPhoto>): Map<String, Bitmap> = withContext(Dispatchers.Default) {
        photos.mapNotNull { photo ->
            ProPhotoCodec.decodeDataUrl(photo.imageData, ProPhotoCodec.THUMB_EDGE_PX)?.let { photo.id to it }
        }.toMap()
    }

    private fun loadProPhotos(contractorId: String) {
        proPhotosJob?.cancel()
        proPhotosJob = viewModelScope.launch {
            _uiState.update { if (isProfileOf(it, contractorId)) it.copy(isLoadingProPhotos = true) else it }
            val attempt = runCatching { store.fetchProPhotos(contractorId) }
            attempt.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            val photos = attempt.getOrNull().orEmpty()
            val thumbs = thumbsFor(photos)
            val problem = attempt.exceptionOrNull()?.let { "Couldn't load work photos: ${describeFirebaseError(it)}" }
            _uiState.update { state ->
                if (!isProfileOf(state, contractorId)) {
                    state
                } else {
                    state.copy(
                        proPhotos = if (problem == null) photos else state.proPhotos,
                        proPhotoThumbs = if (problem == null) thumbs else state.proPhotoThumbs,
                        isLoadingProPhotos = false,
                        errorMessage = problem ?: state.errorMessage,
                    )
                }
            }
        }
    }

    fun stageProPhoto(uri: Uri) {
        if (!_uiState.value.isOwnProfile) return
        viewModelScope.launch {
            val bitmap = withContext(Dispatchers.IO) { ProPhotoCodec.decodeUri(app().contentResolver, uri) }
            if (bitmap == null) {
                _uiState.update { it.copy(errorMessage = "Couldn't read that photo. Try another one.") }
            } else {
                _uiState.update { if (it.isOwnProfile) it.copy(proPhotoDraft = bitmap) else it }
            }
        }
    }

    fun discardProPhotoDraft() {
        _uiState.update { it.copy(proPhotoDraft = null) }
    }

    fun postProPhoto(caption: String) {
        val state = _uiState.value
        val pro = state.profilePro ?: return
        val draft = state.proPhotoDraft ?: return
        if (!state.isOwnProfile || state.isSavingProPhoto) return
        _uiState.update { it.copy(isSavingProPhoto = true, errorMessage = null) }
        viewModelScope.launch {
            val encoded = withContext(Dispatchers.Default) { ProPhotoCodec.encode(draft) }
            if (encoded == null) {
                _uiState.update { it.copy(isSavingProPhoto = false, errorMessage = "That photo is too large to post. Try another one.") }
                return@launch
            }
            val epochMillis = System.currentTimeMillis()
            val photo = ProPhotos.create(
                contractorId = pro.id,
                contractorName = pro.name,
                caption = caption,
                imageData = encoded.imageData,
                width = encoded.width,
                height = encoded.height,
                epochMillis = epochMillis,
                createdAt = ContractorCalendar.wireTimestamp(Instant.ofEpochMilli(epochMillis)),
            )
            val attempt = runCatching { store.addProPhoto(photo) }
            val error = attempt.exceptionOrNull()
            if (error is CancellationException) throw error
            if (error != null) {
                _uiState.update { it.copy(isSavingProPhoto = false, errorMessage = "Couldn't post the photo: ${describeFirebaseError(error)}") }
                return@launch
            }
            val thumb = thumbsFor(listOf(photo))
            _uiState.update {
                if (!isProfileOf(it, pro.id)) {
                    it
                } else {
                    it.copy(
                        proPhotos = ProPhotos.newest(listOf(photo) + it.proPhotos.filter { p -> p.id != photo.id }),
                        proPhotoThumbs = it.proPhotoThumbs + thumb,
                        proPhotoDraft = null,
                        isSavingProPhoto = false,
                        bannerMessage = if (attempt.getOrNull() == WriteOutcome.QUEUED) "Photo saved. It will upload when you're back online." else "Work photo added.",
                    )
                }
            }
            if (attempt.getOrNull() == WriteOutcome.SYNCED) loadProPhotos(pro.id)
        }
    }

    fun deleteProPhoto(photo: ProPhoto) {
        val state = _uiState.value
        val pro = state.profilePro ?: return
        if (!state.isOwnProfile || normalizeContractorId(photo.contractorId) != normalizeContractorId(pro.id)) return
        viewModelScope.launch {
            val attempt = runCatching { store.deleteProPhoto(photo.id) }
            val error = attempt.exceptionOrNull()
            if (error is CancellationException) throw error
            if (error != null) {
                _uiState.update { it.copy(errorMessage = "Couldn't delete the photo: ${describeFirebaseError(error)}") }
                return@launch
            }
            _uiState.update {
                if (!isProfileOf(it, pro.id)) {
                    it
                } else {
                    it.copy(
                        proPhotos = it.proPhotos.filter { p -> p.id != photo.id },
                        proPhotoThumbs = it.proPhotoThumbs - photo.id,
                    )
                }
            }
            if (attempt.getOrNull() == WriteOutcome.SYNCED) loadProPhotos(pro.id)
        }
    }

    fun closeThread() {
        _uiState.update { it.copy(openThread = null, agentDraft = null) }
    }

    private fun markOpenThreadRead() {
        val state = _uiState.value
        val threadId = state.openThread?.threadId ?: return
        val unread = state.inbox.filter { !it.read && it.kind == InboxKinds.MESSAGE && it.threadId == threadId }.map { it.id }
        if (unread.isEmpty()) return
        viewModelScope.launch { runCatching { store.markInboxRead(unread) } }
    }

    fun sendChat(text: String) {
        val state = _uiState.value
        val ref = state.openThread ?: return
        val body = text.trim()
        if (body.isEmpty()) return
        val isContractor = state.isContractor
        val senderName = if (isContractor) state.activePro?.name ?: state.signedInDisplayName else state.signedInDisplayName
        viewModelScope.launch {
            val messageId = postMessage(ref, if (isContractor) FlowRoles.CONTRACTOR else FlowRoles.CUSTOMER, senderName, body) ?: return@launch
            writeInbox(
                ref = ref,
                toContractor = !isContractor,
                kind = InboxKinds.MESSAGE,
                title = "Message from ${firstNameOf(senderName)}",
                body = body.take(140),
                id = "inbox_msg_$messageId",
            )
        }
    }

    fun draftAgentMessage(instruction: String) {
        val state = _uiState.value
        val ref = state.openThread ?: return
        val pro = state.activePro ?: return
        if (instruction.isBlank() || state.isDraftingAgent) return
        _uiState.update { it.copy(isDraftingAgent = true, agentDraft = null) }
        viewModelScope.launch {
            val attempt = runCatching {
                aiService.draftAgentMessage(instruction, pro.name, ref.customerName, pro.primaryTrade, usageContractorId())
            }
            attempt.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            _uiState.update {
                it.copy(
                    isDraftingAgent = false,
                    agentDraft = attempt.getOrNull() ?: instruction.trim(),
                    errorMessage = attempt.exceptionOrNull()?.let { err -> "AI couldn't rewrite it: ${aiFailureText(err)}" },
                )
            }
        }
    }

    fun discardAgentDraft() {
        _uiState.update { it.copy(agentDraft = null) }
    }

    fun sendAgentDraft(text: String) {
        val state = _uiState.value
        val ref = state.openThread ?: return
        val pro = state.activePro ?: return
        val body = text.trim()
        if (body.isEmpty()) return
        _uiState.update { it.copy(agentDraft = null) }
        viewModelScope.launch {
            val messageId = postMessage(ref, FlowRoles.AI_ASSISTANT, "${firstNameOf(pro.name)}'s AI assistant", body, onBehalfOf = pro.name) ?: return@launch
            writeInbox(ref, toContractor = false, kind = InboxKinds.MESSAGE, title = "Message from ${firstNameOf(pro.name)}", body = body.take(140), id = "inbox_msg_$messageId")
        }
    }

    fun openAlert(item: InboxItem) {
        if (!item.read) viewModelScope.launch { runCatching { store.markInboxRead(listOf(item.id)) } }
        val state = _uiState.value
        if (item.kind == InboxKinds.MESSAGE || (!state.isContractor && item.kind != InboxKinds.RESCHEDULED && item.kind != InboxKinds.BILL)) {
            val ref = state.messages.firstOrNull { it.threadId == item.threadId }?.let(ChatThreads::refOf)
            if (ref != null) {
                openThread(ref)
            } else {
                _uiState.update { it.copy(selectedTab = SiteSightTab.CHATS, pendingThreadId = item.threadId) }
            }
            return
        }
        if (!state.isContractor) {
            _uiState.update { it.copy(selectedTab = SiteSightTab.VISITS) }
            return
        }
        _uiState.update { it.copy(selectedTab = SiteSightTab.ALERTS, openAlertId = item.id) }
    }

    fun closeAlert() {
        _uiState.update { it.copy(openAlertId = null) }
    }

    fun handleDeepLink(inboxId: String?, threadId: String?) {
        if (inboxId == null && threadId == null) return
        _uiState.update { it.copy(pendingAlertId = inboxId, pendingThreadId = if (inboxId == null) threadId else null) }
        resolvePendingLinks()
    }

    private fun resolvePendingLinks() {
        val state = _uiState.value
        if (!state.hasSession) return
        state.pendingAlertId?.let { id ->
            val item = state.inbox.firstOrNull { it.id == id } ?: return
            _uiState.update { it.copy(pendingAlertId = null) }
            openAlert(item)
            return
        }
        state.pendingThreadId?.let { threadId ->
            val ref = state.messages.firstOrNull { it.threadId == threadId }?.let(ChatThreads::refOf) ?: return
            _uiState.update { it.copy(pendingThreadId = null) }
            openThread(ref)
        }
    }

    fun confirmBooking(booking: ContractorBooking) {
        val ref = refForBooking(booking)
        val whenLabel = booking.startInstant()?.let { ContractorCalendar.formatWhen(it, ZoneId.systemDefault()) }.orEmpty()
        viewModelScope.launch {
            runCatching { store.updateBooking(booking.id, mapOf("status" to ContractorCalendar.STATUS_CONFIRMED, "updated_at" to nowWire())) }
                .onFailure { reportWriteFailure("Couldn't confirm", it) }
            postMessage(ref, FlowRoles.AI_ASSISTANT, "${firstNameOf(booking.contractorName)}'s AI assistant", ClientFlowText.confirmLine(whenLabel), bookingId = booking.id, onBehalfOf = booking.contractorName)
            _uiState.update { it.copy(bannerMessage = "Confirmed · $whenLabel") }
        }
    }

    fun rescheduleBooking(booking: ContractorBooking, slot: BookingSlot) {
        rescheduleBooking(booking, slot.start.toInstant(), slot.end.toInstant())
    }

    fun rescheduleBooking(
        booking: ContractorBooking,
        start: Instant,
        end: Instant,
        extra: Map<String, Any?> = emptyMap(),
    ) {
        val ref = refForBooking(booking)
        val whenLabel = ContractorCalendar.formatWhen(start, ZoneId.systemDefault())
        viewModelScope.launch {
            runCatching {
                store.updateBooking(
                    booking.id,
                    mapOf(
                        "starts_at" to ContractorCalendar.wireTimestamp(start),
                        "ends_at" to ContractorCalendar.wireTimestamp(end),
                        "status" to ContractorCalendar.STATUS_RESCHEDULED,
                        "updated_at" to nowWire(),
                    ) + extra,
                )
            }.onFailure { reportWriteFailure("Couldn't change the time", it) }
            writeInbox(
                ref,
                toContractor = false,
                kind = InboxKinds.RESCHEDULED,
                title = "New visit time",
                body = whenLabel,
                bookingId = booking.id,
                callId = booking.callId,
                id = "inbox_rescheduled_${booking.id}_${System.currentTimeMillis()}",
            )
            postMessage(ref, FlowRoles.AI_ASSISTANT, "${firstNameOf(booking.contractorName)}'s AI assistant", ClientFlowText.rescheduleLine(whenLabel), bookingId = booking.id, onBehalfOf = booking.contractorName)
            _uiState.update { it.copy(bannerMessage = "Moved to $whenLabel") }
        }
    }

    fun completeBooking(booking: ContractorBooking) {
        viewModelScope.launch {
            runCatching { store.updateBooking(booking.id, mapOf("status" to ContractorCalendar.STATUS_DONE, "updated_at" to nowWire())) }
                .onFailure { reportWriteFailure("Couldn't mark done", it) }
        }
    }

    fun saveBookingEdit(booking: ContractorBooking, start: Instant, end: Instant, description: String) {
        val text = description.trim().take(2000)
        when (ContractorCalendar.editPlan(booking, start, end, text)) {
            BookingEditPlan.NO_CHANGE -> _uiState.update { it.copy(bannerMessage = "No changes to save.") }
            BookingEditPlan.RESCHEDULE_WITH_NOTICE -> rescheduleBooking(booking, start, end, mapOf("description" to text))
            BookingEditPlan.QUIET_UPDATE -> viewModelScope.launch {
                runCatching {
                    store.updateBooking(
                        booking.id,
                        mapOf(
                            "starts_at" to ContractorCalendar.wireTimestamp(start),
                            "ends_at" to ContractorCalendar.wireTimestamp(end),
                            "description" to text,
                            "updated_at" to nowWire(),
                        ),
                    )
                }.onFailure { reportWriteFailure("Couldn't save the visit", it) }
                _uiState.update { it.copy(bannerMessage = "Saved") }
            }
        }
    }

    fun cancelBooking(booking: ContractorBooking) {
        val whenLabel = booking.startInstant()?.let { ContractorCalendar.formatWhen(it, ZoneId.systemDefault()) }.orEmpty()
        viewModelScope.launch {
            runCatching {
                store.updateBooking(booking.id, mapOf("status" to ContractorCalendar.STATUS_CANCELLED, "updated_at" to nowWire()))
            }.onFailure { reportWriteFailure("Couldn't cancel", it) }
            if (booking.hasCustomer) {
                postMessage(
                    refForBooking(booking),
                    FlowRoles.AI_ASSISTANT,
                    "${firstNameOf(booking.contractorName)}'s AI assistant",
                    ClientFlowText.cancelLine(whenLabel),
                    bookingId = booking.id,
                    onBehalfOf = booking.contractorName,
                )
            }
            _uiState.update { it.copy(bannerMessage = if (booking.isPersonal) "Deleted" else "Visit cancelled") }
        }
    }

    fun addPersonalEvent(title: String, note: String, start: Instant, end: Instant) {
        val state = _uiState.value
        val pro = state.activePro ?: return
        val cleanTitle = title.trim().take(120)
        if (cleanTitle.isEmpty()) {
            _uiState.update { it.copy(errorMessage = "Give the event a title.") }
            return
        }
        val booking = ContractorCalendar.newPersonalEvent(
            contractorId = pro.id,
            contractorName = pro.name,
            businessName = pro.businessName.ifBlank { pro.roleTitle },
            trade = pro.primaryTrade.wireValue,
            title = cleanTitle,
            note = note.take(800),
            start = start,
            end = end,
            epochMillis = System.currentTimeMillis(),
        )
        viewModelScope.launch {
            runCatching { store.updateBooking(booking.id, booking.toWireMap() + ("updated_at" to booking.createdAt)) }
                .onFailure { reportWriteFailure("Couldn't add the event", it) }
            _uiState.update { it.copy(bannerMessage = "Added ${ContractorCalendar.formatWhen(start, ZoneId.systemDefault())}") }
        }
    }

    fun hasCalendarPermission(): Boolean = calendarSync.hasPermission()

    private fun restoreGoogleCalendarLink(contractorId: String?) {
        val linked = contractorId?.let(calendarSync::linkedCalendar)
        _uiState.update {
            it.copy(
                googleCalendar = GoogleCalendarLinkUi(
                    linkedCalendarId = linked?.id,
                    linkedCalendarName = linked?.name.orEmpty(),
                ),
            )
        }
    }

    fun onCalendarPermissionResult(granted: Boolean) {
        if (granted) {
            chooseGoogleCalendar()
        } else {
            _uiState.update { it.copy(errorMessage = "Allow calendar access to link your Google Calendar.") }
        }
    }

    fun chooseGoogleCalendar() {
        _uiState.update { it.copy(googleCalendar = it.googleCalendar.copy(isLoading = true)) }
        viewModelScope.launch {
            val calendars = calendarSync.googleCalendars()
            _uiState.update {
                it.copy(
                    googleCalendar = it.googleCalendar.copy(isLoading = false, choices = calendars.takeIf { list -> list.isNotEmpty() }),
                    errorMessage = if (calendars.isEmpty()) "No Google calendar on this phone. Add your Google account in Settings, then try again." else it.errorMessage,
                )
            }
        }
    }

    fun dismissCalendarChoices() {
        _uiState.update { it.copy(googleCalendar = it.googleCalendar.copy(choices = null)) }
    }

    fun linkGoogleCalendar(calendar: DeviceCalendar) {
        val state = _uiState.value
        if (!state.isContractor) return
        val contractorId = state.activeContractorId
        calendarSync.rememberLink(contractorId, calendar)
        _uiState.update {
            it.copy(
                googleCalendar = it.googleCalendar.copy(
                    linkedCalendarId = calendar.id,
                    linkedCalendarName = calendar.displayName,
                    choices = null,
                    events = emptyList(),
                    eventsMonth = null,
                ),
                bannerMessage = "Linked ${calendar.displayName}",
            )
        }
        viewModelScope.launch {
            runCatching { store.claimCalendarWriter(contractorId) }.onFailure { reportWriteFailure("Couldn't save the calendar link", it) }
            pushBookingsToGoogle()
        }
    }

    fun unlinkGoogleCalendar() {
        val state = _uiState.value
        val contractorId = state.activeContractorId
        val link = state.googleCalendar.link
        googleMonthJob?.cancel()
        calendarSync.forgetLink(contractorId)
        _uiState.update { it.copy(googleCalendar = GoogleCalendarLinkUi(link = link), bannerMessage = "Google Calendar unlinked") }
        if (link?.writer == CalendarLinks.WRITER_ANDROID) {
            viewModelScope.launch {
                runCatching { store.releaseCalendarLink(contractorId, link) }.onFailure { reportWriteFailure("Couldn't unlink", it) }
            }
        }
    }

    fun loadGoogleMonth(month: YearMonth) {
        val calendarId = _uiState.value.googleCalendar.linkedCalendarId ?: return
        googleMonthJob?.cancel()
        googleMonthJob = viewModelScope.launch {
            val events = calendarSync.monthEvents(calendarId, month, ZoneId.systemDefault())
            _uiState.update { current ->
                if (current.googleCalendar.linkedCalendarId != calendarId) {
                    current
                } else {
                    current.copy(googleCalendar = current.googleCalendar.copy(events = events, eventsMonth = month))
                }
            }
        }
    }

    private fun pushBookingsToGoogle() {
        val state = _uiState.value
        if (!state.isContractor || !state.googleCalendar.pushesFromHere) return
        val contractorId = state.activeContractorId
        val bookings = state.bookings.items
        viewModelScope.launch {
            calendarSync.pushBookings(contractorId, bookings, ZoneId.systemDefault())
        }
    }

    private fun laborRateFor(trade: String): Long {
        val state = _uiState.value
        return state.laborRates[ServiceTrade.fromWire(trade).wireValue]
            ?: state.activePro?.hourlyCents
            ?: Bills.DEFAULT_LABOR_RATE_CENTS
    }

    fun startNewBill(ref: ChatThreadRef, callId: String? = null, bookingId: String? = null) {
        val state = _uiState.value
        val pro = state.activePro
        val fullRef = ref.copy(
            contractorId = normalizeContractorId(pro?.id ?: ref.contractorId),
            contractorName = pro?.name ?: ref.contractorName,
            businessName = pro?.let { it.businessName.ifBlank { it.roleTitle } } ?: ref.businessName,
            trade = pro?.primaryTrade?.wireValue ?: ref.trade,
        )
        val customerBookings = ContractorCalendar.withCustomers(state.bookings.items)
        val booking = bookingId?.let { id -> customerBookings.firstOrNull { it.id == id } }
            ?: customerBookings.filter { it.threadId == ref.threadId && it.isOpen }.maxByOrNull { it.startsAt }
        _uiState.update {
            it.copy(
                billDraft = BillDraft(
                    id = Bills.newId(System.currentTimeMillis()),
                    ref = fullRef,
                    callId = callId ?: booking?.callId,
                    bookingId = booking?.id ?: bookingId,
                    lines = listOf(Bills.laborItem(1.0, laborRateFor(fullRef.trade))),
                    notes = "",
                    createdAt = nowWire(),
                ),
            )
        }
    }

    fun editBill(bill: Bill) {
        val ref = ChatThreadRef(
            threadId = bill.threadId.ifBlank { ChatThreads.threadId(bill.contractorId, bill.customerEmail) },
            contractorId = bill.contractorId,
            contractorName = bill.contractorName,
            businessName = bill.businessName,
            trade = _uiState.value.activePro?.primaryTrade?.wireValue.orEmpty(),
            customerEmail = bill.customerEmail,
            customerName = bill.customerName,
        )
        _uiState.update {
            it.copy(billDraft = BillDraft(bill.id, ref, bill.callId, bill.bookingId, bill.lineItems, bill.notes, bill.createdAt))
        }
    }

    fun updateBillDraft(draft: BillDraft) {
        _uiState.update { it.copy(billDraft = draft) }
    }

    fun closeBillEditor() {
        _uiState.update { it.copy(billDraft = null) }
    }

    fun addInventoryLine(item: InventoryStockItem) {
        _uiState.update { state ->
            val draft = state.billDraft ?: return@update state
            state.copy(
                billDraft = draft.copy(
                    lines = draft.lines + BillLineItem(item.name, 1.0, item.unitPriceCents, LineKinds.PART, item.sku.ifBlank { null }),
                ),
            )
        }
    }

    fun parseCustomItems(text: String) {
        val draft = _uiState.value.billDraft ?: return
        if (text.isBlank() || draft.isParsing) return
        _uiState.update { it.copy(billDraft = draft.copy(isParsing = true, parseError = null)) }
        viewModelScope.launch {
            val fromAi = runCatching { aiService.parseBillItems(text, usageContractorId()) }
            fromAi.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            val parsed = fromAi.getOrNull().orEmpty().ifEmpty { Bills.parseSpokenItems(text) }
            _uiState.update { state ->
                val current = state.billDraft ?: return@update state
                state.copy(
                    billDraft = current.copy(
                        lines = current.lines + parsed,
                        isParsing = false,
                        parseError = if (parsed.isEmpty()) "Couldn't read an item. Try \"breaker 1, \$50\"." else null,
                    ),
                )
            }
        }
    }

    fun saveLineToInventory(line: BillLineItem) {
        val pro = _uiState.value.activePro ?: return
        val sku = line.sku ?: InventoryCatalog.customSku(line.label)
        val item = InventoryStockItem(
            id = InventoryCatalog.idForSku(sku),
            name = line.label,
            sku = sku,
            quantity = 0,
            serviceType = pro.primaryTrade,
            unitPriceCents = line.unitCents,
        )
        viewModelScope.launch {
            runCatching { store.upsertInventoryItem(item, pro.id) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Saved ${line.label} to inventory.") } }
                .onFailure { reportWriteFailure("Couldn't save to inventory", it) }
        }
    }

    fun saveInventoryItem(item: InventoryStockItem) {
        val pro = _uiState.value.activePro ?: return
        val sku = item.sku.ifBlank { InventoryCatalog.customSku(item.name) }
        val clean = item.copy(sku = sku, id = item.id.ifBlank { InventoryCatalog.idForSku(sku) }, serviceType = if (item.id.isBlank()) pro.primaryTrade else item.serviceType)
        viewModelScope.launch {
            runCatching { store.upsertInventoryItem(clean, pro.id) }
                .onFailure { reportWriteFailure("Couldn't save the item", it) }
        }
    }

    private fun billFromDraft(draft: BillDraft, status: String, sentAt: String?): Bill = Bill(
        id = draft.id,
        contractorId = normalizeContractorId(draft.ref.contractorId),
        contractorName = draft.ref.contractorName,
        businessName = draft.ref.businessName,
        customerEmail = draft.ref.customerEmail.trim().lowercase(),
        customerName = draft.ref.customerName,
        threadId = draft.ref.threadId,
        callId = draft.callId,
        bookingId = draft.bookingId,
        lineItems = draft.lines.filter { it.label.isNotBlank() },
        notes = draft.notes.trim(),
        totalCents = Bills.totalCents(draft.lines.filter { it.label.isNotBlank() }),
        status = status,
        createdAt = draft.createdAt,
        sentAt = sentAt,
    )

    fun saveBillDraft() {
        val draft = _uiState.value.billDraft ?: return
        val bill = billFromDraft(draft, BillStatus.DRAFT, null)
        _uiState.update { it.copy(billDraft = null) }
        viewModelScope.launch {
            runCatching { store.saveBill(bill) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Draft saved.") } }
                .onFailure { reportWriteFailure("Couldn't save the bill", it) }
        }
    }

    fun sendBill() {
        val draft = _uiState.value.billDraft ?: return
        val bill = billFromDraft(draft, BillStatus.SENT, nowWire())
        if (bill.lineItems.isEmpty()) {
            _uiState.update { it.copy(errorMessage = "Add at least one line.") }
            return
        }
        _uiState.update { it.copy(billDraft = null) }
        viewModelScope.launch {
            runCatching { store.saveBill(bill) }.onFailure { reportWriteFailure("Couldn't send the bill", it) }
            postMessage(draft.ref, FlowRoles.CONTRACTOR, draft.ref.contractorName, Bills.sentMessage(bill), quoteId = bill.id, callId = bill.callId, bookingId = bill.bookingId)
            writeInbox(draft.ref, toContractor = false, kind = InboxKinds.BILL, title = "Bill from ${firstNameOf(draft.ref.contractorName)}", body = "${formatCentsUsd(bill.totalCents)} total", callId = bill.callId, bookingId = bill.bookingId, id = "inbox_bill_${bill.id}")
            _uiState.update { it.copy(bannerMessage = "Bill sent to ${draft.ref.customerName.ifBlank { draft.ref.customerEmail }}.") }
        }
    }

    fun openTechHelp(context: String?) {
        _uiState.update { it.copy(selectedTab = SiteSightTab.TECH_HELP, techContext = context?.takeIf { c -> c.isNotBlank() }, techAnswer = null, openThread = null, openAlertId = null) }
    }

    fun clearTechContext() {
        _uiState.update { it.copy(techContext = null) }
    }

    fun setTechQuestion(value: String) {
        _uiState.update { it.copy(techQuestion = value) }
    }

    fun addTechPhoto(bitmap: Bitmap) {
        _uiState.update { it.copy(techPhotos = (it.techPhotos + bitmap).takeLast(HybridAiService.MAX_HELP_PHOTOS)) }
    }

    fun removeTechPhoto(index: Int) {
        _uiState.update { it.copy(techPhotos = it.techPhotos.filterIndexed { i, _ -> i != index }) }
    }

    fun addTechPhotoUris(uris: List<Uri>) {
        viewModelScope.launch {
            uris.take(HybridAiService.MAX_HELP_PHOTOS).forEach { uri -> decodeBitmap(uri)?.let(::addTechPhoto) }
        }
    }

    private suspend fun decodeBitmap(uri: Uri): Bitmap? = withContext(Dispatchers.IO) {
        runCatching {
            val resolver = app().contentResolver
            val maxEdge = HybridAiService.MAX_HELP_IMAGE_PX
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    val longest = maxOf(info.size.width, info.size.height)
                    if (longest > maxEdge) {
                        val scale = maxEdge.toFloat() / longest
                        decoder.setTargetSize(
                            (info.size.width * scale).toInt().coerceAtLeast(1),
                            (info.size.height * scale).toInt().coerceAtLeast(1),
                        )
                    }
                }
            } else {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
                var sample = 1
                while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxEdge) sample *= 2
                val options = BitmapFactory.Options().apply { inSampleSize = sample }
                resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
            }
        }.getOrNull()
    }

    fun askTechHelp() {
        val state = _uiState.value
        if (state.isTechBusy) return
        if (state.techPhotos.isEmpty() && state.techQuestion.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Add a photo or type a question.") }
            return
        }
        val trade = state.activePro?.primaryTrade ?: ServiceTrade.HVAC
        _uiState.update { it.copy(isTechBusy = true, techAnswer = null, techAnswerLabel = null, errorMessage = null) }
        viewModelScope.launch {
            val online = !state.simulateDeadZone && com.sitesight.hybrid.voice.isNetworkOnline(app())
            val attempt = runCatching { aiService.techHelp(state.techPhotos, state.techQuestion, state.techContext, trade, online, usageContractorId()) }
            attempt.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            val answer = attempt.getOrNull()
            _uiState.update {
                it.copy(
                    isTechBusy = false,
                    techAnswer = answer?.text,
                    techAnswerLabel = answer?.let { a ->
                        if (a.source == HybridResultMeta.SOURCE_ON_DEVICE) "ON_DEVICE · Gemini Nano on this phone · ${a.latencyMs} ms"
                        else "IN_CLOUD · Gemini via Firebase AI Logic · ${a.latencyMs} ms"
                    },
                    errorMessage = attempt.exceptionOrNull()?.let { err -> aiFailureText(err) },
                )
            }
        }
    }

    fun jobContextFor(booking: ContractorBooking?, call: LiveCallItem?): String =
        listOfNotNull(
            call?.aiSummary?.takeIf { it.isNotBlank() }?.let { "Issue: $it" },
            booking?.description?.takeIf { it.isNotBlank() && call == null }?.let { "Issue: $it" },
            call?.transcript?.filter { it.role == FlowRoles.CUSTOMER }?.joinToString(" / ") { it.text }?.takeIf { it.isNotBlank() }?.let { "Customer said: $it" },
            booking?.trade?.takeIf { it.isNotBlank() }?.let { "Trade: $it" },
        ).joinToString("\n")

    fun bookVisit(pro: CrewMember, slot: BookingSlot, description: String) {
        val state = _uiState.value
        val now = Instant.now()
        val ref = refForPro(pro)
        val issue = description.trim().ifBlank { "${pro.primaryTrade.displayLabel} service visit" }.take(2000)
        val whenLabel = ContractorCalendar.formatWhen(slot.start.toInstant(), ZoneId.systemDefault())
        val booking = ContractorBooking(
            id = ContractorCalendar.inAppBookingId(now.toEpochMilli()),
            contractorId = normalizeContractorId(pro.id),
            contractorName = pro.name,
            businessName = pro.businessName.ifBlank { pro.roleTitle },
            trade = pro.primaryTrade.wireValue,
            customerName = state.signedInDisplayName.ifBlank { "SiteSight customer" },
            customerEmail = state.signedInEmail,
            description = issue,
            startsAt = ContractorCalendar.wireTimestamp(slot.start.toInstant()),
            endsAt = ContractorCalendar.wireTimestamp(slot.end.toInstant()),
            status = ContractorCalendar.STATUS_REQUESTED,
            source = ContractorCalendar.SOURCE_IN_APP,
            summary = "${pro.primaryTrade.displayLabel} visit with ${pro.name} on $whenLabel",
            createdAt = ContractorCalendar.wireTimestamp(now),
            estimateCents = pro.calloutCents.coerceAtLeast(0L),
            threadId = ref.threadId,
        )
        viewModelScope.launch {
            runCatching { repository.upsertBooking(booking) }.onFailure { reportWriteFailure("Couldn't book", it) }
            writeInbox(ref, toContractor = true, kind = InboxKinds.NEW_REQUEST, title = ClientFlowText.newRequestTitle(booking.customerName), body = "$issue · $whenLabel", bookingId = booking.id)
            _uiState.update { it.copy(bannerMessage = "Requested ${pro.name} · $whenLabel") }
        }
    }

    fun threadContext(ref: ChatThreadRef): String {
        val state = _uiState.value
        val booking = ContractorCalendar.withCustomers(state.bookings.items).filter { it.threadId == ref.threadId }.maxByOrNull { it.startsAt }
        val call = booking?.callId?.let { id -> state.myCalls.firstOrNull { it.id == id } }
        val recent = ChatThreads.messagesIn(ref.threadId, state.messages)
            .filter { it.senderRole == FlowRoles.CUSTOMER }
            .takeLast(3)
            .joinToString(" / ") { it.body }
        return listOf(jobContextFor(booking, call), recent.takeIf { it.isNotBlank() }?.let { "Recent messages: $it" }.orEmpty())
            .filter { it.isNotBlank() }
            .joinToString("\n")
    }

    fun setHybridMode(mode: HybridModeOption) {
        _uiState.update { it.copy(hybridMode = mode) }
    }

    fun applyHackathonPreset(preset: HackathonPreset) {
        val decision = aiService.selectEscalationRoute(
            documentText = preset.manualDocumentExcerpt,
            simulateDeadZone = preset.simulateDeadZone,
        )
        _uiState.update { current ->
            current.copy(
                selectedPreset = preset,
                hybridMode = preset.recommendedMode,
                simulateDeadZone = preset.simulateDeadZone,
                customerNameInput = preset.customerName,
                customerPhoneInput = preset.customerPhone,
                customerAddressInput = preset.customerAddress,
                problemDescriptionInput = preset.homeownerProblem,
                fieldNoteInput = preset.fieldTechNote,
                photoNoteInput = preset.photoSymptomNote,
                safetyPromptInput = preset.safetyScenarioPrompt,
                racePromptInput = preset.homeownerProblem,
                manualDocumentInput = preset.manualDocumentExcerpt,
                liveEscalationDecision = decision,
                errorMessage = null,
                bannerMessage = "Preset loaded: ${preset.chipLabel} (${preset.recommendedMode.label}).",
            )
        }
    }

    fun openAndRunManualEscalator() {
        _uiState.update { it.copy(selectedTab = SiteSightTab.HYBRID_BENCHMARK) }
        runManualEscalation()
    }

    fun toggleDeadZoneSimulator(enabled: Boolean) {
        _uiState.update { current ->
            current.copy(
                simulateDeadZone = enabled,
                liveEscalationDecision = aiService.selectEscalationRoute(
                    documentText = current.manualDocumentInput,
                    simulateDeadZone = enabled,
                ),
                bannerMessage = if (enabled) "Offline simulation on: AI runs on-device." else "Offline simulation off.",
            )
        }
    }

    fun dismissBanner() {
        _uiState.update { it.copy(bannerMessage = null) }
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null) }
    }

    fun setShowLiveVoiceSheet(show: Boolean) {
        _uiState.update { it.copy(showLiveVoiceSheet = show) }
    }

    fun seedDemoWorkspace() {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            val result = repository.seedDemoWorkspace()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    bannerMessage = result.getOrNull()?.let { outcome ->
                        if (outcome == WriteOutcome.QUEUED) "Demo data saved on this device; it will sync when online." else "Demo data added."
                    },
                    errorMessage = result.exceptionOrNull()?.let { err -> "Couldn't add demo data: ${describeFirebaseError(err)}" },
                )
            }
        }
    }

    // --- Field Tech Actions ---
    fun updateFieldNoteInput(value: String) {
        _uiState.update { it.copy(fieldNoteInput = value) }
    }

    fun updatePhotoNoteInput(value: String) {
        _uiState.update { it.copy(photoNoteInput = value) }
    }

    fun setCapturedBitmap(bitmap: Bitmap?) {
        _uiState.update { it.copy(capturedBitmap = bitmap) }
    }

    fun loadBitmapFromUri(uri: Uri) {
        viewModelScope.launch {
            val bmp = withContext(Dispatchers.IO) {
                runCatching {
                    val resolver = getApplication<Application>().contentResolver
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        val src = ImageDecoder.createSource(resolver, uri)
                        ImageDecoder.decodeBitmap(src) { decoder, _, _ ->
                            decoder.isMutableRequired = true
                        }
                    } else {
                        @Suppress("DEPRECATION")
                        MediaStore.Images.Media.getBitmap(resolver, uri)
                    }
                }.getOrNull()
            }
            if (bmp != null) {
                _uiState.update { it.copy(capturedBitmap = bmp) }
            }
        }
    }

    fun runScrubAndStructureFieldNote() {
        val state = _uiState.value
        if (state.fieldNoteInput.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            try {
                val (scrubbed, _) = aiService.scrubSensitiveNotes(
                    rawText = state.fieldNoteInput,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                val structured = aiService.structureDeadZoneFieldNote(
                    rawDictation = scrubbed,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        latestFieldNote = structured,
                        bannerMessage = "Field note structured via ${structured.meta.source.uppercase()} (${structured.meta.latencyMs}ms).",
                    )
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                surfaceAiFailure(t)
            }
        }
    }

    fun saveStructuredFieldNoteToFirestore() {
        val note = _uiState.value.latestFieldNote ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            runCatching {
                repository.createServiceRequest(
                    customerName = "Field Dispatch Note",
                    phone = "555-010-2000",
                    trade = note.trade,
                    description = "${note.equipment}: ${note.customerSummary}\nRedacted Notes: ${note.redactedText}",
                    address = "On-Site Field Entry",
                    urgency = note.urgency,
                    inferenceSource = note.meta.source,
                    photoBitmap = _uiState.value.capturedBitmap,
                )
            }.onSuccess { submission ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        bannerMessage = submissionBanner(submission),
                    )
                }
            }.onFailure { err ->
                if (err is CancellationException) throw err
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "Couldn't save request: ${describeFirebaseError(err)}",
                    )
                }
            }
        }
    }

    fun runVisionDiagnosis() {
        val state = _uiState.value
        val bitmap = state.capturedBitmap ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            try {
                val diagnosis = aiService.diagnoseEquipmentBitmap(
                    bitmap = bitmap,
                    note = state.photoNoteInput,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        latestVisionDiagnosis = diagnosis,
                        bannerMessage = "Diagnosis complete (${diagnosis.meta.source.uppercase()} • ${diagnosis.meta.latencyMs}ms).",
                    )
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                surfaceAiFailure(t)
            }
        }
    }

    fun createQuoteFromVisionDiagnosis(tierLabel: String, totalCents: Long) {
        val diag = _uiState.value.latestVisionDiagnosis ?: return
        val trade = ServiceTrade.fromWire(diag.equipment + " " + diag.issue)
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            runCatching {
                repository.createDraftQuoteFromDiagnosis(
                    customerName = _uiState.value.customerNameInput,
                    description = "$tierLabel Option — ${diag.equipment}: ${diag.issue}",
                    trade = trade,
                    totalCents = totalCents,
                    laborCents = (totalCents * 7) / 10,
                    parts = listOf(
                        QuotePartItem(
                            inventoryId = "ai_diag_part",
                            name = "${diag.equipment} Service Kit",
                            sku = "SS-DIAG-01",
                            quantity = 1,
                            unitPriceCents = (totalCents * 3) / 10,
                        ),
                    ),
                    estimateSource = diag.meta.source,
                )
            }.onSuccess { quoteId ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        bannerMessage = "Created $tierLabel draft quote $quoteId.",
                    )
                }
            }.onFailure { err ->
                if (err is CancellationException) throw err
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "Couldn't create quote: ${describeFirebaseError(err)}",
                    )
                }
            }
        }
    }

    // --- Homeowner Triage Actions ---
    fun updateCustomerName(value: String) = _uiState.update { it.copy(customerNameInput = value) }
    fun updateCustomerPhone(value: String) = _uiState.update { it.copy(customerPhoneInput = value) }
    fun updateCustomerAddress(value: String) = _uiState.update { it.copy(customerAddressInput = value) }
    fun updateProblemDescription(value: String) = _uiState.update { it.copy(problemDescriptionInput = value) }

    fun runHomeownerTriage() {
        val state = _uiState.value
        if (state.problemDescriptionInput.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            try {
                val triage = aiService.triageHomeProblem(
                    description = state.problemDescriptionInput,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        latestTriage = triage,
                        bannerMessage = "Triage: ${triage.serviceType.displayLabel} / ${triage.urgency.displayLabel} via ${triage.meta.source.uppercase()}",
                    )
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                surfaceAiFailure(t)
            }
        }
    }

    private fun submissionBanner(submission: ServiceRequestSubmission): String {
        val base = if (submission.outcome == WriteOutcome.QUEUED) {
            "Request saved on this device. It will send when you're back online."
        } else {
            "Request sent."
        }
        return submission.photoProblem?.let { "$base Photo not attached: $it" } ?: base
    }

    fun submitHomeownerRequest() {
        val state = _uiState.value
        if (state.isSubmittingRequest) return
        ServiceRequestRules.validate(
            customerName = state.customerNameInput,
            phone = state.customerPhoneInput,
            description = state.problemDescriptionInput,
        )?.let { problem ->
            _uiState.update { it.copy(errorMessage = problem) }
            return
        }
        val triage = state.latestTriage
        viewModelScope.launch {
            _uiState.update { it.copy(isSubmittingRequest = true, errorMessage = null) }
            runCatching {
                repository.createServiceRequest(
                    customerName = state.customerNameInput,
                    phone = state.customerPhoneInput,
                    trade = triage?.serviceType ?: ServiceTrade.fromWire(state.problemDescriptionInput),
                    description = triage?.scrubbedDescription?.ifBlank { null }
                        ?: SiteSightJsonParser.scrubSensitiveInfo(state.problemDescriptionInput),
                    address = state.customerAddressInput,
                    urgency = triage?.urgency ?: UrgencyLevel.ROUTINE,
                    inferenceSource = triage?.meta?.source ?: HybridResultMeta.SOURCE_ON_DEVICE,
                    photoBitmap = null,
                )
            }.onSuccess { submission ->
                _uiState.update {
                    it.copy(
                        isSubmittingRequest = false,
                        bannerMessage = submissionBanner(submission),
                    )
                }
            }.onFailure { err ->
                if (err is CancellationException) throw err
                _uiState.update {
                    it.copy(
                        isSubmittingRequest = false,
                        errorMessage = "Couldn't submit request: ${describeFirebaseError(err)}",
                    )
                }
            }
        }
    }

    fun selectQuoteTier(quoteId: String, tier: QuoteTierLevel) {
        _uiState.update { current ->
            current.copy(
                selectedQuoteTiers = current.selectedQuoteTiers + (quoteId to tier),
            )
        }
    }

    fun approveQuote(
        quoteId: String,
        tier: QuoteTierLevel? = null,
        totalCents: Long? = null,
        recommendedCrewId: String? = null,
    ) {
        viewModelScope.launch {
            runCatching {
                repository.approveQuote(
                    quoteId = quoteId,
                    selectedTier = tier,
                    totalCents = totalCents,
                    recommendedCrewId = recommendedCrewId,
                )
            }
                .onSuccess {
                    val tierSuffix = tier?.let { " (${it.displayLabel} tier)" }.orEmpty()
                    _uiState.update { it.copy(bannerMessage = "Approved quote $quoteId$tierSuffix.") }
                }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    _uiState.update { it.copy(errorMessage = "Couldn't approve quote: ${describeFirebaseError(err)}") }
                }
        }
    }

    fun adjustInventory(item: InventoryStockItem, delta: Int) {
        viewModelScope.launch {
            runCatching { repository.adjustInventory(item.id, item.quantity + delta) }
                .onFailure { err -> reportWriteFailure("Couldn't update stock", err) }
        }
    }

    // --- Gemini Live Voice Actions ---
    fun startLiveVoice() {
        voiceManager.startConversation(_uiState.value.simulateDeadZone)
    }

    fun stopLiveVoice() {
        voiceManager.stopConversation()
    }

    fun sendOfflineVoiceDictation(text: String) {
        if (text.isBlank()) return
        voiceManager.processOfflineDictation(text)
    }

    // --- Smart Document Complexity Escalator ---
    fun updateManualDocumentInput(value: String) {
        _uiState.update { current ->
            current.copy(
                manualDocumentInput = value,
                liveEscalationDecision = aiService.selectEscalationRoute(
                    documentText = value,
                    simulateDeadZone = current.simulateDeadZone,
                ),
            )
        }
    }

    fun loadSampleManualPreset(complex: Boolean) {
        val sample = if (complex) SiteSightUiState.SAMPLE_COMPLEX_MANUAL else SiteSightUiState.SAMPLE_COMPACT_NOTE
        updateManualDocumentInput(sample)
    }

    fun runManualEscalation() {
        val state = _uiState.value
        if (state.manualDocumentInput.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            try {
                val analysis = aiService.analyzeServiceManualOrNote(
                    documentText = state.manualDocumentInput,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        latestManualAnalysis = analysis,
                        liveEscalationDecision = analysis.decision,
                        bannerMessage = "Analyzed via ${analysis.meta.source.uppercase()} (${analysis.meta.model} • ${analysis.meta.latencyMs}ms).",
                    )
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                surfaceAiFailure(t)
            }
        }
    }

    // --- Token-Streaming Repair & Safety Guide ---
    fun updateSafetyPromptInput(value: String) {
        _uiState.update { it.copy(safetyPromptInput = value) }
    }

    fun runStreamingSafetyGuide() {
        val state = _uiState.value
        if (state.safetyPromptInput.isBlank()) return
        safetyStreamJob?.cancel()
        safetyStreamJob = viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isStreamingSafety = true,
                    streamingSafetyText = "",
                    streamingSafetyChunkCount = 0,
                    streamingSafetySource = null,
                    streamingSafetyModel = null,
                    streamingSafetyElapsedMs = null,
                    streamingSafetyTokens = null,
                    errorMessage = null,
                )
            }
            try {
                aiService.streamSafetyProcedure(
                    prompt = state.safetyPromptInput,
                    mode = state.hybridMode,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                ).collect { chunk ->
                    _uiState.update { current ->
                        current.copy(
                            isStreamingSafety = !chunk.isComplete,
                            streamingSafetyText = chunk.accumulatedText,
                            streamingSafetyChunkCount = chunk.chunkIndex,
                            streamingSafetySource = chunk.source,
                            streamingSafetyModel = chunk.model,
                            streamingSafetyElapsedMs = chunk.elapsedMs,
                            streamingSafetyTokens = chunk.totalTokens,
                            bannerMessage = if (chunk.isComplete) {
                                "Streamed ${chunk.chunkIndex} chunks via ${chunk.source.uppercase()} (${chunk.elapsedMs}ms)."
                            } else {
                                current.bannerMessage
                            },
                        )
                    }
                }
            } catch (t: Throwable) {
                if (t is CancellationException) {
                    _uiState.update { it.copy(isStreamingSafety = false) }
                    throw t
                }
                _uiState.update { it.copy(isStreamingSafety = false) }
                surfaceAiFailure(t)
            }
        }
    }

    fun stopStreamingSafetyGuide() {
        safetyStreamJob?.cancel()
        safetyStreamJob = null
        _uiState.update { it.copy(isStreamingSafety = false) }
    }

    // --- Side-by-Side On-Device vs Cloud Race ---
    fun updateRacePromptInput(value: String) {
        _uiState.update { it.copy(racePromptInput = value) }
    }

    fun runHybridRace() {
        val state = _uiState.value
        if (state.racePromptInput.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            try {
                val race = aiService.runHybridRace(
                    prompt = state.racePromptInput,
                    simulateDeadZone = state.simulateDeadZone,
                    usageContractorId = usageContractorId(),
                )
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        latestRaceResult = race,
                        benchmarkOnDeviceMs = race.onDeviceLeg.takeIf { leg -> leg.succeeded }?.latencyMs,
                        benchmarkInCloudMs = race.cloudLeg.takeIf { leg -> leg.succeeded }?.latencyMs,
                        benchmarkSummary = race.speedupSummary,
                        bannerMessage = "Hybrid race complete: winner ${race.winnerLabel}.",
                    )
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                surfaceAiFailure(t)
            }
        }
    }

    fun runSideBySideBenchmark() {
        runHybridRace()
    }

    private fun aiFailureText(t: Throwable): String = when (t) {
        is HybridAiException -> "[${t.kind.name}] ${t.message}"
        else -> t.message ?: "Firebase AI Logic request failed."
    }

    private fun surfaceAiFailure(t: Throwable) {
        val formatted = aiFailureText(t)
        _uiState.update {
            it.copy(
                isBusy = false,
                errorMessage = formatted,
            )
        }
    }

    override fun onCleared() {
        super.onCleared()
        safetyStreamJob?.cancel()
        sessionJob?.cancel()
        ringbackJob?.cancel()
        CallTones.stopRingback()
        voiceManager.release()
        directCalls.release()
        runCatching {
            ttsEngine?.stop()
            ttsEngine?.shutdown()
        }
    }

    companion object {
        private const val SESSION_PREFS = "sitesight_session"
        private const val BUNDLED_INVENTORY_ASSET = "sample-inventory.json"
        private const val BUNDLE_WAIT_MS = 5_000L
        private const val CALL_SUMMARY_TIMEOUT_MS = 8_000L
        const val JUDGE_DEMO_CONTRACTOR_HANDLE = "leo"
        const val JUDGE_DEMO_CUSTOMER_EMAIL = "demo-homeowner@sitesight.app"
        const val JUDGE_DEMO_CUSTOMER_NAME = "Judge Demo Homeowner"
    }
}
