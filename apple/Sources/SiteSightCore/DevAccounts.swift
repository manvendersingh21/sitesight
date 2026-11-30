import Foundation

public struct DevAccount: Identifiable, Equatable, Sendable {
    public let handle: String
    public let contractorId: String
    public let name: String
    public let trade: ServiceTrade

    public var id: String { handle }

    public var email: String { "\(handle)@\(DevAccounts.emailDomain)" }

    public init(handle: String, contractorId: String, name: String, trade: ServiceTrade) {
        self.handle = handle
        self.contractorId = contractorId
        self.name = name
        self.trade = trade
    }
}

public enum DevLoginError: Error, Equatable, Sendable {
    case unknownHandle
    case wrongPin

    public var message: String {
        switch self {
        case .unknownHandle:
            return "Unknown developer handle."
        case .wrongPin:
            return "Wrong PIN."
        }
    }
}

/// Seeded developer contractors mirrored from `tools/dev-accounts.json`.
public enum DevAccounts {
    public static let pin = "0000"
    public static let firebasePassword = "SiteSight2026!"
    public static let emailDomain = "sitesight.app"

    public static let contractors: [DevAccount] = [
        DevAccount(handle: "marcus", contractorId: "crew_marcus", name: "Marcus Chen", trade: .plumbing),
        DevAccount(handle: "carlos", contractorId: "crew_carlos", name: "Carlos Ramirez", trade: .plumbing),
        DevAccount(handle: "leo", contractorId: "crew_leo", name: "Leo Gallagher", trade: .plumbing),
        DevAccount(handle: "elena", contractorId: "crew_elena", name: "Elena Morales", trade: .hvac),
        DevAccount(handle: "priya", contractorId: "crew_priya", name: "Priya Nair", trade: .hvac),
        DevAccount(handle: "samir", contractorId: "crew_samir", name: "Samir Haddad", trade: .hvac),
        DevAccount(handle: "devon", contractorId: "crew_devon", name: "Devon Brooks", trade: .electrical),
        DevAccount(handle: "hannah", contractorId: "crew_hannah", name: "Hannah Kim", trade: .electrical),
        DevAccount(handle: "andre", contractorId: "crew_andre", name: "Andre Washington", trade: .electrical),
    ]

    /// Lowercases and trims the input, accepting either `leo` or `leo@sitesight.app`.
    public static func normalizeHandle(_ raw: String) -> String {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let suffix = "@\(emailDomain)"
        if cleaned.hasSuffix(suffix) {
            return String(cleaned.dropLast(suffix.count))
        }
        return cleaned
    }

    public static func account(forHandle raw: String) -> DevAccount? {
        let handle = normalizeHandle(raw)
        guard !handle.isEmpty, !handle.contains("@") else { return nil }
        return contractors.first { $0.handle == handle }
    }

    /// Maps a handle and PIN to the seeded account whose Firebase email/password sign-in should be used.
    public static func resolve(handle: String, pin enteredPin: String) -> Result<DevAccount, DevLoginError> {
        guard let account = account(forHandle: handle) else {
            return .failure(.unknownHandle)
        }
        guard enteredPin.trimmingCharacters(in: .whitespacesAndNewlines) == pin else {
            return .failure(.wrongPin)
        }
        return .success(account)
    }
}

/// Directory profile written to `contractors/pro_<uid prefix>` when a Google contractor finishes onboarding.
public struct NewContractorProfile: Equatable, Sendable {
    public let documentId: String
    public let name: String
    public let businessName: String
    public let email: String
    public let phone: String
    public let city: String
    public let streetAddress: String
    public let distanceMiles: Double
    public let trade: ServiceTrade
    public let bio: String
    public let licenseNumber: String
    public let rating: Double
    public let reviewCount: Int
    public let etaMinutes: Int
    public let calloutCents: Int
    public let hourlyCents: Int
    public let visitHours: Double
    public let typicalRange: String
    public let status: String
    public let specialties: [String]
    public let stockedSkus: [String]

