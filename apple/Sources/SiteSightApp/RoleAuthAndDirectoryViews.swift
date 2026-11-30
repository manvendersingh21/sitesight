import AudioToolbox
import AVFoundation
import SiteSightCore
import SwiftUI

@MainActor
private final class AppleCallSpeechSpeaker {
    static let shared = AppleCallSpeechSpeaker()
    private let synth = AVSpeechSynthesizer()

    func speak(_ text: String, muted: Bool) {
        guard !muted else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if synth.isSpeaking {
            synth.stopSpeaking(at: .immediate)
        }
        let utterance = AVSpeechUtterance(string: trimmed)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synth.speak(utterance)
    }

    func stop() {
        if synth.isSpeaking {
            synth.stopSpeaking(at: .immediate)
        }
    }
}

struct RoleSelectionView: View {
    @Environment(AppUIState.self) private var uiState
    @State private var appeared = false

    var body: some View {
        ZStack {
            AuroraBackgroundView(intensity: 1)
            VStack {
                Spacer()
                HouseArtView()
                    .frame(maxWidth: .infinity)
                    .offset(y: 28)
                    .opacity(0.92)
            }
            .ignoresSafeArea()
            FloatingTradeIconsView()
            SantaSleighView()

            ScrollView {
                VStack(spacing: 18) {
                    staggered(0) { brand }
                    staggered(0) { SantaGreetingChip() }
                    staggered(1) { headline }
                    staggered(2) {
                        Text("Call a pro or their AI receptionist. Chat, book, done.")
                            .font(.system(size: 15))
                            .foregroundStyle(SiteSightPalette.textSecondary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 6)
                            .background(Color.white.opacity(0.6), in: Capsule())
                    }
                    staggered(3) { customerCard }
                    staggered(4) { contractorCard }
                    staggered(5) {
                        Text("San Francisco · Plumbing · HVAC · Electrical")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(SiteSightPalette.textSecondary)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 7)
                            .background(Color.white.opacity(0.85), in: Capsule())
                    }
                }
                .frame(maxWidth: 460)
                .padding(.horizontal, 22)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity)
                .containerRelativeFrame(.vertical, alignment: .center)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .preferredColorScheme(.light)
        .onAppear { appeared = true }
    }

    private func staggered<Content: View>(_ index: Int, @ViewBuilder _ content: () -> Content) -> some View {
        content()
            .opacity(appeared ? 1 : 0)
            .offset(y: appeared ? 0 : 18)
            .animation(.easeOut(duration: 0.5).delay(0.09 * Double(index)), value: appeared)
    }

    private var brand: some View {
        HStack(spacing: 10) {
            Image(systemName: "person.badge.shield.checkmark.fill")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 46, height: 46)
                .background(
                    LinearGradient(colors: SiteSightPalette.headlineGradient, startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: RoundedRectangle(cornerRadius: 14)
                )
                .shadow(color: SiteSightPalette.sky.opacity(0.4), radius: 10)
            Text("SiteSight")
                .font(.system(size: 24, weight: .heavy))
                .tracking(-0.3)
                .foregroundStyle(SiteSightPalette.textPrimary)
        }
    }

    private var headline: some View {
        (Text("Plumbers, HVAC & electricians ")
            .foregroundStyle(SiteSightPalette.textPrimary)
         + Text("near you.")
            .foregroundStyle(LinearGradient(colors: SiteSightPalette.headlineGradient, startPoint: .leading, endPoint: .trailing)))
            .font(.system(size: 34, weight: .heavy))
            .tracking(-0.8)
            .lineSpacing(2)
            .multilineTextAlignment(.center)
    }

