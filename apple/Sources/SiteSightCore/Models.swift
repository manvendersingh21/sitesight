import Foundation

/// Supported field service trades across SiteSight.
public enum ServiceTrade: String, Codable, CaseIterable, Identifiable, Sendable {
    case hvac
    case plumbing
    case electrical

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .hvac:
            return "HVAC"
        case .plumbing:
            return "Plumbing"
        case .electrical:
            return "Electrical"
        }
    }

    public var symbolName: String {
        switch self {
        case .hvac:
            return "fanblades.fill"
        case .plumbing:
            return "drop.fill"
        case .electrical:
            return "bolt.fill"
        }
    }
}

/// Dispatch urgency level determined during customer triage.
public enum UrgencyLevel: String, Codable, CaseIterable, Sendable {
    case routine
    case urgent
    case emergency

    public var displayName: String {
        switch self {
        case .routine:
            return "Routine"
        case .urgent:
            return "Urgent"
        case .emergency:
            return "Emergency"
        }
    }
}

/// Remote-configurable hybrid inference policy matching `remoteconfig.template.json`.
public enum HybridInferenceMode: String, Codable, CaseIterable, Identifiable, Sendable {
    case preferOnDevice = "prefer_on_device"
    case onlyOnDevice = "only_on_device"
    case preferInCloud = "prefer_in_cloud"
    case onlyInCloud = "only_in_cloud"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .preferOnDevice:
            return "Prefer On-Device"
        case .onlyOnDevice:
            return "Only On-Device"
        case .preferInCloud:
            return "Prefer In-Cloud"
        case .onlyInCloud:
            return "Only In-Cloud"
        }
    }
}

/// Actual execution target reported in telemetry and UI badges.
public enum HybridInferenceSource: String, Codable, Sendable {
    case onDevice = "on_device"
    case inCloud = "in_cloud"

    public var displayName: String {
        switch self {
        case .onDevice:
            return "On-Device (Apple Intelligence)"
        case .inCloud:
            return "In-Cloud (Gemini)"
        }
    }
}

/// Execution metadata attached to every hybrid AI response.
public struct HybridExecutionMeta: Codable, Equatable, Sendable {
    public let source: HybridInferenceSource
    public let modelName: String
    public let latencyMs: Int
    public let scrubbedRedactionCount: Int
    public let fallbackReason: String?

    public init(
        source: HybridInferenceSource,
        modelName: String,
        latencyMs: Int,
        scrubbedRedactionCount: Int = 0,
        fallbackReason: String? = nil
    ) {
        self.source = source
        self.modelName = modelName
        self.latencyMs = latencyMs
        self.scrubbedRedactionCount = scrubbedRedactionCount
        self.fallbackReason = fallbackReason
    }
}

/// Structured customer triage assessment generated on-device or in-cloud.
public struct TriageAssessment: Codable, Equatable, Sendable {
    public let service: ServiceTrade
    public let urgency: UrgencyLevel
    public let summary: String
    public let recommendedNextStep: String
    public let safetyWarning: String?

    public init(
        service: ServiceTrade,
        urgency: UrgencyLevel,
        summary: String,
        recommendedNextStep: String,
        safetyWarning: String? = nil
    ) {
        self.service = service
        self.urgency = urgency
        self.summary = summary
        self.recommendedNextStep = recommendedNextStep
        self.safetyWarning = safetyWarning
    }
}

/// Structured dead-zone field technician report.
public struct StructuredFieldReport: Codable, Equatable, Sendable {
    public let trade: ServiceTrade
    public let diagnosis: String
    public let partsNeeded: [String]
    public let estimatedMinutes: Int
    public let safetyNotes: [String]
    public let followUpRequired: Bool

    public init(
        trade: ServiceTrade,
        diagnosis: String,
        partsNeeded: [String],
        estimatedMinutes: Int,
        safetyNotes: [String],
        followUpRequired: Bool
    ) {
        self.trade = trade
        self.diagnosis = diagnosis
        self.partsNeeded = partsNeeded
        self.estimatedMinutes = estimatedMinutes
        self.safetyNotes = safetyNotes
        self.followUpRequired = followUpRequired
    }
}

/// Multimodal equipment diagnosis and Good/Better/Best quote estimates.
public struct VisionAssessment: Codable, Equatable, Sendable {
    public let equipment: String
    public let issue: String
    public let uncertainty: String
    public let recommendedActions: [String]
    public let reviewRequired: Bool
    public let suggestedParts: [String]
    public let estimatedLaborCents: Int
    public let goodTierCents: Int
    public let betterTierCents: Int
    public let bestTierCents: Int

