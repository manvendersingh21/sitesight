# SiteSight — Build, Test, Deploy & Current Status

## 1. Environment (macOS dev machine)
| Need | Where / how |
|---|---|
| Node | Node 22+ (CI uses 22). `desktop/` and `chrome-extension/` reuse `web/node_modules` via a symlink (`ln -sfn ../web/node_modules node_modules`). |
| Firebase config | `node scripts/configure-firebase.mjs` writes git-ignored `web/.env.local`, `desktop/.env.local`, `chrome-extension/.env.local`, `android/app/google-services.json`, `apple/SiteSight/GoogleService-Info.plist`. `VITE_FIREBASE_AUTH_DOMAIN` **must** be `sitesight-51fe4.web.app`. |
| Android | JDK 21 (`export JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home`) and Android SDK at `~/Library/Android/sdk` (`ANDROID_HOME`; `android/local.properties` is git-ignored). Gradle 8.11.1 wrapper. |
| iPhone | Full Xcode (not just Command Line Tools), `xcodegen`, an Apple ID in Xcode → Settings → Accounts. A free personal team means installs expire after 7 days. |
| Firebase CLI | `npx firebase-tools …` (not installed globally). `gcloud` is authenticated as the project owner for the downloads bucket. |

## 2. Build & test
```sh
# Everything (lint, feature map, Firebase rules checks, formal proofs report, property tests,
# UI fuzzer, web/desktop/extension check+test+build, Playwright e2e). Writes verification/FACTORY_VERIFICATION_REPORT.json
node tools/sitesight-factory.mjs verify-all

# Web
cd web && npm run check && npm test && npm run build      # unit tests: vitest
npm run test:property                                     # fast-check over production code
# e2e: run through the factory (it builds with EMPTY Firebase env so tests never touch production);
# running `npm run test:e2e` directly would serve a dist built from .env.local.

# Desktop / extension
cd desktop && npm run check && npm test && npm run build
cd chrome-extension && npm run check && npm test && npm run build   # load chrome-extension/dist unpacked

# Android (unit tests + debug APK); add SITESIGHT_DEBUG_KEYSTORE=~/.sitesight-android-debug.keystore
# to sign with the shared key so the APK installs over the published one
cd android && ./gradlew --no-daemon assembleDebug testDebugUnitTest

# iPhone: build, install, launch on a connected device
cd apple && xcodegen generate
xcodebuild -project SiteSight.xcodeproj -scheme SiteSight-iOS -configuration Debug \
  -destination 'id=<device-udid>' -allowProvisioningUpdates DEVELOPMENT_TEAM=<your-team-id> CODE_SIGN_STYLE=Automatic build
xcrun devicectl device install app --device <device-udid> <DerivedData>/Build/Products/Debug-iphoneos/SiteSight-iOS.app
xcrun devicectl device process launch --console --device <device-udid> com.sitesight.hybrid   # --console streams print() logs
# Pure core checks without Xcode:
swiftc -warnings-as-errors apple/Sources/SiteSightCore/*.swift apple/scripts/verify-core.swift -o /tmp/verify && /tmp/verify
```
Verification layers:
- `verification/formal/HybridProofs.lean` (9 theorems), `prove_invariants.py` (Z3, 12 checks) and `HybridDispatch.tla` (TLC, 389,200 states) **specify** the routing and pricing rules.
- `verification/property/*.test.ts` (19 properties) checks the **production TypeScript** against the same rules.
- The factory reads the cached `verification/formal/PROOF_REPORT.json` unless TLC (`/tmp/tla2tools.jar` + Java) and Lean (`/tmp/elan`) are present.

## 3. Deploy (all manual; hosted CI is blocked)
GitHub Actions has failed within seconds on every run since 2026-11-26 because of an account billing block. The workflows in `.github/workflows/` (CI, Hosting deploy, APK/IPA upload) are correct but don't run, so do these by hand:
1. **Website:** `cd web && npm run build` (uses `.env.local`). Check that `dist/assets/index-*.js` contains `sitesight-51fe4.web.app` and **not** `firebaseapp.com`, or Google sign-in breaks. Then run `npx firebase-tools deploy --only hosting --project sitesight-51fe4`.
2. **Android download:** build signed with the shared keystore (above), then:
   ```sh
   gcloud storage cp android/app/build/outputs/apk/debug/app-debug.apk gs://sitesight-51fe4-downloads/SiteSight-Hybrid.apk --content-type=application/vnd.android.package-archive --cache-control="no-cache, max-age=0"
   ```