    public static func documentId(forUid uid: String) -> String {
        "pro_\(uid.prefix(12))"
    }

    /// Google contractors may only resume their own `pro_` profile; seeded `crew_` profiles stay behind the developer PIN login.
    public static func isOwnProfileId(_ contractorId: String) -> Bool {
        let trimmed = contractorId.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasPrefix("pro_") && trimmed.count > 4
    }

    public static func defaultCalloutCents(for trade: ServiceTrade) -> Int {
        switch trade {
        case .plumbing: return 8900
        case .hvac: return 8900
        case .electrical: return 9500
        }
    }

    public static func defaultHourlyCents(for trade: ServiceTrade) -> Int {
        switch trade {
        case .plumbing: return 14500
        case .hvac: return 14500
        case .electrical: return 15000
        }
    }

    public static func cityLabel(forNeighborhood neighborhood: String) -> String {
        let trimmed = neighborhood.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "San Francisco" }
        return trimmed.lowercased().contains("san francisco") ? trimmed : "\(trimmed), San Francisco"
    }

    /// Returns nil when the uid or business name is blank.
    public static func make(
        uid: String,
        displayName: String,
        email: String,
        businessName: String,
        trade: ServiceTrade,
        phone: String,
        neighborhood: String
    ) -> NewContractorProfile? {
        let cleanUid = uid.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanBusiness = businessName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanUid.isEmpty, !cleanBusiness.isEmpty else { return nil }
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let trimmedName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        let name = trimmedName.isEmpty ? ContractorEmailAssigner.deriveDisplayName(fromEmail: cleanEmail) : trimmedName
        let city = cityLabel(forNeighborhood: neighborhood)
        return NewContractorProfile(
            documentId: documentId(forUid: cleanUid),
            name: name,
            businessName: cleanBusiness,
            email: cleanEmail,
            phone: phone.trimmingCharacters(in: .whitespacesAndNewlines),
            city: city,
            streetAddress: "",
            distanceMiles: 0,
            trade: trade,
            bio: "\(trade.displayName) pro in \(city).",
            licenseNumber: "",
            rating: 0,
            reviewCount: 0,
            etaMinutes: 30,
            calloutCents: defaultCalloutCents(for: trade),
            hourlyCents: defaultHourlyCents(for: trade),
            visitHours: 1.5,
            typicalRange: "$225–$425",
            status: "available",
            specialties: [],
            stockedSkus: []
        )
    }

    public var firestoreFields: [String: Any] {
        [
            "name": name,
            "business_name": businessName,
            "email": email,
            "phone": phone,
            "city": city,
            "street_address": streetAddress,
            "distance_miles": distanceMiles,
            "trade": trade.rawValue,
            "bio": bio,
            "license_number": licenseNumber,
            "rating": rating,
            "review_count": reviewCount,
            "eta_minutes": etaMinutes,
            "callout_cents": calloutCents,
            "hourly_cents": hourlyCents,
            "visit_hours": visitHours,
            "typical_range": typicalRange,
            "status": status,
            "specialties": specialties,
            "stocked_skus": stockedSkus,
        ]
    }

    public var crewMember: CrewMemberRecord {
        CrewMemberRecord(
            id: documentId,
            name: name,
            roleTitle: businessName,
            city: city,
            primaryTrade: trade,
            status: .available,
            etaMinutes: etaMinutes,
            hourlyCents: hourlyCents,
            stockedSkus: stockedSkus,
            businessName: businessName,
            licenseNumber: licenseNumber,
            rating: rating,
            reviewCount: reviewCount,
            calloutCents: calloutCents,
            phone: phone,
            specialties: specialties,
            email: email,
            streetAddress: streetAddress,
            distanceMiles: distanceMiles,
            typicalRange: typicalRange
        )
    }
}
