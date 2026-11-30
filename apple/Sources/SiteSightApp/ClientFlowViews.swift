import SiteSightCore
import SwiftUI

private func shortTime(_ date: Date?) -> String {
    guard let date else { return "" }
    if Calendar.current.isDateInToday(date) {
        return date.formatted(date: .omitted, time: .shortened)
    }
    return date.formatted(.dateTime.month(.abbreviated).day())
}

private struct SectionLabel: View {
    let text: String
    var color: Color = SiteSightPalette.emerald

    var body: some View {
        Text(text.uppercased())
            .font(.caption.weight(.bold))
            .tracking(0.8)
            .foregroundStyle(color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 4)
    }
}

private func alertColor(_ kind: String) -> Color {
    switch kind {
    case "new_request": return SiteSightPalette.emerald
    case "rescheduled": return SiteSightPalette.amber
    case "missed_call": return SiteSightPalette.coral
    case "bill": return SiteSightPalette.sky
    default: return SiteSightPalette.violet
    }
}

// MARK: - Alerts

/// Inbox alerts (new requests, reschedules, messages), like Android's `AlertsScreen`.
struct AlertsTabView: View {
    @Environment(ClientFlowAppleStore.self) private var store
    @State private var openAlert: ClientInboxItem?

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                SectionLabel(text: "Alerts")
                if let error = store.lastError {
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(SiteSightPalette.coral)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if store.inbox.isEmpty {
                    SiteSightEmptyState(
                        title: "All caught up",
                        message: "New requests from your AI receptionist land here.",
                        symbol: "bell.badge"
                    )
                }
                ForEach(store.inbox) { item in
                    Button {
                        store.markAlertRead(item)
                        openAlert = item
                    } label: {
                        alertRow(item)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .auroraScreen()
        .navigationTitle("Alerts")
        .sheet(item: $openAlert) { item in
            AlertDetailSheet(item: item)
        }
    }

    private func alertRow(_ item: ClientInboxItem) -> some View {
        let color = alertColor(item.kind)
        return HStack(spacing: 12) {
            Circle()
                .fill(item.read ? SiteSightPalette.borderMuted : color)
                .frame(width: 10, height: 10)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(SiteSightPalette.textPrimary)
                Text(item.body)
                    .font(.footnote)
                    .foregroundStyle(SiteSightPalette.textSecondary)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(shortTime(item.date))
                .font(.caption2)
                .foregroundStyle(SiteSightPalette.textSecondary)
        }
        .padding(14)
        .background(
            item.read ? SiteSightPalette.frost : color.opacity(0.08),
            in: RoundedRectangle(cornerRadius: 16, style: .continuous)
        )
        .background(Color.white.opacity(item.read ? 0 : 0.9), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(item.read ? SiteSightPalette.borderMuted : color.opacity(0.5), lineWidth: 1)
        )
    }
}

private struct AlertDetailSheet: View {
    @Environment(\.dismiss) private var dismiss
    let item: ClientInboxItem

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(item.title)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(SiteSightPalette.textPrimary)
                        Spacer()
                        StatusPill(
                            text: item.kind.replacingOccurrences(of: "_", with: " ").capitalized,
                            background: alertColor(item.kind).opacity(0.12),
                            foreground: alertColor(item.kind)
                        )
                    }
                    Text(item.body)
                        .font(.body)
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    Text(item.date?.formatted(date: .abbreviated, time: .shortened) ?? "")
                        .font(.caption)
                        .foregroundStyle(SiteSightPalette.textSecondary)
                    Text("Open Chats to reply. The AI receptionist's call summary is posted there.")
                        .font(.footnote)
                        .foregroundStyle(SiteSightPalette.textSecondary)
                }
                .padding(16)
                .frostedSurface()
                .padding(16)
            }
            .auroraScreen()
            .navigationTitle("Request")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

// MARK: - Chats

/// Chat threads with pros (customer) or clients (contractor), like Android's `ChatsScreen`.
struct ChatsTabView: View {
    @Environment(ClientFlowAppleStore.self) private var store
    let isContractor: Bool
    let myName: String