    public init(
        equipment: String,
        issue: String,
        uncertainty: String,
        recommendedActions: [String],
        reviewRequired: Bool = true,
        suggestedParts: [String] = [],
        estimatedLaborCents: Int = 18500,
        goodTierCents: Int = 24900,
        betterTierCents: Int = 44900,
        bestTierCents: Int = 78900
    ) {
        self.equipment = equipment
        self.issue = issue
        self.uncertainty = uncertainty
        self.recommendedActions = recommendedActions
        self.reviewRequired = reviewRequired
        self.suggestedParts = suggestedParts
        self.estimatedLaborCents = estimatedLaborCents
        self.goodTierCents = goodTierCents
        self.betterTierCents = betterTierCents
        self.bestTierCents = bestTierCents
    }
}

/// Firestore `requests/{requestId}` record mirrored across SiteSight clients.
public struct ServiceRequestRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public var customerName: String
    public var phone: String
    public var serviceType: ServiceTrade
    public var description: String
    public var address: String?
    public var status: String
    public var urgency: UrgencyLevel
    public var createdAt: Date
    public var photoUrl: String?
    public var photoAnalysis: VisionAssessment?
    public var triageSummary: String?
    public var inferenceSource: HybridInferenceSource?
    public var hasPendingWrites: Bool

    public init(
        id: String,
        customerName: String,
        phone: String,
        serviceType: ServiceTrade,
        description: String,
        address: String? = nil,
        status: String = "new",
        urgency: UrgencyLevel = .routine,
        createdAt: Date = Date(),
        photoUrl: String? = nil,
        photoAnalysis: VisionAssessment? = nil,
        triageSummary: String? = nil,
        inferenceSource: HybridInferenceSource? = nil,
        hasPendingWrites: Bool = false
    ) {
        self.id = id
        self.customerName = customerName
        self.phone = phone
        self.serviceType = serviceType
        self.description = description
        self.address = address
        self.status = status
        self.urgency = urgency
        self.createdAt = createdAt
        self.photoUrl = photoUrl
        self.photoAnalysis = photoAnalysis
        self.triageSummary = triageSummary
        self.inferenceSource = inferenceSource
        self.hasPendingWrites = hasPendingWrites
    }
}

/// Part line item inside a service quote.
public struct QuotePartLine: Identifiable, Codable, Equatable, Sendable {
    public var id: String { inventoryId.isEmpty ? sku : inventoryId }
    public let inventoryId: String
    public let name: String
    public let sku: String
    public let quantity: Int
    public let unitPriceCents: Int

    public init(
        inventoryId: String,
        name: String,
        sku: String,
        quantity: Int,
        unitPriceCents: Int
    ) {
        self.inventoryId = inventoryId
        self.name = name
        self.sku = sku
        self.quantity = quantity
        self.unitPriceCents = unitPriceCents
    }
}

/// Selected Good/Better/Best quote tier.
public enum QuoteTier: String, Codable, CaseIterable, Identifiable, Sendable {
    case good
    case better
    case best

    public var id: String { rawValue }

    public var displayName: String {
        rawValue.capitalized
    }
}

/// Monotonic integer-cent Good / Better / Best quote proposal option.
public struct QuoteTierOption: Identifiable, Codable, Equatable, Sendable {
    public var id: String { tier.rawValue }
    public let tier: QuoteTier
    public let title: String
    public let badge: String
    public let totalCents: Int
    public let laborCents: Int
    public let partsCents: Int
    public let deltaFromGoodCents: Int
    public let warranty: String
    public let isRecommended: Bool
    public let summary: String
    public let inclusions: [String]

    public init(
        tier: QuoteTier,
        title: String,
        badge: String,
        totalCents: Int,
        laborCents: Int,
        partsCents: Int,
        deltaFromGoodCents: Int,
        warranty: String,
        isRecommended: Bool,
        summary: String,
        inclusions: [String]
    ) {
        self.tier = tier
        self.title = title
        self.badge = badge
        self.totalCents = totalCents
        self.laborCents = laborCents
        self.partsCents = partsCents
        self.deltaFromGoodCents = deltaFromGoodCents
        self.warranty = warranty
        self.isRecommended = isRecommended
        self.summary = summary
        self.inclusions = inclusions
    }
}

/// Live dispatch availability status for a field crew technician.
public enum CrewAvailabilityStatus: String, Codable, CaseIterable, Identifiable, Sendable {
    case available
    case onCall = "on_call"
    case busy
    case offDuty = "off_duty"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .available:
            return "Available"
        case .onCall:
            return "On-Call"
        case .busy:
            return "Busy"
        case .offDuty:
            return "Off-Duty"
        }
    }

    public var availabilityPoints: Int {
        switch self {
        case .available:
            return 35
        case .onCall:
            return 20
        case .busy:
            return 5
        case .offDuty:
            return -40
        }
    }
}

/// Field technician roster record scored by `rankCrewMembers`.
public enum UserAppRole: String, Codable, CaseIterable, Identifiable, Sendable {
    case customer
    case contractor

    public var id: String { rawValue }
}