    private var customerCard: some View {
        Button {
            uiState.selectedRole = .customer
            uiState.selectedSection = .localContractors
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 50, height: 50)
                    .background(Color.white.opacity(0.22), in: RoundedRectangle(cornerRadius: 15))
                VStack(alignment: .leading, spacing: 3) {
                    Text("CUSTOMER")
                        .font(.system(size: 10, weight: .bold))
                        .tracking(0.8)
                        .foregroundStyle(.white.opacity(0.85))
                    Text("I need a contractor")
                        .font(.system(size: 19, weight: .heavy))
                        .foregroundStyle(.white)
                    Text("Find a pro and call in the app.")
                        .font(.system(size: 13))
                        .foregroundStyle(.white.opacity(0.92))
                }
                Spacer(minLength: 0)
                Image(systemName: "arrow.right")
                    .foregroundStyle(.white)
            }
            .padding(18)
            .background(
                LinearGradient(
                    colors: [
                        Color(red: 0xBA / 255, green: 0x08 / 255, blue: 0x14 / 255),
                        Color(red: 0xD6 / 255, green: 0x1F / 255, blue: 0x2B / 255),
                        Color(red: 0x9D / 255, green: 0x0B / 255, blue: 0x1C / 255),
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ),
                in: RoundedRectangle(cornerRadius: 22, style: .continuous)
            )
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.white.opacity(0.35), lineWidth: 1))
            .shadow(color: SiteSightPalette.emeraldBright.opacity(0.35), radius: 14, y: 6)
        }
        .buttonStyle(PressScaleButtonStyle())
    }

    private var contractorCard: some View {
        Button {
            uiState.selectedRole = .contractor
            uiState.selectedSection = .alerts
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "wrench.and.screwdriver.fill")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 50, height: 50)
                    .background(
                        LinearGradient(colors: SiteSightPalette.violetGradient, startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: RoundedRectangle(cornerRadius: 15)
                    )
                VStack(alignment: .leading, spacing: 3) {
                    Text("CONTRACTOR")
                        .font(.system(size: 10, weight: .bold))
                        .tracking(0.8)
                        .foregroundStyle(SiteSightPalette.violet)
                    Text("I am a contractor")
                        .font(.system(size: 19, weight: .heavy))
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    Text("Your AI answers. You get the jobs.")
                        .font(.system(size: 13))
                        .foregroundStyle(SiteSightPalette.textSecondary)
                }
                Spacer(minLength: 0)
                Image(systemName: "arrow.right")
                    .foregroundStyle(SiteSightPalette.violet)
            }
            .padding(18)
            .frostedSurface(cornerRadius: 22, accent: SiteSightPalette.violet)
        }
        .buttonStyle(PressScaleButtonStyle())
    }
}

/// Slight press-down scale, like Android's `pressScale`.
struct PressScaleButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

