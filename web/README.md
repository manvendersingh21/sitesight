# SiteSight — web (`web/`)

React 19 + Vite + TypeScript. One bundle serves:
- `/` landing site
- `/app` the phone-style app: customer **Pros · Chats · Visits**, contractor **Alerts · Chats · Calendar · Bills · Tech Help**
- `/contractor` and `/account` (same app, preselected role)
- `/pay/:quoteId` quote payment (Google Pay `TEST`)
- `/downloads/` install hub

It is an installable PWA. There is no backend server: everything talks to Firebase directly.

## Run
```sh
npm install
npm run dev            # http://127.0.0.1:5173/app
npm run check          # tsc
npm test               # vitest
npm run test:property  # fast-check (verification/property)
npm run build
```
End-to-end tests: run `node tools/sitesight-factory.mjs verify-all` from the repo root. It builds with empty Firebase settings so Playwright never writes to production.

## Config (`web/.env.local`, git-ignored, written by `scripts/configure-firebase.mjs`)
| Variable | Notes |
|---|---|
| `VITE_FIREBASE_API_KEY`, `_PROJECT_ID`, `_APP_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID` | public Firebase web config |
| `VITE_FIREBASE_AUTH_DOMAIN` | must be `sitesight-51fe4.web.app` (Google sign-in redirect) |
| `VITE_FIREBASE_APPCHECK_SITE_KEY` | optional reCAPTCHA v3 key; App Check reports `active` only when set and initialized |
| `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` | local development only, never in CI or production builds |
| `VITE_FIREBASE_USE_EMULATORS` | `true` to use the local emulator suite |

## Where things live
- All Firestore access goes through `src/firestoreStore.ts` (via `src/api.ts`).
- All side effects live in `src/hooks/useSiteSightEffects.ts`. The lint rule forbids `useEffect` in `.tsx` views.
- AI code is in `src/hybrid.ts`, `src/geminiLiveVoice.ts` and `src/geminiVoiceReader.ts`.

Full code map: [`../agent_docs/02_System_Architecture.md`](../agent_docs/02_System_Architecture.md).
