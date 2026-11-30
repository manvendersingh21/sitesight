import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from 'firebase/ai';
import { addDoc, collection, doc, setDoc } from 'firebase/firestore';
import { ensureExtAppCheck, ensureExtSignedIn, extApp, extDb, getCloudModelFromRemoteConfig } from './firebaseExt';
import {
  batchSyncClipQueue as runBatchSyncClipQueue,
  CLIP_QUEUE_STORAGE_KEY,
  clearClipQueue,
  clearSyncedClips,
  enqueueClip,
  enqueueLeadClip,
  enqueuePartClip,
  loadClipQueue,
  removeQueuedClip,
  saveClipQueue,
  type BatchSyncResult,
  type EnqueueClipInput,
  type QueuedClipItem,
  type QueuedClipKind,
  type QueuedClipSyncStatus,
  type QueuedLeadClip,
  type QueuedPartClip,
} from './clipQueue';

export {
  CLIP_QUEUE_STORAGE_KEY,
  clearClipQueue,
  clearSyncedClips,
  enqueueClip,
  enqueueLeadClip,
  enqueuePartClip,
  loadClipQueue,
  removeQueuedClip,
  saveClipQueue,
  type BatchSyncResult,
  type EnqueueClipInput,
  type QueuedClipItem,
  type QueuedClipKind,
  type QueuedClipSyncStatus,
  type QueuedLeadClip,
  type QueuedPartClip,
};

export type TradeType = 'hvac' | 'plumbing' | 'electrical';
export type InferenceWhere = 'on_device' | 'in_cloud';

export type ClippedLead = {
  customer_name: string;
  phone: string;
  address: string;
  service_type: TradeType;
  urgency: 'routine' | 'urgent' | 'emergency';
  summary: string;
  where: InferenceWhere;
  latencyMs: number;
};

export type ClippedSupplierPart = {
  sku: string;
  name: string;
  service_type: TradeType;
  quantity: number;
  unit_cost_cents: number;
  supplier: string;
  where: InferenceWhere;
  latencyMs: number;
};

let warmed = false;
let firestoreDocSeq = 0;

export function scrubClipLocally(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\b(?:\d[ -]*?){13,16}\b/g, '[REDACTED_CARD]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_SSN]')
    .replace(/\b(gate\s*(?:code|pin)|lockbox(?:\s*(?:code|pin))?|keypad(?:\s*(?:code|pin))?|door\s*code|alarm\s*(?:code|pin)|pin)(?:\s+(?:is\s*)?|\s*[:#=]\s*)(?!\[REDACTED)([A-Za-z0-9*#-]{3,12})\b/gi, '$1 [REDACTED_CODE]')
    .replace(/\b((?:wifi|wi-fi)(?:\s+(?:passcode|password|key|secret))?|passcode|password)(?:\s+(?:is\s*)?|\s*[:=]\s*)(?!\[REDACTED)([^\s,;]{4,32})/gi, '$1 [REDACTED_SECRET]');
}

export function parseClippedLeadJson(text: string): Omit<ClippedLead, 'where' | 'latencyMs'> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const tradeRaw = String(parsed.service_type ?? parsed.service ?? '').trim().toLowerCase();
  const service_type: TradeType =
    tradeRaw === 'hvac' || tradeRaw === 'plumbing' || tradeRaw === 'electrical' ? tradeRaw : 'hvac';
  const urgencyRaw = String(parsed.urgency ?? 'routine').trim().toLowerCase();
  const urgency =
    urgencyRaw === 'emergency' || urgencyRaw === 'urgent' || urgencyRaw === 'routine' ? urgencyRaw : 'routine';
  const summary = String(parsed.summary ?? '').trim();
  if (!summary) return null;

  return {
    customer_name: String(parsed.customer_name || 'Web Lead').trim(),
    phone: String(parsed.phone || '+1 000 000 0000').trim(),
    address: String(parsed.address || '').trim(),
    service_type,
    urgency,
    summary,
  };
}

export function parseSupplierPartJson(text: string): Omit<ClippedSupplierPart, 'where' | 'latencyMs'> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const sku = String(parsed.sku ?? '').trim();
  const name = String(parsed.name ?? '').trim();
  if (!sku || !name) return null;
  const tradeRaw = String(parsed.service_type ?? 'hvac').trim().toLowerCase();
  const service_type: TradeType =
    tradeRaw === 'hvac' || tradeRaw === 'plumbing' || tradeRaw === 'electrical' ? tradeRaw : 'hvac';
  return {
    sku,
    name,
    service_type,
    quantity: Math.max(1, Math.round(Number(parsed.quantity ?? 1) || 1)),
    unit_cost_cents: Math.max(100, Math.round(Number(parsed.unit_cost_cents ?? 4500) || 4500)),
    supplier: String(parsed.supplier || 'Web Supplier').trim(),
  };
}

async function createExtHybridModel(mode: InferenceMode) {
  if (!extApp) throw new Error('Configure VITE_FIREBASE_* in chrome-extension/.env.local.');
  ensureExtAppCheck();
  const cloudModel = await getCloudModelFromRemoteConfig();
  const ai = getAI(extApp, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
    },
    inCloudParams: { model: cloudModel },
  });
  if (!warmed && mode !== InferenceMode.ONLY_IN_CLOUD) {
    try {
      await model.initializeDeviceModel();
      warmed = true;
    } catch {
      // Cloud fallback handles unavailability in PREFER_ON_DEVICE mode.
    }
  }
  return { model, cloudModel };
}

