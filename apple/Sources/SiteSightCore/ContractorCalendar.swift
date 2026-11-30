import Foundation

public struct BookableDay: Identifiable, Equatable, Sendable {
    public var id: Date { day }
    public let day: Date
    public let dayOffset: Int
    public let slots: [Date]

    public init(day: Date, dayOffset: Int, slots: [Date]) {
        self.day = day
        self.dayOffset = dayOffset
        self.slots = slots
    }
}

public struct BookingWindow: Equatable, Sendable {
    public let start: Date
    public let end: Date

    public init(start: Date, end: Date) {
        self.start = start
        self.end = end
    }
}

public enum ContractorCalendar {
    public static let slotStartHours = [8, 10, 12, 14, 16]
    public static let slotDurationHours = 2
    public static let bookableDayCount = 7

    public static func parseISODate(_ raw: String) -> Date? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let parsed = fractional.date(from: trimmed) {
            return parsed
        }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: trimmed)
    }

    public static func formatISODate(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter.string(from: date)
    }

    public static func sortedByStart(_ bookings: [ContractorBookingRecord]) -> [ContractorBookingRecord] {
        bookings.sorted { lhs, rhs in
            lhs.startsAt == rhs.startsAt ? lhs.id < rhs.id : lhs.startsAt < rhs.startsAt
        }
    }

    public static func groupedByDay(
        _ bookings: [ContractorBookingRecord],
        calendar: Calendar
    ) -> [Date: [ContractorBookingRecord]] {
        Dictionary(grouping: sortedByStart(bookings)) { calendar.startOfDay(for: $0.startsAt) }
    }

    public static func countsByDay(
        _ bookings: [ContractorBookingRecord],
        calendar: Calendar
    ) -> [Date: Int] {
        groupedByDay(bookings, calendar: calendar).mapValues(\.count)
    }

    public static func bookings(
        on day: Date,
        in bookings: [ContractorBookingRecord],
        calendar: Calendar
    ) -> [ContractorBookingRecord] {
        sortedByStart(bookings.filter { calendar.isDate($0.startsAt, inSameDayAs: day) })
    }

    public static func count(
        on day: Date,
        in bookings: [ContractorBookingRecord],
        calendar: Calendar
    ) -> Int {
        bookings.filter { calendar.isDate($0.startsAt, inSameDayAs: day) }.count
    }

    public static func countInWeek(
        containing date: Date,
        in bookings: [ContractorBookingRecord],
        calendar: Calendar
    ) -> Int {
        guard let week = calendar.dateInterval(of: .weekOfYear, for: date) else { return 0 }
        return bookings.filter { $0.startsAt >= week.start && $0.startsAt < week.end }.count
    }

    public static func startOfMonth(for date: Date, calendar: Calendar) -> Date {
        calendar.dateInterval(of: .month, for: date)?.start ?? calendar.startOfDay(for: date)
    }

    public static func shiftMonth(_ date: Date, by months: Int, calendar: Calendar) -> Date {
        let start = startOfMonth(for: date, calendar: calendar)
        return calendar.date(byAdding: .month, value: months, to: start) ?? start
    }

    public static func monthGrid(containing date: Date, calendar: Calendar) -> [[Date?]] {
        let firstDay = startOfMonth(for: date, calendar: calendar)
        guard let dayRange = calendar.range(of: .day, in: .month, for: firstDay) else { return [] }
        let weekday = calendar.component(.weekday, from: firstDay)
        let leading = (weekday - calendar.firstWeekday + 7) % 7
        var cells: [Date?] = Array(repeating: nil, count: leading)
        for offset in 0..<dayRange.count {
            cells.append(calendar.date(byAdding: .day, value: offset, to: firstDay))
        }
        while cells.count % 7 != 0 {
            cells.append(nil)
        }
        return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<($0 + 7)]) }
    }

    public static func bookableDays(
        now: Date,
        calendar: Calendar,
        dayCount: Int = bookableDayCount
    ) -> [BookableDay] {
        let today = calendar.startOfDay(for: now)
        var result: [BookableDay] = []
        var offset = 0
        while result.count < dayCount && offset <= dayCount {
            if let day = calendar.date(byAdding: .day, value: offset, to: today) {
                let slots = slotStartHours
                    .compactMap { calendar.date(bySettingHour: $0, minute: 0, second: 0, of: day) }
                    .filter { $0 > now }
                if !slots.isEmpty {
                    result.append(BookableDay(day: day, dayOffset: offset, slots: slots))
                }
            }
            offset += 1
        }
        return result
    }

    public static func slotEnd(for start: Date, calendar: Calendar) -> Date {
        calendar.date(byAdding: .hour, value: slotDurationHours, to: start)
            ?? start.addingTimeInterval(TimeInterval(slotDurationHours * 3600))
    }

    public static func liveCallBookingWindow(now: Date, etaMinutes: Int?) -> BookingWindow {
        let quarter: TimeInterval = 15 * 60
        let rounded = Date(timeIntervalSince1970: (now.timeIntervalSince1970 / quarter).rounded(.up) * quarter)
        let lead = etaMinutes.flatMap { $0 > 0 ? $0 : nil } ?? 30
        let start = rounded.addingTimeInterval(TimeInterval(lead * 60))
        return BookingWindow(start: start, end: start.addingTimeInterval(TimeInterval(slotDurationHours * 3600)))
    }

    public static func inAppBookingId(now: Date, randomSuffix: String? = nil) -> String {
        let millis = Int64((now.timeIntervalSince1970 * 1000).rounded(.down))
        let alphabet = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        let suffix = randomSuffix ?? String((0..<4).compactMap { _ in alphabet.randomElement() })
        return "bk_app_\(millis)_\(suffix)"
    }

    public static func callBookingId(callId: String) -> String {
        "bk_call_\(callId)"
    }

    public static func mergedBookings(
        remote: [ContractorBookingRecord],
        optimistic: [ContractorBookingRecord],
        contractorId: String
    ) -> [ContractorBookingRecord] {
        let target = ContractorEmailAssigner.normalizeContractorId(contractorId)
        var byId: [String: ContractorBookingRecord] = [:]
        for booking in optimistic {
            byId[booking.id] = booking
        }
        for booking in remote {
            byId[booking.id] = booking
        }
        return sortedByStart(byId.values.filter {
            ContractorEmailAssigner.normalizeContractorId($0.contractorId) == target
                && !$0.status.lowercased().hasPrefix("cancel")
        })
    }
}
