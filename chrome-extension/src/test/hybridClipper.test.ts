import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_EXT_CLOUD_FAST_MODEL,
  DEFAULT_EXT_CLOUD_VISION_MODEL,
} from '../firebaseExt';
import {
  batchSyncClipQueue,
  CLIP_QUEUE_STORAGE_KEY,
  clearClipQueue,
  clearSyncedClips,
  enqueueLeadClip,
  enqueuePartClip,
  loadClipQueue,
  parseClippedLeadJson,
  parseSupplierPartJson,
  removeQueuedClip,
  scrubClipLocally,
  type ClippedLead,
  type ClippedSupplierPart,
} from '../hybridClipper';
import {
  SAMPLE_CUSTOMER_EMAIL_PRESET,
  SAMPLE_SUPPLIER_SKU_PRESET,
  SidePanelApp,
} from '../SidePanelApp';

const SAMPLE_LEAD: ClippedLead = {
  customer_name: 'Maya Patel',
  phone: '+1 408 555 0142',
  address: '418 Willow Glen Way',
  service_type: 'electrical',
  urgency: 'urgent',
  summary: 'Kitchen GFCI tripping repeatedly.',
  where: 'on_device',
  latencyMs: 22,
};

const SAMPLE_PART: ClippedSupplierPart = {
  sku: 'HVAC-CAP-455',
  name: 'Dual Run Capacitor 45/5',
  service_type: 'hvac',
  quantity: 2,
  unit_cost_cents: 2100,
  supplier: 'Ferguson',
  where: 'on_device',
  latencyMs: 15,
};

