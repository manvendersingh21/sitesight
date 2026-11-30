import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import {
  ApiError,
  errorMessage,
  fetchPhoto,
  fetchProPhotos,
  getQuote,
  isAiLiveCallStatus,
  isRingingCallStatus,
  markInboxAlertRead,
  loadAccount,
  lookupCustomer,
  SAMPLE_AREA_CONTRACTORS,
  seedSampleInventory,
  subscribeAreaContractors,
  subscribeBills,
  subscribeCalendarWriter,
  subscribeChatMessages,
  subscribeContractorCalendar,
  subscribeCustomerBookings,
  subscribeInboxAlerts,
  subscribeInventory,
  subscribeLiveCalls,
  subscribeRecords,
  subscribeSingleCall,
  subscribeTelemetry,
  subscribeTokenUsage,
  type AreaContractorProfile,
  type BillRecord,
  type BillTarget,
  type CalendarWriter,
  type CustomerProfile,
  type InboxAlert,
  type InboxTarget,
  type ChatScope,
  type InAppChatMessage,
  type LiveCallSession,
  type ProPhoto,
  type Quote,
  type QuoteTierId,
  type Receipt,
  type Records,
  type Section,
  type ServiceType,
  type SyncStatus,
  type TelemetryRecord,
  type VisionAnalysis,
} from '../api';
import {
  completeGoogleRedirect,
  ensureAppCheck,
  isFirebasePushConfigured,
  loadHybridRemoteConfig,
  registerContractorPush,
  type GoogleSession,
  type HybridRemoteSettings,
} from '../firebase';
import type { CalendarBooking } from '../contractorCalendar';
import {
  bookingSyncStamp,
  bookingsToSync,
  deleteBookingEvent,
  getCalendarConnection,
  listGoogleEvents,
  loadGoogleIdentity,
  onCalendarConnection,
  upsertBookingEvent,
  type CalendarConnection,
  type GoogleCalendarEvent,
} from '../googleCalendar';
import { startIncomingRing, unlockCallAudio } from '../callAudio';
import {
  EMPTY_TOKEN_USAGE,
  previousDayKey,
  usageDayKey,
  type DailyTokenUsage,
  type InventoryEntry,
} from '../clientFlow';
import { buildCoachInstruction, ReceptionistLiveSession, type SiteSightLiveVoiceController } from '../geminiLiveVoice';
import { checkOnDeviceAvailability, setTelemetryContractor, type OnDeviceStatus } from '../hybrid';

export type GooglePayClient = {
  isReadyToPay: (request: Record<string, unknown>) => Promise<{ result: boolean }>;
  loadPaymentData: (request: Record<string, unknown>) => Promise<{
    paymentMethodData?: { info?: { cardNetwork?: string } };
  }>;
};

declare global {
  interface Window {
    google?: {
      payments?: {
        api?: {
          PaymentsClient: new (opts: { environment: 'TEST' | 'PRODUCTION' }) => GooglePayClient;
        };
      };
    };
  }
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return 'prompt' in event && typeof event.prompt === 'function' && 'userChoice' in event;
}

export type PushNotificationStatus = 'idle' | 'enabling' | 'enabled' | 'unavailable';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

