import SiteSightCore
import SwiftUI

/// Adaptive root view: NavigationSplitView on macOS/iPadOS regular width, one-handed TabView on iPhone.
struct AdaptiveRootView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine
    @Environment(ClientFlowAppleStore.self) private var clientFlow
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    private var useSplitView: Bool {
        #if os(macOS)
        return true
        #else
        return horizontalSizeClass == .regular
        #endif
    }

    var body: some View {
        @Bindable var bindableUI = uiState

        if let role = uiState.selectedRole {
            if !uiState.isGoogleSignedIn {
                GoogleLoginView()
            } else {
                let visibleSections = AppSection.visibleCases(for: role)
                Group {
                    if useSplitView {
                        let sidebarSelection = Binding<AppSection?>(
                            get: { uiState.selectedSection },
                            set: { if let next = $0 { uiState.selectedSection = next } }
                        )
                        NavigationSplitView {
                            List(selection: sidebarSelection) {
                                ForEach(visibleSections) { section in
                                    NavigationLink(value: section) {
                                        Label(section.title, systemImage: section.systemImage)
                                    }
                                }
                            }
                            .navigationTitle("SiteSight")
                            .safeAreaInset(edge: .bottom) {
                                sidebarStatusFooter
                            }
                        } detail: {
                            mainDetailContainer(role: role, section: uiState.selectedSection)
                                .toolbar {
                                    sharedToolbar
                                }
                        }
                    } else {
                        TabView(selection: $bindableUI.selectedSection) {
                            ForEach(visibleSections) { section in
                                NavigationStack {
                                    mainDetailContainer(role: role, section: section)
                                        .toolbar {
                                            sharedToolbar
                                        }
                                        .toolbarBackground(SiteSightPalette.frostBar, for: .navigationBar)
                                }
                                .tabItem {
                                    Label(section.shortTitle, systemImage: section.systemImage)
                                }
                                .badge(badgeCount(for: section))
                                .tag(section)
                            }
                        }
                        .toolbarBackground(SiteSightPalette.frostBar, for: .tabBar)
                        .toolbarBackground(.visible, for: .tabBar)
                    }
                }
                .tint(SiteSightPalette.emerald)
                .preferredColorScheme(.light)
                .onAppear {
                    if !visibleSections.contains(uiState.selectedSection), let first = visibleSections.first {
                        uiState.selectedSection = first
                    }
                    clientFlow.start(
                        isContractor: role == .contractor,
                        contractorId: uiState.activeContractorId,
                        email: uiState.signedInEmail,
                        displayName: uiState.signedInDisplayName
                    )
                }
                .sheet(isPresented: $bindableUI.showLiveVoiceSheet) {
                    LiveVoiceSheetView()
                }
                #if os(iOS)
                .fullScreenCover(isPresented: $bindableUI.showInAppCallSheet) {
                    InAppAiCallSheetView()
                }
                .fullScreenCover(
                    isPresented: Binding(
                        get: { role == .contractor && (dataStore.incomingPingCall != nil || dataStore.activeContractorCall != nil) },
                        set: { if !$0 { dataStore.clearContractorCall() } }
                    )
                ) {
                    if let callOverlay = dataStore.incomingPingCall ?? dataStore.activeContractorCall {
                        ContractorIncomingAndActiveCallView(
                            call: callOverlay,
                            isRinging: dataStore.incomingPingCall != nil
                        )
                    }
                }
                #else
                .sheet(isPresented: $bindableUI.showInAppCallSheet) {
                    InAppAiCallSheetView()
                }
                .sheet(
                    isPresented: Binding(
                        get: { role == .contractor && (dataStore.incomingPingCall != nil || dataStore.activeContractorCall != nil) },
                        set: { if !$0 { dataStore.clearContractorCall() } }
                    )
                ) {
                    if let callOverlay = dataStore.incomingPingCall ?? dataStore.activeContractorCall {
                        ContractorIncomingAndActiveCallView(
                            call: callOverlay,
                            isRinging: dataStore.incomingPingCall != nil
                        )
                    }
                }
                #endif
            }
        } else {
            RoleSelectionView()
        }
    }

    @ViewBuilder
    private func mainDetailContainer(role: UserAppRole, section: AppSection) -> some View {
        VStack(spacing: 8) {
            if role == .contractor, let incoming = dataStore.incomingPingCall {
                IncomingCallPingBannerView(call: incoming)
            }
            sectionDestination(section, role: role)
        }
        .auroraScreen()
    }

    private func badgeCount(for section: AppSection) -> Int {
        switch section {
        case .alerts: return clientFlow.unreadAlertCount
        default: return 0
        }
    }

    @ViewBuilder
    private func sectionDestination(_ section: AppSection, role: UserAppRole) -> some View {
        switch section {
        case .localContractors:
            LocalContractorsAndCallsView()
        case .alerts:
            AlertsTabView()
        case .chats:
            ChatsTabView(isContractor: role == .contractor, myName: uiState.signedInDisplayName)
        case .visits:
            VisitsTabView()
        case .contractorCalendar:
            ContractorCalendarView()
        case .customerTriage:
            CustomerTriageView()
        case .fieldTechDeadZone:
            FieldTechDeadZoneView()
        case .quotesAndInventory:
            QuotesAndInventoryView()
        case .hybridLab:
            HybridLabView()
        }
    }

    @ToolbarContentBuilder
    private var sharedToolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if dataStore.pendingWritesCount > 0 {
                Label("\(dataStore.pendingWritesCount) to sync", systemImage: "icloud.and.arrow.up")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.orange)
            }

            Button {
                clientFlow.stop()
                dataStore.signOut()
                uiState.switchRoleAndSignOut()
            } label: {
                Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right")
            }
        }
    }

    private var sidebarStatusFooter: some View {
        VStack(alignment: .leading, spacing: 6) {
            Divider()
            HStack(spacing: 6) {
                Circle()
                    .fill(dataStore.effectiveIsOnline ? SiteSightPalette.emerald : .orange)
                    .frame(width: 8, height: 8)
                Text(dataStore.effectiveIsOnline ? "Online" : "Offline")
                    .font(.caption.weight(.semibold))
            }
            Text(aiEngine.appleStatus.summary)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(2)

            if dataStore.pendingWritesCount > 0 {
                Text("\(dataStore.pendingWritesCount) changes waiting to sync")
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(.orange)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.ultraThinMaterial)
    }
}
