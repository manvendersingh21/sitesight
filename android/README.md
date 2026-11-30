# SiteSight — Android (`android/`)

Kotlin + Jetpack Compose (Material 3), `minSdk 26`, SDK 35, package `com.sitesight.hybrid`.
- **AI:** `firebase-ai` 18.1.0 + `firebase-ai-ondevice` 16.0.0-beta07 (Gemini Nano via AICore), Gemini Live, Gemini TTS.
- **Firebase:** Firestore with offline persistence, Auth, App Check (Play Integrity, debug in debug builds), Remote Config, Storage.
- **Calls and camera:** WebRTC for direct calls, CameraX for Live coach.

## Build
```sh
export JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk          # android/local.properties: sdk.dir=...
cp app/google-services.example.json app/google-services.json   # or the real file (git-ignored)
./gradlew --no-daemon assembleDebug testDebugUnitTest
```
Set `SITESIGHT_DEBUG_KEYSTORE=~/.sitesight-android-debug.keystore` to sign with the shared key, so the APK installs over the published one at `gs://sitesight-51fe4-downloads/SiteSight-Hybrid.apk`.

## Layout
- `ui/` holds the screens, `MainActivity` (nav) and `SiteSightViewModel` (all state).
- `ai/` holds the hybrid models and the AICore on-device status/download.
- `voice/` holds Gemini Live (receptionist, dispatcher, Live coach), TTS, WebRTC and call tones.
- `data/` holds the Firestore repository and client-flow store.
- `model/` holds the wire formats shared with web and iOS.

Code map and flows: [`../agent_docs/02_System_Architecture.md`](../agent_docs/02_System_Architecture.md), [`../agent_docs/03_Agent_Workflows.md`](../agent_docs/03_Agent_Workflows.md).
