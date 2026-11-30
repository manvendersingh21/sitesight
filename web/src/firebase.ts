import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';
import {
  browserPopupRedirectResolver,
  connectAuthEmulator,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { fetchAndActivate, getAll, getRemoteConfig, type RemoteConfig } from 'firebase/remote-config';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { DEV_FIREBASE_PASSWORD, resolveDevContractorLogin } from './devAccounts';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const firebaseVapidKey = String(import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

export const firebaseApp: FirebaseApp | null = firebaseConfigured
  ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))
  : null;

function createBrowserAuth(): Auth | null {
  if (!firebaseApp) return null;
  if (typeof window !== 'undefined' && navigator.userAgent?.includes('jsdom')) {
    return null;
  }
  try {
    const auth = initializeAuth(firebaseApp, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    if (import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
    return auth;
  } catch {
    return getAuth(firebaseApp);
  }
}

function createFirestore(): Firestore | null {
  if (!firebaseApp) return null;
  let db: Firestore;
  try {
    if (typeof indexedDB !== 'undefined') {
      db = initializeFirestore(firebaseApp, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      });
    } else {
      db = getFirestore(firebaseApp);
    }
  } catch {
    db = getFirestore(firebaseApp);
  }
  if (import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
    try {
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    } catch {
      // Ignore if emulator was already connected on HMR reload.
    }
  }
  return db;
}

function createStorage(): FirebaseStorage | null {
  if (!firebaseApp) return null;
  const storage = getStorage(firebaseApp);
  if (import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
    try {
      connectStorageEmulator(storage, '127.0.0.1', 9199);
    } catch {
      // Ignore duplicate connection.
    }
  }
  return storage;
}

export const firebaseAuth: Auth | null = createBrowserAuth();
export const firestoreDb: Firestore | null = createFirestore();
export const firebaseStorage: FirebaseStorage | null = createStorage();

let appCheckInstance: AppCheck | null = null;
let appCheckInitError = '';

export type AppCheckState = 'active' | 'debug_ready' | 'unconfigured';

export function isLocalhostOrigin(hostname?: string): boolean {
  const rawHost =
    hostname ??
    (typeof window !== 'undefined' && window.location ? window.location.hostname : '');
  const host = rawHost.trim().toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function enableDebugTokenIfAllowed(siteKey: string, debugToken: string, localOrigin: boolean): boolean {
  if (debugToken || (!siteKey && localOrigin)) {
    const scope = globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string };
    if (!scope.FIREBASE_APPCHECK_DEBUG_TOKEN) {
      scope.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken || true;
    }
    return true;
  }
  return false;
}

if (firebaseApp) {
  const initialSiteKey = String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  const initialDebugToken = String(import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  enableDebugTokenIfAllowed(initialSiteKey, initialDebugToken, isLocalhostOrigin());
}

export function ensureAppCheck(hostnameOverride?: string): AppCheckState {
  if (!firebaseApp) return 'unconfigured';
  const siteKey = String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  const debugToken = String(import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  const localOrigin = isLocalhostOrigin(hostnameOverride);
  const debugEnabled = enableDebugTokenIfAllowed(siteKey, debugToken, localOrigin);

  if (!siteKey) {
    return debugEnabled ? 'debug_ready' : 'unconfigured';
  }
  if (!appCheckInstance) {
    try {
      appCheckInstance = initializeAppCheck(firebaseApp, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
      appCheckInitError = '';
    } catch (cause) {
      appCheckInitError = cause instanceof Error ? cause.message : 'initializeAppCheck failed';
      return debugEnabled ? 'debug_ready' : 'unconfigured';
    }
  }
  return 'active';
}

/** Reports App Check posture: `active` only after `initializeAppCheck` really succeeded. */
export function getAppCheckStatus(hostnameOverride?: string): AppCheckState {
  if (!firebaseApp) return 'unconfigured';
  if (appCheckInstance) return 'active';
  const debugToken = String(import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  const siteKey = String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  const localOrigin = isLocalhostOrigin(hostnameOverride);
  if (enableDebugTokenIfAllowed(siteKey, debugToken, localOrigin)) {
    return 'debug_ready';
  }
  return 'unconfigured';
}

/** Human-readable App Check line for status chips and the Hybrid AI Lab. */
export function describeAppCheckStatus(state: AppCheckState = getAppCheckStatus()): string {
  if (state === 'active') return 'App Check: active (reCAPTCHA v3)';
  if (state === 'debug_ready') return 'App Check: debug token (local development build)';
  if (appCheckInitError) return `App Check: not active (${appCheckInitError})`;
  return 'App Check: not configured in this build (VITE_FIREBASE_APPCHECK_SITE_KEY is unset)';
}

if (firebaseApp && typeof window !== 'undefined' && !navigator.userAgent?.includes('jsdom')) {
  ensureAppCheck();
}

export type HybridRemoteSettings = {
  defaultMode: 'prefer_on_device' | 'only_on_device' | 'prefer_in_cloud' | 'only_in_cloud';
  cloudFastModel: string;
  cloudVisionModel: string;
  liveVoiceModel: string;
  liveVoiceName: string;
  privacyScrubOnDevice: boolean;
  complexPromptCharThreshold: number;
};

export const DEFAULT_REMOTE_SETTINGS: HybridRemoteSettings = {
  defaultMode: 'prefer_on_device',
  cloudFastModel: 'gemini-3.5-flash-lite',
  cloudVisionModel: 'gemini-3.5-flash',
  liveVoiceModel: 'gemini-2.5-flash-native-audio-preview-12-2025',
  liveVoiceName: 'Aoede',
  privacyScrubOnDevice: true,
  complexPromptCharThreshold: 1200,
};

let remoteConfigInstance: RemoteConfig | null = null;
let cachedRemoteSettings: HybridRemoteSettings = { ...DEFAULT_REMOTE_SETTINGS };

export function getHybridRemoteSettings(): HybridRemoteSettings {
  return cachedRemoteSettings;
}

export async function loadHybridRemoteConfig(): Promise<HybridRemoteSettings> {
  if (!firebaseApp || typeof indexedDB === 'undefined') {
    return cachedRemoteSettings;
  }
  try {
    if (!remoteConfigInstance) {
      remoteConfigInstance = getRemoteConfig(firebaseApp);
      remoteConfigInstance.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
      remoteConfigInstance.defaultConfig = {
        hybrid_default_mode: DEFAULT_REMOTE_SETTINGS.defaultMode,
        cloud_fast_model: DEFAULT_REMOTE_SETTINGS.cloudFastModel,
        cloud_vision_model: DEFAULT_REMOTE_SETTINGS.cloudVisionModel,
        live_voice_model: DEFAULT_REMOTE_SETTINGS.liveVoiceModel,
        live_voice_name: DEFAULT_REMOTE_SETTINGS.liveVoiceName,
        privacy_scrub_on_device: String(DEFAULT_REMOTE_SETTINGS.privacyScrubOnDevice),
        complex_prompt_char_threshold: String(DEFAULT_REMOTE_SETTINGS.complexPromptCharThreshold),
      };
    }
    await fetchAndActivate(remoteConfigInstance);
    const values = getAll(remoteConfigInstance);
    const rawMode = values.hybrid_default_mode?.asString();
    const defaultMode =
      rawMode === 'prefer_on_device' ||
      rawMode === 'only_on_device' ||
      rawMode === 'prefer_in_cloud' ||
      rawMode === 'only_in_cloud'
        ? rawMode
        : DEFAULT_REMOTE_SETTINGS.defaultMode;
    cachedRemoteSettings = {
      defaultMode,
      cloudFastModel: values.cloud_fast_model?.asString() || DEFAULT_REMOTE_SETTINGS.cloudFastModel,
      cloudVisionModel: values.cloud_vision_model?.asString() || DEFAULT_REMOTE_SETTINGS.cloudVisionModel,
      liveVoiceModel: values.live_voice_model?.asString() || DEFAULT_REMOTE_SETTINGS.liveVoiceModel,
      liveVoiceName: values.live_voice_name?.asString() || DEFAULT_REMOTE_SETTINGS.liveVoiceName,
      privacyScrubOnDevice:
        values.privacy_scrub_on_device ? values.privacy_scrub_on_device.asBoolean() : true,
      complexPromptCharThreshold:
        values.complex_prompt_char_threshold?.asNumber() || DEFAULT_REMOTE_SETTINGS.complexPromptCharThreshold,
    };
  } catch {
    // Offline startup or unconfigured Remote Config safely keeps defaults.
  }
  return cachedRemoteSettings;
}

export type GoogleRole = 'contractor' | 'customer';
export type GoogleSession = {
  user: Pick<User, 'uid' | 'email' | 'displayName' | 'isAnonymous'>;
  idToken: string;
  role: GoogleRole;
  isDemo?: boolean;
  /** Set when Anonymous Auth failed, so the demo runs without a Firebase user and cloud writes are rejected by rules. */
  demoLocalOnly?: string;
};

export function isFirebaseConfigured(): boolean {
  return firebaseConfigured;
}

export function isFirebasePushConfigured(): boolean {
  return isFirebaseConfigured() && Boolean(firebaseConfig.messagingSenderId && firebaseVapidKey);
}

function serviceWorkerUrl(): string {
  const params = new URLSearchParams({
    apiKey: firebaseConfig.apiKey || '',
    authDomain: firebaseConfig.authDomain || '',
    projectId: firebaseConfig.projectId || '',
    storageBucket: firebaseConfig.storageBucket || '',
    messagingSenderId: firebaseConfig.messagingSenderId || '',
    appId: firebaseConfig.appId || '',
  });
  return `/firebase-messaging-sw.js?${params.toString()}`;
}

export async function registerContractorPush(
  onInboxMessage: (payload: MessagePayload) => void,
): Promise<(() => void) | null> {
  if (!isFirebasePushConfigured() || !firebaseApp || !('serviceWorker' in navigator)) return null;
  if (!(await isSupported())) return null;
  const registration = await navigator.serviceWorker.register(serviceWorkerUrl());
  await navigator.serviceWorker.ready;
  const messaging = getMessaging(firebaseApp);
  const token = await getToken(messaging, {
    vapidKey: firebaseVapidKey,
    serviceWorkerRegistration: registration,
  });
  if (!token) return null;
  return onMessage(messaging, onInboxMessage);
}

const GOOGLE_REDIRECT_ROLE_KEY = 'sitesight.googleRedirectRole';

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

function authErrorCode(cause: unknown): string {
  return typeof cause === 'object' && cause && 'code' in cause ? String((cause as { code: unknown }).code) : '';
}

async function startGoogleRedirect(auth: Auth, role: GoogleRole): Promise<never> {
  try {
    sessionStorage.setItem(GOOGLE_REDIRECT_ROLE_KEY, role);
  } catch {
    throw new Error('Google sign-in needs browser storage. Turn off private browsing and try again.');
  }
  await signInWithRedirect(auth, new GoogleAuthProvider());
  throw new Error('Redirecting to Google…');
}

export async function signInWithGoogle(role: GoogleRole): Promise<GoogleSession> {
  if (!isFirebaseConfigured() || !firebaseAuth) {
    throw new Error('Google sign-in needs the live Firebase project. This is a local test build.');
  }
  if (isStandaloneDisplay()) return startGoogleRedirect(firebaseAuth, role);
  let result;
  try {
    result = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
  } catch (cause) {
    const code = authErrorCode(cause);
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      return startGoogleRedirect(firebaseAuth, role);
    }
    if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
      throw new Error('Google sign-in is not switched on for this Firebase project yet.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('This web address is not authorized for Google sign-in in Firebase.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was closed before it finished.');
    }
    throw cause instanceof Error ? cause : new Error('Google sign-in failed.');
  }
  const idToken = await result.user.getIdToken(true);
  return { user: result.user, idToken, role };
}

export async function completeGoogleRedirect(): Promise<GoogleSession | null> {
  if (!firebaseAuth) return null;
  let role: GoogleRole | null = null;
  try {
    const stored = sessionStorage.getItem(GOOGLE_REDIRECT_ROLE_KEY);
    sessionStorage.removeItem(GOOGLE_REDIRECT_ROLE_KEY);
    role = stored === 'contractor' || stored === 'customer' ? stored : null;
  } catch {
    role = null;
  }
  if (!role) return null;
  const result = await getRedirectResult(firebaseAuth);
  if (!result) return null;
  const idToken = await result.user.getIdToken(true);
  return { user: result.user, idToken, role };
}

export async function signInDevContractor(handleOrEmail: string, pin: string): Promise<GoogleSession> {
  const resolved = resolveDevContractorLogin(handleOrEmail, pin);
  if (!resolved.ok) throw new Error(resolved.error);
  if (!firebaseAuth) {
    return {
      user: { uid: `dev_${resolved.account.handle}`, email: resolved.email, displayName: resolved.account.name, isAnonymous: false },
      idToken: `dev-${resolved.account.handle}-session`,
      role: 'contractor',
      isDemo: true,
    };
  }
  const cred = await signInWithEmailAndPassword(firebaseAuth, resolved.email, DEV_FIREBASE_PASSWORD);
  const idToken = await cred.user.getIdToken();
  return { user: cred.user, idToken, role: 'contractor', isDemo: true };
}

export async function signInDemoRole(role: GoogleRole): Promise<GoogleSession> {
  let localOnlyReason = firebaseAuth ? '' : 'Firebase is not configured in this build';
  if (firebaseAuth) {
    try {
      const cred = await signInAnonymously(firebaseAuth);
      const idToken = await cred.user.getIdToken();
      return {
        user: {
          uid: cred.user.uid,
          email: role === 'contractor' ? 'demo-contractor@sitesight.app' : 'demo-homeowner@sitesight.app',
          displayName: role === 'contractor' ? 'Judge Demo Contractor' : 'Judge Demo Homeowner',
          isAnonymous: true,
        },
        idToken,
        role,
        isDemo: true,
      };
    } catch (cause) {
      const code = authErrorCode(cause);
      localOnlyReason =
        code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation'
          ? 'Anonymous sign-in is not enabled for this Firebase project'
          : cause instanceof Error
            ? cause.message
            : 'Anonymous sign-in failed';
    }
  }
  return {
    user: {
      uid: `demo-${role}`,
      email: role === 'contractor' ? 'demo-contractor@sitesight.app' : 'demo-homeowner@sitesight.app',
      displayName: role === 'contractor' ? 'Judge Demo Contractor' : 'Judge Demo Homeowner',
      isAnonymous: true,
    },
    idToken: `demo-${role}-session`,
    role,
    isDemo: true,
    demoLocalOnly: localOnlyReason || 'Anonymous sign-in failed',
  };
}

export async function ensureSignedInForWrites(): Promise<void> {
  if (!firebaseAuth || firebaseAuth.currentUser) return;
  try {
    await signInAnonymously(firebaseAuth);
  } catch {
    // Public request creation works in Firestore rules even without auth.
  }
}

export function observeAuthSession(callback: (user: User | null) => void): Unsubscribe {
  if (!firebaseAuth) return () => {};
  return onAuthStateChanged(firebaseAuth, callback);
}

export function signOutGoogle(): Promise<void> {
  return firebaseAuth ? signOut(firebaseAuth) : Promise.resolve();
}