async function logExtTelemetry(task: string, source: InferenceWhere, latencyMs: number, modelName: string) {
  if (!extDb) return;
  try {
    await addDoc(collection(extDb, 'telemetry'), {
      platform: 'chrome-ext',
      task,
      mode: 'prefer_on_device',
      source,
      latency_ms: latencyMs,
      model: modelName,
      offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Non-blocking telemetry.
  }
}

export async function extractLeadFromClip(
  rawText: string,
  sourceUrl = '',
  mode: InferenceMode = InferenceMode.PREFER_ON_DEVICE,
): Promise<ClippedLead> {
  const start = performance.now();
  const { model, cloudModel } = await createExtHybridModel(mode);
  const safeText = scrubClipLocally(rawText).slice(0, 2000);
  const res = await model.generateContent(
    `Extract a home service lead as ONLY JSON {"customer_name","phone","address","service_type":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","summary"}. Source: ${sourceUrl}\nText: ${safeText}`,
  );
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const parsed = parseClippedLeadJson(res.response.text());
  if (!parsed) throw new Error('Gemini did not return structured lead JSON.');
  const where: InferenceWhere =
    res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  void logExtTelemetry('ext_lead_clip', where, latencyMs, where === 'on_device' ? 'gemini-nano-4' : cloudModel);
  return { ...parsed, where, latencyMs };
}

export async function extractSupplierPartFromClip(
  rawText: string,
  sourceUrl = '',
  mode: InferenceMode = InferenceMode.PREFER_ON_DEVICE,
): Promise<ClippedSupplierPart> {
  const start = performance.now();
  const { model, cloudModel } = await createExtHybridModel(mode);
  const res = await model.generateContent(
    `Extract a contractor supply part as ONLY JSON {"sku","name","service_type":"hvac"|"plumbing"|"electrical","quantity":1,"unit_cost_cents":4500,"supplier"}. Source: ${sourceUrl}\nText: ${rawText.slice(0, 2000)}`,
  );
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const parsed = parseSupplierPartJson(res.response.text());
  if (!parsed) throw new Error('Gemini did not return structured part JSON.');
  const where: InferenceWhere =
    res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  void logExtTelemetry('ext_part_clip', where, latencyMs, where === 'on_device' ? 'gemini-nano-4' : cloudModel);
  return { ...parsed, where, latencyMs };
}

export async function draftQuickCustomerReply(
  rawText: string,
  mode: InferenceMode = InferenceMode.PREFER_ON_DEVICE,
): Promise<{ reply: string; where: InferenceWhere; latencyMs: number }> {
  const start = performance.now();
  const { model, cloudModel } = await createExtHybridModel(mode);
  const res = await model.generateContent(
    `Write a polite 2-sentence contractor response acknowledging this home service message without quoting a binding price:\n${scrubClipLocally(rawText).slice(0, 1500)}`,
  );
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const where: InferenceWhere =
    res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  void logExtTelemetry('ext_quick_reply', where, latencyMs, where === 'on_device' ? 'gemini-nano-4' : cloudModel);
  return { reply: res.response.text().trim(), where, latencyMs };
}

export async function pushLeadToFirestore(lead: ClippedLead): Promise<string> {
  if (!extDb) throw new Error('Cloud Firestore is not configured.');
  await ensureExtSignedIn();
  firestoreDocSeq += 1;
  const id = `ext_req_${Date.now()}_${firestoreDocSeq}`;
  const created_at = new Date().toISOString();
  const customerName = (lead.customer_name || 'Web Lead').trim().slice(0, 120);
  const rawPhone = (lead.phone || '+1 000 000 0000').trim();
  const phone = (rawPhone.length >= 7 ? rawPhone : '+1 000 000 0000').slice(0, 32);
  const description = (lead.summary || 'Service request clipped from web.').trim().slice(0, 4000);
  await setDoc(doc(extDb, 'requests', id), {
    customer_name: customerName,
    phone,
    ...(lead.address ? { address: lead.address } : {}),
    service_type: lead.service_type,
    urgency: lead.urgency,
    description,
    status: 'new',
    source: 'chrome_extension_gemini_nano',
    created_at,
  });
  return id;
}

export async function pushPartToFirestore(part: ClippedSupplierPart): Promise<string> {
  if (!extDb) throw new Error('Cloud Firestore is not configured.');
  await ensureExtSignedIn();
  firestoreDocSeq += 1;
  const id = `ext_inv_${Date.now()}_${firestoreDocSeq}`;
  await setDoc(doc(extDb, 'inventory', id), {
    name: part.name,
    sku: part.sku,
    quantity: part.quantity,
    service_type: part.service_type,
    supplier: part.supplier,
    unit_cost_cents: part.unit_cost_cents,
    created_at: new Date().toISOString(),
  });
  return id;
}

export async function batchSyncClipQueue(handlers?: {
  pushLead?: (lead: ClippedLead) => Promise<string>;
  pushPart?: (part: ClippedSupplierPart) => Promise<string>;
}): Promise<BatchSyncResult> {
  return runBatchSyncClipQueue({
    pushLead: handlers?.pushLead ?? pushLeadToFirestore,
    pushPart: handlers?.pushPart ?? pushPartToFirestore,
  });
}
