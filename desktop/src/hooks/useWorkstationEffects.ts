import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import {
  ensureAppCheck,
  loadHybridRemoteConfig,
  observeAuthSession,
  type AppCheckState,
  type HybridRemoteSettings,
  type WorkstationSession,
} from '../firebase';
import {
  INITIAL_PREVIEW_CREW,
  INITIAL_PREVIEW_INVENTORY,
  INITIAL_PREVIEW_QUOTES,
  INITIAL_PREVIEW_REQUESTS,
  onLocalTelemetryEmitted,
  subscribeCrossPlatformTelemetry,
  subscribeWorkstationCollection,
  type BookingRecord,
  type CrewMember,
  type DispatchRequest,
  type InventoryRecord,
  type SyncStatus,
  type TelemetryDoc,
  type WorkstationQuote,
} from '../firestoreWorkstation';
import { checkOnDeviceAvailability, type OnDeviceStatus } from '../hybrid';

export type WorkstationStage = 'queue' | 'escalator' | 'race' | 'voice';

export type StoppableVoiceSession = {
  stop: () => Promise<void>;
};

export type WorkstationBootstrapParams = {
  setAppCheckState: Dispatch<SetStateAction<AppCheckState>>;
  setRemoteSettings: Dispatch<SetStateAction<HybridRemoteSettings>>;
  setOnDeviceStatus: Dispatch<SetStateAction<OnDeviceStatus>>;
  setOnline: Dispatch<SetStateAction<boolean>>;
  setSession: Dispatch<SetStateAction<WorkstationSession | null>>;
  voiceControllerRef: RefObject<StoppableVoiceSession | null>;
};

export type WorkstationSubscriptionsParams = {
  setRequests: Dispatch<SetStateAction<DispatchRequest[]>>;
  setSyncStatus: Dispatch<SetStateAction<SyncStatus>>;
  setQuotes: Dispatch<SetStateAction<WorkstationQuote[]>>;
  setInventory: Dispatch<SetStateAction<InventoryRecord[]>>;
  setCrew: Dispatch<SetStateAction<CrewMember[]>>;
  setBookings: Dispatch<SetStateAction<BookingRecord[]>>;
  setTelemetry: Dispatch<SetStateAction<TelemetryDoc[]>>;
};

export type WorkstationShortcutsParams = {
  setStage: Dispatch<SetStateAction<WorkstationStage>>;
  onSeedDemoData: () => void | Promise<void>;
};

export type WorkstationEffectsParams = WorkstationBootstrapParams &
  WorkstationSubscriptionsParams &
  WorkstationShortcutsParams;

/** Initializes App Check, Remote Config, Nano availability, connectivity, and auth state. */
export function useWorkstationBootstrap({
  setAppCheckState,
  setRemoteSettings,
  setOnDeviceStatus,
  setOnline,
  setSession,
  voiceControllerRef,
}: WorkstationBootstrapParams): void {
  useEffect(() => {
    let cancelled = false;
    setAppCheckState(ensureAppCheck());
    void loadHybridRemoteConfig().then((loaded) => {
      if (!cancelled) {
        setRemoteSettings(loaded);
      }
    });
    void checkOnDeviceAvailability().then((avail) => {
      if (!cancelled) {
        setOnDeviceStatus(avail);
      }
    });

    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    const unsubAuth = observeAuthSession((user) => {
      if (user && !cancelled) {
        setSession((prev) => ({
          uid: user.uid,
          email: user.email || prev?.email || 'contractor@sitesight.app',
          displayName:
            user.displayName ||
            prev?.displayName ||
            (user.isAnonymous ? 'Judge Demo Contractor' : 'SiteSight Contractor'),
          isAnonymous: user.isAnonymous,
          isDemo: user.isAnonymous,
          idToken: prev?.idToken || 'active-firebase-session',
        }));
      }
    });

    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      unsubAuth();
      void voiceControllerRef.current?.stop();
    };
  }, [
    setAppCheckState,
    setRemoteSettings,
    setOnDeviceStatus,
    setOnline,
    setSession,
    voiceControllerRef,
  ]);
}

/** Subscribes workstation state to live Cloud Firestore collections and telemetry streams. */
export function useWorkstationSubscriptions({
  setRequests,
  setSyncStatus,
  setQuotes,
  setInventory,
  setCrew,
  setBookings,
  setTelemetry,
}: WorkstationSubscriptionsParams): void {
  useEffect(() => {
    const unsubReqs = subscribeWorkstationCollection<DispatchRequest>(
      'requests',
      INITIAL_PREVIEW_REQUESTS,
      (items, sync) => {
        setRequests(items);
        setSyncStatus(sync);
      },
    );
    const unsubQuotes = subscribeWorkstationCollection<WorkstationQuote>(
      'quotes',
      INITIAL_PREVIEW_QUOTES,
      (items) => setQuotes(items),
    );
    const unsubInv = subscribeWorkstationCollection<InventoryRecord>(
      'inventory',
      INITIAL_PREVIEW_INVENTORY,
      (items) => setInventory(items),
    );
    const unsubCrew = subscribeWorkstationCollection<CrewMember>(
      'contractors',
      INITIAL_PREVIEW_CREW,
      (items) => setCrew(items),
    );
    const unsubBookings = subscribeWorkstationCollection<BookingRecord>(
      'bookings',
      [],
      (items) => setBookings(items),
    );
    const unsubTelemetry = subscribeCrossPlatformTelemetry((items) => setTelemetry(items));
    const unsubLocalTel = onLocalTelemetryEmitted((event) => {
      setTelemetry((prev) => [event, ...prev.filter((item) => item.id !== event.id)].slice(0, 40));
    });

    return () => {
      unsubReqs();
      unsubQuotes();
      unsubInv();
      unsubCrew();
      unsubBookings();
      unsubTelemetry();
      unsubLocalTel();
    };
  }, [
    setRequests,
    setSyncStatus,
    setQuotes,
    setInventory,
    setCrew,
    setBookings,
    setTelemetry,
  ]);
}

/** Binds Cmd/Ctrl+1..4 stage switching and Cmd/Ctrl+D demo workspace seeding shortcuts. */
export function useWorkstationShortcuts({
  setStage,
  onSeedDemoData,
}: WorkstationShortcutsParams): void {
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === '1') {
        event.preventDefault();
        setStage('queue');
      } else if (key === '2') {
        event.preventDefault();
        setStage('escalator');
      } else if (key === '3') {
        event.preventDefault();
        setStage('race');
      } else if (key === '4') {
        event.preventDefault();
        setStage('voice');
      } else if (key === 'd') {
        event.preventDefault();
        void onSeedDemoData();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setStage, onSeedDemoData]);
}

/** Coordinates lifecycle bootstrap, Firestore subscriptions, and keyboard shortcuts. */
export function useWorkstationEffects(params: WorkstationEffectsParams): void {
  useWorkstationBootstrap(params);
  useWorkstationSubscriptions(params);
  useWorkstationShortcuts(params);
}