public struct LiveCallSessionRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public var contractorId: String
    public var contractorName: String
    public var businessName: String
    public var trade: ServiceTrade
    public var callerName: String
    public var callerEmail: String
    public var callerPhone: String
    public var status: String
    public var urgency: String
    public var aiSummary: String
    public var transcriptPreview: String
    public var contractorResponse: String?
    public var createdAt: Date

    public init(
        id: String,
        contractorId: String,
        contractorName: String,
        businessName: String,
        trade: ServiceTrade,
        callerName: String,
        callerEmail: String = "",
        callerPhone: String = "+1 415 555 0177",
        status: String = "ringing_ai_answering",
        urgency: String = "urgent",
        aiSummary: String = "",
        transcriptPreview: String = "",
        contractorResponse: String? = nil,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.contractorId = contractorId
        self.contractorName = contractorName
        self.businessName = businessName
        self.trade = trade
        self.callerName = callerName
        self.callerEmail = callerEmail
        self.callerPhone = callerPhone
        self.status = status
        self.urgency = urgency
        self.aiSummary = aiSummary
        self.transcriptPreview = transcriptPreview
        self.contractorResponse = contractorResponse
        self.createdAt = createdAt
    }
}

public struct CrewMemberRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public var name: String
    public var roleTitle: String
    public var city: String
    public var primaryTrade: ServiceTrade
    public var secondaryTrades: [ServiceTrade]
    public var certifications: [String]
    public var status: CrewAvailabilityStatus
    public var activeJobs: Int
    public var etaMinutes: Int
    public var firstTimeFixPct: Int
    public var hourlyCents: Int
    public var stockedSkus: [String]
    public var businessName: String
    public var licenseNumber: String
    public var rating: Double
    public var reviewCount: Int
    public var calloutCents: Int
    public var phone: String
    public var specialties: [String]
    public var email: String
    public var streetAddress: String
    public var distanceMiles: Double
    public var typicalRange: String

    public init(
        id: String,
        name: String,
        roleTitle: String = "",
        city: String = "",
        primaryTrade: ServiceTrade = .hvac,
        secondaryTrades: [ServiceTrade] = [],
        certifications: [String] = [],
        status: CrewAvailabilityStatus = .available,
        activeJobs: Int = 0,
        etaMinutes: Int = 20,
        firstTimeFixPct: Int = 94,
        hourlyCents: Int = 14500,
        stockedSkus: [String] = [],
        businessName: String = "",
        licenseNumber: String = "CA-HVAC-981420",
        rating: Double = 4.9,
        reviewCount: Int = 180,
        calloutCents: Int = 8900,
        phone: String = "+1 415 555 0101",
        specialties: [String] = [],
        email: String = "",
        streetAddress: String = "",
        distanceMiles: Double = 1.0,
        typicalRange: String = "$225–$425"
    ) {
        self.id = id
        self.name = name
        self.roleTitle = roleTitle
        self.city = city
        self.primaryTrade = primaryTrade
        self.secondaryTrades = secondaryTrades
        self.certifications = certifications
        self.status = status
        self.activeJobs = activeJobs
        self.etaMinutes = etaMinutes
        self.firstTimeFixPct = firstTimeFixPct
        self.hourlyCents = hourlyCents
        self.stockedSkus = stockedSkus
        self.businessName = businessName
        self.licenseNumber = licenseNumber
        self.rating = rating
        self.reviewCount = reviewCount
        self.calloutCents = calloutCents
        self.phone = phone
        self.specialties = specialties
        self.email = email
        self.streetAddress = streetAddress
        self.distanceMiles = distanceMiles
        self.typicalRange = typicalRange
    }

    public static let defaultRoster: [CrewMemberRecord] = [
        CrewMemberRecord(
            id: "crew-elena",
            name: "Elena Morales",
            roleTitle: "Mission Air & Heat",
            city: "Mission District, San Francisco",
            primaryTrade: .hvac,
            secondaryTrades: [.electrical],
            certifications: ["EPA 608 Universal", "NATE Heat Pump"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 12,
            firstTimeFixPct: 97,
            hourlyCents: 14500,
            stockedSkus: ["HVAC-CAP-455", "HVAC-CAP-4505", "HVAC-CNT-40A", "SS-HVAC-100"],
            businessName: "Mission Air & Heat",
            licenseNumber: "CA-HVAC-981420",
            rating: 4.9,
            reviewCount: 214,
            calloutCents: 8900,
            phone: "+1 415 555 0101",
            specialties: ["Heat Pumps", "Furnace Repair", "No-Cool Emergency"],
            email: "elena@sitesight.app",
            streetAddress: "2415 Valencia St, San Francisco, CA",
            distanceMiles: 0.9,
            typicalRange: "$249–$449"
        ),
        CrewMemberRecord(
            id: "crew-marcus",
            name: "Marcus Chen",
            roleTitle: "Sunset Flow Plumbing",
            city: "Inner Sunset, San Francisco",
            primaryTrade: .plumbing,
            secondaryTrades: [.hvac],
            certifications: ["Master Plumber", "Tankless & Gas Line"],
            status: .available,
            activeJobs: 2,
            etaMinutes: 14,
            firstTimeFixPct: 95,
            hourlyCents: 15000,
            stockedSkus: ["PLM-IGN-011", "PLM-TPR-075", "PLM-CPL-075", "SS-PLUMBING-100"],
            businessName: "Sunset Flow Plumbing",
            licenseNumber: "CA-PLM-874112",
            rating: 4.9,
            reviewCount: 186,
            calloutCents: 9500,
            phone: "+1 415 555 0102",
            specialties: ["Tankless Heaters", "Burst Pipes", "Sewer Camera"],
            email: "marcus@sitesight.app",
            streetAddress: "1340 Irving St, San Francisco, CA",
            distanceMiles: 0.8,
            typicalRange: "$225–$385"
        ),
        CrewMemberRecord(
            id: "crew-devon",
            name: "Devon Brooks",
            roleTitle: "SoMa Spark Electrical",
            city: "SoMa, San Francisco",
            primaryTrade: .electrical,
            secondaryTrades: [],
            certifications: ["Master Electrician", "NFPA 70E Arc-Flash"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 15,
            firstTimeFixPct: 96,
            hourlyCents: 15500,
            stockedSkus: ["ELC-AFCI-20", "ELC-GFCI-20", "ELC-BRK-20DF", "SS-ELECTRICAL-100"],
            businessName: "SoMa Spark Electrical",
            licenseNumber: "CA-ELC-912045",
            rating: 5.0,
            reviewCount: 149,
            calloutCents: 9900,
            phone: "+1 415 555 0103",
            specialties: ["200A Panels", "AFCI Breakers", "EV Chargers"],
            email: "devon@sitesight.app",
            streetAddress: "480 Brannan St, San Francisco, CA",
            distanceMiles: 0.7,
            typicalRange: "$245–$475"
        ),
        CrewMemberRecord(
            id: "crew-priya",
            name: "Priya Nair",
            roleTitle: "Golden Gate Climate Control",
            city: "Marina, San Francisco",
            primaryTrade: .hvac,
            secondaryTrades: [.plumbing],
            certifications: ["Commercial VFD", "Hydronic Controls"],
            status: .available,
            activeJobs: 2,
            etaMinutes: 20,
            firstTimeFixPct: 95,
            hourlyCents: 14800,
            stockedSkus: ["HVAC-CAP-455", "HVAC-CAP-4505"],
            businessName: "Golden Gate Climate Control",
            licenseNumber: "CA-HVAC-940221",
            rating: 4.8,
            reviewCount: 132,
            calloutCents: 9500,
            phone: "+1 415 555 0144",
            specialties: ["Ductless Mini-Splits", "Smart Thermostats", "Inverter Heat Pumps"],
            email: "priya@sitesight.app",
            streetAddress: "2140 Chestnut St, San Francisco, CA",
            distanceMiles: 1.7,
            typicalRange: "$265–$465"
        ),
        CrewMemberRecord(
            id: "crew-carlos",
            name: "Carlos Ramirez",
            roleTitle: "Mission Hydro & Rooter",
            city: "Castro, San Francisco",
            primaryTrade: .plumbing,
            secondaryTrades: [],
            certifications: ["Master Plumber", "Trenchless Hydro"],
            status: .available,
            activeJobs: 2,
            etaMinutes: 19,
            firstTimeFixPct: 96,
            hourlyCents: 14200,
            stockedSkus: ["PLM-CPL-075", "PLM-TPR-075"],
            businessName: "Mission Hydro & Rooter",
            licenseNumber: "CA-PLM-903418",
            rating: 4.8,
            reviewCount: 164,
            calloutCents: 8500,
            phone: "+1 415 555 0168",
            specialties: ["PRV Valves", "Drain Clearing", "Main Shutoff"],
            email: "carlos@sitesight.app",
            streetAddress: "412 Castro St, San Francisco, CA",
            distanceMiles: 1.3,
            typicalRange: "$195–$345"
        ),
        CrewMemberRecord(
            id: "crew-hannah",
            name: "Hannah Kim",
            roleTitle: "Pacific Heights Panel & EV",
            city: "Pacific Heights, San Francisco",
            primaryTrade: .electrical,
            secondaryTrades: [],
            certifications: ["Master Electrician", "Span Smart Panel"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 18,
            firstTimeFixPct: 96,
            hourlyCents: 15200,
            stockedSkus: ["ELC-GFCI-20", "ELC-AFCI-20"],
            businessName: "Pacific Heights Panel & EV",
            licenseNumber: "CA-ELC-955102",
            rating: 4.9,
            reviewCount: 118,
            calloutCents: 9900,
            phone: "+1 415 555 0189",
            specialties: ["Subpanel Upgrades", "GFCI Faults", "Lighting Retrofits"],
            email: "hannah@sitesight.app",
            streetAddress: "2218 Fillmore St, San Francisco, CA",
            distanceMiles: 1.5,
            typicalRange: "$235–$450"
        ),
        CrewMemberRecord(
            id: "crew-leo",
            name: "Leo Gallagher",
            roleTitle: "North Beach Pipe & Gas",
            city: "North Beach, San Francisco",
            primaryTrade: .plumbing,
            secondaryTrades: [],
            certifications: ["Master Plumber", "Gas Piping"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 22,
            firstTimeFixPct: 95,
            hourlyCents: 13800,
            stockedSkus: ["PLM-CPL-075", "PLM-TPR-075"],
            businessName: "North Beach Pipe & Gas",
            licenseNumber: "CA-PLM-962310",
            rating: 4.9,
            reviewCount: 141,
            calloutCents: 7900,
            phone: "+1 415 555 0172",
            specialties: ["Gas Lines", "Cast Iron Stacks", "Emergency Shutoffs"],
            email: "leo@sitesight.app",
            streetAddress: "618 Columbus Ave, San Francisco, CA",
            distanceMiles: 1.9,
            typicalRange: "$175–$310"
        ),
        CrewMemberRecord(
            id: "crew-samir",
            name: "Samir Haddad",
            roleTitle: "Richmond Bay Heating & Cooling",
            city: "Outer Richmond, San Francisco",
            primaryTrade: .hvac,
            secondaryTrades: [],
            certifications: ["NATE Hydronic", "EPA 608"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 25,
            firstTimeFixPct: 94,
            hourlyCents: 14000,
            stockedSkus: ["HVAC-CNT-40A", "HVAC-CAP-455"],
            businessName: "Richmond Bay Heating & Cooling",
            licenseNumber: "CA-HVAC-971104",
            rating: 4.8,
            reviewCount: 109,
            calloutCents: 8500,
            phone: "+1 415 555 0193",
            specialties: ["Wall Furnaces", "Hydronic Boilers", "HEPA Airflow"],
            email: "samir@sitesight.app",
            streetAddress: "3810 Geary Blvd, San Francisco, CA",
            distanceMiles: 2.6,
            typicalRange: "$215–$395"
        ),
        CrewMemberRecord(
            id: "crew-andre",
            name: "Andre Washington",
            roleTitle: "Potrero Hill Power & Lighting",
            city: "Potrero Hill, San Francisco",
            primaryTrade: .electrical,
            secondaryTrades: [],
            certifications: ["C-10 Electrician", "EV Infrastructure"],
            status: .available,
            activeJobs: 1,
            etaMinutes: 23,
            firstTimeFixPct: 96,
            hourlyCents: 14600,
            stockedSkus: ["ELC-GFCI-20", "ELC-BRK-20DF"],
            businessName: "Potrero Hill Power & Lighting",
            licenseNumber: "CA-ELC-978840",
            rating: 4.9,
            reviewCount: 127,
            calloutCents: 8900,
            phone: "+1 415 555 0198",
            specialties: ["Smart Panels", "EV Chargers", "Circuit Tracing"],
            email: "andre@sitesight.app",
            streetAddress: "1412 18th St, San Francisco, CA",
            distanceMiles: 1.8,
            typicalRange: "$210–$410"
        ),
    ]
}

/// Ranked crew dispatch candidate produced by `rankCrewMembers`.
public struct RankedCrewCandidate: Identifiable, Codable, Equatable, Sendable {
    public var id: String { member.id }
    public let member: CrewMemberRecord
    public let rank: Int
    public let score: Int
    public let tradeMatched: Bool
    public let matchedSkuCount: Int
    public let badgeLabel: String
    public let rationale: String

    public init(
        member: CrewMemberRecord,
        rank: Int,
        score: Int,
        tradeMatched: Bool,
        matchedSkuCount: Int,
        badgeLabel: String,
        rationale: String
    ) {
        self.member = member
        self.rank = rank
        self.score = score
        self.tradeMatched = tradeMatched
        self.matchedSkuCount = matchedSkuCount
        self.badgeLabel = badgeLabel
        self.rationale = rationale
    }
}

/// Firestore `quotes/{quoteId}` record with Good/Better/Best pricing.
public struct QuoteRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public var requestId: String?
    public var customerName: String
    public var description: String
    public var serviceType: ServiceTrade
    public var status: String
    public var totalCents: Int
    public var laborCents: Int
    public var currency: String
    public var disclaimer: String
    public var estimateSource: String
    public var parts: [QuotePartLine]
    public var goodCents: Int
    public var betterCents: Int
    public var bestCents: Int
    public var selectedTier: QuoteTier
    public var createdAt: Date
    public var hasPendingWrites: Bool
    public var recommendedCrewId: String?

    public init(
        id: String,
        requestId: String? = nil,
        customerName: String,
        description: String,
        serviceType: ServiceTrade,
        status: String = "pending_approval",
        totalCents: Int,
        laborCents: Int,
        currency: String = "USD",
        disclaimer: String = "Field estimate subject to on-site verification.",
        estimateSource: String = "gemini_vision_hybrid",
        parts: [QuotePartLine] = [],
        goodCents: Int = 24900,
        betterCents: Int = 44900,
        bestTierCents: Int = 78900,
        selectedTier: QuoteTier = .better,
        createdAt: Date = Date(),
        hasPendingWrites: Bool = false,
        recommendedCrewId: String? = nil
    ) {
        self.id = id
        self.requestId = requestId
        self.customerName = customerName
        self.description = description
        self.serviceType = serviceType
        self.status = status
        self.totalCents = totalCents
        self.laborCents = laborCents
        self.currency = currency
        self.disclaimer = disclaimer
        self.estimateSource = estimateSource
        self.parts = parts
        self.goodCents = goodCents
        self.betterCents = betterCents
        self.bestCents = bestTierCents
        self.selectedTier = selectedTier
        self.createdAt = createdAt
        self.hasPendingWrites = hasPendingWrites
        self.recommendedCrewId = recommendedCrewId
    }
}

/// Firestore `inventory/{itemId}` truck stock record.
public struct InventoryRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public var name: String
    public var sku: String
    public var quantity: Int
    public var unitPriceCents: Int
    public var serviceType: ServiceTrade
    public var reorderThreshold: Int
    public var createdAt: Date
    public var hasPendingWrites: Bool

    public init(
        id: String,
        name: String,
        sku: String,
        quantity: Int,
        unitPriceCents: Int = 4500,
        serviceType: ServiceTrade,
        reorderThreshold: Int = 3,
        createdAt: Date = Date(),
        hasPendingWrites: Bool = false
    ) {
        self.id = id
        self.name = name
        self.sku = sku
        self.quantity = quantity
        self.unitPriceCents = unitPriceCents
        self.serviceType = serviceType
        self.reorderThreshold = reorderThreshold
        self.createdAt = createdAt
        self.hasPendingWrites = hasPendingWrites
    }
}

/// Firestore `telemetry/{eventId}` hybrid AI telemetry record.
public struct TelemetryRecord: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public let source: HybridInferenceSource
    public let platform: String
    public let task: String
    public let model: String
    public let latencyMs: Int
    public let mode: HybridInferenceMode
    public let redactionCount: Int
    public let createdAt: Date
    public var hasPendingWrites: Bool

    public init(
        id: String,
        source: HybridInferenceSource,
        platform: String,
        task: String,
        model: String,
        latencyMs: Int,
        mode: HybridInferenceMode,
        redactionCount: Int = 0,
        createdAt: Date = Date(),
        hasPendingWrites: Bool = false
    ) {
        self.id = id
        self.source = source
        self.platform = platform
        self.task = task
        self.model = model
        self.latencyMs = latencyMs
        self.mode = mode
        self.redactionCount = redactionCount
        self.createdAt = createdAt
        self.hasPendingWrites = hasPendingWrites
    }
}

/// Completed result of live token streaming via `LanguageModelSession.streamResponse(to:)`.
public struct StreamingProcedureResult: Codable, Equatable, Sendable {
    public let text: String
    public let snapshotCount: Int
    public let meta: HybridExecutionMeta

    public init(text: String, snapshotCount: Int, meta: HybridExecutionMeta) {
        self.text = text
        self.snapshotCount = snapshotCount
        self.meta = meta
    }
}

/// Execution outcome for one lane of the Side-by-Side On-Device vs Cloud Race Benchmark.
public struct HybridRaceLaneResult: Codable, Equatable, Sendable {
    public let source: HybridInferenceSource
    public let modelName: String
    public let assessment: TriageAssessment?
    public let latencyMs: Int?
    public let networkBytesSent: Int
    public let estimatedCostUSD: Double
    public let scrubbedRedactionCount: Int
    public let errorMessage: String?

    public var isSuccess: Bool {
        assessment != nil && errorMessage == nil
    }

    public init(
        source: HybridInferenceSource,
        modelName: String,
        assessment: TriageAssessment? = nil,
        latencyMs: Int? = nil,
        networkBytesSent: Int = 0,
        estimatedCostUSD: Double = 0.0,
        scrubbedRedactionCount: Int = 0,
        errorMessage: String? = nil
    ) {
        self.source = source
        self.modelName = modelName
        self.assessment = assessment
        self.latencyMs = latencyMs
        self.networkBytesSent = networkBytesSent
        self.estimatedCostUSD = estimatedCostUSD
        self.scrubbedRedactionCount = scrubbedRedactionCount
        self.errorMessage = errorMessage
    }
}

/// Combined benchmark result comparing `SystemLanguageModel.default` against `GeminiLanguageModel` (`gemini-3.5-flash-lite`).
public struct HybridRaceBenchmarkResult: Codable, Equatable, Sendable {
    public let prompt: String
    public let onDeviceLane: HybridRaceLaneResult
    public let cloudLane: HybridRaceLaneResult
    public let winnerSource: HybridInferenceSource?
    public let speedupSummary: String
    public let completedAt: Date

    public init(
        prompt: String,
        onDeviceLane: HybridRaceLaneResult,
        cloudLane: HybridRaceLaneResult,
        winnerSource: HybridInferenceSource?,
        speedupSummary: String,
        completedAt: Date = Date()
    ) {
        self.prompt = prompt
        self.onDeviceLane = onDeviceLane
        self.cloudLane = cloudLane
        self.winnerSource = winnerSource
        self.speedupSummary = speedupSummary
        self.completedAt = completedAt
    }
}

/// Strategy chosen by the Smart Manual Complexity Escalator (`analyzeServiceDocument`).
public enum DocumentEscalationStrategy: String, Codable, CaseIterable, Sendable {
    case singlePassOnDevice = "single_pass_on_device"
    case escalatedToCloud = "escalated_to_cloud"
    case chunkedOnDeviceOffline = "chunked_on_device_offline"
    case blocked = "blocked"

    public var displayName: String {
        switch self {
        case .singlePassOnDevice:
            return "On-Device Single Pass"
        case .escalatedToCloud:
            return "Escalated to Cloud Gemini"
        case .chunkedOnDeviceOffline:
            return "Offline Chunked On-Device"
        case .blocked:
            return "Blocked (Unavailable)"
        }
    }
}

/// Parsed JSON payload for service manual / technical document analysis.
public struct ParsedDocumentAnalysis: Codable, Equatable, Sendable {
    public let summary: String
    public let keySpecs: [String]
    public let safetyWarnings: [String]
    public let recommendedProcedure: [String]

    public init(
        summary: String,
        keySpecs: [String],
        safetyWarnings: [String],
        recommendedProcedure: [String]
    ) {
        self.summary = summary
        self.keySpecs = keySpecs
        self.safetyWarnings = safetyWarnings
        self.recommendedProcedure = recommendedProcedure
    }
}

/// Full result returned by `HybridAILogicEngine.analyzeServiceDocument`.
public struct DocumentAnalysisResult: Codable, Equatable, Sendable {
    public let summary: String
    public let keySpecs: [String]
    public let safetyWarnings: [String]
    public let recommendedProcedure: [String]
    public let strategy: DocumentEscalationStrategy
    public let chunkCount: Int
    public let characterCount: Int
    public let threshold: Int
    public let meta: HybridExecutionMeta

    public init(
        summary: String,
        keySpecs: [String],
        safetyWarnings: [String],
        recommendedProcedure: [String],
        strategy: DocumentEscalationStrategy,
        chunkCount: Int,
        characterCount: Int,
        threshold: Int,
        meta: HybridExecutionMeta
    ) {
        self.summary = summary
        self.keySpecs = keySpecs
        self.safetyWarnings = safetyWarnings
        self.recommendedProcedure = recommendedProcedure
        self.strategy = strategy
        self.chunkCount = chunkCount
        self.characterCount = characterCount
        self.threshold = threshold
        self.meta = meta
    }
}

public struct RememberedAccountRecord: Codable, Equatable, Identifiable, Sendable {
    public var id: String { email }
    public let email: String
    public let displayName: String
    public let contractorId: String?
    public let contractorName: String?
    public let businessName: String?

    public init(
        email: String,
        displayName: String,
        contractorId: String? = nil,
        contractorName: String? = nil,
        businessName: String? = nil
    ) {
        self.email = email
        self.displayName = displayName
        self.contractorId = contractorId
        self.contractorName = contractorName
        self.businessName = businessName
    }
}

public enum ContractorEmailAssigner {
    public static func normalizeContractorId(_ id: String) -> String {
        id.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "-", with: "_")
    }

    public static func deriveDisplayName(fromEmail email: String) -> String {
        let local = email.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: "@").first.map(String.init) ?? ""
        let parts = local.split(whereSeparator: { $0 == "." || $0 == "_" || $0 == "+" || $0 == "-" })
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        guard !parts.isEmpty else { return "Google Member" }
        return parts.map { word in
            word.prefix(1).uppercased() + word.dropFirst().lowercased()
        }.joined(separator: " ")
    }

    public static func selectContractorId(
        forEmail email: String,
        existingBindings: [String: String],
        rosterIds: [String] = CrewMemberRecord.defaultRoster.map(\.id)
    ) -> String {
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let safeRoster = rosterIds.isEmpty ? CrewMemberRecord.defaultRoster.map(\.id) : rosterIds
        if let direct = CrewMemberRecord.defaultRoster.first(where: {
            $0.email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == cleanEmail
        }),
           let matchedDirect = safeRoster.first(where: { normalizeContractorId($0) == normalizeContractorId(direct.id) }) {
            return matchedDirect
        }
        var normalizedMap: [String: String] = [:]
        for (k, v) in existingBindings {
            normalizedMap[k.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()] = normalizeContractorId(v)
        }
        if let existing = normalizedMap[cleanEmail],
           let matched = safeRoster.first(where: { normalizeContractorId($0) == existing }) {
            return matched
        }
        let claimed = Set(normalizedMap.filter { $0.key != cleanEmail }.values)
        if let free = safeRoster.first(where: { !claimed.contains(normalizeContractorId($0)) }) {
            return free
        }
        var hash = 0
        for scalar in cleanEmail.unicodeScalars {
            hash = (hash &* 31 &+ Int(scalar.value)) & 0x7fffffff
        }
        return safeRoster[hash % safeRoster.count]
    }
}

