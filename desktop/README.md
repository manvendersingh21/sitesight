# SiteSight — desktop workstation (`desktop/`)

A dispatcher wallboard (React + `firebase/ai`) opened as a Chrome `--app` window. It shows hybrid AI side by side for judges:
- 1-click scenario presets that run **real** inference: `PREFER_ON_DEVICE`, or `ONLY_ON_DEVICE` after *Simulate Dead-Zone*
- document escalation
- on-device vs cloud race
- privacy scrub
- Gemini Live voice
- Firestore telemetry

```sh
ln -sfn ../web/node_modules node_modules   # shares web's dependencies
npm run desktop     # Chrome app window on http://127.0.0.1:5180
npm run check && npm test && npm run build
```
Firestore access goes through `src/firestoreWorkstation.ts`; side effects live in `src/hooks/useWorkstationEffects.ts`.
