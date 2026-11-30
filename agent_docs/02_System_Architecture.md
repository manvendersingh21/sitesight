# SiteSight — System Architecture

## 1. Big picture
```
 Customer / Contractor app (web /app · Android · iPhone)          Showcase surfaces
 ───────────────────────────────────────────────────────          ─────────────────
  UI (React | Compose | SwiftUI)                                   contractor Tech Help
     │                                                             desktop/ workstation
  Data layer ── Cloud Firestore (persistentLocalCache / PersistentCacheSettings)
     │                                                             chrome-extension/
  AI layer ── local PII scrubber → InferenceMode router
               ├─ on-device: Gemini Nano (Chrome, Android AICore) · Apple Foundation Models (iPhone)
               └─ cloud (Firebase AI Logic): gemini-3.5-flash-lite / gemini-3.5-flash,
                  Gemini Live (voice + camera), Gemini TTS
  Firebase: Auth · App Check · Remote Config · Storage · Hosting · Google Pay TEST
```
Project: `sitesight-51fe4`. Live web app: https://sitesight-51fe4.web.app (`/app` is the phone-style app). There is no backend server; every client talks to Firebase directly.

## 2. Repository map
| Path | What it is |
|---|---|
| `web/` | React 19 + Vite + TypeScript. Landing site (`/`), the app (`/app`, `/contractor`, `/account`), quote payment (`/pay/:id`), install hub (`/downloads/`). Installable PWA. |
| `android/` | Kotlin + Jetpack Compose, `minSdk 26`, SDK 35, single module `app`. |
| `apple/` | Swift 6 SwiftUI app for iOS, iPadOS and macOS (XcodeGen `project.yml`, SwiftPM `Package.swift`) plus pure-Foundation `SiteSightCore`. |
| `desktop/` | Dispatcher workstation web app (Chrome `--app` window) with judge presets. Same `firebase/ai` engine. |
| `chrome-extension/` | Manifest V3 side panel that clips leads and supplier SKUs with Gemini Nano, with an offline queue. |
| `tools/` | `client-flow-contract.json` (product spec), `dev-accounts.json` (test logins), `feature-map.json` (capability → files map checked by lint), `architecture-lint.mjs`, `sitesight-factory.mjs` (runs every check). |
| `verification/` | `formal/` (Lean 4, TLA+, Z3), `property/` (fast-check over production TypeScript), `ui-fuzzer/`, reports. |
| `firebase-tests/` | Static validation of rules, indexes, Remote Config, hosting and dependency leaks. |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `remoteconfig.template.json`, `firebase.json` | Firebase config. |
| `infra/billing-cap/` | Budget kill switch for the billing account (separate project). |
| `scripts/configure-firebase.mjs` | Writes the git-ignored local config files for every app. |

## 3. Code map per platform
All three phone-style clients implement the same contract and write **identical Firestore documents**, so a call placed on one platform shows up correctly on the others.

### Web (`web/src/`)
| Area | Files |
|---|---|
| Routing and shell | `App.tsx` (routes), `MobileAppExperience.tsx` (role picker, sign-in, judge demo), `DesktopShell.tsx` (desktop status bar, ⌘K palette) |
| Customer app | `MobileCustomerApp.tsx` (Pros / Chats / Visits), `MobileProProfile.tsx` |
| Contractor app | `MobileContractorApp.tsx` (Alerts / Chats / Calendar / Bills / Tech Help), `MobileContractorProfileForms.tsx`, `MobileCalendarPanel.tsx` + `ContractorCalendarView.tsx` + `contractorCalendar.ts`, `MobileBillEditor.tsx`, `MobileTechHelp.tsx` |
| Calls | `MobileCallScreens.tsx` (UI), `callControllers.ts` (`AiCallController`: receptionist call; `DirectCallController`: person-to-person), `directCall.ts` (WebRTC peer, ICE in `calls/{id}/ice`), `callAudio.ts` (ring tones) |
| Chat | `MobileChatThread.tsx` |
| AI | `hybrid.ts` (hybrid models, router, PII scrub, triage, Tech Help, chunking), `geminiLiveVoice.ts` (`ReceptionistLiveSession`, `SiteSightLiveVoiceController`, Live tools, coach instruction), `geminiVoiceReader.ts` (Gemini TTS) |
| Data | `firestoreStore.ts` (all Firestore reads/writes), `api.ts` (typed facade for views), `firebase.ts` (app, auth, App Check, Remote Config), `clientFlow.ts` (contract helpers), `devAccounts.ts` |
| Side effects | `hooks/useSiteSightEffects.ts` (every `useEffect` lives here, including `useLiveCoach`) |
| Other | `PaymentPage.tsx`, `AuroraBackdrop.tsx` + `HouseArt.tsx` (theme, snow, Santa) |
| Not mounted on the website | `HybridLabDrawer.tsx`, `VoiceAgentDock.tsx`, `RequestForm.tsx` (removed from the landing page: hybrid AI is reached through contractor Tech Help, requests need customer sign-in); `Dashboard.tsx`, `CustomerPortal.tsx`, `conciergeMatcher.ts` (tests only) |