export function useAppShellEffects(params: {
  contractor: boolean;
  account: boolean;
  setContractor: (value: boolean) => void;
  setAccount: (value: boolean) => void;
  setMenuOpen: (value: boolean) => void;
  setAppRoute?: (value: boolean) => void;
}): void {
  const { contractor, account, setContractor, setAccount, setMenuOpen, setAppRoute } = params;

  useEffect(() => {
    ensureAppCheck();
    void loadHybridRemoteConfig();
  }, []);

  useEffect(() => {
    const navigate = () => {
      const path = window.location.pathname.replace(/\/$/, '');
      setContractor(path === '/contractor');
      setAccount(path === '/account');
      setAppRoute?.(path === '/app');
      setMenuOpen(false);
    };
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, [setAccount, setAppRoute, setContractor, setMenuOpen]);

  useDocumentTitle(
    contractor
      ? 'Contractor workspace — SiteSight'
      : account
        ? 'Your account — SiteSight'
        : 'SiteSight — Hybrid AI Home & Field Dispatch',
  );
}

export function useCustomerPhotoEffect(params: {
  id: string;
  token?: string;
  visible: boolean;
  onExpired?: () => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string) => void;
  setUrl: (url: string) => void;
  setPhoto: (photo: Blob | undefined) => void;
  setAnalysis: (analysis: VisionAnalysis | undefined) => void;
}): void {
  const { id, token, visible, onExpired, setLoading, setError, setUrl, setPhoto, setAnalysis } = params;
  const expiredRef = useRef(onExpired);
  expiredRef.current = onExpired;

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let objectUrl = '';
    setLoading(true);
    setError('');
    setUrl('');
    setPhoto(undefined);
    setAnalysis(undefined);
    fetchPhoto(id)
      .then((blob) => {
        if (cancelled) return;
        setPhoto(blob);
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        if (cause instanceof ApiError && [401, 403].includes(cause.status)) expiredRef.current?.();
        else setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, token, visible, setAnalysis, setError, setLoading, setPhoto, setUrl]);
}

export function useCustomerRecall(
  phone: string,
  onRecall?: (profile: CustomerProfile) => void,
): CustomerProfile | null {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const recallRef = useRef(onRecall);
  recallRef.current = onRecall;

  useEffect(() => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) {
      setProfile(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      lookupCustomer(phone)
        .then((found) => {
          if (controller.signal.aborted) return;
          setProfile(found);
          if (found) recallRef.current?.(found);
        })
        .catch(() => {
          if (!controller.signal.aborted) setProfile(null);
        });
    }, 400);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [phone]);

  return profile;
}

