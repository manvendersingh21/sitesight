import AudioToolbox
import FirebaseAuth
import FirebaseFirestore
import FirebaseStorage
import Foundation
import Network
import Observation
import SiteSightCore

public struct PendingGoogleContractor: Equatable, Sendable {
    public let uid: String
    public let email: String
    public let displayName: String
}

/// Live Firestore, Storage, Auth, and Network state store with `hasPendingWrites` offline tracking.
@MainActor
@Observable
public final class FirestoreDataStore {
    public private(set) var requests: [ServiceRequestRecord] = []
    public private(set) var quotes: [QuoteRecord] = []
    public private(set) var inventory: [InventoryRecord] = []
    public private(set) var crewMembers: [CrewMemberRecord] = CrewMemberRecord.defaultRoster
    public private(set) var telemetry: [TelemetryRecord] = []
    public private(set) var liveCalls: [LiveCallSessionRecord] = []
    public private(set) var incomingPingCall: LiveCallSessionRecord?
    public private(set) var activeContractorCall: LiveCallSessionRecord?
    public private(set) var activeCustomerCall: LiveCallSessionRecord?
    public private(set) var contractorBookings: [ContractorBookingRecord] = []
    public var activeCallTranscript: [String] = []
    private var activeCallEntries: [[String: String]] = []
    public var preferredContractorId: String = "crew-elena"
    public private(set) var authErrorMessage: String?
    public private(set) var pendingGoogleContractor: PendingGoogleContractor?

    public private(set) var currentUserId: String?
    public private(set) var isNetworkReachable: Bool = true
    public var simulateDeadZone: Bool = false

    public var effectiveIsOnline: Bool {
        isNetworkReachable && !simulateDeadZone
    }

    public var pendingWritesCount: Int {
        requests.filter(\.hasPendingWrites).count
            + quotes.filter(\.hasPendingWrites).count
            + inventory.filter(\.hasPendingWrites).count
            + telemetry.filter(\.hasPendingWrites).count
    }

    public private(set) var statusMessage: String?

    private let bootstrap: FirebaseBootstrap
    private let pathMonitor = NWPathMonitor()
    private var listeners: [ListenerRegistration] = []
    private var hasStarted = false
    private var seenCallIds: Set<String> = []
    private var hasLoadedInitialCalls = false
    private var bookingsListener: ListenerRegistration?
    private var bookingsListenerAttachedId: String?
    private var bookingsContractorId: String?
    private var remoteBookings: [ContractorBookingRecord] = []
    private var optimisticBookings: [String: ContractorBookingRecord] = [:]
    private var ownContractorProfile: CrewMemberRecord?

    public init(bootstrap: FirebaseBootstrap) {
        self.bootstrap = bootstrap
        startNetworkMonitor()
    }

    deinit {
        pathMonitor.cancel()
    }

    private func startNetworkMonitor() {
        pathMonitor.pathUpdateHandler = { [weak self] path in
            let reachable = path.status == .satisfied
            Task { @MainActor [weak self] in
                self?.isNetworkReachable = reachable
            }
        }
        pathMonitor.start(queue: DispatchQueue(label: "com.sitesight.network"))
    }

    /// Restores any existing Firebase session and attaches Firestore real-time snapshot listeners.
    public func start() async {
        guard !hasStarted else { return }
        hasStarted = true

        guard bootstrap.isConfigured else {
            loadLocalPreviewData()
            return
        }

        currentUserId = Auth.auth().currentUser?.uid
        attachListeners()
    }

    private func attachListeners() {
        guard bootstrap.isConfigured else { return }
        listeners.forEach { $0.remove() }
        listeners.removeAll()

        let db = Firestore.firestore()

        listeners.append(
            db.collection("requests")
                .order(by: "created_at", descending: true)
                .limit(to: 40)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self else { return }
                    if let error {
                        Task { @MainActor in self.statusMessage = "Requests sync error: \(error.localizedDescription)" }
                        return
                    }
                    guard let docs = snapshot?.documents else { return }
                    let mapped = docs.map { Self.mapRequest($0) }
                    Task { @MainActor in self.requests = mapped }
                }
        )