### Android (`android/app/src/main/java/com/sitesight/hybrid/`)
| Area | Files |
|---|---|
| Shell and state | `ui/MainActivity.kt` (nav per role), `ui/SiteSightViewModel.kt` (single ViewModel: auth, calls, chat, calendar, alerts), `SiteSightApp.kt` (Firebase init, App Check, on-device model check) |
| Screens | `ui/MobileMarketplaceScreens.kt` (welcome, sign-in, Pros), `ui/ClientFlowScreens.kt` (Alerts, Chats, Visits), `ui/CallScreens.kt`, `ui/ContractorCalendarScreen.kt` + `ui/CalendarEditSheet.kt`, `ui/BillScreens.kt`, `ui/TechHelpScreen.kt` + `ui/LiveCoachScreen.kt`, `ui/ProProfileScreen.kt`, `ui/AiUsageCard.kt` |
| Theme | `ui/Theme.kt` (`SiteSightColors`), `ui/Aurora.kt` (background, snow, Santa sleigh, gradient buttons), `ui/HouseArt.kt` |
| AI | `ai/HybridAiService.kt` (hybrid models, triage, summaries), `ai/OnDeviceModelMonitor.kt` (AICore status and download) |
| Voice | `voice/GeminiLiveVoiceManager.kt` (receptionist and dispatcher Live sessions), `voice/LiveCoachSession.kt`, `voice/GeminiVoiceReader.kt` (TTS), `voice/LiveVoiceTools.kt` (Firestore tools), `voice/DirectCall.kt` (WebRTC), `voice/CallTones.kt` |
| Data | `data/FirestoreRepository.kt`, `data/ClientFlowStore.kt` (calls, messages, inbox, bookings, bills), `model/*` (wire formats: `ClientFlow.kt`, `ContractorCalendar.kt`, `DevAccounts.kt`, …) |