export function useWorkspaceRecordsEffect(params: {
  section: Section;
  revision: number;
  setRecords: (items: Records[Section]) => void;
  setLoadedSection: (section: Section) => void;
  setSync: (sync: SyncStatus) => void;
  setUpdated: (updated: string) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string) => void;
}): void {
  const { section, revision, setRecords, setLoadedSection, setSync, setUpdated, setLoading, setError } = params;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setRecords([]);
    const unsubscribe = subscribeRecords(
      section,
      (items, nextSync) => {
        if (!active) return;
        setRecords(items);
        setLoadedSection(section);
        setSync(nextSync);
        setUpdated(new Date().toLocaleTimeString());
        setLoading(false);
      },
      (cause) => {
        if (!active) return;
        setError(errorMessage(cause));
        setLoadedSection(section);
        setLoading(false);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [revision, section, setError, setLoadedSection, setLoading, setRecords, setSync, setUpdated]);
}

export function useContractorPushEffect(
  contractor: string,
  onPushMessage: () => void,
): PushNotificationStatus {
  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>('idle');
  const onPushRef = useRef(onPushMessage);
  onPushRef.current = onPushMessage;

  useEffect(() => {
    if (!contractor || !isFirebasePushConfigured()) {
      setPushStatus('unavailable');
      return;
    }
    let active = true;
    let unsubscribe = () => {};
    setPushStatus('enabling');
    registerContractorPush(() => {
      onPushRef.current();
    })
      .then((cleanup) => {
        if (!active) {
          cleanup?.();
          return;
        }
        unsubscribe = cleanup || (() => {});
        setPushStatus(cleanup ? 'enabled' : 'unavailable');
      })
      .catch(() => {
        if (active) setPushStatus('unavailable');
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [contractor]);

  return pushStatus;
}

export function useDesktopShellEffects(params: {
  setOnline: (online: boolean) => void;
  setNanoStatus: (status: OnDeviceStatus) => void;
  setInstallEvent: (event: BeforeInstallPromptEvent | null) => void;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
}): void {
  const { setOnline, setNanoStatus, setInstallEvent, setPaletteOpen } = params;

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onInstallPrompt = (event: Event) => {
      if (!isBeforeInstallPromptEvent(event)) return;
      event.preventDefault();
      setInstallEvent(event);
    };
    window.addEventListener('beforeinstallprompt', onInstallPrompt);

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    void checkOnDeviceAvailability().then(setNanoStatus);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [setInstallEvent, setNanoStatus, setOnline, setPaletteOpen]);
}

export function useHybridLabSync(params: {
  open: boolean;
  setStatus: (status: OnDeviceStatus) => void;
  setRemote: (settings: HybridRemoteSettings) => void;
  setTelemetry: (items: TelemetryRecord[]) => void;
  setOnline?: (online: boolean) => void;
}): void {
  const { open, setStatus, setRemote, setTelemetry, setOnline } = params;

  useEffect(() => {
    if (!open) return;
    void checkOnDeviceAvailability().then(setStatus);
    void loadHybridRemoteConfig().then(setRemote);
    const unsubscribe = subscribeTelemetry((items) => setTelemetry(items));

    if (!setOnline) {
      return () => unsubscribe();
    }

    setOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [open, setOnline, setRemote, setStatus, setTelemetry]);
}

export type GooglePayStatus = 'loading' | 'ready' | 'unavailable';

const GOOGLE_PAY_READY_REQUEST = {
  apiVersion: 2,
  apiVersionMinor: 0,
  allowedPaymentMethods: [
    {
      type: 'CARD',
      parameters: {
        allowedAuthMethods: ['PAN_ONLY', 'CRYPTOGRAM_3DS'],
        allowedCardNetworks: ['MASTERCARD', 'VISA', 'AMEX'],
      },
    },
  ],
};

export function usePaymentPageEffects(params: {
  quoteId?: string;
  state?: 'success' | 'cancel';
  setSelectedTier: (tier: QuoteTierId) => void;
  setQuote: (quote: Quote | null) => void;
  setGpayStatus: (status: GooglePayStatus) => void;
}): void {
  const { quoteId, state, setSelectedTier, setQuote, setGpayStatus } = params;

  useEffect(() => {
    setSelectedTier('good');
    if (!quoteId || state) return;
    let active = true;
    void getQuote(quoteId)
      .then((q) => {
        if (active) setQuote(q);
      })
      .catch(() => {});

    const report = (status: GooglePayStatus) => {
      if (active) setGpayStatus(status);
    };
    const checkReady = () => {
      const Client = window.google?.payments?.api?.PaymentsClient;
      if (!Client) {
        report('unavailable');
        return;
      }
      const client = new Client({ environment: 'TEST' });
      void client
        .isReadyToPay(GOOGLE_PAY_READY_REQUEST)
        .then((res) => report(res.result ? 'ready' : 'unavailable'))
        .catch(() => report('unavailable'));
    };

    report('loading');
    const timeout = window.setTimeout(() => {
      if (!window.google?.payments?.api?.PaymentsClient) report('unavailable');
    }, 10_000);
    const existing = document.getElementById('google-pay-js');
    if (window.google?.payments?.api?.PaymentsClient) {
      checkReady();
    } else if (existing) {
      existing.addEventListener('load', checkReady, { once: true });
      existing.addEventListener('error', () => report('unavailable'), { once: true });
    } else {
      const script = document.createElement('script');
      script.id = 'google-pay-js';
      script.src = 'https://pay.google.com/gp/p/js/pay.js';
      script.async = true;
      script.onload = checkReady;
      script.onerror = () => report('unavailable');
      document.body.appendChild(script);
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [quoteId, setGpayStatus, setQuote, setSelectedTier, state]);
}

export function usePhotoObjectUrlPreview(file: File | null): string {
  const [preview, setPreview] = useState('');

  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return preview;
}

export function useUnmountGenerationBump(generation: { current: number }): void {
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [generation],
  );
}

export function useRequestResultFocus(
  resultRef: { current: HTMLElement | null },
  error: string,
  receipt: Receipt | null,
): void {
  useEffect(() => {
    if (error || receipt) resultRef.current?.focus();
  }, [error, receipt, resultRef]);
}

export function useCustomerSessionPrefill(params: {
  customerSession: GoogleSession | null;
  onServiceChange: (service: ServiceType) => void;
  setPhone: (phone: string) => void;
  setSavedNote: (note: string) => void;
}): void {
  const { customerSession, onServiceChange, setPhone, setSavedNote } = params;
  const serviceChangeRef = useRef(onServiceChange);
  serviceChangeRef.current = onServiceChange;

  useEffect(() => {
    if (!customerSession) return;
    let cancelled = false;
    loadAccount()
      .then((account) => {
        if (cancelled || !account.profile) return;
        const profile = account.profile;
        const nameInput = document.getElementById('customer_name');
        if (nameInput instanceof HTMLInputElement && !nameInput.value.trim()) {
          nameInput.value = profile.customer_name;
        }
        const phoneInput = document.getElementById('phone');
        if (phoneInput instanceof HTMLInputElement && !phoneInput.value.trim()) {
          phoneInput.value = profile.phone;
          setPhone(profile.phone);
        }
        const addressInput = document.getElementById('address');
        if (addressInput instanceof HTMLInputElement && !addressInput.value.trim() && profile.address) {
          addressInput.value = profile.address;
        }
        const trade = profile.preferred_trade;
        if (trade === 'hvac' || trade === 'plumbing' || trade === 'electrical') {
          serviceChangeRef.current(trade);
        }
        setSavedNote('Your saved name, phone, and address are filled in. Describe the new problem, then send.');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customerSession, setPhone, setSavedNote]);
}

export function useVoiceDockLifecycle(
  controllerRef: { current: SiteSightLiveVoiceController | null },
  setOpen: (open: boolean) => void,
): void {
  useEffect(() => {
    const onOpenVoice = () => setOpen(true);
    document.addEventListener('sitesight-open-voice', onOpenVoice);
    return () => {
      document.removeEventListener('sitesight-open-voice', onOpenVoice);
      void controllerRef.current?.stop();
    };
  }, [controllerRef, setOpen]);
}

function playPingChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [784, 1046.5];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.16 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.16);
      osc.stop(ctx.currentTime + idx * 0.16 + 0.25);
    });
    window.setTimeout(() => void ctx.close(), 700);
  } catch {
    // Ignore autoplay restriction before user gesture.
  }
  try {
    navigator.vibrate?.([180, 90, 220]);
  } catch {
    // Ignore unsupported vibration API.
  }
}

export function useIsMobileAppShell(): {
  isMobileShell: boolean;
  setMobileShellOverride: (forceDesktop: boolean) => void;
} {
  const detect = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname;
    if (path.startsWith('/app')) return true;
    const standalone =
      typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    const isNarrowMobile = window.innerWidth <= 900;
    return (standalone || iosStandalone || isNarrowMobile) && !path.startsWith('/pay');
  };

  const [forceDesktop, setForceDesktop] = useState(false);
  const [detected, setDetected] = useState<boolean>(detect);

  useEffect(() => {
    const sync = () => setDetected(detect());
    window.addEventListener('resize', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  return {
    isMobileShell: !forceDesktop && detected,
    setMobileShellOverride: setForceDesktop,
  };
}

export function useAreaContractorsEffect(setContractors: (list: AreaContractorProfile[]) => void): void {
  useEffect(() => {
    setContractors(SAMPLE_AREA_CONTRACTORS);
    return subscribeAreaContractors((items) => {
      if (items.length > 0) setContractors(items);
    });
  }, [setContractors]);
}

export function useLiveCallsSubscription(
  enabled: boolean,
  onCalls: (calls: LiveCallSession[]) => void,
  onNewRing?: (call: LiveCallSession) => void,
  targetContractorId?: string,
): void {
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const onCallsRef = useRef(onCalls);
  const onNewRingRef = useRef(onNewRing);
  onCallsRef.current = onCalls;
  onNewRingRef.current = onNewRing;

  useEffect(() => {
    if (!enabled) return;
    initializedRef.current = false;
    seenIdsRef.current.clear();
    const normTarget = targetContractorId ? targetContractorId.trim().replaceAll('-', '_') : '';
    const matchesTarget = (c: LiveCallSession) =>
      c.direction !== 'contractor_to_customer' &&
      (!normTarget || c.contractor_id.trim().replaceAll('-', '_') === normTarget);

    const unsub = subscribeLiveCalls((calls) => {
      onCallsRef.current(calls);
      const activeCalls = calls.filter(
        (c) => isAiLiveCallStatus(c.status) && matchesTarget(c),
      );
      if (!initializedRef.current) {
        initializedRef.current = true;
        for (const c of calls) seenIdsRef.current.add(c.id);
        const freshCall = activeCalls.find((c) => Date.now() - Date.parse(c.created_at) < 120_000);
        if (freshCall) {
          playPingChime();
          onNewRingRef.current?.(freshCall);
        }
        return;
      }
      for (const c of activeCalls) {
        if (!seenIdsRef.current.has(c.id)) {
          seenIdsRef.current.add(c.id);
          playPingChime();
          onNewRingRef.current?.(c);
          break;
        }
      }
      for (const c of calls) seenIdsRef.current.add(c.id);
    });
    return () => unsub();
  }, [enabled, targetContractorId]);
}

export function useActiveCallDocEffect(
  callId: string | null,
  onUpdate: (call: LiveCallSession | null) => void,
): void {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!callId) return;
    return subscribeSingleCall(callId, (docItem) => {
      onUpdateRef.current(docItem);
    });
  }, [callId]);
}

export function speakAiLine(text: string, muted = false, onSpeakingChange?: (speaking: boolean) => void): void {
  if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.onstart = () => onSpeakingChange?.(true);
    utterance.onend = () => onSpeakingChange?.(false);
    utterance.onerror = () => onSpeakingChange?.(false);
    window.speechSynthesis.speak(utterance);
  } catch {
    onSpeakingChange?.(false);
  }
}

