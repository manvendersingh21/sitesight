import SiteSightCore
import SwiftUI

/// Contractor Bills tab, same as Android: pick a customer, add lines, send.
struct BillsView: View {
    @Environment(ClientFlowAppleStore.self) private var store

    private struct Line: Identifiable {
        let id = UUID()
        var label = ""
        var qty = "1"
        var price = ""
    }

    @State private var selectedThreadId: String?
    @State private var lines: [Line] = [Line()]
    @State private var notes = ""
    @State private var sentNote: String?

    private var selectedThread: ClientChatThread? {
        store.threads.first { $0.threadId == selectedThreadId }
    }

    private func cents(_ text: String) -> Int {
        let clean = text.replacingOccurrences(of: "$", with: "").replacingOccurrences(of: ",", with: "").trimmingCharacters(in: .whitespaces)
        return Int(((Double(clean) ?? 0) * 100).rounded())
    }

    private func qty(_ text: String) -> Double { Double(text.trimmingCharacters(in: .whitespaces)) ?? 0 }

    private var totalCents: Int {
        lines.reduce(0) { $0 + Int((qty($1.qty) * Double(cents($1.price))).rounded()) }
    }

    private var canSend: Bool {
        selectedThread != nil && lines.contains { !$0.label.trimmingCharacters(in: .whitespaces).isEmpty && cents($0.price) > 0 }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("New bill")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(SiteSightPalette.textPrimary)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Customer")
                        .font(.headline)
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    if store.threads.isEmpty {
                        Text("No customers yet. Customers appear here after they call or message you.")
                            .font(.subheadline)
                            .foregroundStyle(SiteSightPalette.textSecondary)
                    } else {
                        Picker("Customer", selection: $selectedThreadId) {
                            Text("Choose a customer").tag(String?.none)
                            ForEach(store.threads) { thread in
                                Text(thread.customerName.isEmpty ? thread.customerEmail : thread.customerName)
                                    .tag(Optional(thread.threadId))
                            }
                        }
                        .pickerStyle(.menu)
                        .tint(SiteSightPalette.emerald)
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Items")
                        .font(.headline)
                        .foregroundStyle(SiteSightPalette.textPrimary)
                    ForEach($lines) { $line in
                        HStack(spacing: 8) {
                            TextField("Item (e.g. Labor)", text: $line.label)
                                .textFieldStyle(.roundedBorder)
                            TextField("Qty", text: $line.qty)
                                .textFieldStyle(.roundedBorder)
                                .frame(width: 52)
                                #if os(iOS)
                                .keyboardType(.decimalPad)
                                #endif
                            TextField("$ Price", text: $line.price)
                                .textFieldStyle(.roundedBorder)
                                .frame(width: 84)
                                #if os(iOS)
                                .keyboardType(.decimalPad)
                                #endif
                            if lines.count > 1 {
                                Button {
                                    lines.removeAll { $0.id == line.id }
                                } label: {
                                    Image(systemName: "minus.circle.fill").foregroundStyle(.red)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Remove item")
                            }
                        }
                    }
                    Button {
                        lines.append(Line())
                    } label: {
                        Label("Add item", systemImage: "plus.circle.fill")
                    }
                    .buttonStyle(OutlineAccentButtonStyle(color: SiteSightPalette.emerald))

                    TextField("Note for the customer (optional)", text: $notes)
                        .textFieldStyle(.roundedBorder)

                    HStack {
                        Text("Total")
                            .font(.title3.weight(.bold))
                        Spacer()
                        Text(String(format: "$%.2f", Double(totalCents) / 100))
                            .font(.title3.weight(.bold))
                    }
                    .foregroundStyle(SiteSightPalette.textPrimary)

                    Button {
                        guard let thread = selectedThread else { return }
                        let sent = store.sendBill(
                            thread: thread,
                            lines: lines.map { (label: $0.label, qty: qty($0.qty), unitCents: cents($0.price)) },
                            notes: notes
                        )
                        guard sent > 0 else { return }
                        let who = thread.customerName.isEmpty ? thread.customerEmail : thread.customerName
                        sentNote = "Bill for \(String(format: "$%.2f", Double(sent) / 100)) sent to \(who). It shows in their chat."
                        lines = [Line()]
                        notes = ""
                    } label: {
                        Label("Send bill", systemImage: "paperplane.fill")
                    }
                    .buttonStyle(GradientButtonStyle())
                    .disabled(!canSend)

                    if let sentNote {
                        Label(sentNote, systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(SiteSightPalette.emerald)
                    }
                    if let error = store.lastError {
                        Text(error).font(.subheadline).foregroundStyle(.red)
                    }
                }
                .padding()
                .frostedSurface(cornerRadius: 16, accent: SiteSightPalette.emerald)
            }
            .padding()
        }
        .navigationTitle("Bills")
    }
}
