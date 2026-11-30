import FirebaseAuth
import FirebaseFirestore
import Foundation
import Observation
import SiteSightCore

/// One chat message, in the same shape Android and web write to `messages`.
public struct ClientChatMessage: Identifiable, Equatable, Sendable {
    public let id: String
    public let threadId: String
    public let contractorId: String
    public let contractorName: String
    public let businessName: String
    public let trade: String
    public let customerName: String
    public let customerEmail: String
    public let senderRole: String
    public let senderName: String
    public let body: String
    public let callId: String?
    public let bookingId: String?
    public let createdAt: String

    public var date: Date? { ContractorCalendar.parseISODate(createdAt) }
}

/// A chat thread summary built from its newest message.
public struct ClientChatThread: Identifiable, Equatable, Sendable {
    public var id: String { threadId }
    public let threadId: String
    public let contractorId: String
    public let contractorName: String
    public let businessName: String
    public let trade: String
    public let customerName: String
    public let customerEmail: String
    public let lastMessage: ClientChatMessage
    /// True when the other side spoke last (the newest message is not mine).
    public let pending: Bool
}

/// One inbox alert (`inbox` collection).
public struct ClientInboxItem: Identifiable, Equatable, Sendable {
    public let id: String
    public let kind: String
    public let title: String
    public let body: String
    public let callId: String?
    public let bookingId: String?
    public let threadId: String
    public let read: Bool
    public let createdAt: String

    public var date: Date? { ContractorCalendar.parseISODate(createdAt) }
}

/// One booked or requested visit (`bookings` collection) shown to the customer.
public struct ClientVisit: Identifiable, Equatable, Sendable {
    public let id: String
    public let contractorId: String
    public let contractorName: String
    public let businessName: String
    public let trade: String
    public let description: String
    public let status: String
    public let startsAt: Date?
    public let endsAt: Date?
    public let threadId: String

    public var isUpcoming: Bool {
        guard let end = endsAt ?? startsAt else { return false }
        return end > Date() && status != "done" && status != "cancelled"
    }
}

/// Chats, alerts and visits for the signed-in customer or contractor, mirroring Android's `ClientFlowStore`.
@MainActor
@Observable
public final class ClientFlowAppleStore {
    public private(set) var threads: [ClientChatThread] = []
    public private(set) var inbox: [ClientInboxItem] = []
    public private(set) var customerVisits: [ClientVisit] = []
    public private(set) var lastError: String?

    public var unreadAlertCount: Int { inbox.filter { !$0.read }.count }

    public private(set) var isContractor = false
    public private(set) var contractorId = ""
    public private(set) var email = ""
    public private(set) var displayName = ""

    private let bootstrap: FirebaseBootstrap
    private var allMessages: [ClientChatMessage] = []
    private var listeners: [ListenerRegistration] = []

    public init(bootstrap: FirebaseBootstrap) {
        self.bootstrap = bootstrap
    }

