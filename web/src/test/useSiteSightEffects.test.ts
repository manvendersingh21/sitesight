import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api';
import * as firebase from '../firebase';
import * as hybrid from '../hybrid';
import {
  useAppShellEffects,
  useContractorPushEffect,
  useCustomerRecall,
  useCustomerSessionPrefill,
  useDesktopShellEffects,
  useDocumentTitle,
  useHybridLabSync,
  useVoiceDockLifecycle,
  type BeforeInstallPromptEvent,
} from '../hooks/useSiteSightEffects';
import type { SiteSightLiveVoiceController } from '../geminiLiveVoice';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    lookupCustomer: vi.fn(),
    loadAccount: vi.fn(),
  };
});

vi.mock('../firebase', async () => {
  const actual = await vi.importActual<typeof import('../firebase')>('../firebase');
  return {
    ...actual,
    ensureAppCheck: vi.fn(() => 'debug_ready' as const),
    loadHybridRemoteConfig: vi.fn().mockResolvedValue(actual.DEFAULT_REMOTE_SETTINGS),
    isFirebasePushConfigured: vi.fn(() => false),
    registerContractorPush: vi.fn(),
  };
});

vi.mock('../hybrid', async () => {
  const actual = await vi.importActual<typeof import('../hybrid')>('../hybrid');
  return {
    ...actual,
    checkOnDeviceAvailability: vi.fn().mockResolvedValue('available'),
  };
});

