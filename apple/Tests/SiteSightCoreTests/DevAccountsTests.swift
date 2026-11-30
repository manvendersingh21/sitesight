import XCTest
@testable import SiteSightCore

final class DevAccountsTests: XCTestCase {
    func testValidHandleAndPinResolvesSeededContractor() {
        guard case .success(let account) = DevAccounts.resolve(handle: "leo", pin: "0000") else {
            return XCTFail("Expected leo to resolve")
        }
        XCTAssertEqual(account.contractorId, "crew_leo")
        XCTAssertEqual(account.email, "leo@sitesight.app")
        XCTAssertEqual(account.trade, .plumbing)
    }

    func testEmailFormIsCaseInsensitive() {
        guard case .success(let account) = DevAccounts.resolve(handle: "  Leo@SiteSight.app ", pin: "0000") else {
            return XCTFail("Expected email form to resolve")
        }
        XCTAssertEqual(account.contractorId, "crew_leo")
    }

    func testWrongPinIsRejected() {
        XCTAssertEqual(DevAccounts.resolve(handle: "leo", pin: "1234"), .failure(.wrongPin))
        XCTAssertEqual(DevAccounts.resolve(handle: "leo", pin: ""), .failure(.wrongPin))
    }

    func testUnknownHandleIsRejected() {
        XCTAssertEqual(DevAccounts.resolve(handle: "alex", pin: "0000"), .failure(.unknownHandle))
        XCTAssertEqual(DevAccounts.resolve(handle: "leo@gmail.com", pin: "0000"), .failure(.unknownHandle))
        XCTAssertEqual(DevAccounts.resolve(handle: "", pin: "0000"), .failure(.unknownHandle))
    }

    func testRosterMatchesSharedContract() {
        XCTAssertEqual(DevAccounts.contractors.count, 9)
        XCTAssertEqual(Set(DevAccounts.contractors.map(\.handle)).count, 9)
        for account in DevAccounts.contractors {
            XCTAssertEqual(account.contractorId, "crew_\(account.handle)")
        }
        XCTAssertEqual(DevAccounts.pin, "0000")
    }

    func testNewContractorProfileHasEveryDirectoryField() {
        let profile = NewContractorProfile.make(
            uid: "AbCdEfGhIjKlMnOpQrSt",
            displayName: "Jordan Lee",
            email: "Jordan@Example.com",
            businessName: "  Lee Electric ",
            trade: .electrical,
            phone: "",
            neighborhood: "Bernal Heights"
        )
        guard let profile else { return XCTFail("Expected a profile") }
        XCTAssertEqual(profile.documentId, "pro_AbCdEfGhIjKl")
        XCTAssertEqual(profile.businessName, "Lee Electric")
        XCTAssertEqual(profile.email, "jordan@example.com")
        XCTAssertEqual(profile.city, "Bernal Heights, San Francisco")

        let fields = profile.firestoreFields
        let required = [
            "name", "business_name", "email", "phone", "city", "street_address", "distance_miles", "trade", "bio",
            "license_number", "rating", "review_count", "eta_minutes", "callout_cents", "hourly_cents", "visit_hours",
            "typical_range", "status", "specialties", "stocked_skus",
        ]
        XCTAssertEqual(Set(fields.keys), Set(required))
        XCTAssertEqual(fields["trade"] as? String, "electrical")
        XCTAssertEqual(fields["license_number"] as? String, "")
        XCTAssertEqual(fields["rating"] as? Double, 0)
        XCTAssertEqual(fields["review_count"] as? Int, 0)
        XCTAssertEqual(fields["eta_minutes"] as? Int, 30)
        XCTAssertEqual(fields["status"] as? String, "available")
        XCTAssertEqual(fields["specialties"] as? [String], [])
        XCTAssertEqual(fields["stocked_skus"] as? [String], [])
        XCTAssertEqual(profile.crewMember.id, "pro_AbCdEfGhIjKl")
    }

    func testGoogleContractorsOnlyResumeOwnProProfiles() {
        XCTAssertTrue(NewContractorProfile.isOwnProfileId("pro_AbCdEfGhIjKl"))
        XCTAssertTrue(NewContractorProfile.isOwnProfileId(" pro_AbCdEfGhIjKl "))
        XCTAssertFalse(NewContractorProfile.isOwnProfileId("crew_leo"))
        XCTAssertFalse(NewContractorProfile.isOwnProfileId("crew-elena"))
        XCTAssertFalse(NewContractorProfile.isOwnProfileId("pro_"))
        XCTAssertFalse(NewContractorProfile.isOwnProfileId(""))
    }

    func testNewContractorProfileRequiresBusinessName() {
        XCTAssertNil(NewContractorProfile.make(
            uid: "uid123",
            displayName: "",
            email: "a@b.com",
            businessName: "   ",
            trade: .hvac,
            phone: "",
            neighborhood: ""
        ))
    }
}