        listeners.append(
            db.collection("quotes")
                .order(by: "created_at", descending: true)
                .limit(to: 40)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self else { return }
                    if let error {
                        Task { @MainActor in self.statusMessage = "Quotes sync error: \(error.localizedDescription)" }
                        return
                    }
                    guard let docs = snapshot?.documents else { return }
                    let mapped = docs.map { Self.mapQuote($0) }
                    Task { @MainActor in self.quotes = mapped }
                }
        )

        listeners.append(
            db.collection("inventory")
                .limit(to: 50)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self else { return }
                    if let error {
                        Task { @MainActor in self.statusMessage = "Inventory sync error: \(error.localizedDescription)" }
                        return
                    }
                    guard let docs = snapshot?.documents else { return }
                    let mapped = docs.map { Self.mapInventory($0) }
                    Task { @MainActor in self.inventory = mapped }
                }
        )

        listeners.append(
            db.collection("telemetry")
                .order(by: "created_at", descending: true)
                .limit(to: 60)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self else { return }
                    if let error {
                        Task { @MainActor in self.statusMessage = "Telemetry sync error: \(error.localizedDescription)" }
                        return
                    }
                    guard let docs = snapshot?.documents else { return }
                    let mapped = docs.map { Self.mapTelemetry($0) }
                    Task { @MainActor in self.telemetry = mapped }
                }
        )

        listeners.append(
            db.collection("contractors")
                .limit(to: 40)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self, error == nil, let docs = snapshot?.documents, !docs.isEmpty else { return }
                    let mapped = docs.map { Self.mapCrewMember($0) }
                    Task { @MainActor in
                        if let own = self.ownContractorProfile, !mapped.contains(where: { $0.id == own.id }) {
                            self.crewMembers = mapped + [own]
                        } else {
                            self.crewMembers = mapped
                        }
                    }
                }
        )

        listeners.append(
            db.collection("calls")
                .order(by: "created_at", descending: true)
                .limit(to: 25)
                .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                    guard let self, error == nil, let docs = snapshot?.documents else { return }
                    let mapped = docs.map { Self.mapLiveCall($0) }
                    Task { @MainActor in
                        self.handleIncomingCallSnapshot(mapped)
                    }
                }
        )

        bookingsListenerAttachedId = nil
        attachBookingsListenerIfNeeded()
    }

    public func observeBookings(forContractorId contractorId: String) {
        let normalized = ContractorEmailAssigner.normalizeContractorId(contractorId)
        guard !normalized.isEmpty else { return }
        if bookingsContractorId != normalized {
            bookingsContractorId = normalized
            remoteBookings = []
            refreshContractorBookings()
        }
        attachBookingsListenerIfNeeded()
    }

    private func attachBookingsListenerIfNeeded() {
        guard bootstrap.isConfigured, hasStarted, Auth.auth().currentUser != nil,
              let contractorId = bookingsContractorId else { return }
        guard bookingsListenerAttachedId != contractorId else { return }
        bookingsListener?.remove()
        bookingsListenerAttachedId = contractorId
        bookingsListener = Firestore.firestore()
            .collection("bookings")
            .whereField("contractor_id", isEqualTo: contractorId)
            .addSnapshotListener(includeMetadataChanges: true) { [weak self] snapshot, error in
                guard let self else { return }
                if let error {
                    Task { @MainActor in self.statusMessage = "Bookings sync error: \(error.localizedDescription)" }
                    return
                }
                guard let docs = snapshot?.documents else { return }
                let mapped = docs.compactMap { Self.mapBooking($0) }
                Task { @MainActor in
                    guard self.bookingsContractorId == contractorId else { return }
                    self.remoteBookings = mapped
                    self.refreshContractorBookings()
                }
            }
    }

    private func refreshContractorBookings() {
        guard let contractorId = bookingsContractorId else {
            contractorBookings = []
            return
        }
        contractorBookings = ContractorCalendar.mergedBookings(
            remote: remoteBookings,
            optimistic: Array(optimisticBookings.values),
            contractorId: contractorId
        )
    }

    private func existingBooking(id: String) -> ContractorBookingRecord? {
        remoteBookings.first(where: { $0.id == id }) ?? optimisticBookings[id]
    }

    private func saveBooking(_ booking: ContractorBookingRecord) {
        optimisticBookings[booking.id] = booking
        refreshContractorBookings()
        guard bootstrap.isConfigured else { return }
        Firestore.firestore().collection("bookings").document(booking.id).setData(booking.firestoreFields)
    }

    @discardableResult
    public func bookVisit(
        contractor: CrewMemberRecord,
        customerName: String,
        customerEmail: String,
        address: String,
        description: String,
        startsAt: Date
    ) -> ContractorBookingRecord {
        let now = Date()
        let business = contractor.businessName.isEmpty ? contractor.roleTitle : contractor.businessName
        let trimmedName = customerName.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedDescription = description.trimmingCharacters(in: .whitespacesAndNewlines)
        let issue = trimmedDescription.isEmpty ? "\(contractor.primaryTrade.displayName) service visit" : trimmedDescription
        let booking = ContractorBookingRecord(
            id: ContractorCalendar.inAppBookingId(now: now),
            contractorId: contractor.id,
            contractorName: contractor.name,
            businessName: business,
            trade: contractor.primaryTrade.rawValue,
            customerName: trimmedName.isEmpty ? "Homeowner" : trimmedName,
            customerEmail: customerEmail,
            customerPhone: "",
            description: issue,
            address: address.trimmingCharacters(in: .whitespacesAndNewlines),
            startsAt: startsAt,
            endsAt: ContractorCalendar.slotEnd(for: startsAt, calendar: .current),
            source: ContractorBookingRecord.sourceInAppBooking,
            selectionMode: "specific",
            summary: "\(contractor.primaryTrade.displayName) visit with \(contractor.name): \(issue)",
            createdAt: now,
            estimateCents: max(0, contractor.calloutCents)
        )
        saveBooking(booking)
        statusMessage = "Booked \(contractor.name) for \(startsAt.formatted(date: .abbreviated, time: .shortened))."
        return booking
    }

    private func upsertCallBooking(for call: LiveCallSessionRecord, contractor: CrewMemberRecord?) {
        let id = ContractorCalendar.callBookingId(callId: call.id)
        let callNorm = ContractorEmailAssigner.normalizeContractorId(call.contractorId)
        let pro = contractor.flatMap { ContractorEmailAssigner.normalizeContractorId($0.id) == callNorm ? $0 : nil }
            ?? crewMembers.first(where: { ContractorEmailAssigner.normalizeContractorId($0.id) == callNorm })
            ?? contractor
        let contractorId = callNorm.isEmpty ? (pro?.id ?? preferredContractorId) : callNorm
        let now = Date()
        let existing = existingBooking(id: id)
        let window = ContractorCalendar.liveCallBookingWindow(now: now, etaMinutes: pro?.etaMinutes)
        let summaryText = call.aiSummary.trimmingCharacters(in: .whitespacesAndNewlines)
        let issue = summaryText.isEmpty ? "\(call.trade.displayName) job from live call" : summaryText
        let booking = ContractorBookingRecord(
            id: id,
            contractorId: contractorId,
            contractorName: pro?.name ?? call.contractorName,
            businessName: call.businessName.isEmpty ? (pro?.businessName ?? "") : call.businessName,
            trade: call.trade.rawValue,
            customerName: call.callerName,
            customerEmail: call.callerEmail,
            customerPhone: call.callerPhone,
            description: issue,
            address: existing?.address ?? "",
            startsAt: existing?.startsAt ?? window.start,
            endsAt: existing?.endsAt ?? window.end,
            source: ContractorBookingRecord.sourceLiveCallAccept,
            selectionMode: "specific",
            summary: "Accepted live call from \(call.callerName): \(issue)",
            createdAt: existing?.createdAt ?? now,
            estimateCents: max(0, pro?.calloutCents ?? 0)
        )
        saveBooking(booking)
    }

    private static func emailDocKey(_ email: String) -> String {
        email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            .replacingOccurrences(of: "[^a-z0-9@._+-]", with: "_", options: .regularExpression)
    }

    public func clearAuthError() {
        authErrorMessage = nil
    }

    /// Signs a seeded developer contractor in with the shared Firebase password after the PIN check.
    public func signInDeveloper(handle: String, pin: String) async -> RememberedAccountRecord? {
        authErrorMessage = nil
        let account: DevAccount
        switch DevAccounts.resolve(handle: handle, pin: pin) {
        case .success(let resolved):
            account = resolved
        case .failure(let error):
            authErrorMessage = error.message
            return nil
        }
        guard bootstrap.isConfigured else {
            authErrorMessage = "Firebase isn't configured for this build."
            return nil
        }
        do {
            let result = try await Auth.auth().signIn(withEmail: account.email, password: DevAccounts.firebasePassword)
            currentUserId = result.user.uid
        } catch {
            authErrorMessage = "Developer sign-in failed: \(error.localizedDescription)"
            return nil
        }
        let pro = crewMembers.first {
            ContractorEmailAssigner.normalizeContractorId($0.id) == ContractorEmailAssigner.normalizeContractorId(account.contractorId)
        }
        let record = RememberedAccountRecord(
            email: account.email,
            displayName: account.name,
            contractorId: account.contractorId,
            contractorName: account.name,
            businessName: pro.map { $0.businessName.isEmpty ? $0.roleTitle : $0.businessName }
        )
        finishSignIn(record, role: .contractor)
        return record
    }

    public static let judgeDemoContractorHandle = "leo"
    public static let judgeDemoCustomerEmail = "demo-homeowner@sitesight.app"
    public static let judgeDemoCustomerName = "Judge Demo Homeowner"

    /// One-tap reviewer sign-in: Firebase Anonymous Auth as the shared demo homeowner, or the test plumber for contractors.
    public func signInJudgeDemo(role: UserAppRole) async -> RememberedAccountRecord? {
        if role == .contractor {
            return await signInDeveloper(handle: Self.judgeDemoContractorHandle, pin: DevAccounts.pin)
        }
        authErrorMessage = nil
        guard bootstrap.isConfigured else {
            authErrorMessage = "Firebase isn't configured for this build."
            return nil
        }
        do {
            let result = try await Auth.auth().signInAnonymously()
            currentUserId = result.user.uid
        } catch {
            authErrorMessage = "Demo sign-in failed: \(error.localizedDescription)"
            return nil
        }
        let record = RememberedAccountRecord(email: Self.judgeDemoCustomerEmail, displayName: Self.judgeDemoCustomerName)
        finishSignIn(record, role: .customer)
        return record
    }

    /// Runs Google Sign-In, exchanges the tokens for a Firebase credential, and resolves the account for the chosen role.
    public func signInWithGoogle(role: UserAppRole) async -> RememberedAccountRecord? {
        authErrorMessage = nil
        pendingGoogleContractor = nil
        guard bootstrap.isConfigured, GoogleSignInCoordinator.isAvailable else {
            authErrorMessage = GoogleSignInCoordinator.unavailableMessage
            return nil
        }
        let user: User
        do {
            let tokens = try await GoogleSignInCoordinator.signIn()
            let credential = GoogleAuthProvider.credential(withIDToken: tokens.idToken, accessToken: tokens.accessToken)
            user = try await Auth.auth().signIn(with: credential).user
        } catch GoogleSignInCoordinatorError.cancelled {
            return nil
        } catch {
            authErrorMessage = "Google sign-in failed: \(error.localizedDescription)"
            return nil
        }
        currentUserId = user.uid
        let email = (user.email ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let displayName = (user.displayName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let name = displayName.isEmpty ? ContractorEmailAssigner.deriveDisplayName(fromEmail: email) : displayName

        guard role == .contractor else {
            let record = RememberedAccountRecord(email: email, displayName: name)
            finishSignIn(record, role: .customer)
            return record
        }

        do {
            if let existing = try await existingContractorBinding(uid: user.uid, email: email) {
                if !crewMembers.contains(where: { $0.id == existing.id }) {
                    ownContractorProfile = existing
                    crewMembers.append(existing)
                }
                let record = RememberedAccountRecord(
                    email: email,
                    displayName: existing.name,
                    contractorId: existing.id,
                    contractorName: existing.name,
                    businessName: existing.businessName.isEmpty ? existing.roleTitle : existing.businessName
                )
                finishSignIn(record, role: .contractor)
                return record
            }
        } catch {
            authErrorMessage = "Couldn't load your contractor profile. Check your connection and try again."
            return nil
        }

        pendingGoogleContractor = PendingGoogleContractor(uid: user.uid, email: email, displayName: name)
        return nil
    }

    private func existingContractorBinding(uid: String, email: String) async throws -> CrewMemberRecord? {
        let db = Firestore.firestore()
        let ownId = NewContractorProfile.documentId(forUid: uid)
        let ownDoc = try await db.collection("contractors").document(ownId).getDocument()
        if ownDoc.exists, let data = ownDoc.data() {
            return Self.crewMember(id: ownId, data: data)
        }
        guard !email.isEmpty else { return nil }
        let binding = try await db.collection("account_bindings").document(Self.emailDocKey(email)).getDocument()
        guard let boundId = (binding.data()?["contractor_id"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              NewContractorProfile.isOwnProfileId(boundId) else {
            return nil
        }
        if let known = crewMembers.first(where: {
            ContractorEmailAssigner.normalizeContractorId($0.id) == ContractorEmailAssigner.normalizeContractorId(boundId)
        }) {
            return known
        }
        let boundDoc = try await db.collection("contractors").document(boundId).getDocument()
        guard boundDoc.exists, let data = boundDoc.data() else { return nil }
        return Self.crewMember(id: boundId, data: data)
    }

    /// Creates `contractors/pro_<uid prefix>` for a new Google contractor and signs them into that profile.
    public func completeGoogleContractorOnboarding(
        businessName: String,
        trade: ServiceTrade,
        phone: String,
        neighborhood: String
    ) -> RememberedAccountRecord? {
        authErrorMessage = nil
        guard let pending = pendingGoogleContractor else {
            authErrorMessage = "Sign in with Google first."
            return nil
        }
        guard let profile = NewContractorProfile.make(
            uid: pending.uid,
            displayName: pending.displayName,
            email: pending.email,
            businessName: businessName,
            trade: trade,
            phone: phone,
            neighborhood: neighborhood
        ) else {
            authErrorMessage = "Enter your business name."
            return nil
        }
        let nowIso = ISO8601DateFormatter().string(from: Date())
        var fields = profile.firestoreFields
        fields["created_at"] = nowIso
        fields["updated_at"] = nowIso
        Firestore.firestore().collection("contractors").document(profile.documentId).setData(fields, merge: true) { [weak self] error in
            guard let error else { return }
            let message = error.localizedDescription
            Task { @MainActor in self?.statusMessage = "Profile sync error: \(message)" }
        }
        let member = profile.crewMember
        ownContractorProfile = member
        crewMembers.removeAll { $0.id == member.id }
        crewMembers.append(member)
        pendingGoogleContractor = nil
        let record = RememberedAccountRecord(
            email: profile.email,
            displayName: profile.name,
            contractorId: profile.documentId,
            contractorName: profile.name,
            businessName: profile.businessName
        )
        finishSignIn(record, role: .contractor)
        return record
    }

    public func cancelGoogleContractorOnboarding() {
        pendingGoogleContractor = nil
        signOut()
    }

    public func signOut() {
        pendingGoogleContractor = nil
        ownContractorProfile = nil
        incomingPingCall = nil
        activeContractorCall = nil
        authErrorMessage = nil
        GoogleSignInCoordinator.signOut()
        guard bootstrap.isConfigured else { return }
        try? Auth.auth().signOut()
        currentUserId = nil
    }

    private func finishSignIn(_ record: RememberedAccountRecord, role: UserAppRole) {
        if let cid = record.contractorId {
            preferredContractorId = cid
        }
        if role == .contractor, let cid = record.contractorId {
            let targetNorm = ContractorEmailAssigner.normalizeContractorId(cid)
            incomingPingCall = liveCalls.first {
                ($0.status == "ringing_ai_answering" || $0.status == "ai_triaging")
                    && ContractorEmailAssigner.normalizeContractorId($0.contractorId) == targetNorm
            }
        } else {
            incomingPingCall = nil
        }

        guard bootstrap.isConfigured else { return }
        attachListeners()
        guard record.email.contains("@") else { return }
        let nowIso = ISO8601DateFormatter().string(from: Date())
        var payload: [String: Any] = [
            "email": record.email,
            "display_name": record.displayName,
            "last_role": role.rawValue,
            "updated_at": nowIso,
        ]
        if let cid = record.contractorId { payload["contractor_id"] = cid }
        if let cname = record.contractorName { payload["contractor_name"] = cname }
        if let bname = record.businessName { payload["business_name"] = bname }
        let db = Firestore.firestore()
        db.collection("account_bindings").document(Self.emailDocKey(record.email)).setData(payload, merge: true)
        if role == .contractor, let proId = record.contractorId, !proId.isEmpty {
            db.collection("contractors").document(proId).setData([
                "assigned_email": record.email,
                "updated_at": nowIso,
            ], merge: true)
        }
    }

    private func handleIncomingCallSnapshot(_ mapped: [LiveCallSessionRecord]) {
        liveCalls = mapped
        if let current = activeCustomerCall, let refreshed = mapped.first(where: { $0.id == current.id }) {
            activeCustomerCall = refreshed
        }
        if let proCurrent = activeContractorCall, let refreshedPro = mapped.first(where: { $0.id == proCurrent.id }) {
            activeContractorCall = refreshedPro.status == "ended" ? nil : refreshedPro
        }
        let targetNorm = ContractorEmailAssigner.normalizeContractorId(preferredContractorId)
        let activeRing = mapped.first {
            ($0.status == "ringing_ai_answering" || $0.status == "ai_triaging")
                && ContractorEmailAssigner.normalizeContractorId($0.contractorId) == targetNorm
        }
        if !hasLoadedInitialCalls {
            hasLoadedInitialCalls = true
            mapped.forEach { seenCallIds.insert($0.id) }
            if let fresh = activeRing, Date().timeIntervalSince(fresh.createdAt) < 120 {
                incomingPingCall = fresh
            }
            return
        }
        if let activeRing, !seenCallIds.contains(activeRing.id) {
            seenCallIds.insert(activeRing.id)
            incomingPingCall = activeRing
            AudioServicesPlaySystemSound(1007)
        }
        mapped.forEach { seenCallIds.insert($0.id) }
    }

    @discardableResult
    public func startContractorCall(
        contractor: CrewMemberRecord,
        callerName: String,
        callerEmail: String
    ) async -> LiveCallSessionRecord {
        let id = "call_\(Int(Date().timeIntervalSince1970 * 1000))_\(UUID().uuidString.prefix(4))"
        let safeCaller = callerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Homeowner Caller" : callerName
        let biz = contractor.businessName.isEmpty ? contractor.roleTitle : contractor.businessName
        let greeting = "Hi \(safeCaller), this is \(Self.firstName(of: contractor.name))'s AI receptionist at \(biz). What's going on?"
        let summary = "Incoming \(contractor.primaryTrade.displayName) call. AI receptionist is listening."
        let record = LiveCallSessionRecord(
            id: id,
            contractorId: contractor.id,
            contractorName: contractor.name,
            businessName: biz,
            trade: contractor.primaryTrade,
            callerName: safeCaller,
            callerEmail: callerEmail,
            callerPhone: "",
            status: "ringing_ai_answering",
            urgency: "urgent",
            aiSummary: summary,
            transcriptPreview: greeting,
            contractorResponse: nil,
            createdAt: Date()
        )
        activeCustomerCall = record
        activeCallTranscript = []
        activeCallEntries = []
        guard bootstrap.isConfigured else {
            liveCalls.insert(record, at: 0)
            return record
        }
        let nowIso = ISO8601DateFormatter().string(from: record.createdAt)
        writeNewCallDocument(id: id, payload: [
            "contractor_id": record.contractorId,
            "contractor_name": record.contractorName,
            "business_name": record.businessName,
            "trade": record.trade.rawValue,
            "caller_name": record.callerName,
            "caller_email": record.callerEmail,
            "caller_phone": "",
            "thread_id": Self.chatThreadId(contractorId: record.contractorId, customerEmail: record.callerEmail),
            "transcript": [[String: String]](),
            "status": record.status,
            "urgency": record.urgency,
            "ai_summary": record.aiSummary,
            "transcript_preview": record.transcriptPreview,
            "contractor_response": NSNull(),
            "created_at": nowIso,
            "updated_at": nowIso,
        ])
        return record
    }

    /// Chat thread id shared with Android and web: `thread_<contractor>_<email key>`.
    public static func chatThreadId(contractorId: String, customerEmail: String) -> String {
        let email = customerEmail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "guest@sitesight.app" : customerEmail
        return "thread_\(ContractorEmailAssigner.normalizeContractorId(contractorId))_\(emailDocKey(email))"
    }

    static func firstName(of name: String) -> String {
        name.split(separator: " ").first.map(String.init) ?? name
    }

    private static func isoNow(_ date: Date = Date()) -> String {
        ISO8601DateFormatter().string(from: date)
    }

    /// Appends one caller (`customer`) or receptionist (`ai`) line to the active call and saves it on the call document.
    public func appendCallTranscript(role: String, text: String) {
        guard let call = activeCustomerCall else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let speaker = role == "customer" ? "You" : "AI receptionist"
        activeCallTranscript.append("\(speaker): \(trimmed)")
        activeCallEntries.append(["role": role, "text": trimmed, "at": Self.isoNow()])
        activeCallEntries = Array(activeCallEntries.suffix(60))
        guard bootstrap.isConfigured else { return }
        Firestore.firestore().collection("calls").document(call.id).setData([
            "contractor_name": call.contractorName,
            "caller_name": call.callerName,
            "status": role == "customer" ? "ai_triaging" : (activeCallEntries.contains { $0["role"] == "customer" } ? "ai_triaging" : call.status),
            "transcript": activeCallEntries,
            "transcript_preview": String(trimmed.prefix(400)),
            "updated_at": Self.isoNow(),
        ], merge: true)
    }

    /// Caller lines spoken or typed during the active call.
    public var activeCallerWords: [String] {
        activeCallEntries.filter { $0["role"] == "customer" }.compactMap { $0["text"] }
    }

    /// Ends the customer's AI receptionist call the same way Android does: saves the summary, books the
    /// contractor's next window as a requested visit, alerts the contractor's inbox, and posts the
    /// receptionist's summary in the shared chat. Returns the proposed visit time, or nil if the caller said nothing.
    @discardableResult
    public func finishCustomerCall(summary: String?, urgency: String) -> String? {
        guard let call = activeCustomerCall else { return nil }
        let entries = activeCallEntries
        activeCustomerCall = nil
        activeCallTranscript = []
        activeCallEntries = []

        let now = Date()
        let nowIso = Self.isoNow(now)
        let threadId = Self.chatThreadId(contractorId: call.contractorId, customerEmail: call.callerEmail)
        let db: Firestore? = bootstrap.isConfigured ? Firestore.firestore() : nil
        let callerSpoke = entries.contains { $0["role"] == "customer" }

        guard callerSpoke else {
            db?.collection("calls").document(call.id).setData([
                "contractor_name": call.contractorName,
                "caller_name": call.callerName,
                "status": "ended",
                "ended_at": nowIso,
                "transcript": entries,
                "thread_id": threadId,
                "updated_at": nowIso,
            ], merge: true)
            return nil
        }

        let cleanSummary = (summary ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let finalSummary = cleanSummary.isEmpty
            ? "\(call.trade.displayName) request. Details are in the call transcript."
            : String(cleanSummary.prefix(160))
        let normId = ContractorEmailAssigner.normalizeContractorId(call.contractorId)
        let pro = crewMembers.first { ContractorEmailAssigner.normalizeContractorId($0.id) == normId }
        let window = ContractorCalendar.liveCallBookingWindow(now: now, etaMinutes: pro?.etaMinutes)
        let bookingId = ContractorCalendar.callBookingId(callId: call.id)
        let whenLabel = window.start.formatted(date: .abbreviated, time: .shortened)
        let urgencyLabel = urgency.prefix(1).uppercased() + urgency.dropFirst()

        db?.collection("calls").document(call.id).setData([
            "contractor_name": call.contractorName,
            "caller_name": call.callerName,
            "status": "ended",
            "ended_at": nowIso,
            "ai_summary": finalSummary,
            "urgency": urgency,
            "transcript": entries,
            "thread_id": threadId,
            "booking_id": bookingId,
            "caller_phone": "",
            "updated_at": nowIso,
        ], merge: true)

        saveBooking(ContractorBookingRecord(
            id: bookingId,
            contractorId: normId,
            contractorName: call.contractorName,
            businessName: call.businessName,
            trade: call.trade.rawValue,
            customerName: call.callerName,
            customerEmail: call.callerEmail,
            customerPhone: "",
            description: finalSummary,
            address: "",
            startsAt: window.start,
            endsAt: window.end,
            status: "requested",
            source: "ai_call",
            selectionMode: "ai_call",
            summary: "\(call.trade.displayName) request from \(call.callerName): \(finalSummary)",
            createdAt: now,
            estimateCents: max(0, pro?.calloutCents ?? 0)
        ))

        db?.collection("inbox").document("inbox_new_request_\(call.id)").setData([
            "id": "inbox_new_request_\(call.id)",
            "recipient_role": "contractor",
            "contractor_id": normId,
            "customer_email": call.callerEmail,
            "kind": "new_request",
            "title": "New request: \(Self.firstName(of: call.callerName))",
            "body": "\(finalSummary.prefix(140)) · be there ASAP",
            "call_id": call.id,
            "booking_id": bookingId,
            "thread_id": threadId,
            "read": false,
            "created_at": nowIso,
        ])

        let chatBody = [
            "AI receptionist · \(urgencyLabel)",
            "Summary: \(finalSummary)",
            "Proposed time: \(whenLabel)",
        ].joined(separator: "\n")
        db?.collection("messages").document("msg_postcall_\(call.id)").setData([
            "id": "msg_postcall_\(call.id)",
            "thread_id": threadId,
            "contractor_id": normId,
            "contractor_name": call.contractorName,
            "business_name": call.businessName,
            "trade": call.trade.rawValue,
            "customer_name": call.callerName,
            "customer_email": call.callerEmail,
            "customer_phone": "",
            "sender_role": "ai_assistant",
            "sender_name": "\(Self.firstName(of: call.contractorName))'s AI receptionist",
            "body": chatBody,
            "call_id": call.id,
            "booking_id": bookingId,
            "on_behalf_of": call.contractorName,
            "created_at": nowIso,
        ])

        statusMessage = "Request sent to \(call.contractorName) · \(whenLabel)"
        return whenLabel
    }

    // MARK: - Calendar booking edits (same rules and customer notices as Android)

    /// "Mon, Dec 1 · 10:00 AM" label used in reschedule / confirm / cancel notices.
    public static func visitWhenLabel(_ date: Date) -> String {
        "\(date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())) · \(date.formatted(date: .omitted, time: .shortened))"
    }

    private func bookingHasCustomer(_ booking: ContractorBookingRecord) -> Bool {
        booking.source != "personal" && !booking.customerEmail.isEmpty
    }

    private func notifyCustomer(about booking: ContractorBookingRecord, body: String, inboxKind: String?, inboxTitle: String?) {
        guard bootstrap.isConfigured, bookingHasCustomer(booking) else { return }
        let db = Firestore.firestore()
        let nowIso = Self.isoNow()
        let normId = ContractorEmailAssigner.normalizeContractorId(booking.contractorId)
        let threadId = Self.chatThreadId(contractorId: normId, customerEmail: booking.customerEmail)
        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        if let inboxKind, let inboxTitle {
            let inboxId = "inbox_\(inboxKind)_\(booking.id)_\(stamp)"
            db.collection("inbox").document(inboxId).setData([
                "id": inboxId,
                "recipient_role": "customer",
                "contractor_id": normId,
                "customer_email": booking.customerEmail,
                "kind": inboxKind,
                "title": inboxTitle,
                "body": body,
                "call_id": NSNull(),
                "booking_id": booking.id,
                "thread_id": threadId,
                "read": false,
                "created_at": nowIso,
            ])
        }
        let messageId = "msg_\(stamp)_\(UUID().uuidString.prefix(4).lowercased())"
        let line: String
        switch inboxKind {
        case "rescheduled": line = "New visit time: \(body)"
        default: line = body
        }
        db.collection("messages").document(messageId).setData([
            "id": messageId,
            "thread_id": threadId,
            "contractor_id": normId,
            "contractor_name": booking.contractorName,
            "business_name": booking.businessName,
            "trade": booking.trade,
            "customer_name": booking.customerName,
            "customer_email": booking.customerEmail,
            "customer_phone": "",
            "sender_role": "ai_assistant",
            "sender_name": "\(Self.firstName(of: booking.contractorName))'s AI assistant",
            "body": line,
            "quote_id": NSNull(),
            "call_id": NSNull(),
            "booking_id": booking.id,
            "on_behalf_of": booking.contractorName,
            "created_at": nowIso,
        ])
    }

    /// Saves a calendar edit. A customer visit moved to a new time becomes "rescheduled" and the
    /// customer gets a "New visit time" alert and chat message; notes-only or personal edits save quietly.
    public func saveBookingEdit(_ booking: ContractorBookingRecord, start: Date, end: Date, description: String) {
        let text = String(description.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        let timeChanged = abs(booking.startsAt.timeIntervalSince(start)) >= 60 || abs(booking.endsAt.timeIntervalSince(end)) >= 60
        let textChanged = booking.description.trimmingCharacters(in: .whitespacesAndNewlines) != text
        guard timeChanged || textChanged else {
            statusMessage = "No changes to save."
            return
        }
        var updated = booking
        updated.startsAt = start
        updated.endsAt = end
        updated.description = text
        if timeChanged && bookingHasCustomer(booking) {
            updated.status = "rescheduled"
            saveBooking(updated)
            let label = Self.visitWhenLabel(start)
            notifyCustomer(about: updated, body: label, inboxKind: "rescheduled", inboxTitle: "New visit time")
            statusMessage = "Moved to \(label)"
        } else {
            saveBooking(updated)
            statusMessage = "Saved"
        }
    }

    public func confirmBooking(_ booking: ContractorBookingRecord) {
        var updated = booking
        updated.status = "confirmed"
        saveBooking(updated)
        let label = Self.visitWhenLabel(booking.startsAt)
        notifyCustomer(about: updated, body: "Visit confirmed for \(label)", inboxKind: nil, inboxTitle: nil)
        statusMessage = "Confirmed · \(label)"
    }

    public func completeBooking(_ booking: ContractorBookingRecord) {
        var updated = booking
        updated.status = "done"
        saveBooking(updated)
        statusMessage = "Marked done"
    }

    public func cancelBooking(_ booking: ContractorBookingRecord) {
        var updated = booking
        updated.status = "cancelled"
        saveBooking(updated)
        let label = Self.visitWhenLabel(booking.startsAt)
        notifyCustomer(about: updated, body: "Your visit on \(label) was cancelled", inboxKind: nil, inboxTitle: nil)
        statusMessage = booking.source == "personal" ? "Deleted" : "Visit cancelled"
    }

    private func writeNewCallDocument(id: String, payload: [String: Any]) {
        Firestore.firestore().collection("calls").document(id).setData(payload)
    }

    public func updateContractorCall(
        call: LiveCallSessionRecord,
        status: String,
        urgency: String,
        aiSummary: String,
        transcriptPreview: String,
        contractorResponse: String? = nil
    ) {
        if let idx = liveCalls.firstIndex(where: { $0.id == call.id }) {
            liveCalls[idx].status = status
            liveCalls[idx].urgency = urgency
            liveCalls[idx].aiSummary = aiSummary
            liveCalls[idx].transcriptPreview = transcriptPreview
            if let contractorResponse {
                liveCalls[idx].contractorResponse = contractorResponse
            }
        }
        guard bootstrap.isConfigured else { return }
        var payload: [String: Any] = [
            "contractor_name": call.contractorName,
            "caller_name": call.callerName,
            "status": status,
            "urgency": urgency,
            "ai_summary": aiSummary,
            "transcript_preview": transcriptPreview,
            "updated_at": ISO8601DateFormatter().string(from: Date()),
        ]
        if let contractorResponse {
            payload["contractor_response"] = contractorResponse
        }
        Firestore.firestore().collection("calls").document(call.id).setData(payload, merge: true)
    }

    public func acceptIncomingCall(
        _ call: LiveCallSessionRecord,
        contractor: CrewMemberRecord?,
        withQuote: Bool,
        quoteDollars: Int = 345
    ) {
        let proName = contractor?.name ?? call.contractorName
        let eta = contractor?.etaMinutes ?? 14
        let reply = withQuote
            ? "\(proName) accepted & sent $\(quoteDollars) estimate • \(eta)m ETA."
            : "\(proName) joined live & is en route • \(eta)m ETA."
        let nextStatus = withQuote ? "quote_sent" : "contractor_accepted"
        updateContractorCall(
            call: call,
            status: nextStatus,
            urgency: call.urgency,
            aiSummary: call.aiSummary,
            transcriptPreview: call.transcriptPreview,
            contractorResponse: reply
        )
        upsertCallBooking(for: call, contractor: contractor)
        var connected = call
        connected.status = nextStatus
        connected.contractorResponse = reply
        incomingPingCall = nil
        activeContractorCall = connected
        statusMessage = reply
    }

    public func declineIncomingCall(_ call: LiveCallSessionRecord, contractor: CrewMemberRecord?) {
        let proName = contractor?.name ?? call.contractorName
        let reply = "\(proName) is currently on a job; AI logged callback details."
        updateContractorCall(
            call: call,
            status: "declined",
            urgency: call.urgency,
            aiSummary: call.aiSummary,
            transcriptPreview: call.transcriptPreview,
            contractorResponse: reply
        )
        incomingPingCall = nil
        statusMessage = reply
    }

    public func clearContractorCall() {
        if let call = activeContractorCall {
            updateContractorCall(
                call: call,
                status: "ended",
                urgency: call.urgency,
                aiSummary: call.aiSummary,
                transcriptPreview: call.transcriptPreview,
                contractorResponse: call.contractorResponse
            )
        }
        activeContractorCall = nil
    }

    public func clearActiveCall() {
        if let call = activeCustomerCall {
            updateContractorCall(
                call: call,
                status: "ended",
                urgency: call.urgency,
                aiSummary: call.aiSummary,
                transcriptPreview: call.transcriptPreview,
                contractorResponse: call.contractorResponse
            )
        }
        activeCustomerCall = nil
        activeCallTranscript = []
    }

    /// Uploads an equipment photo to Cloud Storage (`requests/{requestId}/{uuid}.jpg`) if online & configured.
    public func uploadRequestPhoto(requestId: String, imageData: Data) async -> String? {
        guard bootstrap.isConfigured, effectiveIsOnline else { return nil }
        guard imageData.count < 8 * 1024 * 1024 else {
            statusMessage = "Photo exceeds 8 MB Storage rule limit."
            return nil
        }

        let ref = Storage.storage().reference()
            .child("requests/\(requestId)/\(UUID().uuidString).jpg")
        let metadata = StorageMetadata()
        metadata.contentType = "image/jpeg"

        do {
            _ = try await ref.putDataAsync(imageData, metadata: metadata)
            let url = try await ref.downloadURL()
            return url.absoluteString
        } catch {
            statusMessage = "Photo upload deferred/failed: \(error.localizedDescription)"
            return nil
        }
    }

    /// Persists a service request (works offline via Firestore `PersistentCacheSettings` with `hasPendingWrites`).
    public func submitRequest(_ record: ServiceRequestRecord) {
        if !bootstrap.isConfigured {
            var local = record
            local.hasPendingWrites = !effectiveIsOnline
            requests.insert(local, at: 0)
            return
        }

        let db = Firestore.firestore()
        var payload: [String: Any] = [
            "customer_name": record.customerName,
            "phone": record.phone,
            "service_type": record.serviceType.rawValue,
            "description": record.description,
            "status": record.status,
            "urgency": record.urgency.rawValue,
            "created_at": ISO8601DateFormatter().string(from: record.createdAt),
        ]
        if let address = record.address, !address.isEmpty {
            payload["address"] = address
        }
        if let photoUrl = record.photoUrl {
            payload["photo_url"] = photoUrl
            payload["photo_available"] = true
        }
        if let summary = record.triageSummary {
            payload["triage_summary"] = summary
        }
        if let source = record.inferenceSource {
            payload["inference_source"] = source.rawValue
        }
        if let analysis = record.photoAnalysis {
            payload["photo_analysis_status"] = "ready"
            payload["photo_analysis"] = [
                "equipment": analysis.equipment,
                "issue": analysis.issue,
                "uncertainty": analysis.uncertainty,
                "recommended_actions": analysis.recommendedActions,
                "review_required": analysis.reviewRequired,
            ]
        }

        db.collection("requests").document(record.id).setData(payload)
    }

    /// Creates a Good/Better/Best quote in Firestore from a Gemini Vision diagnosis.
    public func createQuoteFromVision(
        requestId: String?,
        customerName: String,
        serviceType: ServiceTrade,
        assessment: VisionAssessment
    ) {
        let parts = assessment.suggestedParts.enumerated().map { idx, partName in
            QuotePartLine(
                inventoryId: "part-\(idx + 1)",
                name: partName,
                sku: "SS-\(serviceType.rawValue.uppercased())-\(100 + idx)",
                quantity: 1,
                unitPriceCents: 6500
            )
        }

        let quote = QuoteRecord(
            id: "quote-\(UUID().uuidString.prefix(8))",
            requestId: requestId,
            customerName: customerName,
            description: "\(assessment.equipment): \(assessment.issue)",
            serviceType: serviceType,
            status: "pending_approval",
            totalCents: assessment.betterTierCents,
            laborCents: assessment.estimatedLaborCents,
            parts: parts,
            goodCents: assessment.goodTierCents,
            betterCents: assessment.betterTierCents,
            bestTierCents: assessment.bestTierCents,
            selectedTier: .better,
            createdAt: Date(),
            hasPendingWrites: !effectiveIsOnline
        )

        if !bootstrap.isConfigured {
            quotes.insert(quote, at: 0)
            return
        }

        let db = Firestore.firestore()
        let partsData: [[String: Any]] = quote.parts.map { part in
            [
                "inventory_id": part.inventoryId,
                "name": part.name,
                "sku": part.sku,
                "quantity": part.quantity,
                "unit_price_cents": part.unitPriceCents,
            ]
        }

        db.collection("quotes").document(quote.id).setData([
            "request_id": requestId ?? "",
            "customer_name": quote.customerName,
            "description": quote.description,
            "service_type": quote.serviceType.rawValue,
            "status": quote.status,
            "total_cents": quote.totalCents,
            "labor_cents": quote.laborCents,
            "currency": quote.currency,
            "disclaimer": quote.disclaimer,
            "estimate_source": quote.estimateSource,
            "good_cents": quote.goodCents,
            "better_cents": quote.betterCents,
            "best_cents": quote.bestCents,
            "selected_tier": quote.selectedTier.rawValue,
            "parts": partsData,
            "created_at": ISO8601DateFormatter().string(from: quote.createdAt),
        ])
    }

    public func approveQuote(
        _ quote: QuoteRecord,
        tier: QuoteTier,
        totalCents: Int? = nil,
        recommendedCrewId: String? = nil
    ) {
        let computedOptions = buildQuoteTiers(for: quote)
        let tierOptionCents = computedOptions.first(where: { $0.tier == tier })?.totalCents
        let fallbackCents: Int
        switch tier {
        case .good: fallbackCents = quote.goodCents
        case .better: fallbackCents = quote.betterCents
        case .best: fallbackCents = quote.bestCents
        }
        let selectedTotal = totalCents ?? tierOptionCents ?? fallbackCents

        if !bootstrap.isConfigured {
            if let idx = quotes.firstIndex(where: { $0.id == quote.id }) {
                quotes[idx].status = "approved"
                quotes[idx].selectedTier = tier
                quotes[idx].totalCents = selectedTotal
                if let recommendedCrewId {
                    quotes[idx].recommendedCrewId = recommendedCrewId
                }
                quotes[idx].hasPendingWrites = !effectiveIsOnline
            }
            return
        }

        var payload: [String: Any] = [
            "status": "approved",
            "selected_tier": tier.rawValue,
            "total_cents": selectedTotal,
        ]
        if let recommendedCrewId, !recommendedCrewId.isEmpty {
            payload["recommended_crew_id"] = recommendedCrewId
        }
        Firestore.firestore().collection("quotes").document(quote.id).setData(payload, merge: true)
    }

    public func adjustInventory(_ item: InventoryRecord, delta: Int) {
        let nextQty = max(0, item.quantity + delta)
        if !bootstrap.isConfigured {
            if let idx = inventory.firstIndex(where: { $0.id == item.id }) {
                inventory[idx].quantity = nextQty
                inventory[idx].hasPendingWrites = !effectiveIsOnline
            }
            return
        }

        Firestore.firestore().collection("inventory").document(item.id).setData([
            "quantity": nextQty,
        ], merge: true)
    }

    public func logTelemetry(task: String, meta: HybridExecutionMeta, mode: HybridInferenceMode) {
        let record = TelemetryRecord(
            id: "tel-\(UUID().uuidString.prefix(8))",
            source: meta.source,
            platform: Self.currentPlatformLabel,
            task: task,
            model: meta.modelName,
            latencyMs: meta.latencyMs,
            mode: mode,
            redactionCount: meta.scrubbedRedactionCount,
            createdAt: Date(),
            hasPendingWrites: !effectiveIsOnline
        )

        if !bootstrap.isConfigured {
            telemetry.insert(record, at: 0)
            return
        }

        Firestore.firestore().collection("telemetry").document(record.id).setData([
            "source": record.source.rawValue,
            "platform": record.platform,
            "task": record.task,
            "model": record.model,
            "latency_ms": record.latencyMs,
            "mode": record.mode.rawValue,
            "redaction_count": record.redactionCount,
            "created_at": ISO8601DateFormatter().string(from: record.createdAt),
        ])
    }

    /// Seeds realistic HVAC, plumbing, and electrical demo records into Firestore (or preview memory).
    public func seedDemoWorkspace() {
        let sampleRequests = [
            ServiceRequestRecord(
                id: "demo-req-hvac-01",
                customerName: "Elena Vance",
                phone: "555-0148",
                serviceType: .hvac,
                description: "Carrier heat pump outdoor condenser humming but fan blades not spinning.",
                address: "742 Evergreen Terrace",
                status: "triaged",
                urgency: .urgent,
                createdAt: Date().addingTimeInterval(-1800),
                triageSummary: "Possible failed dual run capacitor or condenser fan motor.",
                inferenceSource: .onDevice
            ),
            ServiceRequestRecord(
                id: "demo-req-plumb-02",
                customerName: "Marcus Sterling",
                phone: "555-0192",
                serviceType: .plumbing,
                description: "Tankless water heater showing ignition fault code 11 in basement utility room.",
                address: "118 Oakridge Ave",
                status: "new",
                urgency: .urgent,
                createdAt: Date().addingTimeInterval(-3600),
                triageSummary: "Flame sensor or gas supply pressure check required.",
                inferenceSource: .inCloud
            ),
            ServiceRequestRecord(
                id: "demo-req-elec-03",
                customerName: "Priya Nair",
                phone: "555-0175",
                serviceType: .electrical,
                description: "200A subpanel 20A AFCI breaker trips whenever microwave and toaster run together.",
                address: "405 Cedar Lane",
                status: "new",
                urgency: .routine,
                createdAt: Date().addingTimeInterval(-7200),
                triageSummary: "Kitchen small-appliance branch circuit overload or aging AFCI breaker.",
                inferenceSource: .onDevice
            ),
        ]

        let sampleInventory = [
            InventoryRecord(id: "inv-cap-455", name: "Dual Run Capacitor 45/5 µF 440V", sku: "HVAC-CAP-455", quantity: 6, unitPriceCents: 4200, serviceType: .hvac),
            InventoryRecord(id: "inv-ign-011", name: "Tankless Flame Rod & Igniter Kit", sku: "PLM-IGN-011", quantity: 3, unitPriceCents: 7800, serviceType: .plumbing),
            InventoryRecord(id: "inv-afci-20", name: "20A Single-Pole AFCI Breaker", sku: "ELC-AFCI-20", quantity: 8, unitPriceCents: 5900, serviceType: .electrical),
        ]

        let sampleQuote = QuoteRecord(
            id: "demo-quote-hvac-01",
            requestId: "demo-req-hvac-01",
            customerName: "Elena Vance",
            description: "Carrier 3-Ton Condenser Dual Run Capacitor & Contactor Service",
            serviceType: .hvac,
            status: "pending_approval",
            totalCents: 44900,
            laborCents: 18500,
            parts: [
                QuotePartLine(inventoryId: "inv-cap-455", name: "Dual Run Capacitor 45/5 µF 440V", sku: "HVAC-CAP-455", quantity: 1, unitPriceCents: 4200),
            ],
            goodCents: 24900,
            betterCents: 44900,
            bestTierCents: 78900,
            selectedTier: .better
        )

        for req in sampleRequests {
            submitRequest(req)
        }

        if !bootstrap.isConfigured {
            inventory = sampleInventory
            quotes = [sampleQuote]
            statusMessage = "Seeded local demo workspace."
            return
        }

        let db = Firestore.firestore()
        for item in sampleInventory {
            db.collection("inventory").document(item.id).setData([
                "name": item.name,
                "sku": item.sku,
                "quantity": item.quantity,
                "unit_price_cents": item.unitPriceCents,
                "service_type": item.serviceType.rawValue,
                "reorder_threshold": item.reorderThreshold,
                "created_at": ISO8601DateFormatter().string(from: item.createdAt),
            ])
        }

        db.collection("quotes").document(sampleQuote.id).setData([
            "request_id": sampleQuote.requestId ?? "",
            "customer_name": sampleQuote.customerName,
            "description": sampleQuote.description,
            "service_type": sampleQuote.serviceType.rawValue,
            "status": sampleQuote.status,
            "total_cents": sampleQuote.totalCents,
            "labor_cents": sampleQuote.laborCents,
            "currency": sampleQuote.currency,
            "disclaimer": sampleQuote.disclaimer,
            "estimate_source": sampleQuote.estimateSource,
            "good_cents": sampleQuote.goodCents,
            "better_cents": sampleQuote.betterCents,
            "best_cents": sampleQuote.bestCents,
            "selected_tier": sampleQuote.selectedTier.rawValue,
            "parts": sampleQuote.parts.map {
                [
                    "inventory_id": $0.inventoryId,
                    "name": $0.name,
                    "sku": $0.sku,
                    "quantity": $0.quantity,
                    "unit_price_cents": $0.unitPriceCents,
                ]
            },
            "created_at": ISO8601DateFormatter().string(from: sampleQuote.createdAt),
        ])
        statusMessage = "Seeded demo workspace into Cloud Firestore."
    }

    private func loadLocalPreviewData() {
        seedDemoWorkspace()
        telemetry = [
            TelemetryRecord(
                id: "preview-tel-1",
                source: .onDevice,
                platform: Self.currentPlatformLabel,
                task: "triage",
                model: "Apple SystemLanguageModel.default",
                latencyMs: 142,
                mode: .preferOnDevice
            ),
            TelemetryRecord(
                id: "preview-tel-2",
                source: .onDevice,
                platform: Self.currentPlatformLabel,
                task: "field_report",
                model: "Apple SystemLanguageModel.default",
                latencyMs: 118,
                mode: .preferOnDevice
            ),
            TelemetryRecord(
                id: "preview-tel-3",
                source: .inCloud,
                platform: Self.currentPlatformLabel,
                task: "vision_quote",
                model: "gemini-3.5-flash",
                latencyMs: 680,
                mode: .preferOnDevice,
                redactionCount: 1
            ),
            TelemetryRecord(
                id: "preview-tel-4",
                source: .inCloud,
                platform: Self.currentPlatformLabel,
                task: "hybrid_race",
                model: "gemini-3.5-flash-lite",
                latencyMs: 420,
                mode: .onlyInCloud,
                redactionCount: 2
            ),
        ]
    }

    private static var currentPlatformLabel: String {
        #if os(macOS)
        return "apple_macos"
        #else
        return "apple_ios"
        #endif
    }

    // MARK: - Firestore Mappers

    private static func mapRequest(_ doc: QueryDocumentSnapshot) -> ServiceRequestRecord {
        let data = doc.data()
        let service = ServiceTrade(rawValue: data["service_type"] as? String ?? "") ?? .hvac
        let urgency = UrgencyLevel(rawValue: data["urgency"] as? String ?? "") ?? .routine
        let source = HybridInferenceSource(rawValue: data["inference_source"] as? String ?? "")
        return ServiceRequestRecord(
            id: doc.documentID,
            customerName: data["customer_name"] as? String ?? "Customer",
            phone: data["phone"] as? String ?? "",
            serviceType: service,
            description: data["description"] as? String ?? "",
            address: data["address"] as? String,
            status: data["status"] as? String ?? "new",
            urgency: urgency,
            createdAt: parseDate(data["created_at"]),
            photoUrl: data["photo_url"] as? String,
            photoAnalysis: nil,
            triageSummary: data["triage_summary"] as? String,
            inferenceSource: source,
            hasPendingWrites: doc.metadata.hasPendingWrites
        )
    }

    private static func mapQuote(_ doc: QueryDocumentSnapshot) -> QuoteRecord {
        let data = doc.data()
        let service = ServiceTrade(rawValue: data["service_type"] as? String ?? "") ?? .hvac
        let tier = QuoteTier(rawValue: data["selected_tier"] as? String ?? "") ?? .better
        let rawParts = data["parts"] as? [[String: Any]] ?? []
        let parts = rawParts.map { item in
            QuotePartLine(
                inventoryId: item["inventory_id"] as? String ?? "",
                name: item["name"] as? String ?? "Part",
                sku: item["sku"] as? String ?? "",
                quantity: item["quantity"] as? Int ?? 1,
                unitPriceCents: item["unit_price_cents"] as? Int ?? 0
            )
        }
        return QuoteRecord(
            id: doc.documentID,
            requestId: data["request_id"] as? String,
            customerName: data["customer_name"] as? String ?? "Customer",
            description: data["description"] as? String ?? "",
            serviceType: service,
            status: data["status"] as? String ?? "pending_approval",
            totalCents: data["total_cents"] as? Int ?? 0,
            laborCents: data["labor_cents"] as? Int ?? 0,
            currency: data["currency"] as? String ?? "USD",
            disclaimer: data["disclaimer"] as? String ?? "",
            estimateSource: data["estimate_source"] as? String ?? "gemini_vision_hybrid",
            parts: parts,
            goodCents: data["good_cents"] as? Int ?? 24900,
            betterCents: data["better_cents"] as? Int ?? 44900,
            bestTierCents: data["best_cents"] as? Int ?? 78900,
            selectedTier: tier,
            createdAt: parseDate(data["created_at"]),
            hasPendingWrites: doc.metadata.hasPendingWrites,
            recommendedCrewId: data["recommended_crew_id"] as? String
        )
    }

    private static func mapCrewMember(_ doc: QueryDocumentSnapshot) -> CrewMemberRecord {
        let data = doc.data()
        let storedName = (data["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if storedName.isEmpty, let builtIn = builtInProfile(for: doc.documentID) {
            // A sign-in can leave only bookkeeping fields (e.g. assigned_email) on a test contractor's
            // document; show that contractor's real profile instead of a nameless placeholder.
            return builtIn
        }
        return crewMember(id: doc.documentID, data: data)
    }

    /// The bundled San Francisco profile (name, business, trade, rates) for a contractor id like `crew_leo`.
    static func builtInProfile(for contractorId: String) -> CrewMemberRecord? {
        let target = ContractorEmailAssigner.normalizeContractorId(contractorId)
        return CrewMemberRecord.defaultRoster.first { ContractorEmailAssigner.normalizeContractorId($0.id) == target }
    }

    private static func crewMember(id: String, data: [String: Any]) -> CrewMemberRecord {
        let primary = ServiceTrade(rawValue: (data["trade"] as? String ?? "").lowercased()) ?? .hvac
        let rawSecondary = data["secondary_trades"] as? [String] ?? []
        let secondary = rawSecondary.compactMap { ServiceTrade(rawValue: $0.lowercased()) }
        let rawStatus = (data["status"] as? String ?? "available").lowercased()
        let status = CrewAvailabilityStatus(rawValue: rawStatus) ?? .available
        let skus = data["stocked_skus"] as? [String] ?? []
        let bizName = data["business_name"] as? String ?? (data["role_title"] as? String ?? "")
        let specialties = data["specialties"] as? [String] ?? []

        return CrewMemberRecord(
            id: id,
            name: (data["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Contractor",
            roleTitle: bizName,
            city: data["city"] as? String ?? "",
            primaryTrade: primary,
            secondaryTrades: secondary,
            status: status,
            activeJobs: data["active_jobs"] as? Int ?? 0,
            etaMinutes: data["eta_minutes"] as? Int ?? 18,
            firstTimeFixPct: data["first_time_fix_pct"] as? Int ?? 95,
            hourlyCents: (data["hourly_cents"] as? Int) ?? (data["hourly_rate_cents"] as? Int) ?? 14500,
            stockedSkus: skus,
            businessName: bizName,
            licenseNumber: data["license_number"] as? String ?? "CA-HVAC-981420",
            rating: data["rating"] as? Double ?? 4.9,
            reviewCount: data["review_count"] as? Int ?? 160,
            calloutCents: data["callout_cents"] as? Int ?? 8900,
            phone: data["phone"] as? String ?? "+1 415 555 0101",
            specialties: specialties,
            email: data["email"] as? String ?? "",
            streetAddress: data["street_address"] as? String ?? "",
            distanceMiles: data["distance_miles"] as? Double ?? 1.2,
            typicalRange: data["typical_range"] as? String ?? "$225–$425"
        )
    }

    private static func mapLiveCall(_ doc: QueryDocumentSnapshot) -> LiveCallSessionRecord {
        let data = doc.data()
        let trade = ServiceTrade(rawValue: (data["trade"] as? String ?? "").lowercased()) ?? .hvac
        return LiveCallSessionRecord(
            id: doc.documentID,
            contractorId: data["contractor_id"] as? String ?? "",
            contractorName: data["contractor_name"] as? String ?? "Contractor",
            businessName: data["business_name"] as? String ?? "",
            trade: trade,
            callerName: data["caller_name"] as? String ?? "Caller",
            callerEmail: data["caller_email"] as? String ?? "",
            callerPhone: data["caller_phone"] as? String ?? "",
            status: data["status"] as? String ?? "ringing_ai_answering",
            urgency: data["urgency"] as? String ?? "urgent",
            aiSummary: data["ai_summary"] as? String ?? "",
            transcriptPreview: data["transcript_preview"] as? String ?? "",
            contractorResponse: data["contractor_response"] as? String,
            createdAt: parseDate(data["created_at"])
        )
    }

    private static func mapBooking(_ doc: QueryDocumentSnapshot) -> ContractorBookingRecord? {
        let fields = doc.data().mapValues { value -> Any in
            if let timestamp = value as? Timestamp {
                return timestamp.dateValue()
            }
            return value
        }
        return ContractorBookingRecord(documentId: doc.documentID, fields: fields)
    }

    private static func mapInventory(_ doc: QueryDocumentSnapshot) -> InventoryRecord {
        let data = doc.data()
        let service = ServiceTrade(rawValue: data["service_type"] as? String ?? "") ?? .hvac
        return InventoryRecord(
            id: doc.documentID,
            name: data["name"] as? String ?? "Item",
            sku: data["sku"] as? String ?? "",
            quantity: data["quantity"] as? Int ?? 0,
            unitPriceCents: data["unit_price_cents"] as? Int ?? 0,
            serviceType: service,
            reorderThreshold: data["reorder_threshold"] as? Int ?? 3,
            createdAt: parseDate(data["created_at"]),
            hasPendingWrites: doc.metadata.hasPendingWrites
        )
    }

    private static func mapTelemetry(_ doc: QueryDocumentSnapshot) -> TelemetryRecord {
        let data = doc.data()
        let source = HybridInferenceSource(rawValue: data["source"] as? String ?? "") ?? .onDevice
        let mode = HybridInferenceMode(rawValue: data["mode"] as? String ?? "") ?? .preferOnDevice
        return TelemetryRecord(
            id: doc.documentID,
            source: source,
            platform: data["platform"] as? String ?? "apple",
            task: data["task"] as? String ?? "triage",
            model: data["model"] as? String ?? "unknown",
            latencyMs: data["latency_ms"] as? Int ?? 0,
            mode: mode,
            redactionCount: data["redaction_count"] as? Int ?? 0,
            createdAt: parseDate(data["created_at"]),
            hasPendingWrites: doc.metadata.hasPendingWrites
        )
    }

    private static func parseDate(_ raw: Any?) -> Date {
        if let timestamp = raw as? Timestamp {
            return timestamp.dateValue()
        }
        if let iso = raw as? String, let date = ISO8601DateFormatter().date(from: iso) {
            return date
        }
        return Date()
    }
}