export function useCallDurationTimer(active: boolean, onTick: (seconds: number) => void): void {
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  useEffect(() => {
    if (!active) {
      onTickRef.current(0);
      return;
    }
    const startedAt = Date.now();
    onTickRef.current(0);
    const id = window.setInterval(() => {
      onTickRef.current(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);
}

export function useContractorCalendarSubscription(
  contractorId: string,
  onBookings: (bookings: CalendarBooking[]) => void,
): void {
  const onBookingsRef = useRef(onBookings);
  onBookingsRef.current = onBookings;

  useEffect(() => {
    if (!contractorId) return;
    return subscribeContractorCalendar(contractorId, (items) => onBookingsRef.current(items));
  }, [contractorId]);
}

export function useChatMessagesEffect(
  enabled: boolean,
  onMessages: (messages: InAppChatMessage[]) => void,
  scope?: ChatScope,
): void {
  const onMessagesRef = useRef(onMessages);
  onMessagesRef.current = onMessages;
  const scopeContractor = scope && 'contractorId' in scope ? scope.contractorId : '';
  const scopeCustomer = scope && 'customerEmail' in scope ? scope.customerEmail : '';

  useEffect(() => {
    if (!enabled) return;
    const resolved: ChatScope | undefined = scopeContractor
      ? { contractorId: scopeContractor }
      : scopeCustomer
        ? { customerEmail: scopeCustomer }
        : undefined;
    return subscribeChatMessages((items) => onMessagesRef.current(items), undefined, resolved);
  }, [enabled, scopeContractor, scopeCustomer]);
}

export function useGoogleRedirectResult(handlers: {
  onSession: (session: GoogleSession) => void;
  onError: (message: string) => void;
}): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    let active = true;
    completeGoogleRedirect()
      .then((session) => {
        if (active && session) latest.current.onSession(session);
      })
      .catch((cause: unknown) => {
        if (active) latest.current.onError(cause instanceof Error ? cause.message : 'Google sign-in failed.');
      });
    return () => {
      active = false;
    };
  }, []);
}

export function useIncomingRingLoopEffect(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const ring = startIncomingRing();
    return () => ring.stop();
  }, [active]);
}

