# SiteSight — Hybrid AI for Home-Service Pros (`#BuildHybridAI 2026`)

SiteSight is an AI front desk and field assistant for plumbers, HVAC techs and electricians. A homeowner finds a pro and calls in the app; the pro's **AI receptionist** (Gemini Live) answers, books the next free slot, alerts the pro, and posts a summary in their shared chat. Contractors get **Tech Help** that runs **on-device** in dead zones, **Live coach** (Gemini sees the camera and coaches by voice) and **Listen** (Gemini TTS).

AI runs **on the device first** (Gemini Nano in Chrome and Android AICore, Apple Foundation Models on iPhone), scrubs private details locally, and escalates to Cloud Gemini through **Firebase AI Logic** only when a task needs it.

- **Live app:** https://sitesight-51fe4.web.app/app. **How to test:** [`TESTING.md`](TESTING.md).
- **Android APK:** https://sitesight-51fe4.web.app/downloads/
- **iPhone (unsigned `.ipa`, for developer install):** https://storage.googleapis.com/sitesight-51fe4-downloads/SiteSight-Hybrid-iOS.ipa
- **Demo video:** <!-- TODO: INSERT PUBLIC YOUTUBE DEMO URL -->

## Platforms
| Hackathon platform | On-device | Cloud (Firebase AI Logic) | Code |
|---|---|---|---|
| **Web + Chrome Extension** | Gemini Nano (Chrome Prompt API) | Gemini, Gemini Live, Gemini TTS | [`web/`](web/), [`chrome-extension/`](chrome-extension/) |
| **Android** | Gemini Nano via AICore (`firebase-ai-ondevice`) | same | [`android/`](android/) |
| **iOS** | Apple Foundation Models (`SystemLanguageModel.default`) | same (`FirebaseAILogic`) | [`apple/`](apple/) |

Bonus: [`desktop/`](desktop/) is a dispatcher workstation (Chrome PWA web view) with judge presets, and the Swift target also runs on macOS.

## Architecture
```mermaid
flowchart LR
  IN["Call, message, photo,<br/>or field note"] --> PII["Local PII scrubber<br/>(codes, PINs, Wi-Fi, email, cards)"]
  PII --> R{"InferenceMode router<br/>offline → ONLY_ON_DEVICE<br/>chars > 1200 or sections ≥ 3 → PREFER_IN_CLOUD<br/>else → PREFER_ON_DEVICE"}
  R -->|ON_DEVICE| D["Gemini Nano (Chrome, AICore)<br/>Apple Foundation Models"]
  R -->|IN_CLOUD| C["gemini-3.5-flash-lite · gemini-3.5-flash<br/>Gemini Live · Gemini TTS"]
  RC["Remote Config"] -.tunes.-> R
  AC["App Check"] -.attests.-> C
  D --> FS[("Cloud Firestore<br/>offline persistence")]
  C --> FS
```
Every answer is labeled `ON_DEVICE` or `IN_CLOUD` from the model's real `inferenceSource`. Nothing is faked; failures show the real error.

Stack: Firebase AI Logic, Cloud Firestore, Authentication, App Check, Remote Config, Cloud Storage, Hosting, and Google Pay (`TEST`). Google and Firebase only.

## Verification
| Layer | Result |
|---|---|
| Architecture lint ([`tools/architecture-lint.mjs`](tools/architecture-lint.mjs)) | 6/6 rules; feature map 11 capabilities, 48/48 deliverable mappings |
| Lean 4 ([`HybridProofs.lean`](verification/formal/HybridProofs.lean)) | 9 theorems, 0 `sorry`: routing, on-device isolation, quote tiers |
| Z3 ([`prove_invariants.py`](verification/formal/prove_invariants.py)) | 12/12 `UNSAT` |
| TLA+ ([`HybridDispatch.tla`](verification/formal/HybridDispatch.tla)) | 389,200 states, 0 errors |
| fast-check ([`verification/property/`](verification/property/)) | 19 properties on the production TypeScript |
| Unit + E2E | Vitest (web, desktop, extension), Playwright 9 specs, Android unit tests |

Lean, TLA+ and Z3 verify the **specification**; fast-check verifies that the **shipped TypeScript** follows it. Run everything with `node tools/sitesight-factory.mjs verify-all`.

## Quick start
```sh
node scripts/configure-firebase.mjs        # writes git-ignored local Firebase config for every app
cd web && npm install && npm run dev       # http://127.0.0.1:5173/app
```
Platform-specific build, install and deploy steps are in [`agent_docs/04_Execution_Timeline.md`](agent_docs/04_Execution_Timeline.md).

**On-device Gemini in desktop Chrome:**
1. Enable `chrome://flags/#optimization-guide-on-device-model` (BypassPerfRequirement).
2. Enable `#prompt-api-for-gemini-nano`.
3. On Canary, also enable **"Gemma 4 for Built-in AI"**.
4. Relaunch, sign in as a contractor, open **Tech Help** and ask a text question. The answer is labeled `ON_DEVICE`.

Without the flags everything still works through Cloud Gemini, and the label says `IN_CLOUD`.

## Documentation
| Doc | For |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Rules and reading order for coding agents |
| [`agent_docs/01_Product_Requirements_Document.md`](agent_docs/01_Product_Requirements_Document.md) | Users, screens, product rules |
| [`agent_docs/02_System_Architecture.md`](agent_docs/02_System_Architecture.md) | Repo and code map, data model, hybrid AI internals |
| [`agent_docs/03_Agent_Workflows.md`](agent_docs/03_Agent_Workflows.md) | End-to-end flows with file pointers |
| [`agent_docs/04_Execution_Timeline.md`](agent_docs/04_Execution_Timeline.md) | Build, test, deploy, status, known gaps |
| [`tools/client-flow-contract.json`](tools/client-flow-contract.json) | Product behavior spec all clients implement |
| [`TESTING.md`](TESTING.md) | Step-by-step test guide: customer, contractor, Tech Help hybrid AI |
| [`DEVPOST_SUBMISSION.md`](DEVPOST_SUBMISSION.md) | Hackathon submission copy |

## License
[Apache 2.0](LICENSE)