    /// Starts live listeners for this session (only when Firebase is configured and someone is signed in).
    public func start(isContractor: Bool, contractorId: String, email: String, displayName: String) {
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let normalized = ContractorEmailAssigner.normalizeContractorId(contractorId)
        if !listeners.isEmpty, self.isContractor == isContractor, self.contractorId == normalized, self.email == cleanEmail {
            return
        }
        stop()
        self.isContractor = isContractor
        self.contractorId = normalized
        self.email = cleanEmail
        self.displayName = displayName
        guard bootstrap.isConfigured, Auth.auth().currentUser != nil else { return }
        if isContractor, normalized.isEmpty { return }
        if !isContractor, cleanEmail.isEmpty { return }

        let db = Firestore.firestore()
        let messagesQuery: Query = isContractor
            ? db.collection("messages").whereField("contractor_id", in: Self.contractorIdVariants(contractorId))
            : db.collection("messages").whereField("customer_email", isEqualTo: cleanEmail)
        listeners.append(messagesQuery.addSnapshotListener { [weak self] snapshot, error in
            let message = error?.localizedDescription
            let parsed = (snapshot?.documents ?? []).compactMap { Self.parseMessage(id: $0.documentID, data: $0.data()) }
            Task { @MainActor in
                guard let self else { return }
                if let message {
                    self.lastError = "Chats: \(message)"
                    return
                }
                self.allMessages = parsed
                self.threads = Self.buildThreads(parsed, isContractor: self.isContractor)
            }
        })

        let inboxQuery: Query = isContractor
            ? db.collection("inbox")
                .whereField("contractor_id", isEqualTo: normalized)
                .whereField("recipient_role", isEqualTo: "contractor")
            : db.collection("inbox")
                .whereField("customer_email", isEqualTo: cleanEmail)
                .whereField("recipient_role", isEqualTo: "customer")
        listeners.append(inboxQuery.addSnapshotListener { [weak self] snapshot, error in
            let message = error?.localizedDescription
            let parsed = (snapshot?.documents ?? [])
                .compactMap { Self.parseInbox(id: $0.documentID, data: $0.data()) }
                .sorted { ($0.date ?? .distantPast) > ($1.date ?? .distantPast) }
            Task { @MainActor in
                guard let self else { return }
                if let message {
                    self.lastError = "Alerts: \(message)"
                    return
                }
                self.inbox = parsed
            }
        })

        if !isContractor {
            let visitsQuery = db.collection("bookings").whereField("customer_email", isEqualTo: cleanEmail)
            listeners.append(visitsQuery.addSnapshotListener { [weak self] snapshot, error in
                let message = error?.localizedDescription
                let visits = (snapshot?.documents ?? [])
                    .compactMap { Self.parseVisit(id: $0.documentID, data: $0.data(), customerEmail: cleanEmail) }
                    .filter { $0.status != "cancelled" }
                Task { @MainActor in
                    guard let self else { return }
                    if let message {
                        self.lastError = "Visits: \(message)"
                        return
                    }
                    let upcoming = visits.filter(\.isUpcoming).sorted { ($0.startsAt ?? .distantFuture) < ($1.startsAt ?? .distantFuture) }
                    let past = visits.filter { !$0.isUpcoming }.sorted { ($0.startsAt ?? .distantPast) > ($1.startsAt ?? .distantPast) }
                    self.customerVisits = upcoming + past
                }
            })
        }
    }

    public func stop() {
        listeners.forEach { $0.remove() }
        listeners.removeAll()
        allMessages = []
        threads = []
        inbox = []
        customerVisits = []
        lastError = nil
    }

    /// Messages in one thread, oldest first.
    public func messages(for threadId: String) -> [ClientChatMessage] {
        allMessages
            .filter { $0.threadId == threadId }
            .sorted { ($0.date ?? .distantPast) < ($1.date ?? .distantPast) }
    }