export function useTimeoutEffect(active: boolean, ms: number, onFire: () => void): void {
  const latest = useRef(onFire);
  latest.current = onFire;
  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => latest.current(), ms);
    return () => window.clearTimeout(id);
  }, [active, ms]);
}

export function useInboxAlertsSubscription(target: InboxTarget | null, onItems: (items: InboxAlert[]) => void): void {
  const latest = useRef(onItems);
  latest.current = onItems;
  const key = target ? (target.role === 'contractor' ? `c:${target.contractorId}` : `u:${target.customerEmail}`) : '';
  const targetRef = useRef(target);
  targetRef.current = target;
  useEffect(() => {
    const current = targetRef.current;
    if (!key || !current) return;
    return subscribeInboxAlerts(current, (items) => latest.current(items));
  }, [key]);
}

export function useBillsSubscription(target: BillTarget | null, onBills: (bills: BillRecord[]) => void): void {
  const latest = useRef(onBills);
  latest.current = onBills;
  const key = target ? ('contractorId' in target ? `c:${target.contractorId}` : `u:${target.customerEmail}`) : '';
  const targetRef = useRef(target);
  targetRef.current = target;
  useEffect(() => {
    const current = targetRef.current;
    if (!key || !current) return;
    return subscribeBills(current, (items) => latest.current(items));
  }, [key]);
}

