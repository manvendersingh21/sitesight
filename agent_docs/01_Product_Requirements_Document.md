# SiteSight — Product

SiteSight is an AI front desk and field assistant for home-service contractors (plumbing, HVAC, electrical) in San Francisco. Homeowners find a pro and call in the app; the pro's **AI receptionist** answers, turns the call into a booked request, and keeps both sides in one chat. Contractors get **Tech Help** that works on-device in dead zones, plus live camera-and-voice coaching. Built for the `#BuildHybridAI 2026` hackathon on Google & Firebase only.

The detailed behavior contract every client implements is [`tools/client-flow-contract.json`](../tools/client-flow-contract.json) (sections: `call`, `request_after_ai_call`, `booking`, `chat`, `bill`, `tech_help`, `contractor_nav`, `customer_nav`, `calendar_edit`, `parity`, …). When this doc and the contract disagree, the contract wins.

## Users
| Role | How they sign in | What they do |
|---|---|---|
| **Customer** (homeowner) | Google, or the 1-click judge demo (Firebase Anonymous, shared "Judge Demo Homeowner") on web, Android and iPhone | Find a pro, call the pro or the AI receptionist, chat, see visits and bills |
| **Contractor** | Google (creates their own profile) or developer PIN accounts (see [`DEV-LOGINS.md`](../DEV-LOGINS.md)); on Android and iPhone also a 1-click judge demo that signs in as test plumber `leo` (not on web) | Get AI-screened requests, chat, manage the calendar, send bills, get Tech Help |
| **Judge / reviewer** | Same as above | Tries hybrid AI as a contractor: sign in, open Tech Help (also the desktop workstation and Chrome extension) |

## Screens (same on web `/app`, Android and iPhone)
**Customer tabs: Pros · Chats · Visits**
- **Pros**: search and trade filter; each card shows name, business, trade, rating, visit price, ETA, and two actions: **Call <first name>** and **AI receptionist**, plus a chat shortcut.
  - On web and Android, *Call <name>* is a direct in-app voice call (WebRTC) that rings the pro's app. On iPhone, both buttons currently reach the AI receptionist (see known gaps in `04`).
- **Chats**: one thread per pro. It shows the AI receptionist's post-call summary and messages the AI assistant sends on the pro's behalf.
- **Visits**: upcoming and past bookings with status (requested, confirmed, rescheduled, done).

**Contractor tabs: Alerts · Chats · Calendar · Bills · Tech Help**
- **Alerts**: "New request: <name>" after every AI call, reschedules, new messages, bills.
- **Chats**: same threads from the pro's side. The pro can ask the AI to write a reply.
- **Calendar**: month grid and agenda. **Tap a visit to edit** its time, length or notes, or to confirm, complete or cancel it. Moving a customer's visit marks it *rescheduled* and tells the customer in Alerts and chat.
- **Bills**: line-item bills (labor, parts, trip fee) sent into the chat. In-app payment for bills is not built. Quotes have a public payment page `/pay/<quoteId>` with Good/Better/Best tiers and Google Pay `TEST`.
- **Tech Help**: ask with text or photos and get repair steps. Works **on-device offline** (Gemini Nano or Apple Foundation Models). **Listen** reads the steps in a Gemini TTS voice, falling back to the device voice. **Live coach** opens the camera; Gemini Live sees about 1 frame/s, hears the contractor, and coaches by voice.
- **Profile** (avatar): rates, work photos, and an AI usage card (today's cloud tokens vs on-device savings).

## The AI receptionist call (core flow)
1. The customer taps **AI receptionist**, or calls a pro on iPhone. A `calls/{id}` document is created and the pro's app sees the ring.
2. After two rings, **Gemini Live** answers *as the pro's receptionist*. It asks what is wrong, where, and how urgent, gives one safety tip if there is danger, and never asks for phone numbers or quotes prices.
3. The transcript is saved on the call as it happens.
4. On hang-up: a one-sentence summary and urgency, a **booking at the pro's next free slot** (`status: requested`, `source: ai_call`), an **inbox alert** to the pro ("New request: <name> … be there ASAP"), and an **AI post-call summary message** in the shared chat.

## Product rules (from the owner, do not break)
- The AI receptionist answers for the pro; the contractor does not accept or decline AI calls.
- **No phone numbers anywhere.** People call and chat only in-app. No `tel:` links and no phone fields.
- UI is **white and bright with gentle animation**. The current theme is **Christmas red and white** (snow, candy-cane diagonals, Santa's sleigh on the welcome screen) on web, Android and iPhone.
- Prefer a working MVP over extra features.
- **Never fake AI.** Labels such as `ON_DEVICE` or `IN_CLOUD`, latencies and telemetry come from real inference; failures show the real error.

## Hybrid AI (the hackathon theme)
- **On-device first:** Gemini Nano (Chrome Prompt API, Android AICore) and Apple Foundation Models on iPhone. Private details (gate codes, PINs, Wi-Fi passwords, emails, cards) are scrubbed locally before anything goes to the cloud.
- **Cloud when needed:** long or multi-section documents (> 1,200 chars or ≥ 3 sections), photo diagnosis, Gemini Live voice and vision, Gemini TTS.
- **Offline** is always strictly on-device (`ONLY_ON_DEVICE`).
- **Where judges see it:** sign in as a contractor and open **Tech Help** (web, Android, iPhone). Text questions run on-device first and fully on-device offline; each answer shows `ON_DEVICE` or `IN_CLOUD`. Also the **desktop workstation** presets (`desktop/`) and **Chrome extension** clipping.
- **No public Lab:** the website has no Hybrid AI Lab button or open request form. Customers sign in (Google or the customer judge demo) to request service; contractors sign in to use Tech Help.