struct GoogleLoginView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @State private var isSigningIn = false
    @State private var devHandle = ""
    @State private var devPin = ""
    @State private var businessName = ""
    @State private var onboardingTrade: ServiceTrade = .plumbing
    @State private var onboardingPhone = ""
    @State private var neighborhood = ""

    var body: some View {
        let role = uiState.selectedRole ?? .customer

        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Button {
                    if dataStore.pendingGoogleContractor != nil {
                        dataStore.cancelGoogleContractorOnboarding()
                    }
                    dataStore.clearAuthError()
                    uiState.selectedRole = nil
                } label: {
                    Label("Back", systemImage: "chevron.left")
                        .font(.subheadline.weight(.semibold))
                }

                if let pending = dataStore.pendingGoogleContractor, role == .contractor {
                    onboardingCard(pending)
                } else {
                    signInCard(role: role)
                    if role == .contractor {
                        developerLoginCard
                    }
                }
            }
            .padding()
        }
        .auroraScreen(intensity: 1)
        .tint(SiteSightPalette.emerald)
        .preferredColorScheme(.light)
    }

    private func signInCard(role: UserAppRole) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(role == .contractor ? "Contractor sign in" : "Customer sign in")
                .font(.title2.weight(.bold))

            authErrorBanner

            Button {
                Task { await completeJudgeDemoSignIn(role: role) }
            } label: {
                Label(
                    role == .contractor ? "1-Click Judge Demo (Contractor)" : "1-Click Judge Demo (Customer)",
                    systemImage: "sparkles"
                )
            }
            .buttonStyle(GradientButtonStyle())
            .disabled(isSigningIn)

            Text(role == .contractor
                 ? "Signs in as test plumber Leo Gallagher. No personal Google account needed."
                 : "Signs in with Firebase Anonymous Auth as a demo homeowner. No personal Google account needed.")
                .font(.footnote)
                .foregroundStyle(SiteSightPalette.textSecondary)

            Button {
                Task { await completeGoogleSignIn(role: role) }
            } label: {
                HStack {
                    Spacer()
                    if isSigningIn {
                        ProgressView().tint(.white)
                    } else {
                        Label("Continue with Google", systemImage: "g.circle.fill")
                            .font(.headline)
                    }
                    Spacer()
                }
                .padding(.vertical, 8)
            }
            .buttonStyle(.borderedProminent)
            .tint(SiteSightPalette.emerald)
            .disabled(isSigningIn)
        }
        .padding()
        .frostedSurface(cornerRadius: 18, accent: SiteSightPalette.emerald)
    }

    @ViewBuilder
    private var authErrorBanner: some View {
        if let authErr = dataStore.authErrorMessage {
            Text(authErr)
                .font(.caption)
                .foregroundStyle(.red)
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.red.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private var developerLoginCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Developer login")
                .font(.headline)

            TextField("Handle", text: $devHandle)
                .textFieldStyle(.roundedBorder)
                #if os(iOS)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()

            SecureField("PIN", text: $devPin)
                .textFieldStyle(.roundedBorder)
                #if os(iOS)
                .keyboardType(.numberPad)
                #endif

            Button {
                Task { await completeDeveloperSignIn(handle: devHandle, pin: devPin) }
            } label: {
                HStack {
                    Spacer()
                    Text("Sign in").font(.headline)
                    Spacer()
                }
                .padding(.vertical, 4)
            }
            .buttonStyle(.bordered)
            .disabled(devHandle.trimmingCharacters(in: .whitespaces).isEmpty || devPin.isEmpty || isSigningIn)

            Text("PIN 0000")
                .font(.caption2.weight(.bold))
                .foregroundStyle(.secondary)

            VStack(spacing: 6) {
                ForEach(DevAccounts.contractors) { account in
                    Button {
                        devHandle = account.handle
                        devPin = DevAccounts.pin
                        Task { await completeDeveloperSignIn(handle: account.handle, pin: DevAccounts.pin) }
                    } label: {
                        HStack(spacing: 10) {
                            InitialsAvatar(name: account.name, accent: SiteSightPalette.tradeAccent(account.trade), size: 34)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(account.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(SiteSightPalette.textPrimary)
                                Text("\(account.trade.displayName) · \(account.handle)")
                                    .font(.caption)
                                    .foregroundStyle(SiteSightPalette.textSecondary)
                            }
                            Spacer()
                            Text("Sign in")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SiteSightPalette.emerald)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.7), in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                    .disabled(isSigningIn)
                }
            }
        }
        .padding()
        .frostedSurface(cornerRadius: 18, accent: SiteSightPalette.emerald)
    }

    private func onboardingCard(_ pending: PendingGoogleContractor) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Set up your business")
                .font(.title2.weight(.bold))
            Text(pending.email)
                .font(.caption)
                .foregroundStyle(.secondary)

            authErrorBanner

            TextField("Business name", text: $businessName)
                .textFieldStyle(.roundedBorder)

            Picker("Trade", selection: $onboardingTrade) {
                ForEach(ServiceTrade.allCases) { trade in
                    Text(trade.displayName).tag(trade)
                }
            }
            .pickerStyle(.segmented)

            TextField("Phone (optional)", text: $onboardingPhone)
                .textFieldStyle(.roundedBorder)
                #if os(iOS)
                .keyboardType(.phonePad)
                #endif

            TextField("Neighborhood", text: $neighborhood)
                .textFieldStyle(.roundedBorder)

            Button {
                if let resolved = dataStore.completeGoogleContractorOnboarding(
                    businessName: businessName,
                    trade: onboardingTrade,
                    phone: onboardingPhone,
                    neighborhood: neighborhood
                ) {
                    applyResolvedBinding(resolved, role: .contractor)
                }
            } label: {
                HStack {
                    Spacer()
                    Text("Create profile").font(.headline)
                    Spacer()
                }
                .padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .tint(SiteSightPalette.emerald)
            .disabled(
                businessName.trimmingCharacters(in: .whitespaces).isEmpty
                    || neighborhood.trimmingCharacters(in: .whitespaces).isEmpty
            )
        }
        .padding()
        .frostedSurface(cornerRadius: 18, accent: SiteSightPalette.emerald)
    }

    private func completeGoogleSignIn(role: UserAppRole) async {
        isSigningIn = true
        defer { isSigningIn = false }
        guard let resolved = await dataStore.signInWithGoogle(role: role) else { return }
        applyResolvedBinding(resolved, role: role)
    }

    private func completeJudgeDemoSignIn(role: UserAppRole) async {
        isSigningIn = true
        defer { isSigningIn = false }
        guard let resolved = await dataStore.signInJudgeDemo(role: role) else { return }
        applyResolvedBinding(resolved, role: role)
    }

    private func completeDeveloperSignIn(handle: String, pin: String) async {
        isSigningIn = true
        defer { isSigningIn = false }
        guard let resolved = await dataStore.signInDeveloper(handle: handle, pin: pin) else { return }
        applyResolvedBinding(resolved, role: .contractor)
    }

    private func applyResolvedBinding(_ resolved: RememberedAccountRecord, role: UserAppRole) {
        uiState.signedInEmail = resolved.email
        uiState.signedInDisplayName = role == .contractor ? (resolved.contractorName ?? resolved.displayName) : resolved.displayName
        if let cid = resolved.contractorId {
            uiState.activeContractorId = cid
            dataStore.preferredContractorId = cid
        }
        uiState.isGoogleSignedIn = true
        uiState.selectedSection = role == .contractor ? .alerts : .localContractors
    }
}