export function useCustomerBookingsSubscription(
  customerEmail: string,
  onBookings: (bookings: CalendarBooking[]) => void,
): void {
  const latest = useRef(onBookings);
  latest.current = onBookings;
  useEffect(() => {
    if (!customerEmail) return;
    return subscribeCustomerBookings(customerEmail, (items) => latest.current(items));
  }, [customerEmail]);
}

export function useInventorySubscription(enabled: boolean, onItems: (items: InventoryEntry[]) => void): void {
  const latest = useRef(onItems);
  latest.current = onItems;
  useEffect(() => {
    if (!enabled) return;
    return subscribeInventory((items) => latest.current(items));
  }, [enabled]);
}

export function useSeedInventoryOnSignIn(contractorId: string): void {
  useEffect(() => {
    if (!contractorId) return;
    void seedSampleInventory().catch(() => 0);
  }, [contractorId]);
}

export function useNewItemsEffect<T extends { id: string; created_at?: string }>(
  items: T[],
  enabled: boolean,
  onNew: (item: T) => void,
): void {
  const seenRef = useRef<Set<string> | null>(null);
  const latest = useRef(onNew);
  latest.current = onNew;
  useEffect(() => {
    if (!enabled) return;
    if (!seenRef.current) {
      seenRef.current = new Set(items.map((item) => item.id));
      return;
    }
    for (const item of items) {
      if (seenRef.current.has(item.id)) continue;
      seenRef.current.add(item.id);
      if (item.created_at && Date.now() - Date.parse(item.created_at) > 120_000) continue;
      latest.current(item);
    }
  }, [items, enabled]);
}

export function useIncomingDirectCalls(
  me: { role: 'customer'; customerEmail: string } | { role: 'contractor'; contractorId: string },
  onCalls: (ringing: LiveCallSession[], all: LiveCallSession[]) => void,
): void {
  const latest = useRef(onCalls);
  latest.current = onCalls;
  const key = me.role === 'customer' ? `u:${me.customerEmail.trim().toLowerCase()}` : `c:${me.contractorId}`;
  useEffect(() => {
    const [role, id] = [key.slice(0, 1), key.slice(2)];
    return subscribeLiveCalls((calls) => {
      const ringing = calls.filter((c) => {
        if (c.mode !== 'direct' || !isRingingCallStatus(c.status)) return false;
        if (Date.now() - Date.parse(c.created_at) > 60_000) return false;
        if (role === 'u') return c.caller_role === 'contractor' && (c.caller_email || '').trim().toLowerCase() === id;
        return c.caller_role === 'customer' && c.contractor_id.trim().replaceAll('-', '_') === id.replaceAll('-', '_');
      });
      latest.current(ringing, calls);
    });
  }, [key]);
}

export function usePhotoPreviewUrls(files: File[]): string[] {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const next = files.map((file) => URL.createObjectURL(file));
    setUrls(next);
    return () => {
      for (const url of next) URL.revokeObjectURL(url);
    };
  }, [files]);
  return urls;
}

export function useMarkAlertsReadEffect(alerts: InboxAlert[]): void {
  const key = alerts
    .filter((a) => !a.read)
    .map((a) => a.id)
    .join('|');
  const latest = useRef(alerts);
  latest.current = alerts;
  useEffect(() => {
    if (!key) return;
    for (const alert of latest.current.filter((a) => !a.read)) void markInboxAlertRead(alert);
  }, [key]);
}