3. **Firestore rules:** `npx firebase-tools deploy --only firestore:rules --project sitesight-51fe4`. Only do this after **Anonymous** sign-in is enabled (Firebase console → Authentication → Sign-in method); otherwise judge-demo writes fail.
4. **iPhone download (unsigned `.ipa` for developer install):**
   ```sh
   cd apple && xcodebuild -project SiteSight.xcodeproj -scheme SiteSight-iOS -configuration Release -destination 'generic/platform=iOS' \
     -derivedDataPath /tmp/ddrel CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
   mkdir -p /tmp/ipa/Payload && cp -R /tmp/ddrel/Build/Products/Release-iphoneos/SiteSight-iOS.app /tmp/ipa/Payload/ && (cd /tmp/ipa && zip -qry SiteSight-Hybrid-iOS.ipa Payload)
   gcloud storage cp /tmp/ipa/SiteSight-Hybrid-iOS.ipa gs://sitesight-51fe4-downloads/SiteSight-Hybrid-iOS.ipa --content-type=application/octet-stream --cache-control="no-cache, max-age=0"
   ```
   The Apple account is a free personal team, so there is no TestFlight or signed public build.

## 4. Status (2026-11-30)
- `main` holds everything. The repo is public: https://github.com/manvendersingh21/sitesight
- **Live:**
  - website with the Christmas theme, Santa, Live coach and Listen
  - Android APK and unsigned iPhone `.ipa` in the downloads bucket (https://sitesight-51fe4.web.app/downloads/)
  - Tech Help on web, Android and iPhone: on-device first with real `ON_DEVICE` / `IN_CLOUD` labels
  - 1-click judge demo: customer on web/Android/iPhone, contractor (`leo`) on Android/iPhone
- **Last local verification:** `verify-all` 8/8, web 91 unit tests, Playwright 9 specs, Android `assembleDebug testDebugUnitTest` passing, iPhone Xcode build passing.

## 5. Known gaps (honest list)
- **iPhone:**
  - No direct person-to-person calls (no WebRTC); *Call <name>* reaches the AI receptionist.
  - In chat: no AI-draft mode, no call or bill buttons, no dictation.
  - Bills are linked to the customer chat only (Android can also link a bill to a call or visit).
- **Hybrid AI Lab** is not reachable on any platform; contractor Tech Help is the hybrid-AI showcase.
- **Not yet tried live:**
  - Gemini TTS (`gemini-2.5-flash-preview-tts`) has a device-voice fallback.
  - Android Live coach and Listen pass build and unit tests but haven't been run on a phone.
- **Deployment:** the Firestore rules in the repo are not deployed yet (see §3). App Check has no web site key and enforcement is off.
- **Theme:** `desktop/` and `chrome-extension/` still use the original palette (no Christmas theme).
- **Not built:** real payments. Bills have no in-app payment, and quotes use Google Pay `TEST` only.
- **Dead code:** `web/src/Dashboard.tsx`, `CustomerPortal.tsx` and `conciergeMatcher.ts` are only used by tests; `HybridLabDrawer.tsx`, `VoiceAgentDock.tsx` and `RequestForm.tsx` are no longer mounted.
- **Submission:** the demo video link is still a placeholder in `README.md` and `DEVPOST_SUBMISSION.md`.

## 6. Gotchas that cost time before
- **Swift 6 isolation:** AVFoundation and Speech call mic taps, camera frames, player completions and permission handlers on their own threads. A closure created inside a `@MainActor` type traps (`EXC_BREAKPOINT` in `dispatch_assert_queue`). Build them in `nonisolated static` factories. Get the crash report with `xcrun devicectl device copy from --domain-type systemCrashLogs`.
- **iPhone call audio:** route to the speaker **before** `engine.start()`. Changing the route afterwards stops the player. Voice-processing I/O makes playback near-silent. The app pauses the mic while Gemini speaks (half duplex).
- **Contractor ids:** `crew-leo` (Swift core) vs `crew_leo` (Firestore). Always normalize. Developer sign-in on iPhone merges `assigned_email` into `contractors/crew_<handle>`; nameless docs fall back to the built-in profile.
- **Vite env:** values in `process.env` override `.env.local`. The factory relies on this to build e2e bundles with empty Firebase config.
- **Disk space:** Xcode DerivedData, Gradle caches and Playwright browsers fill the disk fast. When the disk is full, even shell commands fail.
