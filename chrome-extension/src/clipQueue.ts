import type { ClippedLead, ClippedSupplierPart } from './hybridClipper';

export const CLIP_QUEUE_STORAGE_KEY = 'sitesightClipQueue';
const MAX_CLIP_QUEUE_ITEMS = 100;

export type QueuedClipKind = 'lead' | 'part';
export type QueuedClipSyncStatus = 'pending' | 'synced' | 'failed';

type QueuedClipBase = {
  id: string;
  sourceUrl: string;
  queuedAt: string;
  status: QueuedClipSyncStatus;
  syncedAt?: string;
  firestoreId?: string;
  lastError?: string;
};

export type QueuedLeadClip = QueuedClipBase & {
  kind: 'lead';
  payload: ClippedLead;
};

export type QueuedPartClip = QueuedClipBase & {
  kind: 'part';
  payload: ClippedSupplierPart;
};

export type QueuedClipItem = QueuedLeadClip | QueuedPartClip;

export type EnqueueClipInput =
  | {
      kind: 'lead';
      payload: ClippedLead;
      sourceUrl?: string;
      status?: QueuedClipSyncStatus;
      firestoreId?: string;
    }
  | {
      kind: 'part';
      payload: ClippedSupplierPart;
      sourceUrl?: string;
      status?: QueuedClipSyncStatus;
      firestoreId?: string;
    };

export type BatchSyncResult = {
  syncedCount: number;
  failedCount: number;
  skippedCount: number;
  items: QueuedClipItem[];
};

type ChromeStorageLocalLike = {
  get: (keys: string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
};

let queueSeq = 0;

function getChromeStorageLocal(): ChromeStorageLocalLike | null {
  const g = globalThis as {
    chrome?: {
      storage?: {
        local?: Partial<ChromeStorageLocalLike>;
      };
    };
  };
  const local = g.chrome?.storage?.local;
  if (local && typeof local.get === 'function' && typeof local.set === 'function') {
    return local as ChromeStorageLocalLike;
  }
  return null;
}

function getWebLocalStorage(): Storage | null {
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Access may be restricted in sandboxed contexts.
  }
  return null;
}

function isValidQueuedClipItem(item: unknown): item is QueuedClipItem {
  if (!item || typeof item !== 'object') return false;
  const rec = item as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id) return false;
  if (rec.kind !== 'lead' && rec.kind !== 'part') return false;
  if (!rec.payload || typeof rec.payload !== 'object') return false;
  if (rec.status !== 'pending' && rec.status !== 'synced' && rec.status !== 'failed') return false;
  if (typeof rec.queuedAt !== 'string') return false;
  return true;
}

function normalizeQueueArray(raw: unknown): QueuedClipItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidQueuedClipItem).slice(0, MAX_CLIP_QUEUE_ITEMS);
}

function readFromLocalStorageFallback(): QueuedClipItem[] {
  const storage = getWebLocalStorage();
  if (!storage) return [];
  try {
    const serialized = storage.getItem(CLIP_QUEUE_STORAGE_KEY);
    if (!serialized) return [];
    return normalizeQueueArray(JSON.parse(serialized));
  } catch {
    return [];
  }
}

function writeToLocalStorageFallback(items: QueuedClipItem[]): void {
  const storage = getWebLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(CLIP_QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in fallback mode.
  }
}

export async function loadClipQueue(): Promise<QueuedClipItem[]> {
  const chromeLocal = getChromeStorageLocal();
  if (chromeLocal) {
    try {
      const data = await chromeLocal.get([CLIP_QUEUE_STORAGE_KEY]);
      return normalizeQueueArray(data?.[CLIP_QUEUE_STORAGE_KEY]);
    } catch {
      return readFromLocalStorageFallback();
    }
  }
  return readFromLocalStorageFallback();
}

export async function saveClipQueue(items: QueuedClipItem[]): Promise<void> {
  const bounded = items.slice(0, MAX_CLIP_QUEUE_ITEMS);
  const chromeLocal = getChromeStorageLocal();
  if (chromeLocal) {
    try {
      await chromeLocal.set({ [CLIP_QUEUE_STORAGE_KEY]: bounded });
      return;
    } catch {
      writeToLocalStorageFallback(bounded);
      return;
    }
  }
  writeToLocalStorageFallback(bounded);
}

export async function enqueueClip(input: EnqueueClipInput): Promise<QueuedClipItem> {
  const existing = await loadClipQueue();
  queueSeq += 1;
  const now = new Date().toISOString();
  const status: QueuedClipSyncStatus = input.status ?? 'pending';
  const base: QueuedClipBase = {
    id: `clip_${Date.now()}_${queueSeq}`,
    sourceUrl: (input.sourceUrl ?? '').trim(),
    queuedAt: now,
    status,
    ...(status === 'synced' ? { syncedAt: now } : {}),
    ...(input.firestoreId ? { firestoreId: input.firestoreId } : {}),
  };

  const created: QueuedClipItem =
    input.kind === 'lead'
      ? { ...base, kind: 'lead', payload: input.payload }
      : { ...base, kind: 'part', payload: input.payload };

  await saveClipQueue([created, ...existing]);
  return created;
}

export async function enqueueLeadClip(lead: ClippedLead, sourceUrl = ''): Promise<QueuedLeadClip> {
  return (await enqueueClip({ kind: 'lead', payload: lead, sourceUrl })) as QueuedLeadClip;
}

export async function enqueuePartClip(
  part: ClippedSupplierPart,
  sourceUrl = '',
): Promise<QueuedPartClip> {
  return (await enqueueClip({ kind: 'part', payload: part, sourceUrl })) as QueuedPartClip;
}

export async function removeQueuedClip(id: string): Promise<QueuedClipItem[]> {
  const existing = await loadClipQueue();
  const next = existing.filter((item) => item.id !== id);
  await saveClipQueue(next);
  return next;
}

export async function clearSyncedClips(): Promise<QueuedClipItem[]> {
  const existing = await loadClipQueue();
  const next = existing.filter((item) => item.status !== 'synced');
  await saveClipQueue(next);
  return next;
}

export async function clearClipQueue(): Promise<void> {
  await saveClipQueue([]);
}

export async function batchSyncClipQueue(handlers: {
  pushLead: (lead: ClippedLead) => Promise<string>;
  pushPart: (part: ClippedSupplierPart) => Promise<string>;
}): Promise<BatchSyncResult> {
  const existing = await loadClipQueue();
  let syncedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  const updated: QueuedClipItem[] = [];

  for (const item of existing) {
    if (item.status === 'synced') {
      skippedCount += 1;
      updated.push(item);
      continue;
    }

    try {
      const firestoreId =
        item.kind === 'lead'
          ? await handlers.pushLead(item.payload)
          : await handlers.pushPart(item.payload);
      const { lastError: _clearedError, ...rest } = item;
      void _clearedError;
      updated.push({
        ...rest,
        status: 'synced',
        syncedAt: new Date().toISOString(),
        firestoreId,
      });
      syncedCount += 1;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Cloud Firestore sync failed.';
      updated.push({
        ...item,
        status: 'failed',
        lastError: message,
      });
      failedCount += 1;
    }
  }

  await saveClipQueue(updated);
  return { syncedCount, failedCount, skippedCount, items: updated };
}
