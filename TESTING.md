# How to test SiteSight

SiteSight has two sides:
- **Customers** (homeowners) find a pro and call the pro's **AI receptionist**, which books a visit.
- **Contractors** (plumbers, HVAC techs, electricians) get the requests, chat, manage their calendar, send bills, and use **Tech Help**, where hybrid AI runs.

**Hybrid AI** means a Tech Help answer is computed **on your device first** and in the cloud only when needed. Every answer shows where it ran:

| Platform | On-device label | Cloud label |
|---|---|---|
| Web (Chrome) | `ON_DEVICE · Gemini Nano on this device` | `IN_CLOUD · Gemini via Firebase AI Logic` |
| Android | `ON_DEVICE · Gemini Nano on this phone` | `IN_CLOUD · Gemini via Firebase AI Logic` |
| iPhone | `ON-DEVICE · on this iPhone` (Apple Foundation Models) | `IN-CLOUD · Gemini` |

---

## 1. Accounts (no personal account needed)

| Role | Web | Android & iPhone |
|---|---|---|
| Customer | **1-Click Judge Demo (Customer)** | **1-Click Judge Demo (Customer)** |
| Contractor | **Developer login**, PIN `0000` | **1-Click Judge Demo (Contractor)** (signs in as `leo`) or Developer login, PIN `0000` |

Test contractors (PIN `0000`):

| Plumbing | HVAC | Electrical |
|---|---|---|
| `marcus` · `carlos` · `leo` | `elena` · `priya` · `samir` | `devon` · `hannah` · `andre` |

The steps below use **`leo` (Leo Gallagher, Plumbing)** so the customer and contractor sides meet.

---

## 2. Where to get each app

| Platform | How |
|---|---|
| **Web** | https://sitesight-51fe4.web.app/app (desktop Chrome) |
| **Android** | Install the APK from https://sitesight-51fe4.web.app/downloads/ |
| **iPhone** | Download the unsigned **`.ipa`** from https://sitesight-51fe4.web.app/downloads/ and install it with **Sideloadly** (steps below). It runs against the same live Firebase backend. |

### Install the iPhone app with Sideloadly
1. Install **Sideloadly** on a Mac or Windows laptop and connect the iPhone with a cable.
2. Drag `SiteSight-Hybrid-iOS.ipa` into Sideloadly, enter your Apple ID and click **Start**.
3. On the iPhone, open **Settings → General → VPN & Device Management**, tap your Apple ID and choose **Trust**.
4. On iOS 16 or newer, turn on **Settings → Privacy & Security → Developer Mode** (the phone restarts once).
5. Open SiteSight and sign in with the **1-Click Judge Demo** buttons.

Once installed, the app uses the live Firebase project: sign-in, Firestore data (calls, chats, visits, bills, alerts) and Gemini via Firebase AI Logic. Everything you do shows up on the web and Android apps too.

Notes:
- It runs on a real iPhone, not the Xcode Simulator.
- With a free Apple ID it lasts 7 days.
- Use the demo buttons rather than **Continue with Google**, which may not work if Sideloadly changes the app ID.

### Turn on on-device AI
- **Desktop Chrome:**
  1. In `chrome://flags`, set `#optimization-guide-on-device-model` to **Enabled BypassPerfRequirement**.
  2. Set `#prompt-api-for-gemini-nano` to **Enabled**.
  3. Relaunch Chrome. Gemini Nano downloads in the background.
- **Android:** needs a phone that supports Gemini Nano through AICore. Other phones still work, but answers come from the cloud.
- **iPhone:** in **Settings → Apple Intelligence & Siri**, turn Apple Intelligence on and let the model finish downloading.

Without on-device AI, everything still works and answers are labeled as cloud.

---

## 3. Customer test: call a pro's AI receptionist

1. Open the app, tap **I need a contractor**, then **1-Click Judge Demo (Customer)**.
2. On **Pros**, find **Leo Gallagher (Plumbing)**.
3. Tap **AI receptionist** and allow the microphone.
4. The AI answers by voice. Describe a problem, for example: *"My water heater pilot light keeps going out. I'm at 123 Main Street, it's not urgent."* Answer its questions.
5. Hang up.

