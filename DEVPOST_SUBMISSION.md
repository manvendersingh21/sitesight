# SiteSight — `#BuildHybridAI 2026` Devpost Submission Kit

## Project Title & Tagline
**SiteSight Hybrid AI** — *An on-device-first AI front desk and field assistant for home-service contractors, on Web + Chrome Extension, Android (AICore), and iOS (Foundation Models + Firebase AI Logic).*

**Demo video (≤ 3 min):** <!-- TODO: INSERT PUBLIC YOUTUBE DEMO URL -->
**Try it:** https://sitesight-51fe4.web.app/app → customers: **1-Click Judge Demo Sign-In** (no personal Google account needed); contractors: developer login `leo` / PIN `0000` (see `DEV-LOGINS.md`). Android APK and unsigned iPhone `.ipa`: https://sitesight-51fe4.web.app/downloads/. Step-by-step guide: [`TESTING.md`](TESTING.md).

---

## Eligible Platforms
1. **Web + Chrome Extension** (`web/`, `chrome-extension/`): `firebase/ai` hybrid models with Gemini Nano through the Chrome Prompt API, Cloud Gemini fallback, and Gemini Live voice.
2. **Android** (`android/`): Kotlin + Jetpack Compose with `firebase-ai:18.1.0` and `firebase-ai-ondevice:16.0.0-beta07` (Gemini Nano through AICore) plus `liveModel` voice.
3. **iOS** (`apple/`): SwiftUI with Apple `FoundationModels` (`SystemLanguageModel.default` in `LanguageModelSession`) on-device and `FirebaseAILogic` for cloud escalation (`generativeModel`, and `geminiLanguageModel(name:)` inside the same `LanguageModelSession` when built with the Swift 6.4 toolchain for iOS 27).

Bonus, not separate tracks: `desktop/` is the dispatcher workstation as a Chrome PWA web view on the same `firebase/ai` engine, and the Swift multiplatform target also runs on macOS.

### Enable on-device Gemini in Chrome
1. `chrome://flags/#optimization-guide-on-device-model` → **Enabled BypassPerfRequirement**
2. `chrome://flags/#prompt-api-for-gemini-nano` → **Enabled**
3. Chrome Canary: `chrome://flags` → search **"Gemma 4 for Built-in AI"** → **Enabled**
4. Relaunch, sign in as a contractor (developer login, PIN `0000`), open **Tech Help** and ask a text question; the answer is labeled `ON_DEVICE · Gemini Nano`. Without the flags every feature still works through Cloud Gemini, and the badge honestly shows `IN_CLOUD`.

---

## Value Proposition
Home emergencies (gas odors, sparking panels, burst water heaters) and technician field work (basements, crawlspaces, storm outages) often happen with weak or no signal, and customer messages carry gate codes, keypad PINs, and Wi-Fi passwords.

- **Private, $0 on-device inference first**: Gemini Nano in Chrome and Android AICore, Apple Foundation Models on iPhone. Secrets are scrubbed locally before any prompt leaves the device.
- **Cloud escalation only when needed**: long or multi-section manuals (`> 1,200` chars or `>= 3` sections, the same rule proved in Lean), photo diagnosis, and Gemini Live voice go to Cloud Gemini through Firebase AI Logic.
- **Dead-Zone mode**: with no connectivity (or **Simulate Dead-Zone**), every call is `ONLY_ON_DEVICE`, long manuals are chunked and summarized locally, and Firestore queues writes in `persistentLocalCache` until the signal returns.

---

## What Was Built
1. **Hybrid router across platforms**: PII scrub → `InferenceMode` router → on-device or cloud, with the real `inferenceSource` recorded for every call.
2. **SiteSight Live**: Gemini Live voice receptionist with Firestore tool calling (`create_service_request`, `book_service_visit`, `check_truck_inventory`, `log_field_tech_note`). Every tool call in a turn runs, and the caller/Gemini transcript streams into the dock.
3. **Contractor workflow**: AI-answered calls become requests and bookings, in-app chat, bills, and Good/Better/Best quotes paid through **Google Pay (`TEST`)**.
4. **Chrome Extension**: clips leads and supplier SKUs from Gmail and supplier sites with Gemini Nano, with an offline queue and batch Firestore sync.
5. **Judge presets that never fake results**: one-click scenarios run real Firebase AI Logic calls (`PREFER_ON_DEVICE`; strict `ONLY_ON_DEVICE` in Dead-Zone). Failures show the real error and write no telemetry.

---

## How Firebase Products Work Together
- **Firebase AI Logic**: the only AI SDK on every platform (`PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, `PREFER_IN_CLOUD`, `ONLY_IN_CLOUD`, `InferenceSource`), plus Gemini Live.
- **Firebase App Check**: initialized on every client (reCAPTCHA v3 on web when the site key is configured, Play Integrity on Android, App Attest on Apple, debug providers in debug builds). The app reports `App Check: active` only when a site key is configured and initialization ran; rejection of untokened requests is controlled by the console's per-service enforcement.
- **Firebase Remote Config**: `hybrid_default_mode`, `cloud_fast_model` (`gemini-3.5-flash-lite`), `cloud_vision_model` (`gemini-3.5-flash`), `live_voice_model`, `live_voice_name`, `privacy_scrub_on_device`, `complex_prompt_char_threshold`.
- **Cloud Firestore**: the only database, with offline persistence; rules require sign-in for listing quotes and writing calls, messages, and account bindings, and make paid quotes immutable.
- **Firebase Authentication, Cloud Storage, Hosting**: Google Sign-In plus Anonymous judge demo, equipment photos, and the PWA.

---

## Verification
- **Specification** (Lean 4, TLA+, Z3): Lean's `selectEscalationMode` and Good/Better/Best tier definitions match the production formulas. **9 Lean theorems** (0 `sorry`), **12/12 Z3 checks** `UNSAT`, and TLC explored **389,200 distinct states** with 0 errors.
- **Production code** (`fast-check`): **19 properties, 54,000 randomized cases** over the real TypeScript functions, including a check that web and desktop routing agree with the Lean rule.
- **Architecture lint**: 6/6 rules, 0 violations (11 capabilities, 48/48 deliverable mappings).
- Unit tests, Playwright E2E (including `/app`, 1-click judge sign-in, and the Dead-Zone simulator), and `node tools/sitesight-factory.mjs verify-all`.

---

## What's Next
- **Real payments:** move from Google Pay `TEST` to live payments for quotes and bills.
- **More tasks moved on-device** as Gemini Nano and Apple Intelligence models improve.