public struct ContractorBookingRecord: Identifiable, Codable, Equatable, Sendable {
    public static let sourceInAppBooking = "in_app_booking"
    public static let sourceLiveCallAccept = "live_call_accept"
    public static let sourceVoiceBooking = "voice_booking"

    public let id: String
    public var contractorId: String
    public var contractorName: String
    public var businessName: String
    public var trade: String
    public var customerName: String
    public var customerEmail: String
    public var customerPhone: String
    public var description: String
    public var address: String
    public var startsAt: Date
    public var endsAt: Date
    public var status: String
    public var source: String
    public var selectionMode: String
    public var summary: String
    public var createdAt: Date
    public var currency: String
    public var estimateCents: Int

    public init(
        id: String,
        contractorId: String,
        contractorName: String,
        businessName: String,
        trade: String,
        customerName: String,
        customerEmail: String,
        customerPhone: String,
        description: String,
        address: String,
        startsAt: Date,
        endsAt: Date,
        status: String = "booked",
        source: String,
        selectionMode: String = "specific",
        summary: String,
        createdAt: Date,
        currency: String = "USD",
        estimateCents: Int = 0
    ) {
        self.id = id
        self.contractorId = ContractorEmailAssigner.normalizeContractorId(contractorId)
        self.contractorName = contractorName
        self.businessName = businessName
        self.trade = trade
        self.customerName = customerName
        self.customerEmail = customerEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.customerPhone = customerPhone
        self.description = description
        self.address = address
        self.startsAt = startsAt
        self.endsAt = endsAt
        self.status = status
        self.source = source
        self.selectionMode = selectionMode
        self.summary = summary
        self.createdAt = createdAt
        self.currency = currency
        self.estimateCents = estimateCents
    }