describe('useSiteSightEffects custom hooks', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('updates document.title via useDocumentTitle and useAppShellEffects with popstate routing', () => {
    renderHook(() => useDocumentTitle('Custom Title — SiteSight'));
    expect(document.title).toBe('Custom Title — SiteSight');

    const setContractor = vi.fn();
    const setAccount = vi.fn();
    const setMenuOpen = vi.fn();

    const { rerender } = renderHook(
      ({ contractor, account }) =>
        useAppShellEffects({
          contractor,
          account,
          setContractor,
          setAccount,
          setMenuOpen,
        }),
      { initialProps: { contractor: false, account: false } },
    );

    expect(firebase.ensureAppCheck).toHaveBeenCalled();
    expect(firebase.loadHybridRemoteConfig).toHaveBeenCalled();
    expect(document.title).toBe('SiteSight — Hybrid AI Home & Field Dispatch');

    rerender({ contractor: true, account: false });
    expect(document.title).toBe('Contractor workspace — SiteSight');

    window.history.pushState({}, '', '/account/');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(setContractor).toHaveBeenCalledWith(false);
    expect(setAccount).toHaveBeenCalledWith(true);
    expect(setMenuOpen).toHaveBeenCalledWith(false);
  });

  it('debounces phone recall lookups and clears short numbers', async () => {
    const profile: api.CustomerProfile = {
      id: 'cust_1',
      created_at: '2026-11-20T00:00:00Z',
      customer_name: 'Maya Patel',
      phone: '+1 408 555 0142',
      preferred_trade: 'hvac',
      interactions: [],
    };
    vi.mocked(api.lookupCustomer).mockResolvedValue(profile);
    const onRecall = vi.fn();

    const { result, rerender } = renderHook(({ phone }) => useCustomerRecall(phone, onRecall), {
      initialProps: { phone: '123' },
    });
    expect(result.current).toBeNull();
    expect(api.lookupCustomer).not.toHaveBeenCalled();

    rerender({ phone: '+1 408 555 0142' });
    await waitFor(() => expect(result.current).toEqual(profile));
    expect(onRecall).toHaveBeenCalledWith(profile);
  });

  it('handles desktop shell keyboard shortcuts, connectivity events, and PWA install prompt', async () => {
    const setOnline = vi.fn();
    const setNanoStatus = vi.fn();
    const setInstallEvent = vi.fn();
    let paletteState = false;
    const setPaletteOpen = vi.fn((updater: boolean | ((prev: boolean) => boolean)) => {
      paletteState = typeof updater === 'function' ? updater(paletteState) : updater;
    });

    renderHook(() =>
      useDesktopShellEffects({
        setOnline,
        setNanoStatus,
        setInstallEvent,
        setPaletteOpen,
      }),
    );

    await waitFor(() => expect(hybrid.checkOnDeviceAvailability).toHaveBeenCalled());
    expect(setNanoStatus).toHaveBeenCalledWith('available');

    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    expect(setOnline).toHaveBeenCalledWith(false);
    expect(setOnline).toHaveBeenCalledWith(true);
    expect(paletteState).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(paletteState).toBe(false);

    const installEvt: BeforeInstallPromptEvent = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => {
      window.dispatchEvent(installEvt);
    });
    expect(setInstallEvent).toHaveBeenCalledWith(installEvt);
  });

  it('prefills saved customer account details and cleans up voice controller on unmount', async () => {
    const nameInput = document.createElement('input');
    nameInput.id = 'customer_name';
    const phoneInput = document.createElement('input');
    phoneInput.id = 'phone';
    const addressInput = document.createElement('input');
    addressInput.id = 'address';
    document.body.append(nameInput, phoneInput, addressInput);

    vi.mocked(api.loadAccount).mockResolvedValue({
      email: 'maya@example.com',
      display_name: 'Maya Patel',
      profile: {
        id: 'cust_1',
        created_at: '2026-11-20T00:00:00Z',
        customer_name: 'Maya Patel',
        phone: '+1 408 555 0142',
        address: '418 Willow Glen Way',
        preferred_trade: 'plumbing',
        interactions: [],
      },
    });

    const onServiceChange = vi.fn();
    const setPhone = vi.fn();
    const setSavedNote = vi.fn();

    renderHook(() =>
      useCustomerSessionPrefill({
        customerSession: {
          user: { uid: 'u1', email: 'maya@example.com', displayName: 'Maya Patel', isAnonymous: false },
          idToken: 'tok',
          role: 'customer',
        },
        onServiceChange,
        setPhone,
        setSavedNote,
      }),
    );

    await waitFor(() => expect(setSavedNote).toHaveBeenCalled());
    expect(nameInput.value).toBe('Maya Patel');
    expect(phoneInput.value).toBe('+1 408 555 0142');
    expect(addressInput.value).toBe('418 Willow Glen Way');
    expect(onServiceChange).toHaveBeenCalledWith('plumbing');

    nameInput.remove();
    phoneInput.remove();
    addressInput.remove();

    const stop = vi.fn().mockResolvedValue(undefined);
    const controllerRef: { current: SiteSightLiveVoiceController | null } = {
      current: { stop } as unknown as SiteSightLiveVoiceController,
    };
    const setOpen = vi.fn();
    const { unmount } = renderHook(() => useVoiceDockLifecycle(controllerRef, setOpen));
    act(() => {
      document.dispatchEvent(new CustomEvent('sitesight-open-voice'));
    });
    expect(setOpen).toHaveBeenCalledWith(true);
    unmount();
    expect(stop).toHaveBeenCalled();

    const { result: pushResult } = renderHook(() => useContractorPushEffect('Contractor', () => {}));
    expect(pushResult.current).toBe('unavailable');
  });

  it('tracks live online and offline connectivity inside useHybridLabSync while drawer is open', async () => {
    const setStatus = vi.fn();
    const setRemote = vi.fn();
    const setTelemetry = vi.fn();
    const setOnline = vi.fn();

    const { unmount } = renderHook(() =>
      useHybridLabSync({
        open: true,
        setStatus,
        setRemote,
        setTelemetry,
        setOnline,
      }),
    );

    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('available'));
    expect(setOnline).toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });

    expect(setOnline).toHaveBeenCalledWith(false);
    expect(setOnline).toHaveBeenCalledWith(true);
    unmount();
  });
});
