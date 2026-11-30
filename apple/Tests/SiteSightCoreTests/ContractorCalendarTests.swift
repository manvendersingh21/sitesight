import XCTest
@testable import SiteSightCore

final class ContractorCalendarTests: XCTestCase {
    private func pacificCalendar(firstWeekday: Int = 1) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles") ?? TimeZone(secondsFromGMT: -8 * 3600)!
        calendar.locale = Locale(identifier: "en_US_POSIX")
        calendar.firstWeekday = firstWeekday
        return calendar
    }

    private func iso(_ raw: String) -> Date {
        guard let date = ContractorCalendar.parseISODate(raw) else {
            XCTFail("Unparseable date \(raw)")
            return Date(timeIntervalSince1970: 0)
        }
        return date
    }

    private func pacificDate(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
        let calendar = pacificCalendar()
        let components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)
        return calendar.date(from: components) ?? Date(timeIntervalSince1970: 0)
    }

    private func booking(_ id: String, starts: String, contractorId: String = "crew_marcus") -> ContractorBookingRecord {
        let start = iso(starts)
        return ContractorBookingRecord(
            id: id,
            contractorId: contractorId,
            contractorName: "Marcus Chen",
            businessName: "Sunset Flow Plumbing",
            trade: "plumbing",
            customerName: "Customer \(id)",
            customerEmail: "Customer@Example.com",
            customerPhone: "",
            description: "Leak",
            address: "1 Main St",
            startsAt: start,
            endsAt: start.addingTimeInterval(7200),
            source: ContractorBookingRecord.sourceInAppBooking,
            summary: "Leak",
            createdAt: start
        )
    }

    func testParsesISOWithAndWithoutFractionalSeconds() {
        XCTAssertEqual(
            ContractorCalendar.parseISODate("2026-11-24T18:00:00.000Z"),
            ContractorCalendar.parseISODate("2026-11-24T18:00:00Z")
        )
        XCTAssertNil(ContractorCalendar.parseISODate("not a date"))
        XCTAssertNil(ContractorCalendar.parseISODate("2026-11-24"))
        XCTAssertEqual(ContractorCalendar.formatISODate(iso("2026-11-24T18:00:00Z")), "2026-11-24T18:00:00.000Z")
    }

    func testUTCEveningBookingBucketsToPreviousPacificDay() {
        let calendar = pacificCalendar()
        let evening = booking("a", starts: "2026-11-25T04:00:00.000Z")
        let grouped = ContractorCalendar.groupedByDay([evening], calendar: calendar)
        XCTAssertEqual(Array(grouped.keys), [pacificDate(2026, 11, 24)])
        XCTAssertEqual(ContractorCalendar.count(on: pacificDate(2026, 11, 24, 9), in: [evening], calendar: calendar), 1)
        XCTAssertEqual(ContractorCalendar.count(on: pacificDate(2026, 11, 25, 9), in: [evening], calendar: calendar), 0)
    }

    func testCountsPerDayAndWeek() {
        let calendar = pacificCalendar()
        let bookings = [
            booking("a", starts: "2026-11-24T16:00:00.000Z"),
            booking("b", starts: "2026-11-24T22:00:00.000Z"),
            booking("c", starts: "2026-11-25T04:00:00Z"),
            booking("d", starts: "2026-11-25T18:00:00.000Z"),
            booking("e", starts: "2026-12-02T18:00:00.000Z"),
        ]
        let counts = ContractorCalendar.countsByDay(bookings, calendar: calendar)
        XCTAssertEqual(counts[pacificDate(2026, 11, 24)], 3)
        XCTAssertEqual(counts[pacificDate(2026, 11, 25)], 1)
        XCTAssertEqual(counts[pacificDate(2026, 12, 2)], 1)
        XCTAssertNil(counts[pacificDate(2026, 11, 26)])
        XCTAssertEqual(ContractorCalendar.countInWeek(containing: pacificDate(2026, 11, 23, 12), in: bookings, calendar: calendar), 4)
    }

    func testAgendaSortedByStart() {
        let calendar = pacificCalendar()
        let bookings = [
            booking("late", starts: "2026-11-25T00:00:00.000Z"),
            booking("early", starts: "2026-11-24T16:00:00.000Z"),
            booking("mid", starts: "2026-11-24T20:00:00.000Z"),
        ]
        let agenda = ContractorCalendar.bookings(on: pacificDate(2026, 11, 24), in: bookings, calendar: calendar)
        XCTAssertEqual(agenda.map(\.id), ["early", "mid", "late"])
    }

    func testMonthGridLeadingBlanksAndDayCount() {
        for firstWeekday in [1, 2] {
            let calendar = pacificCalendar(firstWeekday: firstWeekday)
            let grid = ContractorCalendar.monthGrid(containing: pacificDate(2026, 11, 23), calendar: calendar)
            let firstOfMonth = pacificDate(2026, 11, 1)
            let expectedLeading = (calendar.component(.weekday, from: firstOfMonth) - firstWeekday + 7) % 7
            XCTAssertTrue(grid.allSatisfy { $0.count == 7 })
            let cells = grid.flatMap { $0 }
            let leading = cells.prefix { $0 == nil }.count
            XCTAssertEqual(leading, expectedLeading)
            XCTAssertEqual(cells.compactMap { $0 }.count, 30)
            XCTAssertEqual(cells.compactMap { $0 }.first, firstOfMonth)
            XCTAssertEqual(cells.compactMap { $0 }.last, pacificDate(2026, 11, 30))
        }
        XCTAssertEqual(pacificCalendar().component(.weekday, from: pacificDate(2026, 11, 1)), 1)
        let sundayFirst = ContractorCalendar.monthGrid(containing: pacificDate(2026, 11, 5), calendar: pacificCalendar(firstWeekday: 1))
        XCTAssertNotNil(sundayFirst.first?.first ?? nil)
        let mondayFirst = ContractorCalendar.monthGrid(containing: pacificDate(2026, 11, 5), calendar: pacificCalendar(firstWeekday: 2))
        XCTAssertEqual(mondayFirst.first?.prefix { $0 == nil }.count, 6)
    }

    func testSlotsSkipPastTimesToday() {
        let calendar = pacificCalendar()
        let now = pacificDate(2026, 11, 23, 15, 0)
        let days = ContractorCalendar.bookableDays(now: now, calendar: calendar)
        XCTAssertEqual(days.count, 7)
        XCTAssertEqual(days.first?.dayOffset, 0)
        XCTAssertEqual(days.first?.slots, [pacificDate(2026, 11, 23, 16)])
        XCTAssertEqual(days[1].slots.count, 5)
        XCTAssertEqual(days[1].slots.first, pacificDate(2026, 11, 24, 8))
        XCTAssertEqual(
            ContractorCalendar.slotEnd(for: pacificDate(2026, 11, 24, 8), calendar: calendar),
            pacificDate(2026, 11, 24, 10)
        )
    }

    func testSlotsRollToTomorrowWhenTodayIsOver() {
        let calendar = pacificCalendar()
        let now = pacificDate(2026, 11, 23, 16, 0)
        let days = ContractorCalendar.bookableDays(now: now, calendar: calendar)
        XCTAssertEqual(days.count, 7)
        XCTAssertEqual(days.first?.day, pacificDate(2026, 11, 24))
        XCTAssertEqual(days.first?.dayOffset, 1)
        XCTAssertEqual(days.first?.slots.count, 5)
        XCTAssertEqual(days.last?.dayOffset, 7)
    }

    func testLiveCallWindowRoundsUpToQuarterHourPlusEta() {
        let now = iso("2026-11-24T18:07:30.000Z")
        let withEta = ContractorCalendar.liveCallBookingWindow(now: now, etaMinutes: 14)
        XCTAssertEqual(withEta.start, iso("2026-11-24T18:29:00.000Z"))
        XCTAssertEqual(withEta.end, iso("2026-11-24T20:29:00.000Z"))
        let withoutEta = ContractorCalendar.liveCallBookingWindow(now: now, etaMinutes: nil)
        XCTAssertEqual(withoutEta.start, iso("2026-11-24T18:45:00.000Z"))
    }

    func testFirestoreRoundTripAndFallbacks() {
        let original = booking("bk_app_1_abcd", starts: "2026-11-24T18:00:00.000Z", contractorId: " crew-marcus ")
        XCTAssertEqual(original.contractorId, "crew_marcus")
        XCTAssertEqual(original.customerEmail, "customer@example.com")
        let fields = original.firestoreFields
        XCTAssertEqual(fields["contractor_id"] as? String, "crew_marcus")
        XCTAssertEqual(fields["starts_at"] as? String, "2026-11-24T18:00:00.000Z")
        XCTAssertEqual(fields["contractor_trade"] as? String, "plumbing")
        XCTAssertEqual(fields["estimate_cents"] as? Int, 0)
        XCTAssertEqual(ContractorBookingRecord(documentId: original.id, fields: fields), original)

        let legacy = ContractorBookingRecord(documentId: "legacy", fields: [
            "contractor_id": "crew_marcus",
            "created_at": "2026-11-24T18:00:00Z",
        ])
        XCTAssertEqual(legacy?.startsAt, iso("2026-11-24T18:00:00Z"))
        XCTAssertEqual(legacy?.sourceLabel, "In-app booking")
        XCTAssertNil(ContractorBookingRecord(documentId: "bad", fields: ["starts_at": "tomorrow-ish"]))
    }

    func testMergedBookingsFiltersContractorAndPrefersRemote() {
        var optimistic = booking("shared", starts: "2026-11-24T18:00:00.000Z", contractorId: "crew-marcus")
        optimistic.customerName = "Local"
        var remote = optimistic
        remote.customerName = "Remote"
        let other = booking("other", starts: "2026-11-24T17:00:00.000Z", contractorId: "crew_elena")
        let early = booking("early", starts: "2026-11-24T16:00:00.000Z")
        let merged = ContractorCalendar.mergedBookings(remote: [remote, other], optimistic: [optimistic, early], contractorId: "crew-marcus")
        XCTAssertEqual(merged.map(\.id), ["early", "shared"])
        XCTAssertEqual(merged.last?.customerName, "Remote")
        XCTAssertTrue(ContractorCalendar.inAppBookingId(now: Date(timeIntervalSince1970: 1.5), randomSuffix: "ab12") == "bk_app_1500_ab12")
        XCTAssertEqual(ContractorCalendar.callBookingId(callId: "call_9"), "bk_call_call_9")
    }
}
