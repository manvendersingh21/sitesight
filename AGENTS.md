# SiteSight — guide for coding agents

## Read in this order
1. [`README.md`](README.md): what SiteSight is, the three hackathon platforms, how hybrid AI routing works.
2. [`agent_docs/01_Product_Requirements_Document.md`](agent_docs/01_Product_Requirements_Document.md): users, screens per role, product rules you must not break.
3. [`agent_docs/02_System_Architecture.md`](agent_docs/02_System_Architecture.md): repo map, per-platform code map, Firestore data model, hybrid AI internals.
4. [`agent_docs/03_Agent_Workflows.md`](agent_docs/03_Agent_Workflows.md): end-to-end flows (AI receptionist call, chat, calendar, Tech Help, Live coach) with file pointers on every platform.
5. [`agent_docs/04_Execution_Timeline.md`](agent_docs/04_Execution_Timeline.md): build, test, deploy, environment setup, current status and known gaps.

Product behavior is specified in [`tools/client-flow-contract.json`](tools/client-flow-contract.json). Test logins are in [`DEV-LOGINS.md`](DEV-LOGINS.md); the end-to-end manual test guide is [`TESTING.md`](TESTING.md).

## Project requirements
- Deliverables: a responsive Website & Installable Desktop Chrome PWA (`web/`), a standalone Desktop Dispatch Workstation (`desktop/`), a Chrome Manifest V3 Side-Panel Extension (`chrome-extension/`), a Native Android app (`android/`), and a Native Universal Apple iOS/iPadOS/macOS app (`apple/`).
- Use **Google & Firebase exclusively** across all apps:
  - **Cloud Firestore** (with offline persistence) is the sole application database.
  - **Firebase AI Logic** is the sole generative AI & real-time voice SDK (Gemini Nano in Chrome & Android AICore, Apple Foundation Models `SystemLanguageModel.default` + `FirebaseAILogic` on iOS/macOS, Cloud Gemini fallback/escalation, Gemini Live voice, Gemini TTS, Gemini multimodal).
  - **Firebase App Check**, **Remote Config**, **Authentication**, **Cloud Storage**, **Hosting**, and **Google Pay (`TEST`)** complete the stack.
- Do not introduce non-Google databases, AI providers, voice/telephony services or payment processors.
- Keep local credentials (`*.env.local`, `.env`, `google-services.json`, `GoogleService-Info.plist`, keystores) in git-ignored files; never print or commit secrets.

## Guardrails (checked in CI and locally)
- Run `node tools/architecture-lint.mjs --strict-verification-refs` and `node tools/sitesight-factory.mjs verify-all` before finishing changes.
- **No raw `useEffect` in UI components**: `web/src/*.tsx`, `desktop/src/*.tsx`, `chrome-extension/src/*.tsx` delegate side effects to hooks under `<app>/src/hooks/*.ts`.
- **Context boundaries**: `chrome-extension/src/background.ts` never touches `window`, `document` or `localStorage`; `apple/Sources/SiteSightCore/*.swift` stays pure Foundation (no SwiftUI/UIKit/AppKit/Firebase imports); React views reach Firestore/Storage only through `firestoreStore.ts`, `firestoreWorkstation.ts`, `firebaseExt.ts`.
- **Hygiene**: strict TypeScript (no `: any`, `as any`, `@ts-ignore`, `@ts-expect-error`); no `TODO`/`FIXME`/`HACK` or narrating comments in source; update `tools/feature-map.json` when adding capabilities or entry symbols.
- **Honest AI**: every `ON_DEVICE` / `IN_CLOUD` label, latency and telemetry row must come from a real Firebase AI Logic result; never fake inference.
- **Swift 6 on devices**: closures that AVFoundation/Speech call on their own threads (mic taps, camera frames, player completions, permission callbacks) must be built in `nonisolated` factories, or the app traps at runtime. See `apple/Sources/SiteSightApp/GeminiLiveAudioController.swift` and `LiveCoachView.swift`.