**Expected within a few seconds:**
- **Chats** shows a message from Leo's AI assistant with a summary, the urgency and a proposed visit time.
- **Visits** shows the requested visit.

The AI receptionist uses Gemini Live, a cloud service, so it needs an internet connection.

---

## 4. Contractor test

1. Open the app and tap **I am a contractor**.
   - **Web:** in **Developer login**, tap **leo** (or type `leo` / `0000`).
   - **Android / iPhone:** tap **1-Click Judge Demo (Contractor)**.
2. **Alerts:** the customer's call from step 3 appears as a new request.
3. **Chats:** open the conversation and reply. The customer sees your reply in their Chats.
4. **Calendar:** tap the requested visit, change the time and save. The customer gets a "New visit time" alert and chat line.
5. **Bills:**
   1. Create a bill for that customer and add an item (e.g. *Pilot assembly*, qty `1`, `$85`).
   2. Tap **Send bill**.
   3. The customer's chat shows "Bill sent: $85.00 · 1 item".
6. **Tech Help:** the hybrid AI test, in section 5.

---

## 5. Tech Help: hybrid AI test (contractor)

1. Signed in as a contractor, open the **Tech Help** tab.
2. Type a normal question, **without a photo**, for example:
   - *"Water heater pilot light keeps going out. What should I check?"*
   - *"Breaker trips every time the AC starts. Where do I start?"*
   - *"Furnace short-cycles every 3 minutes. What are the likely causes?"*
3. Tap **Get help** (web) or **Ask AI** (Android, iPhone).
4. **Expected:** short numbered steps, safety step first, plus the on-device label from the table at the top. The first answer can take about 20 seconds while the model loads; later answers are faster.
5. **Offline test (the core of hybrid AI):**
   1. Turn off Wi-Fi, or turn on airplane mode on a phone.
   2. Ask another question.
   3. **Expected:** it still answers, labeled on-device. Nothing leaves the device.
6. **Cloud test:**
   1. Go back online.
   2. On web or Android, add a **photo** to the question and ask.
   3. **Expected:** the answer is labeled **IN_CLOUD**. Photo questions use the cloud vision model.
7. **Listen:** tap **Listen** under an answer. Online it uses a Gemini voice; offline it uses the device voice. The status line says which.
8. **Live coach (cloud):**
   1. Tap **Start live coach · camera + voice**.
   2. Point the camera at equipment and talk.
   3. Gemini sees the camera feed and coaches you by voice. It's disabled when offline.

Before anything goes to the cloud, the device removes gate codes, PINs, Wi-Fi passwords, emails and card numbers.

---

## 6. Both sides at once (best demo)

1. **Web:** open the customer in a normal Chrome window and `leo` in an **Incognito** window. You can also use two devices, e.g. customer on the phone and contractor on the web.
2. As the customer, call **Leo Gallagher → AI receptionist**, describe a problem and hang up.
3. Watch Leo's **Alerts**, **Calendar** and **Chats** update.
4. As Leo, reply in Chats, reschedule the visit and send a bill.
5. Watch the customer's **Chats**, **Visits** and alerts update.

---

## 7. What runs where

| Feature | Runs | Needs internet |
|---|---|---|
| Tech Help text answers | On-device first; cloud if no on-device model | No, when an on-device model is available |
| Tech Help with photos | Cloud (Gemini vision) | Yes |
| AI receptionist calls | Cloud (Gemini Live) | Yes |
| Live coach | Cloud (Gemini Live + camera) | Yes |
| Listen | Gemini voice online; device voice offline | No |
| Chats, visits, bills | Cloud Firestore with offline cache; syncs when back online | No (syncs later) |

## 8. Known limits
- On iPhone, a person-to-person call isn't available; **Call** goes to the AI receptionist.
- Bills are sent and shown in chat. Real payment isn't built yet; quotes use Google Pay **TEST** mode.
- The iPhone app is shipped as an unsigned `.ipa` for developer install (not on the App Store or TestFlight).
