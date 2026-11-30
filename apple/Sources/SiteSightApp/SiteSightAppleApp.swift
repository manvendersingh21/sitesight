import SiteSightCore
import SwiftUI

/// Shared UI coordination state for keyboard shortcuts and cross-tab navigation.
@MainActor
@Observable
public final class AppUIState {
    public var selectedRole: UserAppRole? = nil
    public var isGoogleSignedIn: Bool = false
    public var signedInDisplayName: String = ""
    public var signedInEmail: String = ""
    public var activeContractorId: String = "crew-elena"
    public var selectedSection: AppSection = .localContractors
    public var selectedMode: HybridInferenceMode = .preferOnDevice
    public var showLiveVoiceSheet: Bool = false
    public var showInAppCallSheet: Bool = false
    /// Contractor whose chat thread the Chats tab should open next (set by the Pros card chat button).
    public var openChatContractorId: String?
    public var newRequestTrigger: Int = 0

    public init() {}

    public func switchRoleAndSignOut() {
        selectedRole = nil
        isGoogleSignedIn = false
        signedInDisplayName = ""
        signedInEmail = ""
        showInAppCallSheet = false
    }
}

public enum AppSection: String, CaseIterable, Identifiable, Sendable {
    case localContractors
    case alerts
    case chats
    case visits
    case contractorCalendar
    case customerTriage
    case fieldTechDeadZone
    case quotesAndInventory
    case hybridLab

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .localContractors:
            return "Pros"
        case .alerts:
            return "Alerts"
        case .chats:
            return "Chats"
        case .visits:
            return "Visits"
        case .contractorCalendar:
            return "Calendar"
        case .customerTriage:
            return "Customer Triage"
        case .fieldTechDeadZone:
            return "Tech Help"
        case .quotesAndInventory:
            return "Bills"
        case .hybridLab:
            return "Hybrid Lab"
        }
    }

    public var shortTitle: String {
        switch self {
        case .localContractors: return "Pros"
        case .alerts: return "Alerts"
        case .chats: return "Chats"
        case .visits: return "Visits"
        case .contractorCalendar: return "Calendar"
        case .customerTriage: return "Request"
        case .fieldTechDeadZone: return "Tech Help"
        case .quotesAndInventory: return "Bills"
        case .hybridLab: return "AI Lab"
        }
    }

    public var systemImage: String {
        switch self {
        case .localContractors: return "person.2.fill"
        case .alerts: return "bell.fill"
        case .chats: return "bubble.left.and.bubble.right.fill"
        case .visits: return "calendar.badge.clock"
        case .contractorCalendar: return "calendar"
        case .customerTriage: return "wrench.and.screwdriver.fill"
        case .fieldTechDeadZone: return "sparkles"
        case .quotesAndInventory: return "doc.text.fill"
        case .hybridLab: return "cpu.fill"
        }
    }

    public static func visibleCases(for role: UserAppRole) -> [AppSection] {
        switch role {
        case .customer:
            return [.localContractors, .chats, .visits]
        case .contractor:
            return [.alerts, .chats, .contractorCalendar, .quotesAndInventory, .fieldTechDeadZone]
        }
    }
}

@main
struct SiteSightAppleApp: App {
    @State private var bootstrap = FirebaseBootstrap()
    @State private var uiState = AppUIState()
    @State private var dataStore: FirestoreDataStore
    @State private var aiEngine: HybridAILogicEngine
    @State private var liveVoiceController: GeminiLiveAudioController
    @State private var clientFlow: ClientFlowAppleStore

    init() {
        let boot = FirebaseBootstrap()
        boot.configureIfNeeded()
        _bootstrap = State(initialValue: boot)
        _dataStore = State(initialValue: FirestoreDataStore(bootstrap: boot))
        _aiEngine = State(initialValue: HybridAILogicEngine(bootstrap: boot))
        _liveVoiceController = State(initialValue: GeminiLiveAudioController(bootstrap: boot))
        _clientFlow = State(initialValue: ClientFlowAppleStore(bootstrap: boot))
    }

    var body: some Scene {
        WindowGroup {
            AdaptiveRootView()
                .environment(bootstrap)
                .environment(uiState)
                .environment(dataStore)
                .environment(aiEngine)
                .environment(liveVoiceController)
                .environment(clientFlow)
                .task {
                    uiState.selectedMode = bootstrap.remoteConfig.hybridDefaultMode
                    await dataStore.start()
                }
                .onOpenURL { url in
                    GoogleSignInCoordinator.handle(url)
                }
        }
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Service Request") {
                    uiState.selectedSection = .customerTriage
                    uiState.newRequestTrigger += 1
                }
                .keyboardShortcut("n", modifiers: .command)
            }
            CommandGroup(after: .toolbar) {
                Button("Refresh Remote Config & Sync") {
                    Task {
                        await bootstrap.refreshRemoteConfig()
                        aiEngine.refreshAvailability()
                    }
                }
                .keyboardShortcut("r", modifiers: .command)

                Button("Open SiteSight Live Voice") {
                    uiState.showLiveVoiceSheet = true
                }
                .keyboardShortcut("l", modifiers: [.command, .shift])
            }
        }
    }
}
