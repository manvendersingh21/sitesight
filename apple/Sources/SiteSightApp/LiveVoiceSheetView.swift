import SiteSightCore
import SwiftUI

/// Interactive sheet for Gemini Live bidirectional audio dispatch and offline Speech + Apple Intelligence fallback.
struct LiveVoiceSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppUIState.self) private var uiState
    @Environment(FirestoreDataStore.self) private var dataStore
    @Environment(GeminiLiveAudioController.self) private var voiceController

    @State private var quickTextTurn = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                VStack(spacing: 10) {
                    Image(systemName: voiceController.state.isActive ? "waveform.circle.fill" : "mic.circle.fill")
                        .font(.system(size: 56))
                        .foregroundStyle(voiceController.state == .liveGemini ? SiteSightPalette.violet : .orange)
                        .symbolEffect(.pulse, isActive: voiceController.state.isActive)

                    Text(voiceController.statusHeadline)
                        .font(.headline)
                        .multilineTextAlignment(.center)

                    Text(dataStore.effectiveIsOnline && uiState.selectedMode != .onlyOnDevice
                        ? "Streaming 16kHz PCM mic → Gemini Live 24kHz PCM audio"
                        : "Dead-Zone Fallback: On-Device Speech + Apple SystemLanguageModel.default + AVSpeechSynthesizer")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding()
                .frame(maxWidth: .infinity)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))

                HStack(spacing: 12) {
                    if voiceController.state.isActive {
                        Button(role: .destructive) {
                            voiceController.stopSession()
                        } label: {
                            Label("End Live Voice", systemImage: "stop.circle.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                    } else {
                        Button {
                            Task {
                                await voiceController.startSession(
                                    isOnline: dataStore.effectiveIsOnline,
                                    mode: uiState.selectedMode
                                )
                            }
                        } label: {
                            Label("Start Voice Dispatch", systemImage: "play.circle.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(SiteSightPalette.violet)
                    }
                }

                HStack {
                    TextField("Send text prompt to active voice session...", text: $quickTextTurn)
                        .textFieldStyle(.roundedBorder)
                    Button("Send") {
                        let text = quickTextTurn
                        quickTextTurn = ""
                        Task { await voiceController.sendTextPrompt(text) }
                    }
                    .buttonStyle(.bordered)
                    .disabled(quickTextTurn.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }

                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(voiceController.transcriptLog.enumerated()), id: \.offset) { _, line in
                            Text(line)
                                .font(.caption)
                                .padding(8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
                .frame(minHeight: 160)
            }
            .padding()
            .navigationTitle("SiteSight Live Voice")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") {
                        voiceController.stopSession()
                        dismiss()
                    }
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 420, minHeight: 460)
        #endif
    }
}