    init(isContractor: Bool, myName: String) {
        self.isContractor = isContractor
        self.myName = myName
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                SectionLabel(text: isContractor ? "Your clients" : "Your pros")
                if let error = store.lastError {
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(SiteSightPalette.coral)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if store.threads.isEmpty {
                    SiteSightEmptyState(
                        title: "No chats yet",
                        message: isContractor ? "Clients show up here after they call." : "Call a pro and your chat starts here.",
                        symbol: "bubble.left.and.bubble.right"
                    )
                }
                ForEach(store.threads) { thread in
                    NavigationLink {
                        ChatThreadView(thread: thread, isContractor: isContractor, myName: myName)
                    } label: {
                        threadRow(thread)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .auroraScreen()
        .navigationTitle("Chats")
    }

    private func threadRow(_ thread: ClientChatThread) -> some View {
        let title = isContractor
            ? (thread.customerName.isEmpty ? thread.customerEmail : thread.customerName)
            : thread.contractorName
        let subtitle = isContractor ? thread.customerEmail : thread.businessName
        return HStack(spacing: 12) {
            InitialsAvatar(name: title, accent: isContractor ? SiteSightPalette.violet : SiteSightPalette.emerald, size: 46)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(title)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(SiteSightPalette.textPrimary)
                        .lineLimit(1)
                    if thread.pending {
                        StatusPill(text: "Pending", background: SiteSightPalette.amber.opacity(0.14), foreground: SiteSightPalette.amber)
                    }
                }
                Text(thread.lastMessage.body.isEmpty ? subtitle : thread.lastMessage.body)
                    .font(.footnote)
                    .foregroundStyle(SiteSightPalette.textSecondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(shortTime(thread.lastMessage.date))
                .font(.caption2)
                .foregroundStyle(SiteSightPalette.textSecondary)
        }
        .padding(14)
        .background(SiteSightPalette.frost, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(thread.pending ? SiteSightPalette.amber : SiteSightPalette.borderMuted, lineWidth: 1)
        )
    }
}

/// One conversation with bubbles and a send bar, like Android's `ThreadScreen`.
struct ChatThreadView: View {
    @Environment(ClientFlowAppleStore.self) private var store
    let thread: ClientChatThread
    let isContractor: Bool
    let myName: String
    @State private var draft = ""

    var body: some View {
        let messages = store.messages(for: thread.threadId)
        let title = isContractor
            ? (thread.customerName.isEmpty ? thread.customerEmail : thread.customerName)
            : thread.contractorName
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 8) {
                        if messages.isEmpty {
                            SiteSightEmptyState(
                                title: "Say hi",
                                message: "Messages stay in SiteSight. No phone numbers needed.",
                                symbol: "hand.wave"
                            )
                        }
                        ForEach(messages) { message in
                            bubble(message)
                                .id(message.id)
                        }
                    }
                    .padding(12)
                }
                .onAppear {
                    if let last = messages.last { proxy.scrollTo(last.id, anchor: .bottom) }
                }
                .onChange(of: messages.count) { _, _ in
                    if let last = store.messages(for: thread.threadId).last {
                        withAnimation { proxy.scrollTo(last.id, anchor: .bottom) }
                    }
                }
            }
            sendBar
        }
        .auroraScreen()
        .navigationTitle(title)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    private var sendBar: some View {
        HStack(spacing: 8) {
            TextField("Message", text: $draft, axis: .vertical)
                .lineLimit(1...4)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(SiteSightPalette.borderMuted, lineWidth: 1))
            Button {
                send()
            } label: {
                Image(systemName: "paperplane.fill")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(width: 42, height: 42)
                    .background(
                        LinearGradient(colors: SiteSightPalette.primaryGradient, startPoint: .leading, endPoint: .trailing),
                        in: Circle()
                    )
            }
            .buttonStyle(.plain)
            .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .opacity(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)
        }
        .padding(10)
        .background(Color.white.shadow(.drop(color: .black.opacity(0.06), radius: 6, y: -2)))
    }

    private func send() {
        let body = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else { return }
        draft = ""
        store.sendMessage(
            threadId: thread.threadId,
            contractorId: thread.contractorId,
            contractorName: thread.contractorName,
            businessName: thread.businessName,
            trade: thread.trade,
            customerName: thread.customerName,
            customerEmail: thread.customerEmail,
            senderRole: isContractor ? "contractor" : "customer",
            senderName: myName,
            body: body
        )
    }

    @ViewBuilder
    private func bubble(_ message: ClientChatMessage) -> some View {
        let mine = message.senderRole == (isContractor ? "contractor" : "customer")
        let isAi = message.senderRole == "ai_assistant" || message.senderRole == "ai"
        HStack {
            if mine { Spacer(minLength: 48) }
            VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                if !mine {
                    Text(message.senderName.isEmpty ? (isAi ? "AI receptionist" : "") : message.senderName)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(isAi ? SiteSightPalette.violet : SiteSightPalette.textSecondary)
                }
                Text(message.body)
                    .font(.callout)
                    .foregroundStyle(mine ? Color.white : SiteSightPalette.textPrimary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(bubbleBackground(mine: mine, isAi: isAi))
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .stroke(mine ? Color.clear : (isAi ? SiteSightPalette.violet.opacity(0.35) : SiteSightPalette.borderMuted), lineWidth: 1)
                    )
                Text(shortTime(message.date))
                    .font(.caption2)
                    .foregroundStyle(SiteSightPalette.textSecondary)
            }
            if !mine { Spacer(minLength: 48) }
        }
    }

    @ViewBuilder
    private func bubbleBackground(mine: Bool, isAi: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        if mine {
            shape.fill(LinearGradient(colors: SiteSightPalette.primaryGradient, startPoint: .topLeading, endPoint: .bottomTrailing))
        } else if isAi {
            shape.fill(SiteSightPalette.violet.opacity(0.10)).background(shape.fill(Color.white))
        } else {
            shape.fill(SiteSightPalette.frost)
        }
    }
}

