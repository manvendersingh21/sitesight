import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth/web-extension';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { fetchAndActivate, getAll, getRemoteConfig } from 'firebase/remote-config';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const extConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

export const extApp: FirebaseApp | null = extConfigured
  ? getApps()[0] ?? initializeApp(firebaseConfig)
  : null;

export const extAuth: Auth | null = extApp ? getAuth(extApp) : null;
export const extDb: Firestore | null = extApp ? getFirestore(extApp) : null;

let appCheckDone = false;

export function ensureExtAppCheck(): void {
  if (!extApp || appCheckDone) return;
  appCheckDone = true;
  const debugToken = String(import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  if (import.meta.env.DEV || debugToken) {
    (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      debugToken || true;
  }
  const siteKey = String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  if (siteKey) {
    try {
      initializeAppCheck(extApp, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Debug token mode remains available.
    }
  }
}

export const DEFAULT_EXT_CLOUD_FAST_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_EXT_CLOUD_VISION_MODEL = 'gemini-3.5-flash';

export async function getCloudModelFromRemoteConfig(): Promise<string> {
  if (!extApp || typeof indexedDB === 'undefined') return DEFAULT_EXT_CLOUD_FAST_MODEL;
  try {
    const rc = getRemoteConfig(extApp);
    rc.defaultConfig = {
      cloud_fast_model: DEFAULT_EXT_CLOUD_FAST_MODEL,
      cloud_vision_model: DEFAULT_EXT_CLOUD_VISION_MODEL,
    };
    await fetchAndActivate(rc);
    return getAll(rc).cloud_fast_model?.asString() || DEFAULT_EXT_CLOUD_FAST_MODEL;
  } catch {
    return DEFAULT_EXT_CLOUD_FAST_MODEL;
  }
}

export async function ensureExtSignedIn(): Promise<void> {
  if (!extAuth || extAuth.currentUser) return;
  try {
    await signInAnonymously(extAuth);
  } catch {
    // Public request creation and telemetry still work per Firestore rules.
  }
}