struct LocalContractorsAndCallsView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @State private var search = ""
    @State private var tradeFilter: ServiceTrade?
    @State private var sortMode = "eta"
    @State private var bookingPro: CrewMemberRecord?

    private var filteredPros: [CrewMemberRecord] {
        let base = dataStore.crewMembers.filter { pro in
            if let tradeFilter, pro.primaryTrade != tradeFilter {
                return false
            }
            let q = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if q.isEmpty { return true }
            return pro.name.lowercased().contains(q)
                || pro.businessName.lowercased().contains(q)
                || pro.city.lowercased().contains(q)
                || pro.streetAddress.lowercased().contains(q)
                || pro.specialties.contains(where: { $0.lowercased().contains(q) })
        }
        switch sortMode {
        case "price":
            return base.sorted { $0.calloutCents < $1.calloutCents }
        case "rating":
            return base.sorted { $0.rating > $1.rating }
        default:
            return base.sorted { $0.etaMinutes < $1.etaMinutes }
        }
    }

    var body: some View {
        let isContractor = uiState.selectedRole == .contractor
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if isContractor {
                    contractorCallsSection
                } else {
                    customerDirectorySection
                }
            }
            .padding()
        }
        .auroraScreen()
        .navigationTitle(isContractor ? "Live Call Pings" : "Pros")
        .sheet(item: $bookingPro) { pro in
            BookVisitSheetView(contractor: pro)
        }
    }

    private var customerDirectorySection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(SiteSightPalette.textSecondary)
                TextField("Search pros", text: $search)
                    .textInputAutocapitalization(.never)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.sky)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    filterChip(title: "All", isSelected: tradeFilter == nil) {
                        tradeFilter = nil
                    }
                    ForEach(ServiceTrade.allCases) { trade in
                        let label = trade == .plumbing ? "Plumbers" : (trade == .hvac ? "HVAC" : "Electricians")
                        filterChip(title: label, isSelected: tradeFilter == trade) {
                            tradeFilter = trade
                        }
                    }
                }
            }

            ForEach(filteredPros) { pro in
                proCard(pro)
            }
        }
    }

    private func proCard(_ pro: CrewMemberRecord) -> some View {
        let accent = SiteSightPalette.tradeAccent(pro.primaryTrade)
        let company = pro.businessName.isEmpty ? pro.roleTitle : pro.businessName
        let firstName = pro.name.split(separator: " ").first.map(String.init) ?? pro.name
        let busy = dataStore.activeCustomerCall != nil
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                InitialsAvatar(name: pro.name, accent: accent, size: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(pro.name)
                        .font(.system(size: 17, weight: .bold))
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    Text([company, pro.primaryTrade.displayName].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(SiteSightPalette.textSecondary)
                        .lineLimit(1)
                    HStack(spacing: 3) {
                        Image(systemName: "star.fill")
                            .font(.caption2)
                            .foregroundStyle(SiteSightPalette.amber)
                        Text("\(String(format: "%.1f", pro.rating)) · \(formatCentsUSD(pro.calloutCents)) visit")
                            .font(.caption)
                            .foregroundStyle(SiteSightPalette.textSecondary)
                    }
                }
                Spacer(minLength: 0)
                StatusPill(text: "\(pro.etaMinutes)m", background: accent.opacity(0.12), foreground: accent)
            }
            HStack(spacing: 8) {
                Button {
                    startCall(to: pro)
                } label: {
                    Label("Call \(firstName)", systemImage: "phone.fill")
                        .lineLimit(1)
                }
                .buttonStyle(GradientButtonStyle())
                .disabled(busy)

                Button {
                    startCall(to: pro)
                } label: {
                    Label("AI receptionist", systemImage: "person.wave.2.fill")
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .buttonStyle(OutlineAccentButtonStyle())
                .disabled(busy)

                Button {
                    uiState.openChatContractorId = pro.id
                    uiState.selectedSection = .chats
                } label: {
                    Image(systemName: "bubble.left.and.bubble.right.fill")
                        .font(.title3)
                        .foregroundStyle(SiteSightPalette.sky)
                        .frame(width: 40, height: 40)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Chat with \(firstName)")
            }
        }
        .padding(16)
        .frostedSurface(accent: accent)
    }

    private func startCall(to pro: CrewMemberRecord) {
        Task {
            await dataStore.startContractorCall(
                contractor: pro,
                callerName: uiState.signedInDisplayName,
                callerEmail: uiState.signedInEmail
            )
            uiState.showInAppCallSheet = true
        }
    }

    private func priceCell(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption2.weight(.bold))
                .foregroundStyle(.secondary)
            Text(value)
                .font(.caption.weight(.bold))
                .foregroundStyle(SiteSightPalette.emerald)
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    private var contractorCallsSection: some View {
        let activePro = dataStore.crewMembers.first(where: {
            ContractorEmailAssigner.normalizeContractorId($0.id) == ContractorEmailAssigner.normalizeContractorId(uiState.activeContractorId)
        }) ?? dataStore.crewMembers.first
        return VStack(alignment: .leading, spacing: 12) {
            if let activePro {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("SIGNED IN")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(SiteSightPalette.emerald)
                        Text("\(activePro.name) — \(activePro.businessName.isEmpty ? activePro.roleTitle : activePro.businessName)")
                            .font(.subheadline.weight(.bold))
                        Text("\(uiState.signedInEmail) • \(activePro.city) • \(activePro.licenseNumber)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Sign out") {
                        dataStore.signOut()
                        uiState.switchRoleAndSignOut()
                    }
                    .font(.caption.weight(.bold))
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(SiteSightPalette.emerald.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
            }

            HStack {
                Text("Incoming Call Pings (\(dataStore.liveCalls.count))")
                    .font(.headline)
                Spacer()
                Button("Seed Sample Data") {
                    dataStore.seedDemoWorkspace()
                }
                .buttonStyle(.bordered)
            }

            if dataStore.liveCalls.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("No calls yet")
                        .font(.headline)
                    Text("New customer calls ring here.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .frostedSurface(cornerRadius: 14, accent: SiteSightPalette.emerald)
            }

            ForEach(dataStore.liveCalls) { call in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("\(call.callerName) → \(call.contractorName)")
                            .font(.subheadline.weight(.bold))
                        Spacer()
                        Text(call.status.replacingOccurrences(of: "_", with: " "))
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(SiteSightPalette.emerald.opacity(0.14), in: Capsule())
                            .foregroundStyle(SiteSightPalette.emerald)
                    }
                    Text(call.aiSummary)
                        .font(.caption)
                    if !call.transcriptPreview.isEmpty {
                        Text(call.transcriptPreview)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    if let reply = call.contractorResponse {
                        Text(reply)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SiteSightPalette.emerald)
                    }
                    if call.status == "ringing_ai_answering" || call.status == "ai_triaging" {
                        HStack(spacing: 8) {
                            Button("Answer Call") {
                                dataStore.acceptIncomingCall(call, contractor: activePro, withQuote: false)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(SiteSightPalette.emerald)

                            Button("Send $345 Quote") {
                                dataStore.acceptIncomingCall(call, contractor: activePro, withQuote: true, quoteDollars: 345)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 14, accent: SiteSightPalette.emerald)
            }
        }
    }

    private func filterChip(title: String, isSelected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if isSelected {
                    Image(systemName: "checkmark")
                        .font(.caption2.weight(.bold))
                }
                Text(title)
            }
        }
        .font(.subheadline.weight(.medium))
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(isSelected ? SiteSightPalette.emerald.opacity(0.14) : SiteSightPalette.frost, in: RoundedRectangle(cornerRadius: 10))
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(isSelected ? SiteSightPalette.emerald.opacity(0.5) : SiteSightPalette.borderMuted, lineWidth: 1)
        )
        .foregroundStyle(isSelected ? SiteSightPalette.deepPine : SiteSightPalette.textPrimary)
    }
}