// MARK: - Visits

/// Customer visits (upcoming first, then past), like Android's `VisitsScreen`.
struct VisitsTabView: View {
    @Environment(ClientFlowAppleStore.self) private var store

    var body: some View {
        let upcoming = store.customerVisits.filter(\.isUpcoming)
        let past = store.customerVisits.filter { !$0.isUpcoming }
        ScrollView {
            LazyVStack(spacing: 10) {
                SectionLabel(text: "Upcoming visits")
                if upcoming.isEmpty {
                    SiteSightEmptyState(
                        title: "No visits yet",
                        message: "Call a pro. The AI receptionist books the first free time.",
                        symbol: "calendar"
                    )
                }
                ForEach(upcoming) { visit in
                    visitCard(visit)
                }
                if !past.isEmpty {
                    SectionLabel(text: "Past", color: SiteSightPalette.textSecondary)
                    ForEach(past) { visit in
                        visitCard(visit)
                    }
                }
            }
            .padding(16)
        }
        .auroraScreen()
        .navigationTitle("Visits")
    }

    private func statusLabel(_ status: String) -> String {
        switch status {
        case "requested": return "Requested"
        case "confirmed", "booked": return "Booked"
        case "rescheduled": return "Rescheduled"
        case "done": return "Done"
        default: return status.capitalized
        }
    }

    private func statusAccent(_ status: String) -> Color {
        switch status {
        case "confirmed", "booked": return SiteSightPalette.emerald
        case "rescheduled": return SiteSightPalette.amber
        case "done": return SiteSightPalette.textSecondary
        default: return SiteSightPalette.sky
        }
    }

    private func visitCard(_ visit: ClientVisit) -> some View {
        let accent = statusAccent(visit.status)
        let start = visit.startsAt
        return HStack(spacing: 12) {
            VStack(spacing: 0) {
                Text(start.map { $0.formatted(.dateTime.weekday(.abbreviated)).uppercased() } ?? "")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(accent)
                Text(start.map { $0.formatted(.dateTime.day()) } ?? "")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(accent)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(accent.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(visit.contractorName.isEmpty ? visit.businessName : visit.contractorName)
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(SiteSightPalette.textPrimary)
                Text(timeRange(visit))
                    .font(.footnote)
                    .foregroundStyle(SiteSightPalette.textPrimary)
                if !visit.description.isEmpty {
                    Text(visit.description)
                        .font(.caption)
                        .foregroundStyle(SiteSightPalette.textSecondary)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            StatusPill(text: statusLabel(visit.status), background: accent.opacity(0.12), foreground: accent)
        }
        .padding(14)
        .background(SiteSightPalette.frost, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(accent.opacity(0.4), lineWidth: 1))
    }

    private func timeRange(_ visit: ClientVisit) -> String {
        guard let start = visit.startsAt else { return "Time to be confirmed" }
        let startText = start.formatted(date: .omitted, time: .shortened)
        guard let end = visit.endsAt else { return startText }
        return "\(startText) – \(end.formatted(date: .omitted, time: .shortened))"
    }
}