export function useUnlockAudioOnFirstTouch(): void {
  useEffect(() => {
    const unlock = () => {
      unlockCallAudio();
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('keydown', unlock);
    return () => {
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
    };
  }, []);
}

export function useProPhotos(contractorId: string | null, reloadKey: number): { photos: ProPhoto[]; loading: boolean } {
  const [state, setState] = useState<{ key: string; photos: ProPhoto[]; loading: boolean }>({
    key: '',
    photos: [],
    loading: false,
  });
  useEffect(() => {
    if (!contractorId) return;
    let alive = true;
    const key = `${contractorId}:${reloadKey}`;
    setState((prev) => ({ key, photos: prev.key.startsWith(`${contractorId}:`) ? prev.photos : [], loading: true }));
    void fetchProPhotos(contractorId)
      .catch(() => [] as ProPhoto[])
      .then((photos) => {
        if (alive) setState({ key, photos, loading: false });
      });
    return () => {
      alive = false;
    };
  }, [contractorId, reloadKey]);
  return { photos: contractorId ? state.photos : [], loading: Boolean(contractorId) && state.loading };
}

export function useTelemetryContractor(contractorId: string): void {
  useEffect(() => {
    setTelemetryContractor(contractorId || null);
    return () => setTelemetryContractor(null);
  }, [contractorId]);
}

export function useTokenUsage(contractorId: string): {
  today: DailyTokenUsage;
  yesterday: DailyTokenUsage;
} {
  const [today, setToday] = useState<DailyTokenUsage>(EMPTY_TOKEN_USAGE);
  const [yesterday, setYesterday] = useState<DailyTokenUsage>(EMPTY_TOKEN_USAGE);
  const todayKey = usageDayKey(new Date());
  useEffect(() => {
    if (!contractorId) return;
    const offToday = subscribeTokenUsage(contractorId, todayKey, setToday);
    const offYesterday = subscribeTokenUsage(contractorId, previousDayKey(todayKey), setYesterday);
    return () => {
      offToday();
      offYesterday();
    };
  }, [contractorId, todayKey]);
  return { today, yesterday };
}

export function useGoogleCalendarConnection(): CalendarConnection {
  const [state, setState] = useState<CalendarConnection>(getCalendarConnection);
  useEffect(() => {
    void loadGoogleIdentity().catch(() => undefined);
    setState(getCalendarConnection());
    const off = onCalendarConnection(setState);
    const timer = window.setInterval(() => setState(getCalendarConnection()), 60000);
    return () => {
      off();
      window.clearInterval(timer);
    };
  }, []);
  return state;
}

export function useCalendarWriter(contractorId: string): CalendarWriter | null {
  const [writer, setWriter] = useState<CalendarWriter | null>(null);
  useEffect(() => {
    if (!contractorId) return;
    return subscribeCalendarWriter(contractorId, setWriter);
  }, [contractorId]);
  return writer;
}

export function useGoogleEvents(
  connected: boolean,
  year: number,
  monthIndex: number,
  reloadKey: number,
): { events: GoogleCalendarEvent[]; error: string } {
  const [state, setState] = useState<{ events: GoogleCalendarEvent[]; error: string }>({ events: [], error: '' });
  useEffect(() => {
    if (!connected) {
      setState({ events: [], error: '' });
      return;
    }
    let alive = true;
    const from = new Date(year, monthIndex - 1, 20);
    const to = new Date(year, monthIndex + 1, 10);
    listGoogleEvents(from, to)
      .then((events) => {
        if (alive) setState({ events, error: '' });
      })
      .catch((cause: unknown) => {
        if (alive) setState({ events: [], error: cause instanceof Error ? cause.message : 'Could not read Google Calendar.' });
      });
    return () => {
      alive = false;
    };
  }, [connected, year, monthIndex, reloadKey]);
  return state;
}

export function useGoogleCalendarPush(
  enabled: boolean,
  bookings: CalendarBooking[],
): { pushing: boolean; error: string; pushedCount: number } {
  const pushed = useRef(new Map<string, string>());
  const [state, setState] = useState({ pushing: false, error: '', pushedCount: 0 });
  const key = enabled ? bookingsToSync(bookings, new Date()).map(bookingSyncStamp).join('~') : '';
  const latest = useRef(bookings);
  latest.current = bookings;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const pending = bookingsToSync(latest.current, new Date()).filter(
      (b) => pushed.current.get(b.id) !== bookingSyncStamp(b),
    );
    if (pending.length === 0) return;
    setState((prev) => ({ ...prev, pushing: true, error: '' }));
    void (async () => {
      let error = '';
      for (const booking of pending) {
        if (!alive) return;
        try {
          if (booking.status === 'cancelled') await deleteBookingEvent(booking.id);
          else await upsertBookingEvent(booking);
          pushed.current.set(booking.id, bookingSyncStamp(booking));
        } catch (cause) {
          error = cause instanceof Error ? cause.message : 'Google Calendar sync failed.';
          break;
        }
      }
      if (alive) setState({ pushing: false, error, pushedCount: pushed.current.size });
    })();
    return () => {
      alive = false;
    };
  }, [enabled, key]);
  return state;
}