private extension CrewMemberRecord {
    var bioLine: String {
        specialties.isEmpty
            ? "Verified San Francisco \(primaryTrade.displayName) specialist • \(firstTimeFixPct)% first-time fix."
            : "\(specialties.joined(separator: " • ")) • \(firstTimeFixPct)% first-time fix."
    }
}

struct IncomingCallPingBannerView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    let call: LiveCallSessionRecord

    var body: some View {
        let activePro = dataStore.crewMembers.first(where: {
            ContractorEmailAssigner.normalizeContractorId($0.id) == ContractorEmailAssigner.normalizeContractorId(uiState.activeContractorId)
        }) ?? dataStore.crewMembers.first
        VStack(alignment: .leading, spacing: 8) {
            Label("INCOMING CALL", systemImage: "bell.badge.fill")
                .font(.caption.weight(.bold))
                .foregroundStyle(.yellow)
            Text("\(call.callerName) is calling \(call.contractorName)")
                .font(.headline)
                .foregroundStyle(.white)
            HStack(spacing: 10) {
                Button("Answer") {
                    dataStore.acceptIncomingCall(call, contractor: activePro, withQuote: false)
                }
                .buttonStyle(.borderedProminent)
                .tint(SiteSightPalette.emerald)

                Button("Decline") {
                    dataStore.declineIncomingCall(call, contractor: activePro)
                }
                .buttonStyle(.bordered)
                .tint(.red)
            }
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(red: 0.09, green: 0.24, blue: 0.17), in: RoundedRectangle(cornerRadius: 16))
        .padding(.horizontal)
    }
}