    public var tradeDisplayName: String {
        ServiceTrade(rawValue: trade.lowercased())?.displayName ?? trade.capitalized
    }

    public var sourceLabel: String {
        switch source {
        case Self.sourceLiveCallAccept:
            return "Accepted live call"
        case Self.sourceVoiceBooking:
            return "Voice booking"
        default:
            return "In-app booking"
        }
    }

    public init?(documentId: String, fields: [String: Any]) {
        func text(_ key: String) -> String {
            (fields[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        }
        func date(_ key: String) -> Date? {
            if let value = fields[key] as? Date { return value }
            if let value = fields[key] as? String { return ContractorCalendar.parseISODate(value) }
            return nil
        }
        guard let start = date("starts_at") ?? date("created_at") else { return nil }
        let end = date("ends_at").flatMap { $0 > start ? $0 : nil } ?? start.addingTimeInterval(2 * 3600)
        let trade = text("trade").isEmpty ? text("contractor_trade") : text("trade")
        let estimate = (fields["estimate_cents"] as? Int) ?? (fields["estimate_cents"] as? NSNumber)?.intValue ?? 0
        self.init(
            id: documentId,
            contractorId: text("contractor_id"),
            contractorName: text("contractor_name"),
            businessName: text("business_name"),
            trade: trade.lowercased(),
            customerName: text("customer_name"),
            customerEmail: text("customer_email"),
            customerPhone: text("customer_phone"),
            description: text("description"),
            address: text("address"),
            startsAt: start,
            endsAt: end,
            status: text("status").isEmpty ? "booked" : text("status"),
            source: text("source").isEmpty ? Self.sourceInAppBooking : text("source"),
            selectionMode: text("selection_mode"),
            summary: text("summary"),
            createdAt: date("created_at") ?? start,
            currency: text("currency").isEmpty ? "USD" : text("currency"),
            estimateCents: estimate
        )
    }

    public var firestoreFields: [String: Any] {
        [
            "contractor_id": ContractorEmailAssigner.normalizeContractorId(contractorId),
            "contractor_name": contractorName,
            "business_name": businessName,
            "trade": trade,
            "contractor_trade": trade,
            "customer_name": customerName,
            "customer_email": customerEmail.lowercased(),
            "customer_phone": customerPhone,
            "description": description,
            "address": address,
            "starts_at": ContractorCalendar.formatISODate(startsAt),
            "ends_at": ContractorCalendar.formatISODate(endsAt),
            "status": status,
            "source": source,
            "selection_mode": selectionMode,
            "summary": summary,
            "created_at": ContractorCalendar.formatISODate(createdAt),
            "currency": currency,
            "estimate_cents": estimateCents,
        ]
    }
}
