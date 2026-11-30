# SiteSight — iOS / iPadOS / macOS (`apple/`)

Swift 6 + SwiftUI.
- **On-device:** Apple **Foundation Models** (`SystemLanguageModel.default`).
- **Cloud:** `FirebaseAILogic` (Gemini, Gemini Live, Gemini TTS).
- **Firebase:** Firestore with offline persistence, Auth (Google Sign-In, developer PIN accounts), App Check (App Attest, debug provider in Debug builds), Remote Config, Storage.

## Download
An unsigned `.ipa` of the current build is at https://storage.googleapis.com/sitesight-51fe4-downloads/SiteSight-Hybrid-iOS.ipa for developer install. How to rebuild and upload it: [`../agent_docs/04_Execution_Timeline.md`](../agent_docs/04_Execution_Timeline.md) §3.

## Build and run on an iPhone
Requires full Xcode (the Command Line Tools alone can't expand SwiftUI macros) and `xcodegen`.
```sh
cp SiteSight/GoogleService-Info.example.plist SiteSight/GoogleService-Info.plist   # or the real file (git-ignored)
xcodegen generate && open SiteSight.xcodeproj    # scheme SiteSight-iOS; set your Team in Signing
```
For command-line build, install and console logs, see [`../agent_docs/04_Execution_Timeline.md`](../agent_docs/04_Execution_Timeline.md) §2.

## Layout
- `Sources/SiteSightCore/`: pure Foundation (models, routing policy, privacy scrubber, calendar, dev accounts). It must not import SwiftUI, UIKit, AppKit or Firebase. Verify it without Xcode:
  ```sh
  swiftc -warnings-as-errors Sources/SiteSightCore/*.swift scripts/verify-core.swift -o /tmp/verify && /tmp/verify
  ```
- `Sources/SiteSightApp/`: the app.
  - `AdaptiveRootView` and `SiteSightAppleApp` (tabs)
  - screens
  - `FirestoreDataStore` / `ClientFlowAppleStore` (data)
  - `HybridAILogicEngine` (AI)
  - `GeminiLiveAudioController` (Live voice: receptionist, coach)
  - `GeminiVoiceReader` (TTS)
  - `AndroidStyleKit` (shared theme)

Audio, camera and permission callbacks must be built in `nonisolated` factories (Swift 6 runtime isolation checks). See [`../AGENTS.md`](../AGENTS.md).