### iPhone (`apple/Sources/`)
| Area | Files |
|---|---|
| Shell and state | `SiteSightApp/SiteSightAppleApp.swift` (`AppUIState`, `AppSection` tabs), `AdaptiveRootView.swift` (tab bar; split view on iPad/Mac) |
| Screens | `RoleAuthAndDirectoryViews.swift` (welcome, sign-in, Pros, AI call screen, contractor call view), `ClientFlowViews.swift` (Alerts, Chats, Visits), `ContractorCalendarViews.swift` (calendar + `BookingEditSheetView`), `BillsView.swift` (Bills tab: pick customer, add lines, send), `FieldTechDeadZoneView.swift` (Tech Help) + `LiveCoachView.swift` |
| Theme | `AndroidStyleKit.swift` (palette, aurora, snow, `SantaSleighView`, buttons), `HouseArtView.swift` |
| AI and voice | `HybridAILogicEngine.swift` (Foundation Models on-device, Firebase AI Logic cloud), `GeminiLiveAudioController.swift` (Live sessions: receptionist, coach, dispatcher; mic/speaker), `GeminiVoiceReader.swift` (TTS) |
| Data | `FirestoreDataStore.swift` (calls, bookings, contractors, sign-in, call wrap-up), `ClientFlowAppleStore.swift` (messages, inbox, visits), `FirebaseBootstrap.swift` |
| Core (pure Foundation) | `SiteSightCore/Models.swift`, `ContractorCalendar.swift`, `DevAccounts.swift`, `HybridParsersAndPrivacy.swift` |
| Compiled but not reachable from navigation | `HybridLabView`, `CustomerTriageView`, `LiveVoiceSheetView` (tabs match Android's; re-add a section in `AppSection.visibleCases` to expose them) |

## 4. Hybrid AI
**Router** (implemented in `web/src/hybrid.ts` `selectEscalationMode`, `desktop/src/hybrid.ts` `selectDocumentRoute`, Android `HybridAiService`, iOS `HybridRoutingPolicy`; specified in `verification/formal/HybridProofs.lean`):
- offline → `ONLY_ON_DEVICE` (long text is chunked and summarized on-device)
- `chars > 1200` or `sections ≥ 3` → `PREFER_IN_CLOUD`
- otherwise → `PREFER_ON_DEVICE`

The threshold comes from Remote Config `complex_prompt_char_threshold`.

**Privacy:** a regex scrubber removes access codes, PINs, Wi-Fi passwords, emails, cards and SSNs before any cloud call (`scrubPiiLocallyRegex`, `PrivacyScrubber`).

**Where each answer ran** comes from the SDK (`response.inferenceSource`) on web and Android. On iOS the engine records whether Foundation Models or the cloud answered.

**Models** (Remote Config keys in `remoteconfig.template.json`): `cloud_fast_model` = `gemini-3.5-flash-lite`, `cloud_vision_model` = `gemini-3.5-flash`, `live_voice_model` (native-audio Live model), `live_voice_name` = `Aoede`, `hybrid_default_mode`, `privacy_scrub_on_device`, `complex_prompt_char_threshold`. The TTS model is `gemini-2.5-flash-preview-tts` (constant in each `GeminiVoiceReader`).

**Gemini Live uses:**
1. **AI receptionist** (system instruction built per call; audio and transcription in/out).
2. **Live coach** (coach instruction, about 1 JPEG/s via `sendVideoRealtime`).
3. **Dispatcher voice** with Firestore tools (`create_service_request`, `book_service_visit`, `check_truck_inventory`, `log_field_tech_note`).

## 5. Firestore data model
| Collection | Purpose | Key fields / ids |
|---|---|---|
| `contractors/{id}` | Public pro profiles | `name`, `business_name`, `trade`, `city`, `email`, `rate_items`, … Ids: `crew_<handle>` for test pros, `pro_<random>` for Google sign-ups. **Always compare ids with `normalizeContractorId`** (`-` vs `_`). |
| `account_bindings/{emailKey}` | Email → role/contractor binding | `email`, `contractor_id`, `last_role` |
| `calls/{id}` (+ `ice/`) | AI and direct calls | `contractor_id`, `caller_email`, `status` (`ringing_ai_answering` → `ai_triaging` → `ended`), `transcript[{role,text,at}]`, `ai_summary`, `urgency`, `thread_id`, `booking_id` |
| `bookings/{id}` | Calendar visits | `contractor_id`, `customer_email`, `starts_at`, `ends_at`, `status` (`requested`/`booked`/`confirmed`/`rescheduled`/`done`/`cancelled`), `source` (`ai_call`, `in_app_booking`, `personal`, …). AI-call booking id: `bk_call_<callId>`. |
| `messages/{id}` | Chat | `thread_id` = `thread_<normalizedContractorId>_<emailKey>`, `sender_role` (`customer`/`contractor`/`ai_assistant`), `body`, `on_behalf_of`, `customer_phone` always `""` |
| `inbox/{id}` | Alerts | `recipient_role`, `contractor_id` or `customer_email`, `kind` (`new_request`, `rescheduled`, `message`, `missed_call`, `bill`), `read` |
| `quotes/{id}` | Bills and quotes | line items, `total_cents`, `status` (`paid` is immutable) |
| `requests`, `inventory`, `orders`, `customers` | Service requests, truck stock, parts orders | — |
| `telemetry/{id}` | Real inference telemetry | `source` (`on_device`/`in_cloud`), `platform`, `task`, `latency_ms`, `model` |
| `token_usage`, `pro_photos`, `calendar_links` | AI usage per contractor/day, work photos, Google Calendar link | — |

Rules (`firestore.rules`): most collections need sign-in. `requests` create is public with schema checks. `quotes` `get` is public (for `/pay` links) but `list` needs sign-in, and paid quotes can't change. `calls`, `messages` and `account_bindings` writes need sign-in. The **rules in the repo are stricter than what is deployed**; see `04` for status.

## 6. Auth and security
- **Google sign-in** on all platforms. Web uses redirect in the installed PWA and popup in the browser; `authDomain` must be `sitesight-51fe4.web.app`.
- **Developer PIN accounts:** handle + PIN `0000` → Firebase email/password `<handle>@sitesight.app` (`tools/dev-accounts.json` is the source of truth; every platform's list is checked against it).
- **Judge demo (web):** Firebase Anonymous Auth. If Anonymous is disabled the app runs local-only and says so.
- **App Check:** reCAPTCHA v3 on web (`VITE_FIREBASE_APPCHECK_SITE_KEY`), Play Integrity on Android, App Attest on Apple, debug providers in debug builds. Enforcement is a Firebase console switch.