export function useScrollToTopOnChange(key: string): void {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [key]);
}

export type CoachLine = { speaker: 'You' | 'Coach'; text: string };
export type CoachStatus = 'idle' | 'connecting' | 'live' | 'error';

/**
 * Live voice + camera coaching: opens the back camera into `videoRef`, connects a Gemini Live
 * session with the coach instruction, sends about one JPEG frame per second, and collects the
 * spoken transcript. Everything is torn down when `active` turns false or the view unmounts.
 */
export function useLiveCoach(params: {
  active: boolean;
  trade: string;
  jobContext: string;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const { active, trade, jobContext, videoRef } = params;
  const [lines, setLines] = useState<CoachLine[]>([]);
  const [status, setStatus] = useState<CoachStatus>('idle');
  const [notice, setNotice] = useState('');
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const sessionRef = useRef<ReceptionistLiveSession | null>(null);
  const cameraOnRef = useRef(true);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    const ctx = new AudioContext();
    const session = new ReceptionistLiveSession(ctx, buildCoachInstruction(trade, jobContext));
    sessionRef.current = session;
    cameraOnRef.current = true;
    setLines([]);
    setNotice('');
    setMuted(false);
    setCameraOn(true);
    setStatus('connecting');

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 } },
          audio: false,
        });
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
      } catch {
        setNotice('Camera is unavailable or blocked. Voice coaching still works.');
      }
      try {
        await ctx.resume().catch(() => undefined);
        await session.connect({
          onTurn: (turn) =>
            setLines((prev) => [...prev, { speaker: turn.role === 'customer' ? 'You' : 'Coach', text: turn.text }].slice(-12) as CoachLine[]),
        });
        if (cancelled) return;
        session.openMic();
        setStatus('live');
        await session.sendText(
          "Introduce yourself in one short sentence as the contractor's live coach, then ask what they are working on and to show you the equipment.",
        );
      } catch (cause) {
        if (!cancelled) {
          setStatus('error');
          setNotice(`Live coach couldn't connect: ${cause instanceof Error ? cause.message : 'unknown error'}`);
        }
        return;
      }
      const canvas = document.createElement('canvas');
      timer = window.setInterval(() => {
        const video = videoRef.current;
        if (!cameraOnRef.current || !video || video.readyState < 2 || !video.videoWidth) return;
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        void session.sendVideoFrame(dataUrl.slice(dataUrl.indexOf(',') + 1));
      }, 1000);
    })();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
      void session.stop();
      void ctx.close().catch(() => undefined);
      sessionRef.current = null;
      setStatus('idle');
    };
  }, [active, trade, jobContext, videoRef]);

  function toggleMute(): void {
    const next = !muted;
    setMuted(next);
    sessionRef.current?.setMuted(next);
  }

  function toggleCamera(): void {
    const next = !cameraOn;
    cameraOnRef.current = next;
    setCameraOn(next);
  }

  return { lines, status, notice, muted, cameraOn, toggleMute, toggleCamera };
}