struct InAppAiCallSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(HybridAILogicEngine.self) private var aiEngine
    @Environment(GeminiLiveAudioController.self) private var voiceController

    private enum Phase { case ringing, live, wrappingUp }

    @State private var phase: Phase = .ringing
    @State private var callerTurn = ""
    @State private var isSending = false
    @State private var elapsedSec = 0
    @State private var isMuted = false
    @State private var pulseActive = false
    @State private var notice: String?

    private let brandGreen = SiteSightPalette.emerald

    var body: some View {
        let call = dataStore.activeCustomerCall

        ZStack {
            AuroraBackgroundView(intensity: 0.6)

            if let call {
                VStack(spacing: 16) {
                    HStack {
                        Text(phase == .ringing ? "CALLING" : "AI RECEPTIONIST")
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(brandGreen.opacity(0.12), in: Capsule())
                            .foregroundStyle(brandGreen)
                        Spacer()
                        Text(formatTimer(elapsedSec))
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                            .foregroundStyle(.secondary)
                    }

                    VStack(spacing: 8) {
                        ZStack {
                            Circle()
                                .stroke(brandGreen.opacity(0.35), lineWidth: 2)
                                .frame(width: 104, height: 104)
                                .scaleEffect(pulseActive ? 1.25 : 0.95)
                                .opacity(pulseActive ? 0.1 : 0.8)
                                .animation(.easeOut(duration: 1.4).repeatForever(autoreverses: false), value: pulseActive)
                            Circle()
                                .fill(brandGreen)
                                .frame(width: 84, height: 84)
                            Text(initials(call.contractorName))
                                .font(.title2.weight(.bold))
                                .foregroundStyle(.white)
                        }
                        Text(call.contractorName)
                            .font(.title2.weight(.bold))
                            .foregroundStyle(.primary)
                        if !call.businessName.isEmpty {
                            Text(call.businessName)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        Text(statusLine)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(brandGreen)
                            .multilineTextAlignment(.center)
                    }

                    if let notice {
                        Text(notice)
                            .font(.caption)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                            .foregroundStyle(Color.orange)
                    }

                    ScrollViewReader { proxy in
                        ScrollView {
                            LazyVStack(alignment: .leading, spacing: 8) {
                                ForEach(Array(dataStore.activeCallTranscript.enumerated()), id: \.offset) { index, line in
                                    Text(line)
                                        .font(.callout)
                                        .padding(10)
                                        .frame(maxWidth: .infinity, alignment: line.hasPrefix("You:") ? .trailing : .leading)
                                        .background(
                                            (line.hasPrefix("You:") ? brandGreen.opacity(0.12) : Color.white),
                                            in: RoundedRectangle(cornerRadius: 12)
                                        )
                                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.black.opacity(0.06)))
                                        .id(index)
                                }
                            }
                        }
                        .frame(maxHeight: .infinity)
                        .onChange(of: dataStore.activeCallTranscript.count) { _, count in
                            withAnimation { proxy.scrollTo(count - 1, anchor: .bottom) }
                        }
                    }

                    HStack(spacing: 8) {
                        TextField("Or type what's going on", text: $callerTurn)
                            .textFieldStyle(.roundedBorder)
                            .submitLabel(.send)
                            .onSubmit { submitTypedTurn(call: call) }
                        Button("Send") { submitTypedTurn(call: call) }
                            .buttonStyle(.borderedProminent)
                            .tint(brandGreen)
                            .disabled(isSending || phase != .live)
                    }

                    HStack(spacing: 36) {
                        Button {
                            isMuted.toggle()
                            voiceController.setMicrophoneMuted(isMuted)
                        } label: {
                            VStack(spacing: 4) {
                                Image(systemName: isMuted ? "mic.slash.fill" : "mic.fill")
                                    .font(.headline)
                                    .frame(width: 56, height: 56)
                                    .background(isMuted ? Color.orange.opacity(0.2) : brandGreen.opacity(0.12), in: Circle())
                                    .foregroundStyle(isMuted ? Color.orange : brandGreen)
                                Text(isMuted ? "Unmute" : "Mute")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(phase != .live)

                        Button {
                            Task { await hangUp() }
                        } label: {
                            VStack(spacing: 4) {
                                Image(systemName: "phone.down.fill")
                                    .font(.title2)
                                    .foregroundStyle(.white)
                                    .frame(width: 68, height: 68)
                                    .background(Color.red, in: Circle())
                                Text(phase == .wrappingUp ? "Sending…" : "End")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(phase == .wrappingUp)
                    }
                    .padding(.bottom, 4)
                }
                .padding()
                .task(id: call.id) {
                    await runCall(call)
                }
            } else {
                ProgressView()
                    .onAppear { dismiss() }
            }
        }
        .preferredColorScheme(.light)
        .interactiveDismissDisabled(true)
    }

    private var statusLine: String {
        switch phase {
        case .ringing:
            return "Ringing…"
        case .wrappingUp:
            return "Sending your request…"
        case .live:
            if case .error = voiceController.state {
                return "AI receptionist (text)"
            }
            if voiceController.state == .connecting {
                return "Connecting the AI receptionist…"
            }
            return isMuted ? "Muted · AI receptionist is listening" : "AI receptionist is listening"
        }
    }

    private func receptionistInstruction(for call: LiveCallSessionRecord) -> String {
        let trade = call.trade.displayName.lowercased()
        let business = call.businessName.isEmpty ? "" : " at \(call.businessName)"
        let firstName = call.contractorName.split(separator: " ").first.map(String.init) ?? call.contractorName
        return "You are the AI receptionist answering for \(call.contractorName)\(business), a \(trade) contractor. " +
            "The caller is \(call.callerName). In short spoken turns: ask what is wrong, where it is, and how urgent it is; " +
            "give one safety tip if there is any danger; then tell them \(firstName) gets the request right away and they will see a proposed visit time in chat after they hang up. " +
            "Never ask for or give phone numbers. Do not quote prices."
    }

    private func runCall(_ call: LiveCallSessionRecord) async {
        pulseActive = true
        phase = .ringing
        elapsedSec = 0
        for _ in 0..<2 {
            AudioServicesPlaySystemSound(1151)
            try? await Task.sleep(for: .seconds(1.5))
            if Task.isCancelled || dataStore.activeCustomerCall?.id != call.id { return }
        }
        phase = .live
        await voiceController.startReceptionistCall(
            instruction: receptionistInstruction(for: call),
            openingCue: "The call just connected. Greet \(call.callerName) as \(call.contractorName)'s receptionist and ask what is going on.",
            onCallerText: { text in dataStore.appendCallTranscript(role: "customer", text: text) },
            onAiText: { text in dataStore.appendCallTranscript(role: "ai", text: text) }
        )
        if case let .error(message) = voiceController.state {
            notice = "\(message) You can type instead and the AI receptionist will reply."
            let greeting = "Hi \(call.callerName.split(separator: " ").first.map(String.init) ?? "there"), this is \(call.contractorName.split(separator: " ").first.map(String.init) ?? call.contractorName)'s AI receptionist. What's going on?"
            dataStore.appendCallTranscript(role: "ai", text: greeting)
            AppleCallSpeechSpeaker.shared.speak(greeting, muted: false)
        }
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(1))
            elapsedSec += 1
        }
    }

    private func submitTypedTurn(call: LiveCallSessionRecord) {
        let message = callerTurn.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty, phase == .live else { return }
        callerTurn = ""
        dataStore.appendCallTranscript(role: "customer", text: message)
        if voiceController.isLiveAudio {
            Task { await voiceController.sendCallerText(message) }
            return
        }
        Task { await replyWithoutLiveVoice(to: message, call: call) }
    }

    private func replyWithoutLiveVoice(to message: String, call: LiveCallSessionRecord) async {
        isSending = true
        defer { isSending = false }
        let firstName = call.contractorName.split(separator: " ").first.map(String.init) ?? call.contractorName
        let reply: String
        do {
            let (assessment, _) = try await aiEngine.triageRequest(
                description: dataStore.activeCallerWords.joined(separator: " "),
                mode: uiState.selectedMode,
                isOnline: dataStore.effectiveIsOnline
            )
            reply = "Got it: \(assessment.summary) \(assessment.recommendedNextStep) I've sent this to \(firstName); you'll see a proposed time in chat when you hang up."
        } catch {
            notice = "AI unavailable: \(error.localizedDescription)"
            reply = "Thanks, I've noted that for \(firstName). Anything else I should tell them?"
        }
        dataStore.appendCallTranscript(role: "ai", text: reply)
        AppleCallSpeechSpeaker.shared.speak(reply, muted: isMuted)
    }

    private func hangUp() async {
        guard phase != .wrappingUp else { return }
        phase = .wrappingUp
        AppleCallSpeechSpeaker.shared.stop()
        voiceController.stopSession()
        let words = dataStore.activeCallerWords
        var summary: String?
        var urgency = "routine"
        if !words.isEmpty {
            let engine = aiEngine
            let mode = uiState.selectedMode
            let online = dataStore.effectiveIsOnline
            let description = words.joined(separator: " / ")
            let summaryTask = Task { @MainActor () -> (String, String)? in
                guard let result = try? await engine.triageRequest(description: description, mode: mode, isOnline: online) else {
                    return nil
                }
                return (result.assessment.summary, result.assessment.urgency.rawValue)
            }
            let timeoutTask = Task { @MainActor in
                try? await Task.sleep(for: .seconds(10))
                summaryTask.cancel()
            }
            let summarized = await summaryTask.value
            timeoutTask.cancel()
            if let summarized {
                summary = summarized.0
                urgency = summarized.1
            }
        }
        dataStore.finishCustomerCall(summary: summary, urgency: urgency)
        dismiss()
    }
}

