import SiteSightCore
import SwiftUI

private func clientCountLabel(_ count: Int) -> String {
    count == 1 ? "1 client" : "\(count) clients"
}

private func bookingTimeRange(_ booking: ContractorBookingRecord) -> String {
    "\(booking.startsAt.formatted(date: .omitted, time: .shortened)) – \(booking.endsAt.formatted(date: .omitted, time: .shortened))"
}

private func agendaDayLabel(_ day: Date) -> String {
    day.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())
}

struct ContractorCalendarView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @State private var displayedMonth = ContractorCalendar.startOfMonth(for: Date(), calendar: .current)
    @State private var selectedDay = Calendar.current.startOfDay(for: Date())
    @State private var editingBooking: ContractorBookingRecord?

    private var calendar: Calendar { .current }

    var body: some View {
        let bookings = dataStore.contractorBookings
        let now = Date()
        let counts = ContractorCalendar.countsByDay(bookings, calendar: calendar)
        let agenda = ContractorCalendar.bookings(on: selectedDay, in: bookings, calendar: calendar)

        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                summaryHeader(
                    todayCount: ContractorCalendar.count(on: now, in: bookings, calendar: calendar),
                    weekCount: ContractorCalendar.countInWeek(containing: now, in: bookings, calendar: calendar)
                )
                monthCard(counts: counts, now: now)
                agendaSection(agenda)
            }
            .padding()
        }
        .navigationTitle("Calendar")
        .sheet(item: $editingBooking) { booking in
            BookingEditSheetView(booking: booking)
                .presentationDetents([.medium, .large])
        }
        .task(id: dataStore.preferredContractorId) {
            dataStore.observeBookings(forContractorId: dataStore.preferredContractorId)
        }
    }

    private var activePro: CrewMemberRecord? {
        let target = ContractorEmailAssigner.normalizeContractorId(dataStore.preferredContractorId)
        return dataStore.crewMembers.first { ContractorEmailAssigner.normalizeContractorId($0.id) == target }
    }

    private func summaryHeader(todayCount: Int, weekCount: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let activePro {
                VStack(alignment: .leading, spacing: 2) {
                    Text("BOOKED JOBS • \(activePro.primaryTrade.displayName.uppercased())")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(SiteSightPalette.emerald)
                    Text("\(activePro.name) — \(activePro.businessName.isEmpty ? activePro.roleTitle : activePro.businessName)")
                        .font(.subheadline.weight(.bold))
                }
            }
            HStack(spacing: 10) {
                summaryTile(title: "Today", value: clientCountLabel(todayCount))
                summaryTile(title: "This week", value: clientCountLabel(weekCount))
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SiteSightPalette.emerald.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }

    private func summaryTile(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(title):")
                .font(.caption2.weight(.bold))
                .foregroundStyle(.secondary)
            Text(value)
                .font(.headline)
                .foregroundStyle(SiteSightPalette.emerald)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10))
    }

    private var weekdayHeaders: [String] {
        let symbols = calendar.veryShortStandaloneWeekdaySymbols
        guard symbols.count == 7 else { return symbols }
        let start = max(0, min(6, calendar.firstWeekday - 1))
        return Array(symbols[start...] + symbols[..<start])
    }

    private func monthCard(counts: [Date: Int], now: Date) -> some View {
        let grid = ContractorCalendar.monthGrid(containing: displayedMonth, calendar: calendar)
        return VStack(spacing: 10) {
            HStack {
                Button {
                    displayedMonth = ContractorCalendar.shiftMonth(displayedMonth, by: -1, calendar: calendar)
                } label: {
                    Image(systemName: "chevron.left")
                }
                .buttonStyle(.bordered)
                Spacer()
                Text(displayedMonth.formatted(.dateTime.month(.wide).year()))
                    .font(.headline)
                Spacer()
                Button {
                    displayedMonth = ContractorCalendar.shiftMonth(displayedMonth, by: 1, calendar: calendar)
                } label: {
                    Image(systemName: "chevron.right")
                }
                .buttonStyle(.bordered)
            }

            HStack(spacing: 4) {
                ForEach(Array(weekdayHeaders.enumerated()), id: \.offset) { _, symbol in
                    Text(symbol)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
            }

            ForEach(Array(grid.enumerated()), id: \.offset) { _, week in
                HStack(spacing: 4) {
                    ForEach(0..<week.count, id: \.self) { index in
                        if let day = week[index] {
                            dayCell(day: day, count: counts[calendar.startOfDay(for: day)] ?? 0, now: now)
                        } else {
                            Color.clear
                                .frame(maxWidth: .infinity, minHeight: 46)
                        }
                    }
                }
            }

            if !calendar.isDate(displayedMonth, equalTo: now, toGranularity: .month) || !calendar.isDate(selectedDay, inSameDayAs: now) {
                Button("Jump to Today") {
                    displayedMonth = ContractorCalendar.startOfMonth(for: now, calendar: calendar)
                    selectedDay = calendar.startOfDay(for: now)
                }
                .font(.caption.weight(.semibold))
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    }

    private func dayCell(day: Date, count: Int, now: Date) -> some View {
        let isToday = calendar.isDate(day, inSameDayAs: now)
        let isSelected = calendar.isDate(day, inSameDayAs: selectedDay)
        return Button {
            selectedDay = calendar.startOfDay(for: day)
        } label: {
            VStack(spacing: 3) {
                Text("\(calendar.component(.day, from: day))")
                    .font(.callout.weight(isToday || isSelected ? .bold : .regular))
                    .foregroundStyle(isToday ? SiteSightPalette.emerald : .primary)
                Text(count > 0 ? "\(count)" : " ")
                    .font(.caption2.weight(.bold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(count > 0 ? SiteSightPalette.emerald : Color.clear, in: Capsule())
                    .foregroundStyle(.white)
            }
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(
                isSelected ? SiteSightPalette.emerald.opacity(0.22) : (isToday ? SiteSightPalette.emerald.opacity(0.08) : Color.primary.opacity(0.03)),
                in: RoundedRectangle(cornerRadius: 10)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(isToday ? SiteSightPalette.emerald : Color.clear, lineWidth: 1.5)
            )
            .contentShape(RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(agendaDayLabel(day)), \(clientCountLabel(count))")
    }

    private func agendaSection(_ agenda: [ContractorBookingRecord]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(clientCountLabel(agenda.count)) on \(agendaDayLabel(selectedDay))")
                .font(.headline)

            if agenda.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("No clients booked")
                        .font(.subheadline.weight(.semibold))
                    Text("In-app bookings and live calls you accept land on this calendar automatically.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
            }

            ForEach(agenda.filter { $0.status != "cancelled" }) { booking in
                Button {
                    editingBooking = booking
                } label: {
                    agendaRow(booking)
                }
                .buttonStyle(PressScaleButtonStyle())
                .accessibilityHint("Opens the visit to change its time or notes")
            }
        }
    }

    private func agendaRow(_ booking: ContractorBookingRecord) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                Label(bookingTimeRange(booking), systemImage: "clock.fill")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(SiteSightPalette.emerald)
                Spacer()
                Text(booking.sourceLabel)
                    .font(.caption2.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(
                        (booking.source == ContractorBookingRecord.sourceLiveCallAccept ? Color.orange : SiteSightPalette.emerald).opacity(0.16),
                        in: Capsule()
                    )
                    .foregroundStyle(booking.source == ContractorBookingRecord.sourceLiveCallAccept ? .orange : SiteSightPalette.emerald)
            }
            HStack {
                Text(booking.customerName.isEmpty ? "Homeowner" : booking.customerName)
                    .font(.headline)
                    .foregroundStyle(SiteSightPalette.textPrimary)
                Spacer()
                StatusPill(text: booking.status.capitalized)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SiteSightPalette.textSecondary)
            }
            if !booking.address.isEmpty {
                Label(booking.address, systemImage: "mappin.and.ellipse")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Label(booking.tradeDisplayName, systemImage: ServiceTrade(rawValue: booking.trade.lowercased())?.symbolName ?? "wrench.and.screwdriver.fill")
                .font(.caption.weight(.semibold))
            if !booking.description.isEmpty {
                Text(booking.description)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct BookVisitSheetView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(\.dismiss) private var dismiss
    let contractor: CrewMemberRecord
    @State private var days = ContractorCalendar.bookableDays(now: Date(), calendar: .current)
    @State private var selectedDayIndex = 0
    @State private var selectedSlot: Date?
    @State private var issue = ""
    @State private var address = ""
    @State private var confirmed: ContractorBookingRecord?

    private var company: String {
        contractor.businessName.isEmpty ? contractor.roleTitle : contractor.businessName
    }

    private var firstName: String {
        contractor.name.split(separator: " ").first.map(String.init) ?? contractor.name
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(company)
                            .font(.headline)
                        Text("\(contractor.name) • \(contractor.primaryTrade.displayName) • \(formatCentsUSD(contractor.calloutCents)) callout")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if let confirmed {
                        confirmationCard(confirmed)
                    } else {
                        bookingForm
                    }
                }
                .padding()
            }
            .navigationTitle("Book visit")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(confirmed == nil ? "Cancel" : "Close") { dismiss() }
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 560)
        #endif
        .onAppear {
            if selectedSlot == nil {
                selectedSlot = days.first?.slots.first
            }
        }
    }

    private func dayChipTitle(_ bookable: BookableDay) -> String {
        switch bookable.dayOffset {
        case 0:
            return "Today"
        case 1:
            return "Tomorrow"
        default:
            return bookable.day.formatted(.dateTime.weekday(.wide))
        }
    }

    private var bookingForm: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Pick a day")
                .font(.subheadline.weight(.bold))
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(days.enumerated()), id: \.element.id) { index, bookable in
                        Button {
                            selectedDayIndex = index
                            selectedSlot = bookable.slots.first
                        } label: {
                            VStack(spacing: 2) {
                                Text(dayChipTitle(bookable))
                                    .font(.caption.weight(.bold))
                                Text(bookable.day.formatted(.dateTime.month(.abbreviated).day()))
                                    .font(.caption2)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(selectedDayIndex == index ? SiteSightPalette.emerald : Color.primary.opacity(0.08), in: Capsule())
                            .foregroundStyle(selectedDayIndex == index ? .white : .primary)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Text("Pick a 2-hour arrival window")
                .font(.subheadline.weight(.bold))
            if days.indices.contains(selectedDayIndex) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 8)], alignment: .leading, spacing: 8) {
                    ForEach(days[selectedDayIndex].slots, id: \.self) { slot in
                        Button {
                            selectedSlot = slot
                        } label: {
                            Text(slot.formatted(date: .omitted, time: .shortened))
                                .font(.caption.weight(.semibold))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 8)
                                .background(selectedSlot == slot ? SiteSightPalette.emerald : Color.primary.opacity(0.08), in: Capsule())
                                .foregroundStyle(selectedSlot == slot ? .white : .primary)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Text("What needs fixing?")
                .font(.subheadline.weight(.bold))
            TextField("Describe the \(contractor.primaryTrade.displayName.lowercased()) issue…", text: $issue, axis: .vertical)
                .lineLimit(3...5)
                .textFieldStyle(.roundedBorder)
            TextField("Service address (optional)", text: $address)
                .textFieldStyle(.roundedBorder)
                #if os(iOS)
                .textContentType(.fullStreetAddress)
                #endif

            Button {
                guard let slot = selectedSlot else { return }
                confirmed = dataStore.bookVisit(
                    contractor: contractor,
                    customerName: uiState.signedInDisplayName,
                    customerEmail: uiState.signedInEmail,
                    address: address,
                    description: issue,
                    startsAt: slot
                )
            } label: {
                Label(confirmLabel, systemImage: "calendar.badge.plus")
                    .font(.subheadline.weight(.bold))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(SiteSightPalette.emerald)
            .disabled(selectedSlot == nil)
        }
    }

    private var confirmLabel: String {
        guard let slot = selectedSlot else { return "Pick a time" }
        return "Confirm \(slot.formatted(.dateTime.weekday(.abbreviated).hour().minute()))"
    }

    private func confirmationCard(_ booking: ContractorBookingRecord) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Visit booked", systemImage: "checkmark.seal.fill")
                .font(.title3.weight(.bold))
                .foregroundStyle(SiteSightPalette.emerald)
            Text("\(agendaDayLabel(booking.startsAt)) • \(bookingTimeRange(booking))")
                .font(.subheadline.weight(.semibold))
            Text("\(contractor.name) (\(company)) now sees this job on their SiteSight calendar.")
                .font(.caption)
                .foregroundStyle(.secondary)
            if !booking.description.isEmpty {
                Text(booking.description)
                    .font(.caption)
            }
            Button {
                dismiss()
            } label: {
                Text("Done")
                    .font(.subheadline.weight(.bold))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(SiteSightPalette.emerald)
            .accessibilityHint("Closes booking with \(firstName)")
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SiteSightPalette.emerald.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }
}

/// Tap a visit on the calendar to move it, change its length or notes, confirm it, mark it done,
/// or cancel it (Android's `BookingEditSheet` and the web calendar's edit sheet).
struct BookingEditSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(FirestoreDataStore.self) private var dataStore
    let booking: ContractorBookingRecord

    @State private var start: Date
    @State private var minutes: Int
    @State private var notes: String
    @State private var confirmCancel = false

    private static let lengths = [30, 60, 90, 120, 180, 240]

    init(booking: ContractorBookingRecord) {
        self.booking = booking
        _start = State(initialValue: booking.startsAt)
        let length = Int(booking.endsAt.timeIntervalSince(booking.startsAt) / 60)
        _minutes = State(initialValue: max(15, length))
        _notes = State(initialValue: booking.description)
    }

    private var isPersonal: Bool { booking.source == "personal" }
    private var firstName: String {
        booking.customerName.split(separator: " ").first.map(String.init) ?? "customer"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Starts", selection: $start, displayedComponents: [.date, .hourAndMinute])
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(Self.lengths, id: \.self) { length in
                                Button {
                                    minutes = length
                                } label: {
                                    Text(length < 60 ? "\(length) min" : (length % 60 == 0 ? "\(length / 60) h" : "\(length / 60).5 h"))
                                        .font(.subheadline.weight(.semibold))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 7)
                                        .background(minutes == length ? SiteSightPalette.emerald : SiteSightPalette.emerald.opacity(0.1), in: Capsule())
                                        .foregroundStyle(minutes == length ? .white : SiteSightPalette.emerald)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    HStack {
                        Text("Ends")
                        Spacer()
                        Text(start.addingTimeInterval(Double(minutes) * 60).formatted(date: .omitted, time: .shortened))
                            .foregroundStyle(SiteSightPalette.textSecondary)
                    }
                } header: {
                    Text("When")
                } footer: {
                    if !isPersonal && !booking.customerEmail.isEmpty {
                        Text("Moving the time tells \(firstName) the new time in chat.")
                    }
                }

                Section("Notes") {
                    TextField("What's the job?", text: $notes, axis: .vertical)
                        .lineLimit(2...6)
                }

                Section {
                    Button {
                        dataStore.saveBookingEdit(
                            booking,
                            start: start,
                            end: start.addingTimeInterval(Double(minutes) * 60),
                            description: notes
                        )
                        dismiss()
                    } label: {
                        Label("Save changes", systemImage: "checkmark.circle.fill")
                    }
                    .buttonStyle(GradientButtonStyle())
                    .listRowBackground(Color.clear)

                    if !isPersonal {
                        if booking.status == "requested" || booking.status == "rescheduled" || booking.status == "booked" {
                            Button {
                                dataStore.confirmBooking(booking)
                                dismiss()
                            } label: {
                                Label("Confirm visit", systemImage: "hand.thumbsup.fill")
                            }
                        }
                        if booking.status != "done" {
                            Button {
                                dataStore.completeBooking(booking)
                                dismiss()
                            } label: {
                                Label("Mark done", systemImage: "checkmark.seal.fill")
                            }
                        }
                    }
                    Button(role: .destructive) {
                        confirmCancel = true
                    } label: {
                        Label(isPersonal ? "Delete event" : "Cancel visit", systemImage: "xmark.circle")
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(AuroraBackgroundView(intensity: 0.3))
            .navigationTitle(isPersonal ? "Edit event" : "Visit with \(firstName)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
            .tint(SiteSightPalette.emerald)
            .confirmationDialog(
                isPersonal ? "Delete this event?" : "Cancel this visit?",
                isPresented: $confirmCancel,
                titleVisibility: .visible
            ) {
                Button(isPersonal ? "Delete" : "Cancel visit", role: .destructive) {
                    dataStore.cancelBooking(booking)
                    dismiss()
                }
                Button("Keep", role: .cancel) {}
            } message: {
                if !isPersonal && !booking.customerEmail.isEmpty {
                    Text("\(firstName) will see that the visit was cancelled.")
                }
            }
        }
    }
}
