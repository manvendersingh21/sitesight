# SiteSight — End-to-end Workflows

Each flow lists the entry points per platform. The Firestore shapes are in `02_System_Architecture.md` §5; the rules behind each flow are in `tools/client-flow-contract.json`.

## 1. AI receptionist call (customer → pro's AI)
1. **Start:** the customer taps **AI receptionist** on a Pros card (on iPhone, also *Call <name>*). A `calls/{id}` document is created with `status: ringing_ai_answering`, the caller's name and email, `thread_id`, empty transcript, and `caller_phone: ""`.
   - web: `MobileCustomerApp.tsx` → `AiCallController` in `callControllers.ts`
   - Android: `SiteSightViewModel.startAiCall`
   - iPhone: `FirestoreDataStore.startContractorCall` → `InAppAiCallSheetView` in `RoleAuthAndDirectoryViews.swift`
2. **Ring, then the AI answers:** two rings, then a Gemini Live session opens with the receptionist instruction (pro's name, business, trade; ask what, where, how urgent; one safety tip; no phone numbers; no prices) and greets the caller.
   - web: `ReceptionistLiveSession` (`geminiLiveVoice.ts`)
   - Android: `GeminiLiveVoiceManager.startCallConversation` with `CallVoiceHooks`
   - iPhone: `GeminiLiveAudioController.startReceptionistCall`
3. **During the call:** input and output transcriptions are buffered into whole turns and appended to `calls/{id}.transcript` (`status: ai_triaging`). The caller can also type; typed turns are answered by Gemini, or by text triage if Live voice is unavailable. iPhone: `FirestoreDataStore.appendCallTranscript`.
4. **Hang up:**
   - a summary and urgency (hybrid triage model, 10 s timeout, fallback text)
   - `calls/{id}` set to `status: ended`, with `ai_summary`, `booking_id`
   - booking `bk_call_<callId>` at the pro's next window (`status: requested`, `source: ai_call`)
   - `inbox/inbox_new_request_<callId>` to the pro
   - `messages/msg_postcall_<callId>` from the AI assistant ("AI receptionist · <urgency> / Summary / Proposed time")
   
   Entry points: web `AiCallController.end`, Android `endInAppCall`, iPhone `FirestoreDataStore.finishCustomerCall`.
5. **Pro's side:** the call shows as a ring or ping while live. Afterwards Alerts shows "New request", Calendar shows the requested visit, and Chats shows the summary.

## 2. Direct in-app call (person to person)
Web and Android only. `DirectCallController` (`callControllers.ts`) and `directCall.ts`, or Android `voice/DirectCall.kt`, create a `calls/{id}` document and exchange WebRTC SDP/ICE through it and `calls/{id}/ice`. The pro answers or declines in the app. Not implemented on iPhone (see `04` known gaps).

## 3. Chat and the AI assistant
- Threads are keyed `thread_<normalizedContractorId>_<emailKey>`. Messages carry `sender_role` and, for AI messages, `on_behalf_of: <pro name>`.
- A pro can have the AI draft or send a message on their behalf (web and Android).
- Views: web `MobileChatThread.tsx`, Android `ui/ClientFlowScreens.kt`, iPhone `ClientFlowViews.swift` (`ChatThreadView`). Writes: web `firestoreStore.ts` `sendChatMessageInFirestore`, iPhone `ClientFlowAppleStore.sendMessage`.

## 4. Calendar: book, edit, reschedule
- Bookings come from AI calls (`ai_call`), in-app booking (`in_app_booking`), accepted live calls, or personal events (`personal`).
- **Edit** (tap a visit): change start, length or notes. If a customer visit's time changes, the status becomes `rescheduled`, an `inbox` item (`kind: rescheduled`, "New visit time") goes to the customer, and an AI-assistant chat line "New visit time: <when>" is posted. Notes-only or personal edits save quietly. Confirm, mark done and cancel are also available; cancelling notifies the customer.
- Entry points: web `MobileCalendarPanel.tsx`, Android `SiteSightViewModel.saveBookingEdit` / `rescheduleBooking`, iPhone `FirestoreDataStore.saveBookingEdit` + `BookingEditSheetView`.

## 5. Tech Help (contractor)
- **Ask:** a **text-only** question runs hybrid: `PREFER_ON_DEVICE` online and `ONLY_ON_DEVICE` offline (Gemini Nano on web and Android, Apple Foundation Models on iPhone). A question **with photos** goes to the cloud vision model and needs a connection. Each answer shows its real source (`ON_DEVICE` / `IN_CLOUD`) and latency. A 45 s timeout means it never spins forever. Entry points: web `MobileTechHelp.tsx` → `hybrid.ts` `getTechHelp` / `selectTechHelpMode`, Android `SiteSightViewModel.askTechHelp` → `HybridAiService.techHelp`, iPhone `FieldTechDeadZoneView` → `HybridAILogicEngine.streamRepairProcedure` / `generateFieldReport`.
- **Listen:** Gemini TTS (`gemini-2.5-flash-preview-tts`, Remote Config voice). Offline or on error it uses the device voice, and the status line says which voice spoke. Files: `geminiVoiceReader.ts`, `voice/GeminiVoiceReader.kt`, `GeminiVoiceReader.swift`.
- **Live coach:** full-screen back camera with a Gemini Live session using the coach instruction. About 1 JPEG/s goes in via `sendVideoRealtime`; voice goes both ways with a transcript. Mute, camera on/off and End are available; the button is disabled offline. Files: web `useLiveCoach` (`hooks/useSiteSightEffects.ts`) + `LiveCoachOverlay`, Android `voice/LiveCoachSession.kt` + `ui/LiveCoachScreen.kt`, iPhone `LiveCoachView.swift` + `GeminiLiveAudioController.sendCameraFrame`.

## 6. Hybrid AI showcase (judges)
- **Contractor Tech Help** (all platforms, §5) is the public way to see hybrid AI. `HybridLabDrawer.tsx` (Dead-Zone simulator, routing inspector, race) still exists but is not mounted anywhere on the website.
- **Desktop workstation** (`desktop/src/WorkstationApp.tsx`): 1-click presets run real inference. They use `PREFER_ON_DEVICE`, or `ONLY_ON_DEVICE` after *Simulate Dead-Zone*. Failures show the real error and write no telemetry.
- **Chrome extension** (`chrome-extension/src/SidePanelApp.tsx`, `hybridClipper.ts`): clip a customer email or supplier SKU, extract with Gemini Nano, queue offline in `chrome.storage.local`, and batch-sync to Firestore.

## 7. Sign-in and onboarding
- **Google:** if the email has a contractor binding, the user enters as that pro. A first-time contractor fills the sign-up form, which creates `contractors/pro_<id>` and `account_bindings`.
- **Developer PIN** (`DEV-LOGINS.md`): signs in to `<handle>@sitesight.app` and binds to `crew_<handle>`.
- **Judge demo:** customers on web, Android and iPhone use Anonymous Auth as `demo-homeowner@sitesight.app` ("Judge Demo Homeowner"). On Android and iPhone the contractor button signs in as developer account `leo`; the web contractor sign-in has no demo button. Entry points: web `signInDemoRole`, Android `SiteSightViewModel.signInJudgeDemo`, iPhone `FirestoreDataStore.signInJudgeDemo`.

## 8. Quotes and payment
`quotes/{id}` → `/pay/:id` (`PaymentPage.tsx`): Good/Better/Best tiers and the Google Pay `TEST` sheet. If `pay.js` can't load, the page offers an explicitly labeled "Demo Offline Settlement". Paid quotes are immutable by rule.