    /// Writes a chat message in Android's exact `ChatMessage.toWireMap` format (no phone numbers).
    public func sendMessage(
        threadId: String,
        contractorId: String,
        contractorName: String,
        businessName: String,
        trade: String,
        customerName: String,
        customerEmail: String,
        senderRole: String,
        senderName: String,
        body: String,
        quoteId: String? = nil
    ) {
        let text = String(body.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !text.isEmpty else { return }
        let now = Date()
        let id = "msg_\(Int(now.timeIntervalSince1970 * 1000))_\(UUID().uuidString.prefix(6).lowercased())"
        let createdAt = ISO8601DateFormatter().string(from: now)
        let normalized = ContractorEmailAssigner.normalizeContractorId(contractorId)
        let cleanEmail = customerEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let message = ClientChatMessage(
            id: id,
            threadId: threadId,
            contractorId: normalized,
            contractorName: contractorName,
            businessName: businessName,
            trade: trade,
            customerName: customerName,
            customerEmail: cleanEmail,
            senderRole: senderRole,
            senderName: senderName,
            body: text,
            callId: nil,
            bookingId: nil,
            createdAt: createdAt
        )
        allMessages.append(message)
        threads = Self.buildThreads(allMessages, isContractor: isContractor)
        guard bootstrap.isConfigured else { return }
        let payload: [String: Any] = [
            "id": id,
            "thread_id": threadId,
            "contractor_id": normalized,
            "contractor_name": contractorName,
            "business_name": businessName,
            "trade": trade,
            "customer_name": customerName,
            "customer_email": cleanEmail,
            "customer_phone": "",
            "sender_role": senderRole,
            "sender_name": senderName,
            "body": text,
            "quote_id": quoteId ?? NSNull(),
            "call_id": NSNull(),
            "booking_id": NSNull(),
            "on_behalf_of": NSNull(),
            "created_at": createdAt,
        ]
        Firestore.firestore().collection("messages").document(id).setData(payload) { [weak self] error in
            guard let error else { return }
            Task { @MainActor in self?.lastError = "Couldn't send: \(error.localizedDescription)" }
        }
    }

    /// Sends a bill exactly like Android: `quotes/{bill_id}`, a chat line with `quote_id`, and a customer inbox alert.
    public func sendBill(thread: ClientChatThread, lines: [(label: String, qty: Double, unitCents: Int)], notes: String) -> Int {
        let items = lines.filter { !$0.label.trimmingCharacters(in: .whitespaces).isEmpty && $0.qty > 0 }
        guard !items.isEmpty else { return 0 }
        let total = Int(items.reduce(0.0) { $0 + $1.qty * Double($1.unitCents) }.rounded())
        let now = Date()
        let stamp = Int(now.timeIntervalSince1970 * 1000)
        let billId = "bill_\(stamp)_\(UUID().uuidString.prefix(6).lowercased())"
        let nowIso = ISO8601DateFormatter().string(from: now)
        let normalized = ContractorEmailAssigner.normalizeContractorId(thread.contractorId)
        let cleanEmail = thread.customerEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let dollars = String(format: "$%.2f", Double(total) / 100)
        let countText = "\(items.count) item\(items.count == 1 ? "" : "s")"
        if bootstrap.isConfigured {
            let db = Firestore.firestore()
            db.collection("quotes").document(billId).setData([
                "id": billId,
                "kind": "bill",
                "contractor_id": normalized,
                "contractor_name": thread.contractorName,
                "business_name": thread.businessName,
                "customer_email": cleanEmail,
                "customer_name": thread.customerName,
                "thread_id": thread.threadId,
                "call_id": NSNull(),
                "booking_id": NSNull(),
                "line_items": items.map { ["label": $0.label, "qty": $0.qty, "unit_cents": $0.unitCents, "kind": "other"] as [String: Any] },
                "notes": notes,
                "total_cents": total,
                "status": "sent",
                "created_at": nowIso,
                "sent_at": nowIso,
            ]) { [weak self] error in
                guard let error else { return }
                Task { @MainActor in self?.lastError = "Couldn't send the bill: \(error.localizedDescription)" }
            }
            let first = thread.contractorName.split(separator: " ").first.map(String.init) ?? thread.contractorName
            db.collection("inbox").document("inbox_bill_\(billId)").setData([
                "id": "inbox_bill_\(billId)",
                "recipient_role": "customer",
                "contractor_id": normalized,
                "customer_email": cleanEmail,
                "kind": "bill",
                "title": "Bill from \(first)",
                "body": "\(dollars) total",
                "call_id": NSNull(),
                "booking_id": NSNull(),
                "thread_id": thread.threadId,
                "read": false,
                "created_at": nowIso,
            ])
        }
        sendMessage(
            threadId: thread.threadId,
            contractorId: thread.contractorId,
            contractorName: thread.contractorName,
            businessName: thread.businessName,
            trade: thread.trade,
            customerName: thread.customerName,
            customerEmail: thread.customerEmail,
            senderRole: "contractor",
            senderName: thread.contractorName,
            body: "Bill sent: \(dollars) · \(countText)",
            quoteId: billId
        )
        return total
    }

    public func markAlertRead(_ item: ClientInboxItem) {
        guard !item.read else { return }
        inbox = inbox.map { current in
            guard current.id == item.id else { return current }
            return ClientInboxItem(
                id: current.id,
                kind: current.kind,
                title: current.title,
                body: current.body,
                callId: current.callId,
                bookingId: current.bookingId,
                threadId: current.threadId,
                read: true,
                createdAt: current.createdAt
            )
        }
        guard bootstrap.isConfigured else { return }
        Firestore.firestore().collection("inbox").document(item.id).updateData(["read": true])
    }

    // MARK: - Parsing (same field names as Android's ClientFlowStore)

    nonisolated static func contractorIdVariants(_ contractorId: String) -> [String] {
        let normalized = ContractorEmailAssigner.normalizeContractorId(contractorId)
        var seen = Set<String>()
        return [normalized, normalized.replacingOccurrences(of: "_", with: "-"), contractorId.trimmingCharacters(in: .whitespacesAndNewlines)]
            .filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    nonisolated private static func string(_ data: [String: Any], _ key: String) -> String {
        (data[key] as? String) ?? ""
    }

    nonisolated private static func optionalString(_ data: [String: Any], _ key: String) -> String? {
        guard let value = data[key] as? String, !value.isEmpty else { return nil }
        return value
    }

    nonisolated static func parseMessage(id: String, data: [String: Any]) -> ClientChatMessage? {
        let body = string(data, "body").trimmingCharacters(in: .whitespacesAndNewlines)
        let threadId = string(data, "thread_id")
        guard !body.isEmpty, !threadId.isEmpty else { return nil }
        return ClientChatMessage(
            id: id,
            threadId: threadId,
            contractorId: string(data, "contractor_id"),
            contractorName: string(data, "contractor_name"),
            businessName: string(data, "business_name"),
            trade: string(data, "trade"),
            customerName: string(data, "customer_name"),
            customerEmail: string(data, "customer_email"),
            senderRole: string(data, "sender_role"),
            senderName: string(data, "sender_name"),
            body: body,
            callId: optionalString(data, "call_id"),
            bookingId: optionalString(data, "booking_id"),
            createdAt: string(data, "created_at")
        )
    }

    nonisolated static func parseInbox(id: String, data: [String: Any]) -> ClientInboxItem? {
        let title = string(data, "title")
        guard !title.isEmpty else { return nil }
        return ClientInboxItem(
            id: id,
            kind: string(data, "kind"),
            title: title,
            body: string(data, "body"),
            callId: optionalString(data, "call_id"),
            bookingId: optionalString(data, "booking_id"),
            threadId: string(data, "thread_id"),
            read: (data["read"] as? Bool) ?? false,
            createdAt: string(data, "created_at")
        )
    }

    nonisolated static func parseVisit(id: String, data: [String: Any], customerEmail: String) -> ClientVisit? {
        let contractorId = string(data, "contractor_id")
        let emailKey = customerEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            .replacingOccurrences(of: "[^a-z0-9@._+-]", with: "_", options: .regularExpression)
        let threadId = optionalString(data, "thread_id")
            ?? "thread_\(ContractorEmailAssigner.normalizeContractorId(contractorId))_\(emailKey.isEmpty ? "guest@sitesight.app" : emailKey)"
        return ClientVisit(
            id: id,
            contractorId: contractorId,
            contractorName: string(data, "contractor_name"),
            businessName: string(data, "business_name"),
            trade: string(data, "trade"),
            description: string(data, "description"),
            status: optionalString(data, "status") ?? "booked",
            startsAt: ContractorCalendar.parseISODate(string(data, "starts_at")),
            endsAt: ContractorCalendar.parseISODate(string(data, "ends_at")),
            threadId: threadId
        )
    }

    nonisolated static func buildThreads(_ messages: [ClientChatMessage], isContractor: Bool) -> [ClientChatThread] {
        let myRole = isContractor ? "contractor" : "customer"
        let grouped = Dictionary(grouping: messages, by: \.threadId)
        return grouped.compactMap { threadId, items -> ClientChatThread? in
            let sorted = items.sorted { ($0.date ?? .distantPast) < ($1.date ?? .distantPast) }
            guard let last = sorted.last else { return nil }
            let named = sorted.last { !$0.contractorName.isEmpty } ?? last
            let customer = sorted.last { !$0.customerName.isEmpty } ?? last
            return ClientChatThread(
                threadId: threadId,
                contractorId: named.contractorId,
                contractorName: named.contractorName,
                businessName: named.businessName,
                trade: named.trade,
                customerName: customer.customerName,
                customerEmail: customer.customerEmail,
                lastMessage: last,
                pending: last.senderRole != myRole
            )
        }
        .sorted { ($0.lastMessage.date ?? .distantPast) > ($1.lastMessage.date ?? .distantPast) }
    }
}