describe('Chrome Side-Panel Extension hybrid clipper', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete (globalThis as { chrome?: unknown }).chrome;
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    delete (globalThis as { chrome?: unknown }).chrome;
  });

  it('defaults cloud models to gemini-3.5-flash-lite and gemini-3.5-flash', () => {
    expect(DEFAULT_EXT_CLOUD_FAST_MODEL).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_EXT_CLOUD_VISION_MODEL).toBe('gemini-3.5-flash');
  });

  it('parses structured homeowner leads from Gemini output and handles fallbacks', () => {
    expect(
      parseClippedLeadJson(
        'Result: {"customer_name":"Maya Patel","phone":"+1 408 555 0142","address":"418 Willow Glen Way","service_type":"electrical","urgency":"urgent","summary":"Kitchen GFCI tripping repeatedly."}',
      ),
    ).toEqual({
      customer_name: 'Maya Patel',
      phone: '+1 408 555 0142',
      address: '418 Willow Glen Way',
      service_type: 'electrical',
      urgency: 'urgent',
      summary: 'Kitchen GFCI tripping repeatedly.',
    });

    expect(
      parseClippedLeadJson('```json\n{"service":"plumbing","urgency":"unknown","summary":"Water heater leak"}\n```'),
    ).toEqual({
      customer_name: 'Web Lead',
      phone: '+1 000 000 0000',
      address: '',
      service_type: 'plumbing',
      urgency: 'routine',
      summary: 'Water heater leak',
    });

    expect(parseClippedLeadJson('no json here')).toBeNull();
    expect(parseClippedLeadJson('{"customer_name":"No Summary","summary":"   "}')).toBeNull();
  });

  it('parses supplier SKUs from product tabs and clamps invalid quantities/costs', () => {
    expect(
      parseSupplierPartJson(
        '{"sku":"HVAC-CAP-455","name":"Dual Run Capacitor 45/5","service_type":"hvac","quantity":2,"unit_cost_cents":2100,"supplier":"Ferguson"}',
      ),
    ).toEqual({
      sku: 'HVAC-CAP-455',
      name: 'Dual Run Capacitor 45/5',
      service_type: 'hvac',
      quantity: 2,
      unit_cost_cents: 2100,
      supplier: 'Ferguson',
    });

    expect(
      parseSupplierPartJson('{"sku":"PLB-VALVE-1","name":"Quarter Turn Ball Valve","quantity":0,"unit_cost_cents":10}'),
    ).toEqual({
      sku: 'PLB-VALVE-1',
      name: 'Quarter Turn Ball Valve',
      service_type: 'hvac',
      quantity: 1,
      unit_cost_cents: 100,
      supplier: 'Web Supplier',
    });

    expect(parseSupplierPartJson('{"sku":"","name":"Missing SKU"}')).toBeNull();
  });

  it('scrubs gate codes, alarm PINs, and emails locally before clipping', () => {
    const cleaned = scrubClipLocally(
      'Gate code is 4821#, alarm pin: 9982, contact maya@example.com or dispatch@sitesight.test',
    );
    expect(cleaned).not.toContain('4821#');
    expect(cleaned).not.toContain('9982');
    expect(cleaned).not.toContain('maya@example.com');
    expect(cleaned).not.toContain('dispatch@sitesight.test');
    expect(cleaned).toContain('[REDACTED_CODE]');
    expect(cleaned).toContain('[REDACTED_EMAIL]');
  });

  it('persists and manages offline clip queue in chrome.storage.local when available', async () => {
    const memoryStore: Record<string, unknown> = {};
    const getSpy = vi.fn(async (keys: string[]) => {
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = memoryStore[k];
      return out;
    });
    const setSpy = vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(memoryStore, items);
    });
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: { get: getSpy, set: setSpy },
      },
    };

    const queuedLead = await enqueueLeadClip(SAMPLE_LEAD, 'https://mail.google.com');
    const queuedPart = await enqueuePartClip(SAMPLE_PART, 'https://www.ferguson.com');

    expect(setSpy).toHaveBeenCalled();
    const loaded = await loadClipQueue();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].id).toBe(queuedPart.id);
    expect(loaded[1].id).toBe(queuedLead.id);
    expect(window.localStorage.getItem(CLIP_QUEUE_STORAGE_KEY)).toBeNull();

    const afterRemove = await removeQueuedClip(queuedPart.id);
    expect(afterRemove).toHaveLength(1);
    expect(afterRemove[0].id).toBe(queuedLead.id);

    await clearClipQueue();
    expect(await loadClipQueue()).toEqual([]);
  });

  it('falls back to localStorage when chrome.storage.local is absent or throws', async () => {
    const leadClip = await enqueueLeadClip(SAMPLE_LEAD, 'https://mail.google.com');
    expect(window.localStorage.getItem(CLIP_QUEUE_STORAGE_KEY)).toBeTruthy();
    expect(await loadClipQueue()).toHaveLength(1);

    // Simulate chrome.storage.local throwing at runtime -> should fall back to localStorage seamlessly
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async () => {
            throw new Error('Extension context invalidated');
          }),
          set: vi.fn(async () => {
            throw new Error('Extension context invalidated');
          }),
        },
      },
    };

    const fallbackLoaded = await loadClipQueue();
    expect(fallbackLoaded).toHaveLength(1);
    expect(fallbackLoaded[0].id).toBe(leadClip.id);

    await enqueuePartClip(SAMPLE_PART, 'https://www.ferguson.com');
    expect(await loadClipQueue()).toHaveLength(2);
  });

  it('batch-syncs queued leads and supplier SKUs to Cloud Firestore and retains failed clips for retry', async () => {
    await enqueueLeadClip(SAMPLE_LEAD, 'https://mail.google.com');
    await enqueuePartClip(SAMPLE_PART, 'https://www.ferguson.com');

    let shouldFailLead = true;
    const pushLead = vi.fn(async (lead: ClippedLead) => {
      if (shouldFailLead) throw new Error('Network offline');
      return `ext_req_synced_${lead.service_type}`;
    });
    const pushPart = vi.fn(async (part: ClippedSupplierPart) => `ext_inv_synced_${part.sku}`);

    const firstAttempt = await batchSyncClipQueue({ pushLead, pushPart });
    expect(firstAttempt.syncedCount).toBe(1);
    expect(firstAttempt.failedCount).toBe(1);
    expect(firstAttempt.skippedCount).toBe(0);

    const partEntry = firstAttempt.items.find((i) => i.kind === 'part');
    const leadEntry = firstAttempt.items.find((i) => i.kind === 'lead');
    expect(partEntry?.status).toBe('synced');
    expect(partEntry?.firestoreId).toBe('ext_inv_synced_HVAC-CAP-455');
    expect(leadEntry?.status).toBe('failed');
    expect(leadEntry?.lastError).toBe('Network offline');

    // Retry once connectivity recovers: already-synced SKU is skipped, failed lead syncs
    shouldFailLead = false;
    const secondAttempt = await batchSyncClipQueue({ pushLead, pushPart });
    expect(secondAttempt.syncedCount).toBe(1);
    expect(secondAttempt.failedCount).toBe(0);
    expect(secondAttempt.skippedCount).toBe(1);
    expect(pushPart).toHaveBeenCalledTimes(1);

    const remainingUnsynced = await clearSyncedClips();
    expect(remainingUnsynced).toEqual([]);
  });

  it('supports 1-click Sample Customer Email & Supplier SKU presets, offline queueing, inspection, and batch sync in SidePanelApp', async () => {
    const pushLead = vi.fn(async () => 'ext_req_batch_101');
    const pushPart = vi.fn(async () => 'ext_inv_batch_202');

    const leadExtractor = vi.fn(async (text: string, sourceUrl?: string) => ({
      customer_name: 'Carlos Mendez',
      phone: '',
      address: '742 Evergreen Way, San Jose, CA',
      service_type: 'hvac' as const,
      urgency: 'urgent' as const,
      summary: `Heat pump fault E4 (${sourceUrl}) ${text.includes('9314#') ? 'UNSCRUBBED' : 'scrubbed'}`,
      where: 'in_cloud' as const,
      latencyMs: 321,
    }));
    const partExtractor = vi.fn(async () => ({
      sku: 'HVAC-CAP-455',
      name: 'Titan Pro 45/5 MFD 440V Oval Dual Run Capacitor',
      service_type: 'hvac' as const,
      quantity: 4,
      unit_cost_cents: 2150,
      supplier: 'Ferguson HVAC',
      where: 'in_cloud' as const,
      latencyMs: 210,
    }));

    render(
      createElement(SidePanelApp, {
        syncHandlers: { pushLead, pushPart },
        extractors: { lead: leadExtractor, part: partExtractor },
      }),
    );

    const textarea = screen.getByLabelText('Clipped webpage or email text') as HTMLTextAreaElement;

    // 1-click Sample Customer Email preset runs the real extraction path, then queue offline
    fireEvent.click(screen.getByRole('button', { name: /Sample Customer Email/i }));
    expect(textarea.value).toBe(SAMPLE_CUSTOMER_EMAIL_PRESET.text);
    await waitFor(() => {
      expect(screen.getByText('Carlos Mendez')).toBeInTheDocument();
    });
    expect(leadExtractor).toHaveBeenCalledTimes(1);
    expect(leadExtractor.mock.calls[0][1]).toBe(SAMPLE_CUSTOMER_EMAIL_PRESET.sourceUrl);
    expect(screen.getByText(/scrubbed/)).not.toHaveTextContent('UNSCRUBBED');

    fireEvent.click(screen.getByRole('button', { name: /Queue Offline/i }));
    await waitFor(() => {
      expect(screen.getByText(/1 pending · 1 total/i)).toBeInTheDocument();
    });

    // 1-click Sample Supplier SKU preset + queue offline
    fireEvent.click(screen.getByRole('button', { name: /Sample Supplier SKU/i }));
    expect(textarea.value).toBe(SAMPLE_SUPPLIER_SKU_PRESET.text);
    await waitFor(() => {
      expect(screen.getByText('HVAC-CAP-455')).toBeInTheDocument();
    });
    expect(partExtractor).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Queue Offline/i }));
    await waitFor(() => {
      expect(screen.getByText(/2 pending · 2 total/i)).toBeInTheDocument();
    });

    // Inspect queued customer lead from history queue
    const inspectButtons = screen.getAllByRole('button', { name: 'Inspect' });
    expect(inspectButtons).toHaveLength(2);
    fireEvent.click(inspectButtons[1]);
    expect(textarea.value).toContain('Carlos Mendez');

    // Batch-sync both queued clips to Cloud Firestore
    fireEvent.click(screen.getByRole('button', { name: /Batch Sync \(2\)/i }));
    await waitFor(() => {
      expect(screen.getByText(/Batch synced 2 queued clip\(s\) to Cloud Firestore\./i)).toBeInTheDocument();
    });
    expect(pushLead).toHaveBeenCalledTimes(1);
    expect(pushPart).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/0 pending · 2 total/i)).toBeInTheDocument();
  });

  it('shows the real Firebase AI Logic error instead of a canned card when a preset cannot run', async () => {
    const failingLead = vi.fn(async () => {
      throw new Error('Firebase is not configured for the extension.');
    });
    render(createElement(SidePanelApp, { extractors: { lead: failingLead } }));
    fireEvent.click(screen.getByRole('button', { name: /Sample Customer Email/i }));
    await waitFor(() => {
      expect(screen.getByText(/Firebase is not configured for the extension\./i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/ON_DEVICE · \d+ms/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Carlos Mendez')).not.toBeInTheDocument();
  });

  it('syncs clips via useExtensionClipSync across chrome.storage.local, runtime messages, storage changes, online/offline events, and cleans up listeners on unmount', async () => {
    const memoryStore: Record<string, unknown> = {
      sitesightLatestClip: {
        text: 'Initial stored clip from context menu',
        sourceUrl: 'https://mail.google.com/mail/u/0/#inbox/stored',
      },
    };
    const runtimeListeners: Array<(msg: { type?: string; clip?: { text?: string; sourceUrl?: string } }) => void> = [];
    const storageListeners: Array<(changes: Record<string, unknown>, areaName: string) => void> = [];

    const removeRuntimeListener = vi.fn((cb: (msg: { type?: string; clip?: { text?: string; sourceUrl?: string } }) => void) => {
      const idx = runtimeListeners.indexOf(cb);
      if (idx >= 0) runtimeListeners.splice(idx, 1);
    });
    const removeStorageListener = vi.fn((cb: (changes: Record<string, unknown>, areaName: string) => void) => {
      const idx = storageListeners.indexOf(cb);
      if (idx >= 0) storageListeners.splice(idx, 1);
    });

    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (keys: string[]) => {
            const out: Record<string, unknown> = {};
            for (const k of keys) out[k] = memoryStore[k];
            return out;
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(memoryStore, items);
          }),
        },
        onChanged: {
          addListener: vi.fn((cb: (changes: Record<string, unknown>, areaName: string) => void) => {
            storageListeners.push(cb);
          }),
          removeListener: removeStorageListener,
        },
      },
      runtime: {
        onMessage: {
          addListener: vi.fn((cb: (msg: { type?: string; clip?: { text?: string; sourceUrl?: string } }) => void) => {
            runtimeListeners.push(cb);
          }),
          removeListener: removeRuntimeListener,
        },
      },
    };

    const { unmount } = render(createElement(SidePanelApp));
    const textarea = screen.getByLabelText('Clipped webpage or email text') as HTMLTextAreaElement;

    await waitFor(() => {
      expect(textarea.value).toBe('Initial stored clip from context menu');
    });

    runtimeListeners[0]?.({
      type: 'SITESIGHT_CLIP_UPDATED',
      clip: {
        text: 'Live message clip from background worker',
        sourceUrl: 'https://www.ferguson.com/product/live',
      },
    });
    await waitFor(() => {
      expect(textarea.value).toBe('Live message clip from background worker');
    });

    memoryStore[CLIP_QUEUE_STORAGE_KEY] = [
      {
        id: 'clip_sync_ext_1',
        kind: 'lead',
        payload: SAMPLE_LEAD,
        sourceUrl: 'https://mail.google.com',
        queuedAt: '2026-11-21T04:00:00.000Z',
        status: 'pending',
      },
    ];
    storageListeners[0]?.({ [CLIP_QUEUE_STORAGE_KEY]: { newValue: memoryStore[CLIP_QUEUE_STORAGE_KEY] } }, 'local');
    await waitFor(() => {
      expect(screen.getByText(/1 pending · 1 total/i)).toBeInTheDocument();
    });

    fireEvent(window, new Event('offline'));
    expect(screen.getByText('OFFLINE')).toBeInTheDocument();
    fireEvent(window, new Event('online'));
    expect(screen.getByText('ONLINE')).toBeInTheDocument();

    unmount();
    expect(removeRuntimeListener).toHaveBeenCalledTimes(1);
    expect(removeStorageListener).toHaveBeenCalledTimes(1);
    expect(runtimeListeners).toHaveLength(0);
    expect(storageListeners).toHaveLength(0);
  });
});
