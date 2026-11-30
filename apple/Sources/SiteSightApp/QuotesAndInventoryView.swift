import SiteSightCore
import SwiftUI

/// Good/Better/Best quote approvals, autonomous crew recommendation, and truck stock inventory synced with Cloud Firestore.
struct QuotesAndInventoryView: View {
    @Environment(FirestoreDataStore.self) private var dataStore
    @State private var selectedTiers: [String: QuoteTier] = [:]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                quotesSection
                inventorySection
            }
            .padding()
        }
        .navigationTitle("Quotes & Inventory")
    }

    private var quotesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Good / Better / Best Quotes (\(dataStore.quotes.count))")
                .font(.headline)

            ForEach(dataStore.quotes) { quote in
                quoteCard(for: quote)
            }
        }
    }

    private func tierBinding(for quote: QuoteRecord) -> Binding<QuoteTier> {
        Binding(
            get: { selectedTiers[quote.id] ?? quote.selectedTier },
            set: { selectedTiers[quote.id] = $0 }
        )
    }

    private func quoteCard(for quote: QuoteRecord) -> some View {
        let tiers = buildQuoteTiers(for: quote)
        let currentTier = selectedTiers[quote.id] ?? quote.selectedTier
        let activeOption = tiers.first(where: { $0.tier == currentTier }) ?? tiers[1]
        let rankedCrew = rankCrewMembers(
            dataStore.crewMembers,
            requiredTrade: quote.serviceType,
            urgency: .urgent,
            requiredSkus: quote.parts.map(\.sku)
        )
        let topCrew = rankedCrew.first
        let isApprovedForActiveTier = quote.status == "approved" && quote.selectedTier == activeOption.tier

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label(quote.customerName, systemImage: quote.serviceType.symbolName)
                    .font(.subheadline.weight(.semibold))
                Spacer()
                if quote.hasPendingWrites {
                    Label("Pending Sync", systemImage: "clock.arrow.circlepath")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.orange)
                }
                Text(formatCentsUSD(activeOption.totalCents))
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(SiteSightPalette.violet)
                Text(quote.status.replacingOccurrences(of: "_", with: " ").capitalized)
                    .font(.caption.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background((quote.status == "approved" ? SiteSightPalette.emerald : SiteSightPalette.violet).opacity(0.15), in: Capsule())
            }

            Text(quote.description)
                .font(.caption)
                .foregroundStyle(.secondary)

            if let topCrew {
                VStack(alignment: .leading, spacing: 3) {
                    Label(
                        "\(topCrew.badgeLabel) • Score \(topCrew.score)",
                        systemImage: "person.badge.shield.checkmark.fill"
                    )
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SiteSightPalette.emerald)

                    Text(topCrew.rationale)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(8)
                .background(SiteSightPalette.emerald.opacity(0.10), in: RoundedRectangle(cornerRadius: 10))
            }

            Picker("Quote Tier", selection: tierBinding(for: quote)) {
                ForEach(tiers) { option in
                    Text(
                        option.isRecommended
                            ? "\(option.tier.displayName) ★ \(formatCentsUSD(option.totalCents))"
                            : "\(option.tier.displayName) \(formatCentsUSD(option.totalCents))"
                    )
                    .tag(option.tier)
                }
            }
            .pickerStyle(.segmented)

            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(activeOption.title)
                        .font(.caption.weight(.bold))
                    Spacer()
                    Text(activeOption.badge)
                        .font(.caption2.weight(.bold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(SiteSightPalette.violet.opacity(0.14), in: Capsule())
                }
                Text("Labor \(formatCentsUSD(activeOption.laborCents)) • Parts \(formatCentsUSD(activeOption.partsCents)) • \(activeOption.warranty)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Text(activeOption.summary)
                    .font(.caption)
            }
            .padding(10)
            .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 10))

            HStack(spacing: 10) {
                ForEach(tiers) { option in
                    tierButton(
                        quote: quote,
                        option: option,
                        isSelectedTier: option.tier == activeOption.tier
                    )
                }
            }

            Button {
                selectedTiers[quote.id] = activeOption.tier
                dataStore.approveQuote(
                    quote,
                    tier: activeOption.tier,
                    totalCents: activeOption.totalCents,
                    recommendedCrewId: topCrew?.member.id
                )
            } label: {
                Label(
                    isApprovedForActiveTier
                        ? "Approved \(activeOption.tier.displayName) (\(formatCentsUSD(activeOption.totalCents)))"
                        : "Approve \(activeOption.tier.displayName) Tier (\(formatCentsUSD(activeOption.totalCents)))",
                    systemImage: isApprovedForActiveTier ? "checkmark.seal.fill" : "checkmark.circle.fill"
                )
                .font(.subheadline.weight(.semibold))
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(isApprovedForActiveTier ? SiteSightPalette.emerald : SiteSightPalette.violet)
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func tierButton(quote: QuoteRecord, option: QuoteTierOption, isSelectedTier: Bool) -> some View {
        let isApprovedTier = quote.selectedTier == option.tier && quote.status == "approved"
        return Button {
            selectedTiers[quote.id] = option.tier
        } label: {
            VStack(spacing: 2) {
                Text(option.isRecommended ? "\(option.tier.displayName) ★" : option.tier.displayName)
                    .font(.caption2.weight(.semibold))
                Text(formatCentsUSD(option.totalCents))
                    .font(.subheadline.weight(.bold))
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
        .buttonStyle(.borderedProminent)
        .tint(isApprovedTier ? SiteSightPalette.emerald : (isSelectedTier ? SiteSightPalette.violet : .secondary.opacity(0.45)))
    }

    private var inventorySection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Truck Stock Inventory (\(dataStore.inventory.count))")
                .font(.headline)

            ForEach(dataStore.inventory) { item in
                HStack(spacing: 12) {
                    Image(systemName: item.serviceType.symbolName)
                        .foregroundStyle(SiteSightPalette.violet)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name)
                            .font(.subheadline.weight(.semibold))
                        Text("SKU: \(item.sku) • \(formatCentsUSD(item.unitPriceCents))")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()

                    if item.hasPendingWrites {
                        Image(systemName: "icloud.and.arrow.up")
                            .foregroundStyle(.orange)
                    }

                    HStack(spacing: 8) {
                        Button {
                            dataStore.adjustInventory(item, delta: -1)
                        } label: {
                            Image(systemName: "minus.circle.fill")
                        }
                        .buttonStyle(.plain)

                        Text("\(item.quantity)")
                            .font(.headline.monospacedDigit())
                            .frame(minWidth: 26)
                            .foregroundStyle(item.quantity <= item.reorderThreshold ? .orange : .primary)

                        Button {
                            dataStore.adjustInventory(item, delta: 1)
                        } label: {
                            Image(systemName: "plus.circle.fill")
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(12)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }
}