struct ContractorIncomingAndActiveCallView: View {
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    let call: LiveCallSessionRecord
    let isRinging: Bool
    @State private var elapsedSec = 0

    var body: some View {
        let activePro = dataStore.crewMembers.first(where: {
            ContractorEmailAssigner.normalizeContractorId($0.id) == ContractorEmailAssigner.normalizeContractorId(uiState.activeContractorId)
        }) ?? dataStore.crewMembers.first

        ZStack {
            LinearGradient(
                colors: [Color(red: 0.06, green: 0.21, blue: 0.16), Color(red: 0.03, green: 0.07, blue: 0.08)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            VStack(spacing: 18) {
                HStack {
                    Text(isRinging ? "INCOMING CALL" : "CONNECTED")
                        .font(.caption2.weight(.bold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.12), in: Capsule())
                        .foregroundStyle(SiteSightPalette.emerald)
                    Spacer()
                    Text(isRinging ? "RINGING" : formatTimer(elapsedSec))
                        .font(.subheadline.weight(.bold).monospacedDigit())
                        .foregroundStyle(.white)
                }

                Spacer()

                VStack(spacing: 8) {
                    Circle()
                        .fill(SiteSightPalette.emerald.opacity(0.85))
                        .frame(width: 84, height: 84)
                        .overlay {
                            Text(initials(call.callerName))
                                .font(.title.weight(.bold))
                                .foregroundStyle(.white)
                        }
                    Text(call.callerName)
                        .font(.title.weight(.bold))
                        .foregroundStyle(.white)
                    Text("\(call.callerPhone) • San Francisco \(call.trade.displayName)")
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.75))
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("AI SUMMARY • \(call.urgency.uppercased())")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.yellow)
                    Text(call.aiSummary)
                        .font(.subheadline)
                        .foregroundStyle(.white)
                    if !call.transcriptPreview.isEmpty {
                        Text(call.transcriptPreview)
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.75))
                    }
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 16))

                if !isRinging {
                    HStack(spacing: 10) {
                        ForEach([225, 345, 520], id: \.self) { amt in
                            Button("Quote $\(amt)") {
                                dataStore.acceptIncomingCall(call, contractor: activePro, withQuote: true, quoteDollars: amt)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(SiteSightPalette.emerald)
                        }
                    }
                }

                Spacer()

                HStack(spacing: 48) {
                    if isRinging {
                        Button {
                            dataStore.declineIncomingCall(call, contractor: activePro)
                        } label: {
                            Image(systemName: "phone.down.fill")
                                .font(.title2)
                                .foregroundStyle(.white)
                                .frame(width: 68, height: 68)
                                .background(Color.red, in: Circle())
                        }
                        Button {
                            dataStore.acceptIncomingCall(call, contractor: activePro, withQuote: false)
                        } label: {
                            Image(systemName: "phone.fill")
                                .font(.title2)
                                .foregroundStyle(.white)
                                .frame(width: 68, height: 68)
                                .background(SiteSightPalette.emerald, in: Circle())
                        }
                    } else {
                        Button {
                            dataStore.clearContractorCall()
                        } label: {
                            Image(systemName: "phone.down.fill")
                                .font(.title2)
                                .foregroundStyle(.white)
                                .frame(width: 68, height: 68)
                                .background(Color.red, in: Circle())
                        }
                    }
                }
                .padding(.bottom, 12)
            }
            .padding()
        }
        .preferredColorScheme(.dark)
        .task(id: "\(call.id)-\(isRinging)") {
            if isRinging {
                while !Task.isCancelled {
                    AudioServicesPlaySystemSound(1007)
                    try? await Task.sleep(for: .seconds(2.8))
                }
            } else {
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(1))
                    elapsedSec += 1
                }
            }
        }
    }
}

private func initials(_ name: String) -> String {
    name.split(separator: " ").compactMap(\.first).map(String.init).joined()
}

private func formatTimer(_ sec: Int) -> String {
    String(format: "%02d:%02d", sec / 60, sec % 60)
}
