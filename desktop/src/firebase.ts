import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';
import {
  browserPopupRedirectResolver,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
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
import { fetchAndActivate, getAll, getRemoteConfig, type RemoteConfig } from 'firebase/remote-config';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const firebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

/** Checks whether the workstation is running on a local loopback hostname. */
export function isLocalLoopbackHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function configureDebugAppCheckGlobal(): boolean {
  const debugToken = String(import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  const isDebugHost = Boolean(import.meta.env.DEV || debugToken || isLocalLoopbackHost());
  if (isDebugHost) {
    (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      debugToken || true;
  }
  return isDebugHost;
}

configureDebugAppCheckGlobal();

export const firebaseApp: FirebaseApp | null = firebaseConfigured
  ? getApps().length > 0
    ? getApps()[0]
    : initializeApp(firebaseConfig)
  : null;

function createWorkstationAuth(): Auth | null {
  if (!firebaseApp) return null;
  if (typeof navigator !== 'undefined' && navigator.userAgent?.includes('jsdom')) {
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

function createWorkstationFirestore(): Firestore | null {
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
    } catch {}
  }
  return db;
}

function createWorkstationStorage(): FirebaseStorage | null {
  if (!firebaseApp) return null;
  const storage = getStorage(firebaseApp);
  if (import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
    try {
      connectStorageEmulator(storage, '127.0.0.1', 9199);
    } catch {}
  }
  return storage;
}

export const firebaseAuth: Auth | null = createWorkstationAuth();
export const firestoreDb: Firestore | null = createWorkstationFirestore();
export const firebaseStorage: FirebaseStorage | null = createWorkstationStorage();

let appCheckInstance: AppCheck | null = null;

export type AppCheckState = 'active' | 'debug_ready' | 'unconfigured';

/** Initializes Firebase App Check (or debug token posture on local hosts). */
export function ensureAppCheck(): AppCheckState {
  const isDebugHost = configureDebugAppCheckGlobal();
  if (!firebaseApp) {
    return isDebugHost ? 'debug_ready' : 'unconfigured';
  }
  const siteKey = String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  if (siteKey && !appCheckInstance) {
    try {
      appCheckInstance = initializeAppCheck(firebaseApp, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      return 'debug_ready';
    }
  }
  if (isDebugHost) {
    return 'debug_ready';
  }
  if (appCheckInstance) {
    return 'active';
  }
  return 'unconfigured';
}

/** Returns the current Firebase App Check readiness state without side effects. */
export function getAppCheckStatus(): AppCheckState {
  const isDebugHost = configureDebugAppCheckGlobal();
  if (isDebugHost) {
    return firebaseApp || isLocalLoopbackHost() ? 'debug_ready' : 'unconfigured';
  }
  if (!firebaseApp) return 'unconfigured';
  if (appCheckInstance) return 'active';
  return 'unconfigured';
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

/** Returns the cached Firebase Remote Config hybrid AI settings. */
export function getHybridRemoteSettings(): HybridRemoteSettings {
  return cachedRemoteSettings;
}

/** Fetches and activates Firebase Remote Config settings with offline fallback. */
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
      privacyScrubOnDevice: values.privacy_scrub_on_device
        ? values.privacy_scrub_on_device.asBoolean()
        : DEFAULT_REMOTE_SETTINGS.privacyScrubOnDevice,
      complexPromptCharThreshold:
        values.complex_prompt_char_threshold?.asNumber() ||
        DEFAULT_REMOTE_SETTINGS.complexPromptCharThreshold,
    };
  } catch {}
  return cachedRemoteSettings;
}

export type WorkstationSession = {
  uid: string;
  email: string;
  displayName: string;
  isAnonymous: boolean;
  isDemo: boolean;
  idToken: string;
};

/** Reports whether Firebase credentials are configured in the environment. */
export function isFirebaseConfigured(): boolean {
  return firebaseConfigured;
}

/** Signs in a dispatcher via Google popup authentication. */
export async function signInWithGoogle(): Promise<WorkstationSession> {
  if (!isFirebaseConfigured() || !firebaseAuth) {
    throw new Error('Firebase Auth is not configured in this environment. Use 1-Click Judge Demo access.');
  }
  try {
    const cred = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
    const idToken = await cred.user.getIdToken(true);
    return {
      uid: cred.user.uid,
      email: cred.user.email || 'dispatcher@sitesight.app',
      displayName: cred.user.displayName || 'Lead Contractor Dispatcher',
      isAnonymous: cred.user.isAnonymous,
      isDemo: false,
      idToken,
    };
  } catch (cause) {
    const code =
      typeof cause === 'object' && cause && 'code' in cause
        ? String((cause as { code: unknown }).code)
        : '';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Open the workstation via localhost / authorized Firebase domain, or use 1-Click Judge Demo Contractor Auth.',
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google Sign-In popup was closed before completing authentication.');
    }
    throw cause instanceof Error ? cause : new Error('Google Sign-In failed.');
  }
}

/** Signs in an anonymous or offline demo contractor session for workstation evaluation. */
export async function signInJudgeDemoContractor(): Promise<WorkstationSession> {
  if (firebaseAuth) {
    try {
      const cred = await signInAnonymously(firebaseAuth);
      const idToken = await cred.user.getIdToken();
      return {
        uid: cred.user.uid,
        email: 'demo-contractor@sitesight.app',
        displayName: 'Judge Demo Contractor',
        isAnonymous: true,
        isDemo: true,
        idToken,
      };
    } catch {}
  }
  return {
    uid: 'demo-workstation-contractor',
    email: 'demo-contractor@sitesight.app',
    displayName: 'Judge Demo Contractor',
    isAnonymous: true,
    isDemo: true,
    idToken: 'demo-workstation-token',
  };
}

/** Ensures an active Firebase Auth user exists prior to Firestore or Storage writes. */
export async function ensureSignedInForWrites(): Promise<void> {
  if (!firebaseAuth || firebaseAuth.currentUser) return;
  try {
    await signInAnonymously(firebaseAuth);
  } catch {}
}

/** Subscribes to Firebase Authentication session state changes. */
export function observeAuthSession(callback: (user: User | null) => void): Unsubscribe {
  if (!firebaseAuth) return () => {};
  return onAuthStateChanged(firebaseAuth, callback);
}

/** Signs in a contractor to the Desktop Workstation via Firebase Email & Password. */
export async function signInWorkstationEmailPassword(
  email: string,
  password: string,
): Promise<WorkstationSession> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail.includes('@') || password.length < 6) {
    throw new Error('Enter a valid email address and password (min 6 characters).');
  }
  const derivedName = cleanEmail.split('@')[0] || 'SF Contractor';
  if (!firebaseAuth) {
    return {
      uid: `email_${cleanEmail}`,
      email: cleanEmail,
      displayName: derivedName,
      isAnonymous: false,
      isDemo: false,
      idToken: `email-${cleanEmail}-session`,
    };
  }
  try {
    const cred = await signInWithEmailAndPassword(firebaseAuth, cleanEmail, password);
    const idToken = await cred.user.getIdToken();
    return {
      uid: cred.user.uid,
      email: cred.user.email || cleanEmail,
      displayName: cred.user.displayName || derivedName,
      isAnonymous: cred.user.isAnonymous,
      isDemo: false,
      idToken,
    };
  } catch (signInErr) {
    const code =
      typeof signInErr === 'object' && signInErr && 'code' in signInErr
        ? String((signInErr as { code: unknown }).code)
        : '';
    if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
      try {
        const created = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);
        const idToken = await created.user.getIdToken();
        return {
          uid: created.user.uid,
          email: created.user.email || cleanEmail,
          displayName: created.user.displayName || derivedName,
          isAnonymous: false,
          isDemo: false,
          idToken,
        };
      } catch (createErr) {
        const createCode =
          typeof createErr === 'object' && createErr && 'code' in createErr
            ? String((createErr as { code: unknown }).code)
            : '';
        if (createCode === 'auth/email-already-in-use') {
          throw new Error('Incorrect password (seeded SF accounts use SiteSight2026!).');
        }
        throw createErr instanceof Error ? createErr : new Error('Email sign-in failed.');
      }
    }
    throw signInErr instanceof Error ? signInErr : new Error('Email sign-in failed.');
  }
}

/** Signs out the active workstation Firebase Authentication session. */
export function signOutWorkstation(): Promise<void> {
  return firebaseAuth ? signOut(firebaseAuth) : Promise.resolve();
}
