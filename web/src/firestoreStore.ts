import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { getBytes, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { ensureSignedInForWrites, firebaseStorage, firestoreDb } from './firebase';
import {
  BOOKING_STATUSES,
  formatVisitTime,
  isValidIso,
  listBookableSlots,
  liveCallVisitWindow,
  nextFreeSlot,
  personalEventId,
  sortByStart,
  type BookingStatus,
  type CalendarBooking,
  type CalendarBookingSource,
} from './contractorCalendar';
import {
  billTotalCents,
  buildPostCallMessage,
  cityFromAddress,
  clampCaption,
  EMPTY_TOKEN_USAGE,
  firstName,
  formatUsd,
  mergeInventory,
  parseRateItems,
  PRO_PHOTO_LIMIT,
  TRADE_DEFAULT_RATES,
  typicalRangeFor,
  PRO_PHOTO_MAX_CHARS,
  proPhotoId,
  SAMPLE_INVENTORY,
  tradeLabel,
  usageDayKey,
  usageDocId,
  type BillLineItem,
  type DailyTokenUsage,
  type InventoryEntry,
  type RateItem,
} from './clientFlow';
import {
  analyzeEquipmentPhoto,
  assembleHybridQuote,
  registerTelemetrySink,
  scrubPiiLocallyRegex,
  triageServiceRequest,
  type HybridTelemetryEvent,
  type ServiceType,
} from './hybrid';
import type {
  Booking,
  BookingReceipt,
  CustomerAccount,
  CustomerProfile,
  InventoryItem,
  Order,
  Quote,
  QuoteTierSelection,
  Receipt,
  Records,
  RequestInput,
  Section,
  ServiceRequest,
  SyncStatus,
  TelemetryRecord,
  VisionAnalysis,
} from './api';

const collectionNames: Record<Section, string> = {
  requests: 'requests',
  inbox: 'inbox',
  quotes: 'quotes',
  inventory: 'inventory',
  orders: 'orders',
  calendar: 'bookings',
  crew: 'contractors',
  customers: 'customers',
};

function requireDb() {
  if (!firestoreDb) {
    throw new Error('Firebase Firestore is not configured yet. Set VITE_FIREBASE_* variables.');
  }
  return firestoreDb;
}

function nowIso(): string {
  return new Date().toISOString();
}

function raceTimeout<T>(promise: Promise<T>, fallback: T, ms = 2000): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeDoc<T extends Record<string, unknown>>(id: string, data: Record<string, unknown>): T {
  return {
    ...data,
    id,
    created_at: typeof data.created_at === 'string' ? data.created_at : nowIso(),
  } as unknown as T;
}

export async function recordTelemetryToFirestore(event: HybridTelemetryEvent): Promise<void> {
  if (!firestoreDb) return;
  const db = firestoreDb;
  await addDoc(collection(db, 'telemetry'), { ...event, created_at: nowIso() }).catch(() => undefined);
  if (!event.contractor_id || !event.total_tokens) return;
  const contractorId = normalizeContractorId(event.contractor_id);
  const dayKey = usageDayKey(new Date());
  const onDevice = event.source === 'on_device';
  await setDoc(
    doc(db, 'token_usage', usageDocId(contractorId, dayKey)),
    {
      contractor_id: contractorId,
      day_key: dayKey,
      cloud_tokens: increment(onDevice ? 0 : event.total_tokens),
      on_device_tokens: increment(onDevice ? event.total_tokens : 0),
      cloud_runs: increment(onDevice ? 0 : 1),
      on_device_runs: increment(onDevice ? 1 : 0),
      updated_at: nowIso(),
    },
    { merge: true },
  ).catch(() => undefined);
}

export function subscribeTokenUsageInFirestore(
  contractorId: string,
  dayKey: string,
  onUsage: (usage: DailyTokenUsage) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onUsage(EMPTY_TOKEN_USAGE);
    return () => {};
  }
  return onSnapshot(
    doc(firestoreDb, 'token_usage', usageDocId(normalizeContractorId(contractorId), dayKey)),
    (snap) => {
      const data = snap.data() ?? {};
      onUsage({
        cloud_tokens: Number(data.cloud_tokens) || 0,
        on_device_tokens: Number(data.on_device_tokens) || 0,
        cloud_runs: Number(data.cloud_runs) || 0,
        on_device_runs: Number(data.on_device_runs) || 0,
      });
    },
    () => onUsage(EMPTY_TOKEN_USAGE),
  );
}

registerTelemetrySink(recordTelemetryToFirestore);

export function subscribeTelemetry(
  onItems: (items: TelemetryRecord[], sync: SyncStatus) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onItems([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }
  const q = query(collection(firestoreDb, 'telemetry'), orderBy('created_at', 'desc'), limit(25));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => normalizeDoc<TelemetryRecord>(docSnap.id, docSnap.data()));
      onItems(items, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    () => {
      onItems([], { fromCache: false, hasPendingWrites: false });
    },
  );
}

export async function createServiceRequestInFirestore(
  input: RequestInput & { urgency?: string; summary?: string; photo_url?: string },
): Promise<Receipt> {
  const db = requireDb();
  const created_at = nowIso();
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  let photoPath: string | undefined;
  let inlinePhotoFallback: { media_type: string; image_base64: string } | undefined;

  if (input.photo) {
    if (firebaseStorage) {
      try {
        await ensureSignedInForWrites();
        const ext = input.photo.media_type === 'image/png' ? 'png' : input.photo.media_type === 'image/webp' ? 'webp' : 'jpg';
        photoPath = `requests/${requestId}/photos/issue.${ext}`;
        const storageRef = ref(firebaseStorage, photoPath);
        await uploadBytes(storageRef, base64ToUint8Array(input.photo.image_base64), {
          contentType: input.photo.media_type,
        });
      } catch {
        inlinePhotoFallback = input.photo;
      }
    } else {
      inlinePhotoFallback = input.photo;
    }
  }

  const docData: Record<string, unknown> = {
    customer_name: input.customer_name,
    phone: input.phone,
    service_type: input.service_type,
    description: input.description,
    status: 'new',
    created_at,
    photo_available: Boolean(input.photo),
    ...(input.address ? { address: input.address } : {}),
    ...(input.urgency ? { urgency: input.urgency } : {}),
    ...(input.summary ? { ai_summary: input.summary } : {}),
    ...(input.preferred_contractor_id ? { preferred_contractor_id: input.preferred_contractor_id } : {}),
    ...(input.preferred_contractor_name ? { preferred_contractor_name: input.preferred_contractor_name } : {}),
    ...(input.selection_mode ? { selection_mode: input.selection_mode } : {}),
    ...(photoPath ? { photo_path: photoPath } : {}),
    ...(inlinePhotoFallback ? { photo_inline: inlinePhotoFallback } : {}),
  };

  await setDoc(doc(db, 'requests', requestId), docData);

  // Also upsert customer recall record when signed in.
  try {
    const phoneKey = input.phone.replace(/\D/g, '');
    if (phoneKey.length >= 7) {
      await setDoc(
        doc(db, 'customers', `phone_${phoneKey}`),
        {
          customer_name: input.customer_name,
          phone: input.phone,
          preferred_trade: input.service_type,
          ...(input.address ? { address: input.address } : {}),
          created_at,
          interactions: [
            {
              at: created_at,
              kind: 'request',
              service_type: input.service_type,
              summary: input.summary || input.description.slice(0, 140),
            },
          ],
        },
        { merge: true },
      );
    }
  } catch {
    // Public unauthenticated form users may not have customer update permissions.
  }

  return {
    id: requestId,
    status: 'new',
    created_at,
  };
}

function normalizeSectionDoc(section: Section, id: string, data: Record<string, unknown>): Record<string, unknown> {
  const record = normalizeDoc<Record<string, unknown>>(id, data);
  if (section !== 'calendar') return record;
  const pick = (...keys: string[]): unknown => keys.map((k) => record[k]).find((v) => typeof v === 'string' && v);
  return {
    ...record,
    phone: pick('phone', 'customer_phone') ?? 'In-app',
    service_type: pick('service_type', 'trade', 'contractor_trade') ?? 'plumbing',
    contractor_trade: pick('contractor_trade', 'trade', 'service_type') ?? 'plumbing',
    city: pick('city', 'address') ?? 'San Francisco',
    disclaimer: pick('disclaimer') ?? 'Booked in-app via SiteSight.',
    estimate_cents: typeof record.estimate_cents === 'number' ? record.estimate_cents : 0,
    currency: 'USD',
  };
}

export async function listRecordsFromFirestore<K extends Section>(section: K): Promise<Records[K]> {
  const db = requireDb();
  const colName = collectionNames[section];
  const orderField = section === 'calendar' ? 'starts_at' : 'created_at';
  const q = query(collection(db, colName), orderBy(orderField, 'desc'), limit(500));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnap) => normalizeSectionDoc(section, docSnap.id, docSnap.data())) as Records[K];
}

export function subscribeRecordsFromFirestore<K extends Section>(
  section: K,
  onData: (items: Records[K], sync: SyncStatus) => void,
  onError: (cause: unknown) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onError(new Error('Firebase Firestore is not configured yet. Set VITE_FIREBASE_* variables.'));
    return () => {};
  }
  const db = firestoreDb;
  const colName = collectionNames[section];
  const orderField = section === 'calendar' ? 'starts_at' : 'created_at';
  const q = query(collection(db, colName), orderBy(orderField, 'desc'), limit(500));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => normalizeSectionDoc(section, docSnap.id, docSnap.data())) as Records[K];
      onData(items, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (error) => onError(error),
  );
}

export async function approveRecordInFirestore(
  section: 'quotes' | 'orders',
  id: string,
): Promise<Quote | Order> {
  const db = requireDb();
  const colName = collectionNames[section];
  const docRef = doc(db, colName, id);
  await updateDoc(docRef, { status: 'approved', updated_at: nowIso() });
  const updated = await getDoc(docRef);
  if (!updated.exists()) {
    throw new Error('This record could not be found.');
  }
  return normalizeDoc<Quote | Order>(updated.id, updated.data());
}

export async function markRequestSoldInFirestore(id: string): Promise<ServiceRequest> {
  const db = requireDb();
  const docRef = doc(db, 'requests', id);
  await updateDoc(docRef, { status: 'sold', updated_at: nowIso() });
  const updated = await getDoc(docRef);
  if (!updated.exists()) {
    throw new Error('Request not found.');
  }
  return normalizeDoc<ServiceRequest>(updated.id, updated.data());
}

export async function lookupCustomerInFirestore(phone: string): Promise<CustomerProfile | null> {
  if (!firestoreDb) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  try {
    const snap = await getDoc(doc(firestoreDb, 'customers', `phone_${digits}`));
    if (snap.exists()) {
      return normalizeDoc<CustomerProfile>(snap.id, snap.data());
    }
    const q = query(collection(firestoreDb, 'customers'), where('phone', '==', phone.trim()), limit(1));
    const hits = await getDocs(q);
    const first = hits.docs[0];
    return first ? normalizeDoc<CustomerProfile>(first.id, first.data()) : null;
  } catch {
    return null;
  }
}

export async function loadAccountFromFirestore(uid: string, email: string, displayName: string): Promise<CustomerAccount> {
  const db = requireDb();
  const snap = await getDoc(doc(db, 'customers', uid));
  return {
    email,
    display_name: displayName,
    profile: snap.exists() ? normalizeDoc<CustomerProfile>(snap.id, snap.data()) : null,
  };
}

export async function saveAccountToFirestore(
  uid: string,
  email: string,
  body: { customer_name: string; phone: string; address?: string },
): Promise<CustomerProfile> {
  const db = requireDb();
  const docRef = doc(db, 'customers', uid);
  const existing = await getDoc(docRef);
  const prev = existing.exists() ? existing.data() : {};
  const payload = {
    customer_name: body.customer_name,
    phone: body.phone,
    email,
    ...(body.address ? { address: body.address } : {}),
    preferred_contractor_name: typeof prev.preferred_contractor_name === 'string' ? prev.preferred_contractor_name : null,
    preferred_trade: typeof prev.preferred_trade === 'string' ? prev.preferred_trade : null,
    interactions: Array.isArray(prev.interactions) ? prev.interactions : [],
    created_at: typeof prev.created_at === 'string' ? prev.created_at : nowIso(),
    updated_at: nowIso(),
  };
  await setDoc(docRef, payload, { merge: true });
  return normalizeDoc<CustomerProfile>(uid, payload);
}

export async function fetchPhotoFromFirestore(id: string): Promise<Blob> {
  const db = requireDb();
  const snap = await getDoc(doc(db, 'requests', id));
  if (!snap.exists()) {
    throw new Error('Request photo could not be found.');
  }
  const data = snap.data();
  if (typeof data.photo_path === 'string' && firebaseStorage) {
    const bytes = await getBytes(ref(firebaseStorage, data.photo_path), 6 * 1024 * 1024);
    const ext = data.photo_path.endsWith('.png')
      ? 'image/png'
      : data.photo_path.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    return new Blob([bytes], { type: ext });
  }
  const inline = data.photo_inline as { media_type?: string; image_base64?: string } | undefined;
  if (inline?.image_base64 && inline.media_type) {
    const rawBytes = base64ToUint8Array(inline.image_base64);
    const buffer = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(buffer).set(rawBytes);
    return new Blob([buffer], { type: inline.media_type });
  }
  throw new Error('No photo is attached to this request.');
}

export async function fetchPhotoUrlIfPresent(path: string): Promise<string | null> {
  if (!firebaseStorage || !path) return null;
  try {
    return await getDownloadURL(ref(firebaseStorage, path));
  } catch {
    return null;
  }
}

export async function analyzePhotoWithFirebaseAI(
  id: string,
  photo: Blob,
): Promise<VisionAnalysis> {
  const db = requireDb();
  const arrayBuffer = await photo.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const image_base64 = btoa(binary);
  const media_type = photo.type || 'image/jpeg';
  const reqSnap = await getDoc(doc(db, 'requests', id));
  const reqData = reqSnap.exists() ? reqSnap.data() : {};
  const note = typeof reqData.description === 'string' ? reqData.description : '';

  const analysis = await analyzeEquipmentPhoto({ media_type, image_base64 }, note);
  const visionPayload: VisionAnalysis = {
    equipment: analysis.equipment,
    issue: analysis.issue,
    uncertainty: analysis.uncertainty,
    recommended_actions: analysis.recommended_actions,
    review_required: true,
  };

  await updateDoc(doc(db, 'requests', id), {
    photo_analysis_status: 'ready',
    photo_analysis: visionPayload,
    updated_at: nowIso(),
  });

  return visionPayload;
}

export async function generateQuoteFromRequestInFirestore(request: ServiceRequest): Promise<Quote> {
  const db = requireDb();
  const inventorySnap = await getDocs(collection(db, 'inventory'));
  const inventory = inventorySnap.docs.map((item) => normalizeDoc<InventoryItem>(item.id, item.data()));

  const assembled = await assembleHybridQuote({
    customer_name: request.customer_name,
    service_type: request.service_type,
    description: request.description,
    equipment: request.photo_analysis?.equipment,
    issue: request.photo_analysis?.issue,
    inventory,
  });

  const partsTotal = assembled.parts.reduce((sum, part) => sum + part.quantity * part.unit_price_cents, 0);
  const quoteId = `quote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const created_at = nowIso();
  const quoteData: Omit<Quote, 'id'> = {
    created_at,
    customer_name: request.customer_name,
    description: assembled.description,
    service_type: request.service_type,
    status: 'draft',
    total_cents: assembled.labor_cents + partsTotal,
    labor_cents: assembled.labor_cents,
    currency: 'USD',
    disclaimer: 'AI-assisted draft estimate via Firebase AI Logic. Contractor review required before sending.',
    estimate_source: 'firebase_ai_logic_hybrid',
    parts: assembled.parts,
  };

  await setDoc(doc(db, 'quotes', quoteId), quoteData);

  if (assembled.missing_items.length > 0) {
    const orderId = `order_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const orderTotal = assembled.missing_items.reduce(
      (sum, item) => sum + item.quantity * item.unit_cost_cents,
      0,
    );
    await setDoc(doc(db, 'orders', orderId), {
      created_at,
      quote_id: quoteId,
      supplier: 'Bay Area HVAC & Plumbing Supply',
      status: 'draft',
      total_cents: orderTotal,
      currency: 'USD',
      items: assembled.missing_items,
    });
  }

  await updateDoc(doc(db, 'requests', request.id), {
    estimate_cents: quoteData.total_cents,
    status: 'quoted',
    updated_at: created_at,
  });

  return { id: quoteId, ...quoteData };
}

export async function getQuoteFromFirestore(quoteId: string): Promise<Quote | null> {
  if (firestoreDb) {
    const db = firestoreDb;
    const remoteQuote = await raceTimeout<Quote | null>(
      (async () => {
        const snap = await getDoc(doc(db, 'quotes', quoteId));
        return snap.exists() ? normalizeDoc<Quote>(snap.id, snap.data()) : null;
      })(),
      null,
      2000,
    );
    if (remoteQuote) return remoteQuote;
  }
  const localQuotes = readLocalMirrorList<Quote>(LOCAL_QUOTES_KEY);
  return localQuotes.find((q) => q.id === quoteId) ?? null;
}

export async function createInCallEstimateQuoteInFirestore(input: {
  call: LiveCallSession;
  amountCents: number;
  contractor: AreaContractorProfile;
}): Promise<Quote> {
  const quoteId = `quote_call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const created_at = nowIso();
  const base = Math.max(9500, Math.round(input.amountCents));
  const goodCents = Math.max(input.contractor.callout_cents, Math.round(base * 0.72));
  const betterCents = base;
  const bestCents = Math.round(base * 1.45);
  const laborCents = Math.round(betterCents * 0.7);
  const partCents = Math.max(0, betterCents - laborCents);
  const skuPrefix = input.contractor.stocked_skus[0] || 'SS-SVC-01';
  const quote: Quote = {
    id: quoteId,
    created_at,
    customer_name: input.call.caller_name || 'San Francisco Homeowner',
    description: `${input.contractor.business_name} (${input.contractor.name}) in-call estimate for ${input.call.trade.toUpperCase()} service in ${input.contractor.city}.`,
    service_type: input.call.trade,
    status: 'approved',
    total_cents: betterCents,
    labor_cents: laborCents,
    currency: 'USD',
    disclaimer: `Prepared live by ${input.contractor.name} (${input.contractor.license_number}). Pay with Google Pay TEST or review Good ($${Math.round(goodCents / 100)}) / Better ($${Math.round(betterCents / 100)}) / Best ($${Math.round(bestCents / 100)}) onsite.`,
    estimate_source: 'in_call_contractor_quote',
    parts: [
      {
        inventory_id: `incall_${skuPrefix}`,
        name: `${input.contractor.trade.toUpperCase()} Service Part & Calibration`,
        sku: skuPrefix,
        quantity: 1,
        unit_price_cents: partCents,
      },
    ],
    good_cents: goodCents,
    better_cents: betterCents,
    best_cents: bestCents,
  };
  upsertLocalMirrorItem(LOCAL_QUOTES_KEY, quote);
  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'quotes', quoteId), quote);
      })(),
      undefined,
      2500,
    );
  }
  return quote;
}

export type QuoteSettlementMethod = 'google_pay_test' | 'demo_offline_settlement';

export async function confirmGooglePayQuoteInFirestore(
  quoteId: string,
  paymentNetwork: string,
  selection?: QuoteTierSelection,
  method: QuoteSettlementMethod = 'google_pay_test',
): Promise<Quote> {
  const db = requireDb();
  await ensureSignedInForWrites();
  const docRef = doc(db, 'quotes', quoteId);
  await updateDoc(docRef, {
    status: 'paid',
    payment_method:
      method === 'google_pay_test'
        ? `google_pay_test (${paymentNetwork})`
        : 'demo_offline_settlement (Google Pay script unavailable, no charge)',
    selected_tier: selection?.tier ?? 'good',
    ...(selection
      ? {
          selected_tier_label: selection.tier_label,
          total_cents: selection.total_cents,
        }
      : {}),
    paid_at: nowIso(),
  });
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error('Quote not found.');
  return normalizeDoc<Quote>(snap.id, snap.data());
}

export async function createBookingInFirestore(
  input: Omit<RequestInput, 'phone'> & { phone?: string; email?: string; media_note?: string },
): Promise<BookingReceipt> {
  const db = requireDb();
  const id = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const created_at = nowIso();
  const contractorByTrade: Record<ServiceType, { id: string; name: string; city: string; estimate: number }> = {
    hvac: { id: 'crew_elena', name: 'Elena Morales · South Bay Air', city: 'San Jose', estimate: 18500 },
    plumbing: { id: 'crew_marcus', name: 'Marcus Chen · Peninsula Flow', city: 'San Mateo', estimate: 16500 },
    electrical: { id: 'crew_devon', name: 'Devon Brooks · Bay Spark', city: 'Oakland', estimate: 19500 },
  };
  const chosen = contractorByTrade[input.service_type];
  const booking: Omit<Booking, 'id'> = {
    created_at,
    customer_name: input.customer_name,
    phone: input.phone || 'Voice dispatch',
    customer_email: input.email || null,
    service_type: input.service_type,
    description: input.description,
    address: input.address || null,
    contractor_name: chosen.name,
    contractor_trade: input.service_type,
    city: chosen.city,
    starts_at: start.toISOString(),
    ends_at: end.toISOString(),
    estimate_cents: chosen.estimate,
    currency: 'USD',
    status: 'booked',
    summary: `${chosen.name} reserved for tomorrow (${input.service_type.toUpperCase()} triage).`,
    disclaimer: 'Rough callout estimate via SiteSight Live (Google Gemini). Final scope confirmed onsite.',
  };
  await setDoc(doc(db, 'bookings', id), {
    ...booking,
    contractor_id: chosen.id,
    trade: input.service_type,
    customer_phone: booking.phone,
    source: 'voice_booking' satisfies CalendarBookingSource,
  });
  await addDoc(collection(db, 'inbox'), {
    created_at,
    kind: 'gemini_live_voice',
    from: input.customer_name,
    to: chosen.name,
    service_type: input.service_type,
    body: `${input.description}${input.address ? ` · ${input.address}` : ''}`,
    provider: 'google_gemini_live',
  });
  return {
    id,
    status: 'booked',
    starts_at: booking.starts_at,
    ends_at: booking.ends_at,
    contractor_name: booking.contractor_name,
    contractor_trade: booking.contractor_trade,
    estimate_cents: booking.estimate_cents,
    currency: 'USD',
    summary: booking.summary,
    disclaimer: booking.disclaimer,
  };
}

export async function saveFieldTechLogInFirestore(note: {
  customer_name: string;
  service_type: ServiceType;
  diagnosis: string;
  recommended_actions: string[];
  parts: Array<{ sku: string; name: string; quantity: number }>;
  labor_hours: number;
  customer_summary: string;
  where: 'on_device' | 'in_cloud';
}): Promise<string> {
  const db = requireDb();
  const created_at = nowIso();
  const quoteId = `quote_field_${Date.now()}`;
  const labor_cents = Math.round(note.labor_hours * 14500);
  const partsMapped = note.parts.map((part, idx) => ({
    inventory_id: `field_${idx}_${part.sku}`,
    name: part.name,
    sku: part.sku,
    quantity: part.quantity,
    unit_price_cents: 4800,
    unit_cost_cents: 2600,
  }));
  const partsTotal = partsMapped.reduce((sum, p) => sum + p.quantity * p.unit_price_cents, 0);

  await setDoc(doc(db, 'quotes', quoteId), {
    created_at,
    customer_name: note.customer_name || 'Field Tech Dead-Zone Log',
    description: `${note.diagnosis}\n\nNext steps: ${note.recommended_actions.join('; ')}`,
    service_type: note.service_type,
    status: 'draft',
    total_cents: labor_cents + partsTotal,
    labor_cents,
    currency: 'USD',
    disclaimer: `Captured in ${note.where === 'on_device' ? 'On-Device Offline Mode (Gemini Nano 4)' : 'Cloud Gemini'} and synced via Firestore offline cache.`,
    estimate_source: note.where === 'on_device' ? 'gemini_nano_4_on_device' : 'gemini_cloud',
    parts: partsMapped,
  });

  await addDoc(collection(db, 'inbox'), {
    created_at,
    kind: 'field_tech_note',
    from: 'Field Tech Mobile/Desktop',
    to: note.customer_name || 'Dispatch',
    service_type: note.service_type,
    body: note.customer_summary,
    provider: note.where === 'on_device' ? 'gemini_nano_4_offline' : 'firebase_ai_logic',
  });

  return quoteId;
}

export type AreaContractorProfile = {
  id: string;
  name: string;
  business_name: string;
  email: string;
  phone: string;
  city: string;
  street_address: string;
  distance_miles: number;
  trade: ServiceType;
  bio: string;
  license_number: string;
  rating: number;
  review_count: number;
  eta_minutes: number;
  callout_cents: number;
  hourly_cents: number;
  visit_hours: number;
  typical_range: string;
  status: string;
  specialties: string[];
  stocked_skus: string[];
  years_experience?: number;
  rate_items?: RateItem[];
};


export const DEMO_SF_CUSTOMER_ACCOUNTS: Array<{ email: string; name: string; neighborhood: string }> = [
  { email: 'alex@sitesight.app', name: 'Alex Mercer', neighborhood: 'Noe Valley, San Francisco' },
  { email: 'maya@sitesight.app', name: 'Maya Patel', neighborhood: 'Mission District, San Francisco' },
];

export const SAMPLE_AREA_CONTRACTORS: AreaContractorProfile[] = [
  {
    id: 'crew_elena',
    name: 'Elena Morales',
    business_name: 'Mission Air & Heat',
    email: 'elena@sitesight.app',
    phone: '+1 415 555 0101',
    city: 'Mission District, San Francisco',
    street_address: '2415 Valencia St, San Francisco, CA',
    distance_miles: 0.9,
    trade: 'hvac',
    bio: 'NATE-certified Mission District HVAC master tech with stocked R-454B & dual-cap truck.',
    license_number: 'CA-HVAC-981420',
    rating: 4.9,
    review_count: 214,
    eta_minutes: 12,
    callout_cents: 8900,
    hourly_cents: 14500,
    visit_hours: 1.5,
    typical_range: '$249–$449',
    status: 'available',
    specialties: ['Heat Pumps', 'Furnace Repair', 'No-Cool Emergency'],
    stocked_skus: ['HVAC-CAP-455', 'HVAC-CAP-4505', 'HVAC-CNT-40A'],
  },
  {
    id: 'crew_marcus',
    name: 'Marcus Chen',
    business_name: 'Sunset Flow Plumbing',
    email: 'marcus@sitesight.app',
    phone: '+1 415 555 0102',
    city: 'Inner Sunset, San Francisco',
    street_address: '1340 Irving St, San Francisco, CA',
    distance_miles: 0.8,
    trade: 'plumbing',
    bio: 'Inner Sunset 24/7 master plumber specializing in Victorian copper lines and Navien tankless swaps.',
    license_number: 'CA-PLM-874112',
    rating: 4.9,
    review_count: 186,
    eta_minutes: 14,
    callout_cents: 9500,
    hourly_cents: 15000,
    visit_hours: 1.5,
    typical_range: '$225–$385',
    status: 'available',
    specialties: ['Tankless Heaters', 'Burst Pipes', 'Sewer Camera'],
    stocked_skus: ['PLM-TPR-075', 'PLM-CPL-075', 'PLM-IGN-011'],
  },
  {
    id: 'crew_devon',
    name: 'Devon Brooks',
    business_name: 'SoMa Spark Electrical',
    email: 'devon@sitesight.app',
    phone: '+1 415 555 0103',
    city: 'SoMa, San Francisco',
    street_address: '480 Brannan St, San Francisco, CA',
    distance_miles: 0.7,
    trade: 'electrical',
    bio: 'SoMa C-10 licensed master electrician for urgent breaker trips, Level-2 EV chargers & panels.',
    license_number: 'CA-ELC-912045',
    rating: 5.0,
    review_count: 149,
    eta_minutes: 15,
    callout_cents: 9900,
    hourly_cents: 15500,
    visit_hours: 1.5,
    typical_range: '$245–$475',
    status: 'available',
    specialties: ['200A Panels', 'AFCI Breakers', 'EV Chargers'],
    stocked_skus: ['ELC-GFCI-20', 'ELC-BRK-20DF', 'ELC-AFCI-20'],
  },
  {
    id: 'crew_priya',
    name: 'Priya Nair',
    business_name: 'Golden Gate Climate Control',
    email: 'priya@sitesight.app',
    phone: '+1 415 555 0144',
    city: 'Marina, San Francisco',
    street_address: '2140 Chestnut St, San Francisco, CA',
    distance_miles: 1.7,
    trade: 'hvac',
    bio: 'Marina & Pacific Heights ductless specialist for fog-belt flats and rooftop condensers.',
    license_number: 'CA-HVAC-940221',
    rating: 4.8,
    review_count: 132,
    eta_minutes: 20,
    callout_cents: 9500,
    hourly_cents: 14800,
    visit_hours: 1.5,
    typical_range: '$265–$465',
    status: 'available',
    specialties: ['Ductless Mini-Splits', 'Smart Thermostats', 'Inverter Heat Pumps'],
    stocked_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
  },
  {
    id: 'crew_carlos',
    name: 'Carlos Ramirez',
    business_name: 'Mission Hydro & Rooter',
    email: 'carlos@sitesight.app',
    phone: '+1 415 555 0168',
    city: 'Castro, San Francisco',
    street_address: '412 Castro St, San Francisco, CA',
    distance_miles: 1.3,
    trade: 'plumbing',
    bio: 'Castro & Noe Valley rapid-response rooter & copper leak repair van.',
    license_number: 'CA-PLM-903418',
    rating: 4.8,
    review_count: 164,
    eta_minutes: 19,
    callout_cents: 8500,
    hourly_cents: 14200,
    visit_hours: 1.25,
    typical_range: '$195–$345',
    status: 'available',
    specialties: ['PRV Valves', 'Drain Clearing', 'Main Shutoff'],
    stocked_skus: ['PLM-CPL-075', 'PLM-TPR-075'],
  },
  {
    id: 'crew_hannah',
    name: 'Hannah Kim',
    business_name: 'Pacific Heights Panel & EV',
    email: 'hannah@sitesight.app',
    phone: '+1 415 555 0189',
    city: 'Pacific Heights, San Francisco',
    street_address: '2218 Fillmore St, San Francisco, CA',
    distance_miles: 1.5,
    trade: 'electrical',
    bio: 'Pacific Heights C-10 residential troubleshooter for historic Victorian wiring & EV circuits.',
    license_number: 'CA-ELC-955102',
    rating: 4.9,
    review_count: 118,
    eta_minutes: 18,
    callout_cents: 9900,
    hourly_cents: 15200,
    visit_hours: 1.5,
    typical_range: '$235–$450',
    status: 'available',
    specialties: ['Subpanel Upgrades', 'GFCI Faults', 'Lighting Retrofits'],
    stocked_skus: ['ELC-GFCI-20', 'ELC-AFCI-20'],
  },
  {
    id: 'crew_leo',
    name: 'Leo Gallagher',
    business_name: 'North Beach Pipe & Gas',
    email: 'leo@sitesight.app',
    phone: '+1 415 555 0172',
    city: 'North Beach, San Francisco',
    street_address: '618 Columbus Ave, San Francisco, CA',
    distance_miles: 1.9,
    trade: 'plumbing',
    bio: 'North Beach & Russian Hill pipe & gas specialist with lowest flat diagnostic callout in SF.',
    license_number: 'CA-PLM-962310',
    rating: 4.9,
    review_count: 141,
    eta_minutes: 22,
    callout_cents: 7900,
    hourly_cents: 13800,
    visit_hours: 1.25,
    typical_range: '$175–$310',
    status: 'available',
    specialties: ['Gas Lines', 'Cast Iron Stacks', 'Emergency Shutoffs'],
    stocked_skus: ['PLM-CPL-075', 'PLM-TPR-075'],
  },
  {
    id: 'crew_samir',
    name: 'Samir Haddad',
    business_name: 'Richmond Bay Heating & Cooling',
    email: 'samir@sitesight.app',
    phone: '+1 415 555 0193',
    city: 'Outer Richmond, San Francisco',
    street_address: '3810 Geary Blvd, San Francisco, CA',
    distance_miles: 2.6,
    trade: 'hvac',
    bio: 'Outer Richmond & Sunset hydronic boiler, wall-furnace & coastal salt-air condenser pro.',
    license_number: 'CA-HVAC-971104',
    rating: 4.8,
    review_count: 109,
    eta_minutes: 25,
    callout_cents: 8500,
    hourly_cents: 14000,
    visit_hours: 1.5,
    typical_range: '$215–$395',
    status: 'available',
    specialties: ['Wall Furnaces', 'Hydronic Boilers', 'HEPA Airflow'],
    stocked_skus: ['HVAC-CNT-40A', 'HVAC-CAP-455'],
  },
  {
    id: 'crew_andre',
    name: 'Andre Washington',
    business_name: 'Potrero Hill Power & Lighting',
    email: 'andre@sitesight.app',
    phone: '+1 415 555 0198',
    city: 'Potrero Hill, San Francisco',
    street_address: '1412 18th St, San Francisco, CA',
    distance_miles: 1.8,
    trade: 'electrical',
    bio: 'Potrero Hill & Dogpatch electrician offering transparent flat diagnostics and Span smart panels.',
    license_number: 'CA-ELC-978840',
    rating: 4.9,
    review_count: 127,
    eta_minutes: 23,
    callout_cents: 8900,
    hourly_cents: 14600,
    visit_hours: 1.5,
    typical_range: '$210–$410',
    status: 'available',
    specialties: ['Smart Panels', 'EV Chargers', 'Circuit Tracing'],
    stocked_skus: ['ELC-GFCI-20', 'ELC-BRK-20DF'],
  },
];

export type CallStatus =
  | 'ringing'
  | 'ai_triaging'
  | 'connected'
  | 'ended'
  | 'missed'
  | 'ringing_ai_answering'
  | 'contractor_accepted'
  | 'quote_sent'
  | 'declined';

export type CallTranscriptEntry = { role: 'customer' | 'ai' | 'contractor'; text: string; at: string };

export type CallerLocation = { lat: number; lng: number; accuracy_m: number; label: string; maps_url: string };

export type RtcSessionDescription = { type: 'offer' | 'answer'; sdp: string };

export const MAX_TRANSCRIPT_ENTRIES = 60;

export type LiveCallSession = {
  id: string;
  contractor_id: string;
  contractor_name: string;
  business_name: string;
  trade: ServiceType;
  caller_name: string;
  caller_email?: string;
  caller_phone: string;
  direction?: 'customer_to_contractor' | 'contractor_to_customer';
  mode?: 'ai' | 'direct';
  caller_role?: 'customer' | 'contractor';
  status: CallStatus;
  urgency: string;
  ai_summary: string;
  transcript_preview: string;
  transcript?: CallTranscriptEntry[];
  caller_location?: CallerLocation | null;
  contractor_response?: string | null;
  quote_id?: string | null;
  thread_id?: string;
  booking_id?: string | null;
  ended_at?: string;
  rtc_offer?: RtcSessionDescription | null;
  rtc_answer?: RtcSessionDescription | null;
  created_at: string;
  updated_at?: string;
};

export function isRingingCallStatus(status: string | null | undefined): boolean {
  return status === 'ringing' || status === 'ringing_ai_answering';
}

export function isAiLiveCallStatus(status: string | null | undefined): boolean {
  return isRingingCallStatus(status) || status === 'ai_triaging';
}

export function isFinishedCallStatus(status: string | null | undefined): boolean {
  return status === 'ended' || status === 'missed' || status === 'declined';
}

export type InAppChatMessage = {
  id: string;
  thread_id: string;
  contractor_id: string;
  contractor_name: string;
  business_name: string;
  trade: ServiceType;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  sender_role: 'customer' | 'contractor' | 'ai_assistant';
  sender_name: string;
  body: string;
  quote_id?: string | null;
  call_id?: string | null;
  booking_id?: string | null;
  on_behalf_of?: string | null;
  created_at: string;
};

export type InAppBookingRecord = {
  id: string;
  contractor_id: string;
  contractor_name: string;
  business_name: string;
  trade: ServiceType;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  selection_mode: string;
  description: string;
  address?: string | null;
  callout_cents: number;
  hourly_cents: number;
  status: BookingStatus;
  summary: string;
  starts_at: string;
  ends_at: string;
  source: CalendarBookingSource;
  call_id?: string | null;
  thread_id?: string;
  created_at: string;
  updated_at?: string;
};

const LOCAL_CALLS_KEY = 'sitesight_local_calls_v1';
const LOCAL_QUOTES_KEY = 'sitesight_local_quotes_v1';
const LOCAL_MESSAGES_KEY = 'sitesight_messages_mirror_v1';
const LOCAL_BOOKINGS_KEY = 'sitesight_inapp_bookings_v1';
const CUSTOMER_PREV_PRO_KEY = 'sitesight_customer_prev_pro_v1';
const CALL_CHANNEL_NAME = 'sitesight_calls_channel_v1';
const MESSAGE_CHANNEL_NAME = 'sitesight_messages_channel_v1';
const BOOKING_CHANNEL_NAME = 'sitesight_bookings_channel_v1';

function readLocalMirrorList<T extends { id: string }>(storageKey: string): T[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function upsertLocalMirrorItem<T extends { id: string }>(storageKey: string, item: T, maxItems = 60): T[] {
  const existing = readLocalMirrorList<T>(storageKey).filter((entry) => entry.id !== item.id);
  const next = [item, ...existing].slice(0, maxItems);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota restrictions.
    }
  }
  return next;
}

function broadcastCallSignal(call: LiveCallSession): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(CALL_CHANNEL_NAME);
    channel.postMessage({ type: 'call_upsert', call });
    channel.close();
  } catch {
    // Ignore environments where BroadcastChannel is unavailable.
  }
}

export type AccountBindingRecord = {
  email: string;
  display_name: string;
  last_role: 'customer' | 'contractor';
  contractor_id: string | null;
  contractor_name: string | null;
  business_name: string | null;
  trade: ServiceType | null;
  updated_at: string;
};

const REMEMBERED_ACCOUNTS_KEY = 'sitesight_remembered_accounts_v1';

export function deriveNameFromEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const demoCust = DEMO_SF_CUSTOMER_ACCOUNTS.find((c) => c.email.toLowerCase() === clean);
  if (demoCust) return demoCust.name;
  const demoPro = SAMPLE_AREA_CONTRACTORS.find((c) => c.email.toLowerCase() === clean);
  if (demoPro) return demoPro.name;
  const local = email.trim().split('@')[0] || '';
  const words = local
    .split(/[._+-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (words.length === 0) return 'Google Member';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function normalizeContractorId(id: string | null | undefined): string {
  return String(id ?? '').trim().replaceAll('-', '_');
}

export function selectContractorIdForEmail(
  email: string,
  existingBindings: Array<{ email: string; contractor_id?: string | null }>,
  rosterIds: string[] = SAMPLE_AREA_CONTRACTORS.map((c) => c.id),
): string {
  const cleanEmail = email.trim().toLowerCase();
  const safeRoster = rosterIds.length > 0 ? rosterIds : SAMPLE_AREA_CONTRACTORS.map((c) => c.id);
  const directPro = SAMPLE_AREA_CONTRACTORS.find((c) => c.email.trim().toLowerCase() === cleanEmail);
  if (directPro) {
    const matchedDirect = safeRoster.find(
      (id) => normalizeContractorId(id) === normalizeContractorId(directPro.id),
    );
    if (matchedDirect) return matchedDirect;
  }
  const existing = existingBindings.find((b) => b.email.trim().toLowerCase() === cleanEmail);
  if (existing?.contractor_id) {
    const matched = safeRoster.find((id) => normalizeContractorId(id) === normalizeContractorId(existing.contractor_id));
    if (matched) return matched;
  }

  const claimed = new Set(
    existingBindings
      .filter((b) => b.email.trim().toLowerCase() !== cleanEmail && Boolean(b.contractor_id))
      .map((b) => normalizeContractorId(b.contractor_id)),
  );
  const free = safeRoster.find((id) => !claimed.has(normalizeContractorId(id)));
  if (free) return free;

  let hash = 0;
  for (let i = 0; i < cleanEmail.length; i += 1) {
    hash = (hash * 31 + cleanEmail.charCodeAt(i)) >>> 0;
  }
  return safeRoster[hash % safeRoster.length];
}

export function listRememberedAccountsLocal(): AccountBindingRecord[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(REMEMBERED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AccountBindingRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as { email?: unknown }).email === 'string'),
    );
  } catch {
    return [];
  }
}

function saveRememberedAccountLocal(record: AccountBindingRecord): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const existing = listRememberedAccountsLocal().filter(
      (item) => item.email.trim().toLowerCase() !== record.email.trim().toLowerCase(),
    );
    localStorage.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify([record, ...existing].slice(0, 12)));
  } catch {
    // Ignore storage quota or private-mode restriction.
  }
}

function emailDocKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9@._+-]/g, '_');
}

export async function resolveAccountBindingInFirestore(input: {
  email: string;
  displayName?: string;
  role: 'customer' | 'contractor';
  contractors?: AreaContractorProfile[];
}): Promise<AccountBindingRecord> {
  const cleanEmail = input.email.trim().toLowerCase();
  const fallbackName = (input.displayName || '').trim() || deriveNameFromEmail(cleanEmail);
  const roster = input.contractors && input.contractors.length > 0 ? input.contractors : SAMPLE_AREA_CONTRACTORS;
  const localList = listRememberedAccountsLocal();
  const byEmail = new Map<string, { email: string; contractor_id?: string | null; display_name?: string }>();
  for (const item of localList) {
    byEmail.set(item.email.trim().toLowerCase(), {
      email: item.email,
      contractor_id: item.contractor_id,
      display_name: item.display_name,
    });
  }

  const existingRemote: Partial<AccountBindingRecord> | null =
    firestoreDb && cleanEmail
      ? await raceTimeout<Partial<AccountBindingRecord> | null>(
          (async () => {
            const db = firestoreDb;
            const snap = await getDoc(doc(db, 'account_bindings', emailDocKey(cleanEmail)));
            const found = snap.exists() ? (snap.data() as Partial<AccountBindingRecord>) : null;
            if (input.role === 'contractor') {
              const allSnap = await getDocs(query(collection(db, 'account_bindings'), limit(50)));
              for (const docSnap of allSnap.docs) {
                const data = docSnap.data();
                const docEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
                if (!docEmail) continue;
                byEmail.set(docEmail, {
                  email: docEmail,
                  contractor_id: typeof data.contractor_id === 'string' ? data.contractor_id : null,
                  display_name: typeof data.display_name === 'string' ? data.display_name : undefined,
                });
              }
            }
            return found;
          })(),
          null,
          2000,
        )
      : null;

  const localMatch = localList.find((item) => item.email.trim().toLowerCase() === cleanEmail);
  const prevContractorId = existingRemote?.contractor_id ?? localMatch?.contractor_id ?? null;

  let assignedPro: AreaContractorProfile | null = null;
  if (input.role === 'contractor') {
    const selectedId = selectContractorIdForEmail(
      cleanEmail,
      Array.from(byEmail.values()),
      roster.map((c) => c.id),
    );
    assignedPro = roster.find((c) => normalizeContractorId(c.id) === normalizeContractorId(selectedId)) ?? roster[0];
  } else if (prevContractorId) {
    assignedPro =
      roster.find((c) => normalizeContractorId(c.id) === normalizeContractorId(prevContractorId)) ?? null;
  }

  const displayName =
    (input.displayName || '').trim() ||
    (typeof existingRemote?.display_name === 'string' && existingRemote.display_name.trim()) ||
    localMatch?.display_name ||
    fallbackName;

  const resolved: AccountBindingRecord = {
    email: cleanEmail,
    display_name: displayName,
    last_role: input.role,
    contractor_id: assignedPro?.id ?? prevContractorId ?? null,
    contractor_name: assignedPro?.name ?? (existingRemote?.contractor_name ?? localMatch?.contractor_name ?? null),
    business_name: assignedPro?.business_name ?? (existingRemote?.business_name ?? localMatch?.business_name ?? null),
    trade: assignedPro?.trade ?? (existingRemote?.trade ?? localMatch?.trade ?? null),
    updated_at: nowIso(),
  };

  saveRememberedAccountLocal(resolved);

  if (firestoreDb && cleanEmail) {
    const db = firestoreDb;
    void (async () => {
      try {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'account_bindings', emailDocKey(cleanEmail)), resolved, { merge: true });
        if (input.role === 'contractor' && assignedPro) {
          await ensureSignedInForWrites();
          await setDoc(
            doc(db, 'contractors', assignedPro.id),
            { assigned_email: cleanEmail, updated_at: resolved.updated_at },
            { merge: true },
          );
        }
      } catch {
        // Local remembered state still preserves the assignment until next online sync.
      }
    })();
  }

  return resolved;
}

export type NewContractorInput = {
  uid: string;
  email: string;
  name: string;
  business_name: string;
  trade: ServiceType;
  phone: string;
  neighborhood: string;
  address?: string;
  years_experience?: number;
  license_number?: string;
  bio?: string;
  specialties?: string[];
  callout_cents?: number;
  hourly_cents?: number;
  typical_range?: string;
  rate_items?: RateItem[];
};

export function ownContractorIdForUid(uid: string): string {
  return `pro_${uid.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}`;
}

export function buildNewContractorProfile(input: NewContractorInput): AreaContractorProfile {
  const defaults = TRADE_DEFAULT_RATES[input.trade];
  const calloutCents = Number.isFinite(input.callout_cents) ? Math.max(0, Math.round(input.callout_cents ?? 0)) : defaults.callout;
  const hourlyCents = Number.isFinite(input.hourly_cents) ? Math.max(0, Math.round(input.hourly_cents ?? 0)) : defaults.hourly;
  const neighborhood = input.neighborhood.trim();
  const address = (input.address ?? '').trim().slice(0, 160);
  const city = address ? cityFromAddress(address) : neighborhood ? `${neighborhood}, San Francisco` : 'San Francisco';
  const years = Number(input.years_experience);
  return {
    id: ownContractorIdForUid(input.uid),
    name: input.name.trim(),
    business_name: input.business_name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    city,
    street_address: address,
    distance_miles: 1,
    trade: input.trade,
    bio: (input.bio ?? '').trim().slice(0, 280) || `${tradeLabel(input.trade)} pro serving ${city}.`,
    license_number: (input.license_number ?? '').trim().slice(0, 40),
    rating: 0,
    review_count: 0,
    eta_minutes: 30,
    callout_cents: calloutCents,
    hourly_cents: hourlyCents,
    visit_hours: 2,
    typical_range: (input.typical_range ?? '').trim().slice(0, 40) || typicalRangeFor(calloutCents, hourlyCents),
    status: 'available',
    specialties: (input.specialties ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 6),
    stocked_skus: [],
    ...(Number.isFinite(years) && years >= 0 ? { years_experience: Math.min(60, Math.round(years)) } : {}),
    rate_items: parseRateItems(input.rate_items ?? []),
  };
}

export async function findOwnContractorProfileInFirestore(uid: string): Promise<AreaContractorProfile | null> {
  const id = ownContractorIdForUid(uid);
  if (!firestoreDb) return null;
  const snap = await getDoc(doc(firestoreDb, 'contractors', id));
  if (!snap.exists()) return null;
  const all = await listAreaContractorsFromFirestore();
  return all.find((c) => c.id === id) ?? null;
}

export async function createContractorProfileInFirestore(input: NewContractorInput): Promise<AreaContractorProfile> {
  const profile = buildNewContractorProfile(input);
  if (!profile.name || !profile.business_name) {
    throw new Error('Enter your name and business name.');
  }
  const record: AccountBindingRecord = {
    email: profile.email,
    display_name: profile.name,
    last_role: 'contractor',
    contractor_id: profile.id,
    contractor_name: profile.name,
    business_name: profile.business_name,
    trade: profile.trade,
    updated_at: nowIso(),
  };
  saveRememberedAccountLocal(record);
  if (!firestoreDb) return profile;
  await setDoc(doc(firestoreDb, 'contractors', profile.id), {
    ...profile,
    source: 'google_signup',
    created_at: record.updated_at,
  });
  await setDoc(doc(firestoreDb, 'account_bindings', emailDocKey(profile.email)), record, { merge: true });
  return profile;
}

type ContractorDoc = { id: string; data: () => Record<string, unknown> };

function contractorsFromDocs(docs: ContractorDoc[]): AreaContractorProfile[] {
  const byId = new Map<string, AreaContractorProfile>();
  for (const c of SAMPLE_AREA_CONTRACTORS) {
    byId.set(c.id, c);
  }
  for (const docSnap of docs) {
    const data = docSnap.data();
    const base = byId.get(docSnap.id) ?? {
      ...SAMPLE_AREA_CONTRACTORS[0],
      phone: '',
      street_address: '',
      bio: '',
      license_number: '',
      rating: 0,
      review_count: 0,
      specialties: [],
      stocked_skus: [],
    };
    const rawTrade = String(data.trade ?? base.trade).toLowerCase();
    const trade: ServiceType = rawTrade === 'plumbing' || rawTrade === 'electrical' ? rawTrade : 'hvac';
    byId.set(docSnap.id, {
      ...base,
      id: docSnap.id,
      name: typeof data.name === 'string' && data.name ? data.name : base.name,
      business_name:
        typeof data.business_name === 'string' && data.business_name ? data.business_name : base.business_name,
      email: typeof data.email === 'string' && data.email ? data.email : base.email,
      phone: typeof data.phone === 'string' && data.phone ? data.phone : base.phone,
      city: typeof data.city === 'string' && data.city ? data.city : base.city,
      street_address:
        typeof data.street_address === 'string' && data.street_address ? data.street_address : base.street_address,
      distance_miles: typeof data.distance_miles === 'number' ? data.distance_miles : base.distance_miles,
      trade,
      bio: typeof data.bio === 'string' && data.bio ? data.bio : base.bio,
      license_number: typeof data.license_number === 'string' ? data.license_number : base.license_number,
      rating: typeof data.rating === 'number' ? data.rating : base.rating,
      review_count: typeof data.review_count === 'number' ? data.review_count : base.review_count,
      eta_minutes: typeof data.eta_minutes === 'number' ? data.eta_minutes : base.eta_minutes,
      callout_cents: typeof data.callout_cents === 'number' ? data.callout_cents : base.callout_cents,
      hourly_cents:
        typeof data.hourly_cents === 'number'
          ? data.hourly_cents
          : typeof data.hourly_rate_cents === 'number'
            ? data.hourly_rate_cents
            : base.hourly_cents,
      visit_hours: typeof data.visit_hours === 'number' ? data.visit_hours : base.visit_hours,
      typical_range:
        typeof data.typical_range === 'string' && data.typical_range ? data.typical_range : base.typical_range,
      status: typeof data.status === 'string' ? data.status : base.status,
      specialties: Array.isArray(data.specialties)
        ? data.specialties.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
        : base.specialties,
      ...(typeof data.years_experience === 'number' ? { years_experience: data.years_experience } : {}),
      rate_items: Array.isArray(data.rate_items) ? parseRateItems(data.rate_items) : (base.rate_items ?? []),
    });
  }
  return Array.from(byId.values());
}

export async function listAreaContractorsFromFirestore(): Promise<AreaContractorProfile[]> {
  if (!firestoreDb) return SAMPLE_AREA_CONTRACTORS;
  try {
    const snap = await getDocs(collection(firestoreDb, 'contractors'));
    return contractorsFromDocs(snap.docs);
  } catch {
    return SAMPLE_AREA_CONTRACTORS;
  }
}

export function subscribeAreaContractorsInFirestore(onList: (list: AreaContractorProfile[]) => void): Unsubscribe {
  if (!firestoreDb) {
    onList(SAMPLE_AREA_CONTRACTORS);
    return () => {};
  }
  return onSnapshot(
    collection(firestoreDb, 'contractors'),
    (snap) => onList(contractorsFromDocs(snap.docs)),
    () => onList(SAMPLE_AREA_CONTRACTORS),
  );
}

export async function saveContractorProfileInFirestore(profile: AreaContractorProfile): Promise<void> {
  if (!firestoreDb) throw new Error('Saving needs the live database.');
  const db = firestoreDb;
  await ensureSignedInForWrites();
  const { id, ...fields } = profile;
  await setDoc(
    doc(db, 'contractors', id),
    stripUndefined({ ...fields, rate_items: parseRateItems(profile.rate_items ?? []), updated_at: nowIso() }),
    { merge: true },
  );
}

export async function startContractorCallInFirestore(input: {
  call_id?: string;
  contractor: AreaContractorProfile;
  caller_name: string;
  caller_email?: string;
  caller_phone?: string;
  initial_summary?: string;
}): Promise<LiveCallSession> {
  const created_at = nowIso();
  const callId = input.call_id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (input.caller_email) {
    rememberCustomerPreferredContractor(input.caller_email, input.contractor.id);
  }
  const callerEmail = (input.caller_email || '').trim().toLowerCase();
  const payload: Omit<LiveCallSession, 'id'> = {
    contractor_id: input.contractor.id,
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    caller_name: input.caller_name.trim() || deriveNameFromEmail(callerEmail) || 'Customer',
    caller_email: callerEmail,
    caller_phone: '',
    direction: 'customer_to_contractor',
    mode: 'ai',
    caller_role: 'customer',
    status: 'ringing',
    urgency: 'routine',
    ai_summary: input.initial_summary || `New ${tradeLabel(input.contractor.trade)} call`,
    transcript_preview: '',
    transcript: [],
    thread_id: buildChatThreadId(input.contractor.id, callerEmail),
    booking_id: null,
    contractor_response: null,
    quote_id: null,
    created_at,
    updated_at: created_at,
  };
  const sessionRecord: LiveCallSession = { id: callId, ...payload };
  upsertLocalMirrorItem(LOCAL_CALLS_KEY, sessionRecord);
  broadcastCallSignal(sessionRecord);
  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'calls', callId), payload);
      })(),
      undefined,
      2500,
    );
  }
  return sessionRecord;
}

export async function updateContractorCallInFirestore(
  callId: string,
  patch: Partial<
    Pick<
      LiveCallSession,
      | 'status'
      | 'urgency'
      | 'ai_summary'
      | 'transcript_preview'
      | 'contractor_response'
      | 'quote_id'
      | 'transcript'
      | 'caller_location'
      | 'ended_at'
      | 'thread_id'
      | 'booking_id'
      | 'rtc_offer'
      | 'rtc_answer'
    >
  >,
  acceptContext?: LiveCallSession,
): Promise<void> {
  const updated_at = nowIso();
  const localCurrent = readLocalMirrorList<LiveCallSession>(LOCAL_CALLS_KEY).find((c) => c.id === callId);
  const base = acceptContext ?? localCurrent;
  const existing = base ?? {
    contractor_name: 'Contractor',
    caller_name: 'Customer',
  };
  if (base) {
    const merged: LiveCallSession = { ...base, ...patch, updated_at };
    upsertLocalMirrorItem(LOCAL_CALLS_KEY, merged);
    broadcastCallSignal(merged);
  }
  if (!firestoreDb) return;
  const db = firestoreDb;
  await raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      await setDoc(
        doc(db, 'calls', callId),
        {
          ...patch,
          contractor_name: existing.contractor_name,
          caller_name: existing.caller_name,
          updated_at,
        },
        { merge: true },
      );
      if (patch.status === 'contractor_accepted' && acceptContext) {
        await ensureSignedInForWrites();
        await setDoc(
          doc(db, 'requests', `req_${callId}`),
          {
            customer_name: acceptContext.caller_name,
            phone: 'In-app call',
            service_type: acceptContext.trade,
            description: patch.ai_summary || acceptContext.ai_summary,
            status: 'dispatched',
            urgency: patch.urgency || acceptContext.urgency || 'urgent',
            ai_summary: patch.ai_summary || acceptContext.ai_summary,
            booking_summary: `Accepted live by ${acceptContext.contractor_name} (${acceptContext.business_name})`,
            created_at: updated_at,
          },
          { merge: true },
        );
      }
    })(),
    undefined,
    2500,
  );
}

function mergeCallLists(primary: LiveCallSession[], secondary: LiveCallSession[]): LiveCallSession[] {
  const byId = new Map<string, LiveCallSession>();
  for (const item of secondary) byId.set(item.id, item);
  for (const item of primary) {
    const prev = byId.get(item.id);
    if (!prev || Date.parse(item.updated_at || item.created_at) >= Date.parse(prev.updated_at || prev.created_at)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}

export function subscribeLiveCallsInFirestore(
  onCalls: (calls: LiveCallSession[]) => void,
  onError?: (cause: unknown) => void,
): Unsubscribe {
  let remoteCalls: LiveCallSession[] = [];
  const emitMerged = () => {
    const localCalls = readLocalMirrorList<LiveCallSession>(LOCAL_CALLS_KEY);
    onCalls(mergeCallLists(remoteCalls, localCalls));
  };

  emitMerged();

  let bc: BroadcastChannel | null = null;
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_CALLS_KEY) emitMerged();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(CALL_CHANNEL_NAME);
        bc.onmessage = (ev: MessageEvent<{ type?: string; call?: LiveCallSession }>) => {
          if (ev.data?.call) {
            upsertLocalMirrorItem(LOCAL_CALLS_KEY, ev.data.call);
            emitMerged();
          }
        };
      } catch {
        bc = null;
      }
    }
  }

  let unsubRemote: Unsubscribe = () => {};
  if (firestoreDb) {
    const q = query(collection(firestoreDb, 'calls'), orderBy('created_at', 'desc'), limit(25));
    unsubRemote = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        remoteCalls = snapshot.docs.map((docSnap) => normalizeDoc<LiveCallSession>(docSnap.id, docSnap.data()));
        emitMerged();
      },
      (err) => onError?.(err),
    );
  }

  return () => {
    unsubRemote();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
    bc?.close();
  };
}

export function subscribeSingleCallInFirestore(
  callId: string,
  onCall: (call: LiveCallSession | null) => void,
): Unsubscribe {
  if (!callId) {
    return () => {};
  }
  const emitLocal = () => {
    const found = readLocalMirrorList<LiveCallSession>(LOCAL_CALLS_KEY).find((c) => c.id === callId);
    if (found) onCall(found);
  };
  emitLocal();

  let bc: BroadcastChannel | null = null;
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_CALLS_KEY) emitLocal();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(CALL_CHANNEL_NAME);
        bc.onmessage = (ev: MessageEvent<{ type?: string; call?: LiveCallSession }>) => {
          if (ev.data?.call && ev.data.call.id === callId) {
            upsertLocalMirrorItem(LOCAL_CALLS_KEY, ev.data.call);
            onCall(ev.data.call);
          }
        };
      } catch {
        bc = null;
      }
    }
  }

  const unsubRemote = firestoreDb
    ? onSnapshot(doc(firestoreDb, 'calls', callId), (snap) => {
        if (snap.exists()) {
          const item = normalizeDoc<LiveCallSession>(snap.id, snap.data());
          upsertLocalMirrorItem(LOCAL_CALLS_KEY, item);
          onCall(item);
        }
      })
    : () => {};

  return () => {
    unsubRemote();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
    bc?.close();
  };
}

export function buildChatThreadId(contractorId: string, customerEmail: string): string {
  return `thread_${normalizeContractorId(contractorId)}_${emailDocKey(customerEmail || 'guest@sitesight.app')}`;
}

function readPreviousContractorMap(): Record<string, string> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CUSTOMER_PREV_PRO_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function rememberCustomerPreferredContractor(customerEmail: string, contractorId: string): void {
  const cleanEmail = customerEmail.trim().toLowerCase();
  if (!cleanEmail || !contractorId) return;
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const next = { ...readPreviousContractorMap(), [cleanEmail]: contractorId };
      localStorage.setItem(CUSTOMER_PREV_PRO_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota restriction.
    }
  }
  if (firestoreDb) {
    const db = firestoreDb;
    void setDoc(
      doc(db, 'account_bindings', emailDocKey(cleanEmail)),
      { email: cleanEmail, contractor_id: contractorId, updated_at: nowIso() },
      { merge: true },
    ).catch(() => {});
  }
}

export function getRememberedCustomerContractorId(
  customerEmail: string,
  calls: LiveCallSession[] = [],
  messages: InAppChatMessage[] = [],
): string | null {
  const cleanEmail = customerEmail.trim().toLowerCase();
  if (!cleanEmail) return null;
  const fromLocal = readPreviousContractorMap()[cleanEmail];
  if (fromLocal) return fromLocal;
  const fromBooking = readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY).find(
    (b) => b.customer_email.trim().toLowerCase() === cleanEmail,
  );
  if (fromBooking) return fromBooking.contractor_id;
  const fromCall = calls.find((c) => (c.caller_email || '').trim().toLowerCase() === cleanEmail);
  if (fromCall) return fromCall.contractor_id;
  const fromMsg = messages.find((m) => m.customer_email.trim().toLowerCase() === cleanEmail);
  if (fromMsg) return fromMsg.contractor_id;
  const fromAccount = listRememberedAccountsLocal().find((a) => a.email.trim().toLowerCase() === cleanEmail);
  return fromAccount?.contractor_id ?? null;
}

function broadcastChatMessage(message: InAppChatMessage): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(MESSAGE_CHANNEL_NAME);
    ch.postMessage({ type: 'message_upsert', message });
    ch.close();
  } catch {
    // Ignore unsupported BroadcastChannel environments.
  }
}

export async function sendChatMessageInFirestore(input: {
  contractor: AreaContractorProfile;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  sender_role: 'customer' | 'contractor' | 'ai_assistant';
  sender_name: string;
  body: string;
  quote_id?: string | null;
  call_id?: string | null;
  booking_id?: string | null;
  on_behalf_of?: string | null;
  id?: string;
}): Promise<InAppChatMessage> {
  const cleanBody = scrubPiiLocallyRegex(input.body.trim()).scrubbed;
  const created_at = nowIso();
  const cleanEmail = (input.customer_email || 'guest@sitesight.app').trim().toLowerCase();
  const thread_id = buildChatThreadId(input.contractor.id, cleanEmail);
  const msgId = input.id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record: InAppChatMessage = {
    id: msgId,
    thread_id,
    contractor_id: input.contractor.id,
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    customer_name: input.customer_name.trim() || deriveNameFromEmail(cleanEmail),
    customer_email: cleanEmail,
    customer_phone: '',
    sender_role: input.sender_role,
    sender_name: input.sender_name,
    body: cleanBody.slice(0, 2000),
    quote_id: input.quote_id ?? null,
    call_id: input.call_id ?? null,
    booking_id: input.booking_id ?? null,
    on_behalf_of: input.on_behalf_of ?? null,
    created_at,
  };
  if (input.sender_role === 'customer' && input.customer_email) {
    rememberCustomerPreferredContractor(cleanEmail, input.contractor.id);
  }
  upsertLocalMirrorItem(LOCAL_MESSAGES_KEY, record);
  broadcastChatMessage(record);
  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'messages', msgId), record);
      })(),
      undefined,
      2500,
    );
  }
  return record;
}

export async function generateProviderAiChatReply(input: {
  message: string;
  contractor: AreaContractorProfile;
  customerName: string;
}): Promise<string> {
  const safeMsg = scrubPiiLocallyRegex(input.message.trim()).scrubbed;
  const callout = Math.round(input.contractor.callout_cents / 100);
  const hourly = Math.round(input.contractor.hourly_cents / 100);
  try {
    const triaged = await triageServiceRequest(safeMsg);
    const step = triaged.safetySteps[0] ? ` Safety tip: ${triaged.safetySteps[0]}` : '';
    return `Hi ${input.customerName}, I'm ${input.contractor.name}'s AI Assistant (${input.contractor.business_name}). Triaged as ${triaged.urgency.toUpperCase()} ${triaged.service.toUpperCase()}: ${triaged.summary}${step} Upfront SF rates: $${callout} callout · $${hourly}/hr (${input.contractor.eta_minutes}m ETA). Tap Book or Voice Call anytime in-app!`;
  } catch {
    return `Hi ${input.customerName}, I'm ${input.contractor.name}'s AI Assistant at ${input.contractor.business_name} (${input.contractor.street_address}). I logged your note for ${input.contractor.name} ($${callout} callout · $${hourly}/hr · ${input.contractor.eta_minutes}m ETA). Tap Book Now or Call in-app anytime!`;
  }
}

function mergeChronological<T extends { id: string; created_at: string }>(
  primary: T[],
  secondary: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const item of secondary) byId.set(item.id, item);
  for (const item of primary) byId.set(item.id, item);
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );
}

export type ChatScope = { contractorId: string } | { customerEmail: string };

function chatScopeFilter(scope: ChatScope | undefined): { field: 'contractor_id' | 'customer_email'; value: string } | null {
  if (!scope) return null;
  if ('contractorId' in scope) return { field: 'contractor_id', value: scope.contractorId };
  return { field: 'customer_email', value: scope.customerEmail.trim().toLowerCase() };
}

export function subscribeChatMessagesInFirestore(
  onMessages: (messages: InAppChatMessage[]) => void,
  onError?: (cause: unknown) => void,
  scope?: ChatScope,
): Unsubscribe {
  const filter = chatScopeFilter(scope);
  const inScope = (m: InAppChatMessage) => !filter || m[filter.field] === filter.value;
  let remoteMessages: InAppChatMessage[] = [];
  const emitMerged = () => {
    const localMessages = readLocalMirrorList<InAppChatMessage>(LOCAL_MESSAGES_KEY).filter(inScope);
    onMessages(mergeChronological(remoteMessages, localMessages));
  };
  emitMerged();

  let bc: BroadcastChannel | null = null;
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_MESSAGES_KEY) emitMerged();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(MESSAGE_CHANNEL_NAME);
        bc.onmessage = (ev: MessageEvent<{ type?: string; message?: InAppChatMessage }>) => {
          if (ev.data?.message) {
            upsertLocalMirrorItem(LOCAL_MESSAGES_KEY, ev.data.message);
            emitMerged();
          }
        };
      } catch {
        bc = null;
      }
    }
  }

  let unsubRemote: Unsubscribe = () => {};
  if (firestoreDb) {
    const q = filter
      ? query(collection(firestoreDb, 'messages'), where(filter.field, '==', filter.value), limit(1000))
      : query(collection(firestoreDb, 'messages'), orderBy('created_at', 'desc'), limit(300));
    unsubRemote = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        remoteMessages = snapshot.docs.map((docSnap) => normalizeDoc<InAppChatMessage>(docSnap.id, docSnap.data()));
        emitMerged();
      },
      (err) => onError?.(err),
    );
  }

  return () => {
    unsubRemote();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
    bc?.close();
  };
}

function broadcastBookingRecord(booking: InAppBookingRecord): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(BOOKING_CHANNEL_NAME);
    ch.postMessage({ type: 'booking_upsert', booking });
    ch.close();
  } catch {
    // Ignore unsupported BroadcastChannel environments.
  }
}

export function listInAppBookingsLocal(): InAppBookingRecord[] {
  return readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}

export async function bookContractorInAppInFirestore(input: {
  contractor: AreaContractorProfile;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  selection_mode: string;
  description: string;
  address?: string;
  starts_at?: string;
  ends_at?: string;
}): Promise<InAppBookingRecord> {
  const created_at = nowIso();
  const id = `bk_app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const fallbackWindow = liveCallVisitWindow(new Date(), input.contractor.eta_minutes);
  const starts_at = isValidIso(input.starts_at) ? input.starts_at : fallbackWindow.startsAt.toISOString();
  const ends_at = isValidIso(input.ends_at)
    ? input.ends_at
    : new Date(Date.parse(starts_at) + 2 * 60 * 60 * 1000).toISOString();
  const cleanEmail = (input.customer_email || 'guest@sitesight.app').trim().toLowerCase();
  const cleanDesc = scrubPiiLocallyRegex(input.description.trim()).scrubbed;
  const booking: InAppBookingRecord = {
    id,
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    customer_name: input.customer_name.trim() || deriveNameFromEmail(cleanEmail),
    customer_email: cleanEmail,
    customer_phone: '',
    selection_mode: input.selection_mode,
    description: cleanDesc,
    address: input.address?.trim() || `${input.contractor.city}, CA`,
    callout_cents: input.contractor.callout_cents,
    hourly_cents: input.contractor.hourly_cents,
    status: 'booked',
    summary: `Booked ${input.contractor.name} (${input.contractor.business_name}) in-app for ${new Date(starts_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`,
    starts_at,
    ends_at,
    source: 'in_app_booking',
    created_at,
  };
  rememberCustomerPreferredContractor(cleanEmail, input.contractor.id);
  upsertLocalMirrorItem(LOCAL_BOOKINGS_KEY, booking);
  broadcastBookingRecord(booking);

  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'bookings', id), {
          ...booking,
          contractor_trade: input.contractor.trade,
          currency: 'USD',
          estimate_cents: input.contractor.callout_cents,
          disclaimer: 'Booked 100% in-app via SiteSight (no external email or SMS required).',
        });
      })(),
      undefined,
      2500,
    );
  }

  await sendChatMessageInFirestore({
    contractor: input.contractor,
    customer_name: booking.customer_name,
    customer_email: cleanEmail,
    customer_phone: booking.customer_phone,
    sender_role: 'customer',
    sender_name: booking.customer_name,
    body: `In-app booking confirmed (${input.selection_mode}) with ${input.contractor.name}: ${cleanDesc}`,
  });

  return booking;
}

function toCalendarBooking(id: string, raw: Record<string, unknown>): CalendarBooking | null {
  const text = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '');
  const created_at = text('created_at');
  const starts_at = isValidIso(text('starts_at')) ? text('starts_at') : created_at;
  if (!isValidIso(starts_at)) return null;
  const ends_at = isValidIso(text('ends_at'))
    ? text('ends_at')
    : new Date(Date.parse(starts_at) + 2 * 60 * 60 * 1000).toISOString();
  const tradeRaw = text('trade') || text('contractor_trade') || text('service_type');
  const trade: ServiceType = tradeRaw === 'hvac' || tradeRaw === 'electrical' ? tradeRaw : 'plumbing';
  const sourceRaw = text('source');
  const source: CalendarBookingSource =
    sourceRaw === 'live_call_accept' || sourceRaw === 'voice_booking' || sourceRaw === 'ai_call' || sourceRaw === 'personal'
      ? sourceRaw
      : 'in_app_booking';
  const statusRaw = text('status');
  const status: BookingStatus = (BOOKING_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as BookingStatus)
    : 'booked';
  return {
    id,
    contractor_id: normalizeContractorId(text('contractor_id')),
    contractor_name: text('contractor_name'),
    business_name: text('business_name'),
    trade,
    customer_name: text('customer_name') || 'SiteSight Customer',
    customer_email: text('customer_email'),
    customer_phone: '',
    description: text('description'),
    address: text('address'),
    starts_at,
    ends_at,
    status,
    source,
    call_id: text('call_id') || null,
    thread_id: text('thread_id') || undefined,
    updated_at: text('updated_at') || undefined,
    created_at: created_at || starts_at,
  };
}

export async function upsertLiveCallBookingInFirestore(input: {
  call: LiveCallSession;
  contractor: AreaContractorProfile;
}): Promise<InAppBookingRecord> {
  const id = `bk_call_${input.call.id}`;
  const existing = readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY).find((b) => b.id === id);
  const visitWindow = liveCallVisitWindow(new Date(), input.contractor.eta_minutes);
  const cleanEmail = (input.call.caller_email || '').trim().toLowerCase();
  const booking: InAppBookingRecord = {
    id,
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    customer_name: input.call.caller_name || deriveNameFromEmail(cleanEmail),
    customer_email: cleanEmail,
    customer_phone: '',

    selection_mode: 'live_call',
    description: input.call.ai_summary,
    address: `${input.contractor.city}, CA`,
    callout_cents: input.contractor.callout_cents,
    hourly_cents: input.contractor.hourly_cents,
    status: 'booked',
    summary: `${input.contractor.name} accepted a live call from ${input.call.caller_name}.`,
    starts_at: existing?.starts_at ?? visitWindow.startsAt.toISOString(),
    ends_at: existing?.ends_at ?? visitWindow.endsAt.toISOString(),
    source: 'live_call_accept',
    created_at: existing?.created_at ?? nowIso(),
  };
  upsertLocalMirrorItem(LOCAL_BOOKINGS_KEY, booking);
  broadcastBookingRecord(booking);
  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'bookings', id), {
          ...booking,
          contractor_trade: booking.trade,
          currency: 'USD',
          estimate_cents: booking.callout_cents,
        });
      })(),
      undefined,
      2500,
    );
  }
  return booking;
}

export function subscribeContractorCalendarInFirestore(
  contractorId: string,
  onBookings: (bookings: CalendarBooking[]) => void,
  onError?: (cause: unknown) => void,
): Unsubscribe {
  return subscribeBookingsWhere('contractor_id', normalizeContractorId(contractorId), onBookings, onError);
}

export function subscribeCustomerBookingsInFirestore(
  customerEmail: string,
  onBookings: (bookings: CalendarBooking[]) => void,
  onError?: (cause: unknown) => void,
): Unsubscribe {
  return subscribeBookingsWhere('customer_email', customerEmail.trim().toLowerCase(), onBookings, onError);
}

function subscribeBookingsWhere(
  field: 'contractor_id' | 'customer_email',
  normId: string,
  onBookings: (bookings: CalendarBooking[]) => void,
  onError?: (cause: unknown) => void,
): Unsubscribe {
  let remote: CalendarBooking[] = [];
  const emitMerged = () => {
    const local = readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY)
      .map((b) => toCalendarBooking(b.id, b))
      .filter((b): b is CalendarBooking => b !== null);
    const byId = new Map<string, CalendarBooking>();
    for (const item of local) byId.set(item.id, item);
    for (const item of remote) byId.set(item.id, item);
    onBookings(sortByStart(Array.from(byId.values()).filter((b) => (field === 'contractor_id' ? b.contractor_id : b.customer_email.trim().toLowerCase()) === normId)));
  };
  emitMerged();

  let bc: BroadcastChannel | null = null;
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_BOOKINGS_KEY) emitMerged();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(BOOKING_CHANNEL_NAME);
        bc.onmessage = (ev: MessageEvent<{ type?: string; booking?: InAppBookingRecord }>) => {
          if (ev.data?.booking) {
            upsertLocalMirrorItem(LOCAL_BOOKINGS_KEY, ev.data.booking);
            emitMerged();
          }
        };
      } catch {
        bc = null;
      }
    }
  }

  let unsubRemote: Unsubscribe = () => {};
  if (firestoreDb) {
    const q = query(collection(firestoreDb, 'bookings'), where(field, '==', normId));
    unsubRemote = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        remote = snapshot.docs
          .map((docSnap) => toCalendarBooking(docSnap.id, docSnap.data()))
          .filter((b): b is CalendarBooking => b !== null);
        emitMerged();
      },
      (err) => onError?.(err),
    );
  }

  return () => {
    unsubRemote();
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    bc?.close();
  };
}

export async function startCallToCustomerInFirestore(input: {
  contractor: AreaContractorProfile;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  note?: string;
}): Promise<LiveCallSession> {
  const created_at = nowIso();
  const callId = `call_pro_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanEmail = (input.customer_email || '').trim().toLowerCase();
  const note =
    (input.note || '').trim() ||
    `${input.contractor.name} from ${input.contractor.business_name} is calling you directly inside SiteSight.`;
  const payload: Omit<LiveCallSession, 'id'> = {
    contractor_id: input.contractor.id,
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    caller_name: input.customer_name.trim() || deriveNameFromEmail(cleanEmail),
    caller_email: cleanEmail,
    caller_phone: '',
    direction: 'contractor_to_customer',
    status: 'ringing',
    urgency: 'urgent',
    ai_summary: note,
    transcript_preview: `${input.contractor.name}: ${note}`,
    contractor_response: `${input.contractor.name} is calling you live from ${input.contractor.business_name}.`,
    quote_id: null,
    created_at,
    updated_at: created_at,
  };
  const sessionRecord: LiveCallSession = { id: callId, ...payload };
  upsertLocalMirrorItem(LOCAL_CALLS_KEY, sessionRecord);
  broadcastCallSignal(sessionRecord);
  if (firestoreDb) {
    const db = firestoreDb;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'calls', callId), payload);
      })(),
      undefined,
      2500,
    );
  }
  return sessionRecord;
}


export async function seedDemoWorkspaceInFirestore(): Promise<void> {
  const db = requireDb();
  await ensureSignedInForWrites();
  const batch = writeBatch(db);
  const now = Date.now();
  const ts = (offsetMinutes: number) => new Date(now + offsetMinutes * 60_000).toISOString();

  const requests: Array<[string, Record<string, unknown>]> = [
    [
      'demo_req_hvac',
      {
        customer_name: 'Maya Patel',
        phone: '+1 408 555 0142',
        customer_email: 'maya.patel@example.com',
        address: '418 Willow Glen Way, San Jose, CA',
        service_type: 'hvac',
        description:
          'Outdoor condenser fan hums for 5 seconds then clicks off. House is 83F and breaker stays on.',
        status: 'new',
        urgency: 'urgent',
        created_at: ts(-45),
        photo_available: false,
      },
    ],
    [
      'demo_req_plumbing',
      {
        customer_name: 'Carlos Ramirez',
        phone: '+1 650 555 0188',
        address: '92 Laurel Ave, San Mateo, CA',
        service_type: 'plumbing',
        description:
          '50-gallon gas water heater in garage has water pooling in the drain pan and faint sulfur smell near pilot.',
        status: 'new',
        urgency: 'emergency',
        created_at: ts(-20),
        photo_available: false,
        photo_analysis_status: 'ready',
        photo_analysis: {
          equipment: '50-gallon atmospheric gas water heater',
          issue: 'Active moisture around lower tank seam and corroded T&P relief discharge',
          uncertainty: 'Tank integrity requires onsite pressure & leak inspection.',
          recommended_actions: [
            'Shut off cold-water supply valve and set gas control to OFF.',
            'Inspect anode rod and pressure relief valve before quoting tank replacement.',
          ],
          review_required: true,
        },
      },
    ],
    [
      'demo_req_electrical',
      {
        customer_name: 'Hannah Kim',
        phone: '+1 510 555 0119',
        address: '1204 Piedmont Ave, Oakland, CA',
        service_type: 'electrical',
        description: 'Kitchen GFCI outlet tripped twice when running espresso machine and microwave.',
        status: 'new',
        urgency: 'routine',
        created_at: ts(-10),
        photo_available: false,
      },
    ],
  ];

  for (const [id, data] of requests) {
    batch.set(doc(db, 'requests', id), data, { merge: true });
  }

  const inventory: Array<[string, Record<string, unknown>]> = [
    [
      'inv_cap_45_5',
      {
        name: 'Dual Run Capacitor 45/5 uF 440V',
        sku: 'HVAC-CAP-455',
        quantity: 6,
        service_type: 'hvac',
        created_at: ts(-300),
      },
    ],
    [
      'inv_contactor_2p',
      {
        name: '2-Pole 40A Condenser Contactor',
        sku: 'HVAC-CNT-40A',
        quantity: 1,
        service_type: 'hvac',
        created_at: ts(-300),
      },
    ],
    [
      'inv_tp_valve',
      {
        name: '3/4" Brass T&P Relief Valve (150 PSI)',
        sku: 'PLM-TPR-075',
        quantity: 4,
        service_type: 'plumbing',
        created_at: ts(-300),
      },
    ],
    [
      'inv_gfci_20a',
      {
        name: '20A Self-Test GFCI Duplex Receptacle',
        sku: 'ELC-GFCI-20',
        quantity: 0,
        service_type: 'electrical',
        created_at: ts(-300),
      },
    ],
  ];

  for (const [id, data] of inventory) {
    batch.set(doc(db, 'inventory', id), data, { merge: true });
  }

  const crew: Array<[string, Record<string, unknown>]> = SAMPLE_AREA_CONTRACTORS.map((c) => [
    c.id,
    {
      ...c,
      created_at: ts(-500),
    },
  ]);

  for (const [id, data] of crew) {
    batch.set(doc(db, 'contractors', id), data, { merge: true });
  }

  batch.set(
    doc(db, 'quotes', 'demo_quote_1'),
    {
      customer_name: 'Maya Patel',
      description: 'Replace failed 45/5 dual run capacitor and test condenser amp draw & subcooling.',
      service_type: 'hvac',
      status: 'draft',
      total_cents: 33500,
      labor_cents: 29000,
      currency: 'USD',
      disclaimer: 'Draft estimate prepared via Firebase AI Logic. Approve before sending Google Pay link.',
      estimate_source: 'firebase_ai_logic_hybrid',
      created_at: ts(-15),
      parts: [
        {
          inventory_id: 'inv_cap_45_5',
          name: 'Dual Run Capacitor 45/5 uF 440V',
          sku: 'HVAC-CAP-455',
          quantity: 1,
          unit_price_cents: 4500,
          unit_cost_cents: 2100,
        },
      ],
    },
    { merge: true },
  );

  batch.set(
    doc(db, 'orders', 'demo_order_1'),
    {
      quote_id: 'demo_quote_1',
      supplier: 'Bay Area Electrical Wholesale',
      status: 'draft',
      total_cents: 5400,
      currency: 'USD',
      created_at: ts(-12),
      items: [
        {
          inventory_id: 'inv_gfci_20a',
          name: '20A Self-Test GFCI Duplex Receptacle',
          sku: 'ELC-GFCI-20',
          quantity: 3,
          unit_cost_cents: 1800,
        },
      ],
    },
    { merge: true },
  );

  batch.set(
    doc(db, 'bookings', 'demo_booking_1'),
    {
      customer_name: 'Maya Patel',
      phone: '+1 408 555 0142',
      customer_email: 'maya.patel@example.com',
      address: '418 Willow Glen Way, San Jose, CA',
      service_type: 'hvac',
      description: 'Condenser fan humming / no cooling check.',
      contractor_name: 'Elena Morales · South Bay Air & Heat',
      contractor_trade: 'hvac',
      city: 'San Jose',
      starts_at: ts(1440),
      ends_at: ts(1560),
      estimate_cents: 18500,
      currency: 'USD',
      status: 'booked',
      summary: 'Elena Morales reserved for tomorrow morning diagnostic window.',
      disclaimer: 'Rough diagnostic callout; final repair quote confirmed onsite.',
      created_at: ts(-18),
    },
    { merge: true },
  );

  batch.set(
    doc(db, 'inbox', 'demo_inbox_1'),
    {
      kind: 'gemini_live_voice',
      from: 'Maya Patel (+1 408 555 0142)',
      to: 'SiteSight Live (Google Gemini)',
      service_type: 'hvac',
      body: 'Caller reported warm air from vents and outdoor fan humming. Instructed to switch thermostat to OFF to protect compressor.',
      provider: 'google_gemini_live',
      created_at: ts(-30),
    },
    { merge: true },
  );

  await batch.commit();
}

const LOCAL_INBOX_KEY = 'sitesight_inbox_v3';
const LOCAL_BILLS_KEY = 'sitesight_bills_v3';
const LOCAL_ICE_KEY = 'sitesight_ice_v3';
const LOCAL_INVENTORY_KEY = 'sitesight_inventory_v3';
const FLOW_CHANNEL_NAME = 'sitesight_flow_channel_v3';

function stripUndefined(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}

function notifyFlowMirror(storageKey: string, item: { id: string }): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(FLOW_CHANNEL_NAME);
    ch.postMessage({ storageKey, item });
    ch.close();
  } catch {
    return;
  }
}

async function writeMirrored<T extends { id: string } & Record<string, unknown>>(
  storageKey: string,
  collectionName: string,
  item: T,
  maxItems = 60,
): Promise<void> {
  upsertLocalMirrorItem(storageKey, item, maxItems);
  notifyFlowMirror(storageKey, item);
  if (!firestoreDb) return;
  const db = firestoreDb;
  await raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      await setDoc(doc(db, collectionName, item.id), stripUndefined(item), { merge: true });
    })(),
    undefined,
    2500,
  );
}

function subscribeMirrored<T extends { id: string }>(opts: {
  storageKey: string;
  remote: Query | null;
  fromRemote: (id: string, data: Record<string, unknown>) => T | null;
  keep: (item: T) => boolean;
  sort: (a: T, b: T) => number;
  onItems: (items: T[]) => void;
  maxItems?: number;
}): Unsubscribe {
  let remote: T[] = [];
  const emit = () => {
    const byId = new Map<string, T>();
    for (const item of readLocalMirrorList<T>(opts.storageKey)) byId.set(item.id, item);
    for (const item of remote) byId.set(item.id, item);
    opts.onItems(Array.from(byId.values()).filter(opts.keep).sort(opts.sort));
  };
  emit();
  let bc: BroadcastChannel | null = null;
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === opts.storageKey) emit();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(FLOW_CHANNEL_NAME);
        bc.onmessage = (ev: MessageEvent<{ storageKey?: string; item?: T }>) => {
          if (ev.data?.storageKey === opts.storageKey && ev.data.item) {
            upsertLocalMirrorItem(opts.storageKey, ev.data.item, opts.maxItems ?? 60);
            emit();
          }
        };
      } catch {
        bc = null;
      }
    }
  }
  const unsubRemote: Unsubscribe = opts.remote
    ? onSnapshot(
        opts.remote,
        (snapshot) => {
          remote = snapshot.docs
            .map((d) => opts.fromRemote(d.id, d.data()))
            .filter((item): item is T => item !== null);
          emit();
        },
        () => emit(),
      )
    : () => {};
  return () => {
    unsubRemote();
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    bc?.close();
  };
}

const str = (raw: Record<string, unknown>, key: string): string =>
  typeof raw[key] === 'string' ? (raw[key] as string) : '';
const strOrNull = (raw: Record<string, unknown>, key: string): string | null => str(raw, key) || null;
const byNewest = <T extends { created_at: string }>(a: T, b: T) => Date.parse(b.created_at) - Date.parse(a.created_at);

export type InboxKind = 'new_request' | 'rescheduled' | 'message' | 'missed_call' | 'bill';

export type InboxAlert = {
  id: string;
  recipient_role: 'contractor' | 'customer';
  contractor_id: string;
  customer_email: string;
  kind: InboxKind;
  title: string;
  body: string;
  call_id: string | null;
  booking_id: string | null;
  thread_id: string;
  read: boolean;
  created_at: string;
};

export type InboxTarget = { role: 'contractor'; contractorId: string } | { role: 'customer'; customerEmail: string };

const INBOX_KINDS: InboxKind[] = ['new_request', 'rescheduled', 'message', 'missed_call', 'bill'];

function toInboxAlert(id: string, raw: Record<string, unknown>): InboxAlert | null {
  const role = str(raw, 'recipient_role');
  const kind = INBOX_KINDS.find((k) => k === str(raw, 'kind'));
  if ((role !== 'contractor' && role !== 'customer') || !kind) return null;
  return {
    id,
    recipient_role: role,
    contractor_id: normalizeContractorId(str(raw, 'contractor_id')),
    customer_email: str(raw, 'customer_email').trim().toLowerCase(),
    kind,
    title: str(raw, 'title'),
    body: str(raw, 'body'),
    call_id: strOrNull(raw, 'call_id'),
    booking_id: strOrNull(raw, 'booking_id'),
    thread_id: str(raw, 'thread_id'),
    read: raw.read === true,
    created_at: str(raw, 'created_at') || nowIso(),
  };
}

function inboxMatches(target: InboxTarget, item: InboxAlert): boolean {
  if (item.recipient_role !== target.role) return false;
  return target.role === 'contractor'
    ? item.contractor_id === normalizeContractorId(target.contractorId)
    : item.customer_email === target.customerEmail.trim().toLowerCase();
}

export async function writeInboxAlertInFirestore(
  input: Omit<InboxAlert, 'created_at' | 'read'> & { created_at?: string },
): Promise<InboxAlert> {
  const alert: InboxAlert = {
    ...input,
    contractor_id: normalizeContractorId(input.contractor_id),
    customer_email: input.customer_email.trim().toLowerCase(),
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 400),
    read: false,
    created_at: input.created_at || nowIso(),
  };
  await writeMirrored(LOCAL_INBOX_KEY, 'inbox', alert);
  return alert;
}

export async function markInboxAlertReadInFirestore(alert: InboxAlert): Promise<void> {
  if (alert.read) return;
  await writeMirrored(LOCAL_INBOX_KEY, 'inbox', { ...alert, read: true });
}

export function subscribeInboxAlertsInFirestore(
  target: InboxTarget,
  onItems: (items: InboxAlert[]) => void,
): Unsubscribe {
  const remote = firestoreDb
    ? target.role === 'contractor'
      ? query(
          collection(firestoreDb, 'inbox'),
          where('recipient_role', '==', 'contractor'),
          where('contractor_id', '==', normalizeContractorId(target.contractorId)),
        )
      : query(
          collection(firestoreDb, 'inbox'),
          where('recipient_role', '==', 'customer'),
          where('customer_email', '==', target.customerEmail.trim().toLowerCase()),
        )
    : null;
  return subscribeMirrored<InboxAlert>({
    storageKey: LOCAL_INBOX_KEY,
    remote,
    fromRemote: toInboxAlert,
    keep: (item) => inboxMatches(target, item),
    sort: byNewest,
    onItems,
  });
}

function bookingRecordFromCalendar(base: CalendarBooking): InAppBookingRecord {
  const local = readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY).find((b) => b.id === base.id);
  return {
    callout_cents: 0,
    hourly_cents: 0,
    selection_mode: 'ai_call',
    summary: base.description,
    ...local,
    id: base.id,
    contractor_id: base.contractor_id,
    contractor_name: base.contractor_name,
    business_name: base.business_name,
    trade: base.trade,
    customer_name: base.customer_name,
    customer_email: base.customer_email,
    customer_phone: '',
    description: base.description,
    address: base.address,
    status: base.status,
    starts_at: base.starts_at,
    ends_at: base.ends_at,
    source: base.source,
    call_id: base.call_id ?? null,
    thread_id: base.thread_id,
    created_at: base.created_at,
    updated_at: base.updated_at,
  };
}

async function saveBookingRecord(booking: InAppBookingRecord, patchOnly?: Record<string, unknown>): Promise<void> {
  upsertLocalMirrorItem(LOCAL_BOOKINGS_KEY, booking);
  broadcastBookingRecord(booking);
  if (!firestoreDb) return;
  const db = firestoreDb;
  await raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      await setDoc(
        doc(db, 'bookings', booking.id),
        stripUndefined(
          patchOnly ?? {
            ...booking,
            contractor_trade: booking.trade,
            currency: 'USD',
            estimate_cents: booking.callout_cents,
          },
        ),
        { merge: true },
      );
    })(),
    undefined,
    2500,
  );
}

export async function fetchContractorBookingsFromFirestore(contractorId: string): Promise<CalendarBooking[]> {
  const normId = normalizeContractorId(contractorId);
  const byId = new Map<string, CalendarBooking>();
  for (const b of readLocalMirrorList<InAppBookingRecord>(LOCAL_BOOKINGS_KEY)) {
    const mapped = toCalendarBooking(b.id, b);
    if (mapped && mapped.contractor_id === normId) byId.set(mapped.id, mapped);
  }
  if (firestoreDb) {
    const db = firestoreDb;
    const remote = await raceTimeout(
      (async () => {
        const snap = await getDocs(query(collection(db, 'bookings'), where('contractor_id', '==', normId)));
        return snap.docs
          .map((d) => toCalendarBooking(d.id, d.data()))
          .filter((b): b is CalendarBooking => b !== null);
      })(),
      [] as CalendarBooking[],
      2500,
    );
    for (const b of remote) byId.set(b.id, b);
  }
  return sortByStart(Array.from(byId.values()));
}

export async function createRequestFromAiCallInFirestore(input: {
  call: LiveCallSession;
  contractor: AreaContractorProfile;
  transcript: CallTranscriptEntry[];
  location: CallerLocation | null;
  summary: string;
  urgency: 'routine' | 'urgent' | 'emergency';
}): Promise<{ booking: InAppBookingRecord; threadId: string }> {
  const now = new Date();
  const customerEmail = (input.call.caller_email || '').trim().toLowerCase();
  const threadId = buildChatThreadId(input.contractor.id, customerEmail);
  const bookingId = `bk_call_${input.call.id}`;
  const existing = await fetchContractorBookingsFromFirestore(input.contractor.id);
  const slot = nextFreeSlot(listBookableSlots(now), existing);
  const fallback = liveCallVisitWindow(now, input.contractor.eta_minutes);
  const startsAt = slot ? slot.startsAt : fallback.startsAt;
  const endsAt = slot ? slot.endsAt : fallback.endsAt;
  const ended_at = nowIso();
  const summary = input.summary.trim() || `${tradeLabel(input.contractor.trade)} request`;

  await updateContractorCallInFirestore(
    input.call.id,
    {
      status: 'ended',
      ended_at,
      ai_summary: summary,
      urgency: input.urgency,
      transcript: input.transcript.slice(-MAX_TRANSCRIPT_ENTRIES),
      ...(input.location ? { caller_location: input.location } : {}),
      thread_id: threadId,
      booking_id: bookingId,
    },
    input.call,
  );

  const booking: InAppBookingRecord = {
    id: bookingId,
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    customer_name: input.call.caller_name,
    customer_email: customerEmail,
    customer_phone: '',
    selection_mode: 'ai_call',
    description: summary,
    address: input.location?.label ?? '',
    callout_cents: input.contractor.callout_cents,
    hourly_cents: input.contractor.hourly_cents,
    status: 'requested',
    summary,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    source: 'ai_call',
    call_id: input.call.id,
    thread_id: threadId,
    created_at: ended_at,
    updated_at: ended_at,
  };
  await saveBookingRecord(booking);

  await writeInboxAlertInFirestore({
    id: `inbox_new_request_${input.call.id}`,
    recipient_role: 'contractor',
    contractor_id: input.contractor.id,
    customer_email: customerEmail,
    kind: 'new_request',
    title: `New request: ${firstName(input.call.caller_name)}`,
    body: `${summary} · be there ASAP`,
    call_id: input.call.id,
    booking_id: bookingId,
    thread_id: threadId,
  });

  await sendChatMessageInFirestore({
    id: `msg_postcall_${input.call.id}`,
    contractor: input.contractor,
    customer_name: input.call.caller_name,
    customer_email: customerEmail,
    sender_role: 'ai_assistant',
    sender_name: `${firstName(input.contractor.name)}'s AI receptionist`,
    on_behalf_of: input.contractor.name,
    body: buildPostCallMessage({
      customerName: input.call.caller_name,
      summary,
      urgency: input.urgency,
      location: input.location,
      proposedTime: formatVisitTime(booking.starts_at, now),
    }),
    call_id: input.call.id,
    booking_id: bookingId,
  });

  return { booking, threadId };
}

export async function setBookingStatusInFirestore(input: {
  booking: CalendarBooking;
  contractor: AreaContractorProfile;
  status: 'confirmed' | 'done' | 'cancelled';
}): Promise<void> {
  const updated_at = nowIso();
  const record: InAppBookingRecord = { ...bookingRecordFromCalendar(input.booking), status: input.status, updated_at };
  await saveBookingRecord(record, {
    status: input.status,
    updated_at,
    contractor_id: record.contractor_id,
    customer_email: record.customer_email,
  });
  if (input.status === 'cancelled' && record.customer_email) {
    await sendChatMessageInFirestore({
      contractor: input.contractor,
      customer_name: record.customer_name,
      customer_email: record.customer_email,
      sender_role: 'ai_assistant',
      sender_name: `${firstName(input.contractor.name)}'s AI assistant`,
      on_behalf_of: input.contractor.name,
      body: `${firstName(input.contractor.name)} cancelled your visit on ${formatVisitTime(record.starts_at)}. Reply here to set a new time.`,
      booking_id: record.id,
      call_id: record.call_id ?? null,
    });
  }
  if (input.status === 'confirmed' && record.customer_email) {
    await sendChatMessageInFirestore({
      contractor: input.contractor,
      customer_name: record.customer_name,
      customer_email: record.customer_email,
      sender_role: 'ai_assistant',
      sender_name: `${firstName(input.contractor.name)}'s AI assistant`,
      on_behalf_of: input.contractor.name,
      body: `${firstName(input.contractor.name)} confirmed your visit: ${formatVisitTime(record.starts_at)}.`,
      booking_id: record.id,
      call_id: record.call_id ?? null,
    });
  }
}

export async function rescheduleBookingInFirestore(input: {
  booking: CalendarBooking;
  contractor: AreaContractorProfile;
  startsAt: Date;
  endsAt: Date;
}): Promise<void> {
  const updated_at = nowIso();
  const starts_at = input.startsAt.toISOString();
  const ends_at = input.endsAt.toISOString();
  const record: InAppBookingRecord = {
    ...bookingRecordFromCalendar(input.booking),
    status: 'rescheduled',
    starts_at,
    ends_at,
    updated_at,
  };
  await saveBookingRecord(record, {
    status: 'rescheduled',
    starts_at,
    ends_at,
    updated_at,
    contractor_id: record.contractor_id,
    customer_email: record.customer_email,
  });
  const when = formatVisitTime(starts_at);
  const threadId = record.thread_id || buildChatThreadId(input.contractor.id, record.customer_email);
  await writeInboxAlertInFirestore({
    id: `inbox_rescheduled_${record.id}_${Date.now()}`,
    recipient_role: 'customer',
    contractor_id: input.contractor.id,
    customer_email: record.customer_email,
    kind: 'rescheduled',
    title: `New time: ${when}`,
    body: `${input.contractor.name} moved your visit to ${when}.`,
    call_id: record.call_id ?? null,
    booking_id: record.id,
    thread_id: threadId,
  });
  await sendChatMessageInFirestore({
    contractor: input.contractor,
    customer_name: record.customer_name,
    customer_email: record.customer_email,
    sender_role: 'ai_assistant',
    sender_name: `${firstName(input.contractor.name)}'s AI assistant`,
    on_behalf_of: input.contractor.name,
    body: `New visit time: ${when}.`,
    booking_id: record.id,
    call_id: record.call_id ?? null,
  });
}

export type BillRecord = {
  id: string;
  kind: 'bill';
  contractor_id: string;
  contractor_name: string;
  business_name: string;
  customer_email: string;
  customer_name: string;
  thread_id: string;
  call_id: string | null;
  booking_id: string | null;
  line_items: BillLineItem[];
  notes: string;
  total_cents: number;
  status: 'draft' | 'sent';
  created_at: string;
  sent_at: string | null;
};

function toBillLine(raw: unknown): BillLineItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const label = str(r, 'label');
  const qty = typeof r.qty === 'number' ? r.qty : Number(r.qty);
  const unit = typeof r.unit_cents === 'number' ? r.unit_cents : Number(r.unit_cents);
  if (!label || !Number.isFinite(qty) || !Number.isFinite(unit)) return null;
  const kindRaw = str(r, 'kind');
  return {
    label,
    qty,
    unit_cents: Math.round(unit),
    kind: kindRaw === 'labor' || kindRaw === 'part' ? kindRaw : 'other',
    sku: strOrNull(r, 'sku'),
  };
}

function toBillRecord(id: string, raw: Record<string, unknown>): BillRecord | null {
  if (!Array.isArray(raw.line_items)) return null;
  const contractor_id = str(raw, 'contractor_id');
  const customer_email = str(raw, 'customer_email').trim().toLowerCase();
  if (!contractor_id || !customer_email) return null;
  const line_items = raw.line_items.map(toBillLine).filter((l): l is BillLineItem => l !== null);
  return {
    id,
    kind: 'bill',
    contractor_id: normalizeContractorId(contractor_id),
    contractor_name: str(raw, 'contractor_name'),
    business_name: str(raw, 'business_name'),
    customer_email,
    customer_name: str(raw, 'customer_name'),
    thread_id: str(raw, 'thread_id'),
    call_id: strOrNull(raw, 'call_id'),
    booking_id: strOrNull(raw, 'booking_id'),
    line_items,
    notes: str(raw, 'notes'),
    total_cents: typeof raw.total_cents === 'number' ? raw.total_cents : billTotalCents(line_items),
    status: str(raw, 'status') === 'draft' ? 'draft' : 'sent',
    created_at: str(raw, 'created_at') || nowIso(),
    sent_at: strOrNull(raw, 'sent_at'),
  };
}

export async function sendBillInFirestore(input: {
  contractor: AreaContractorProfile;
  customerName: string;
  customerEmail: string;
  callId: string | null;
  bookingId: string | null;
  lineItems: BillLineItem[];
  notes: string;
}): Promise<BillRecord> {
  const created_at = nowIso();
  const customerEmail = input.customerEmail.trim().toLowerCase();
  const lines = input.lineItems
    .map((l) => ({
      ...l,
      label: l.label.trim(),
      unit_cents: Math.max(0, Math.round(l.unit_cents)),
      qty: Math.max(0, l.qty),
    }))
    .filter((l) => l.label && l.qty > 0);
  const total = billTotalCents(lines);
  const bill: BillRecord = {
    id: `bill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'bill',
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    customer_email: customerEmail,
    customer_name: input.customerName,
    thread_id: buildChatThreadId(input.contractor.id, customerEmail),
    call_id: input.callId,
    booking_id: input.bookingId,
    line_items: lines,
    notes: input.notes.trim().slice(0, 600),
    total_cents: total,
    status: 'sent',
    created_at,
    sent_at: created_at,
  };
  const laborCents = billTotalCents(lines.filter((l) => l.kind === 'labor'));
  await writeMirrored(LOCAL_BILLS_KEY, 'quotes', {
    ...bill,
    description: lines.map((l) => l.label).join(', ').slice(0, 300) || 'Bill',
    service_type: input.contractor.trade,
    labor_cents: laborCents,
    currency: 'USD',
    disclaimer: 'Bill sent in SiteSight. Payments are not accepted in the app yet.',
    estimate_source: 'contractor_bill',
    parts: [],
  });
  await sendChatMessageInFirestore({
    contractor: input.contractor,
    customer_name: input.customerName,
    customer_email: customerEmail,
    sender_role: 'contractor',
    sender_name: input.contractor.name,
    body: `Bill sent: ${formatUsd(total)} total`,
    quote_id: bill.id,
    call_id: input.callId,
    booking_id: input.bookingId,
  });
  await writeInboxAlertInFirestore({
    id: `inbox_bill_${bill.id}`,
    recipient_role: 'customer',
    contractor_id: input.contractor.id,
    customer_email: customerEmail,
    kind: 'bill',
    title: `Bill from ${firstName(input.contractor.name)}`,
    body: `${formatUsd(total)} total`,
    call_id: input.callId,
    booking_id: input.bookingId,
    thread_id: bill.thread_id,
  });
  return bill;
}

export type BillTarget = { contractorId: string } | { customerEmail: string };

export function subscribeBillsInFirestore(target: BillTarget, onBills: (bills: BillRecord[]) => void): Unsubscribe {
  const isContractor = 'contractorId' in target;
  const value = isContractor ? normalizeContractorId(target.contractorId) : target.customerEmail.trim().toLowerCase();
  const field = isContractor ? 'contractor_id' : 'customer_email';
  return subscribeMirrored<BillRecord>({
    storageKey: LOCAL_BILLS_KEY,
    remote: firestoreDb ? query(collection(firestoreDb, 'quotes'), where(field, '==', value)) : null,
    fromRemote: toBillRecord,
    keep: (bill) => (isContractor ? bill.contractor_id === value : bill.customer_email === value),
    sort: byNewest,
    onItems: onBills,
  });
}

function toInventoryEntry(id: string, raw: Record<string, unknown>): InventoryEntry | null {
  const sku = str(raw, 'sku');
  const name = str(raw, 'name');
  if (!sku || !name || typeof raw.unit_price_cents !== 'number') return null;
  const trade = str(raw, 'service_type');
  return {
    id,
    sku,
    name,
    service_type: trade === 'plumbing' || trade === 'electrical' ? trade : 'hvac',
    unit_price_cents: Math.round(raw.unit_price_cents),
    quantity: typeof raw.quantity === 'number' ? raw.quantity : 0,
    contractor_id: strOrNull(raw, 'contractor_id'),
  };
}

export function subscribeInventoryInFirestore(onItems: (items: InventoryEntry[]) => void): Unsubscribe {
  return subscribeMirrored<InventoryEntry>({
    storageKey: LOCAL_INVENTORY_KEY,
    remote: firestoreDb ? query(collection(firestoreDb, 'inventory')) : null,
    fromRemote: toInventoryEntry,
    keep: () => true,
    sort: (a, b) => a.name.localeCompare(b.name),
    onItems: (items) => onItems(mergeInventory(SAMPLE_INVENTORY, items)),
    maxItems: 200,
  });
}

export async function saveInventoryItemInFirestore(item: InventoryEntry): Promise<void> {
  const entry = {
    ...item,
    id: item.id || item.sku,
    name: item.name.trim().slice(0, 120),
    unit_price_cents: Math.max(0, Math.round(item.unit_price_cents)),
    updated_at: nowIso(),
  };
  await writeMirrored(LOCAL_INVENTORY_KEY, 'inventory', entry, 200);
}

export async function seedSampleInventoryInFirestore(): Promise<number> {
  if (!firestoreDb) return 0;
  const db = firestoreDb;
  return raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      const snap = await getDocs(collection(db, 'inventory'));
      const haveSkus = new Set(snap.docs.map((d) => str(d.data(), 'sku')).filter(Boolean));
      const missing = SAMPLE_INVENTORY.filter((item) => !haveSkus.has(item.sku));
      if (missing.length === 0) return 0;
      const batch = writeBatch(db);
      for (const item of missing) {
        batch.set(doc(db, 'inventory', item.sku), stripUndefined({ ...item, created_at: nowIso() }), { merge: true });
      }
      await batch.commit();
      return missing.length;
    })(),
    0,
    6000,
  );
}

export async function startDirectCallInFirestore(input: {
  contractor: AreaContractorProfile;
  customerName: string;
  customerEmail: string;
  callerRole: 'customer' | 'contractor';
}): Promise<LiveCallSession> {
  const created_at = nowIso();
  const customerEmail = input.customerEmail.trim().toLowerCase();
  const call: LiveCallSession = {
    id: `call_direct_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    contractor_id: input.contractor.id,
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    caller_name: input.customerName.trim() || deriveNameFromEmail(customerEmail),
    caller_email: customerEmail,
    caller_phone: '',
    direction: input.callerRole === 'customer' ? 'customer_to_contractor' : 'contractor_to_customer',
    mode: 'direct',
    caller_role: input.callerRole,
    status: 'ringing',
    urgency: 'routine',
    ai_summary: '',
    transcript_preview: '',
    thread_id: buildChatThreadId(input.contractor.id, customerEmail),
    booking_id: null,
    rtc_offer: null,
    rtc_answer: null,
    created_at,
    updated_at: created_at,
  };
  upsertLocalMirrorItem(LOCAL_CALLS_KEY, call);
  broadcastCallSignal(call);
  if (firestoreDb) {
    const db = firestoreDb;
    const { id, ...payload } = call;
    await raceTimeout(
      (async () => {
        await ensureSignedInForWrites();
        await setDoc(doc(db, 'calls', id), payload);
      })(),
      undefined,
      2500,
    );
  }
  return call;
}

export type IceCandidateRecord = {
  id: string;
  call_id: string;
  from: 'caller' | 'callee';
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  created_at: string;
};

export async function addIceCandidateInFirestore(
  callId: string,
  from: 'caller' | 'callee',
  candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null },
): Promise<void> {
  const record: IceCandidateRecord = {
    id: `ice_${from}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    call_id: callId,
    from,
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid,
    sdpMLineIndex: candidate.sdpMLineIndex,
    created_at: nowIso(),
  };
  upsertLocalMirrorItem(LOCAL_ICE_KEY, record, 120);
  notifyFlowMirror(LOCAL_ICE_KEY, record);
  if (!firestoreDb) return;
  const db = firestoreDb;
  const { id, call_id, ...payload } = record;
  await raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      await setDoc(doc(db, 'calls', call_id, 'ice', id), payload);
    })(),
    undefined,
    2500,
  );
}

export function subscribeIceCandidatesInFirestore(
  callId: string,
  from: 'caller' | 'callee',
  onCandidate: (candidate: IceCandidateRecord) => void,
): Unsubscribe {
  const seen = new Set<string>();
  return subscribeMirrored<IceCandidateRecord>({
    storageKey: LOCAL_ICE_KEY,
    remote: firestoreDb ? query(collection(firestoreDb, 'calls', callId, 'ice')) : null,
    fromRemote: (id, raw) => {
      const f = str(raw, 'from');
      const candidate = str(raw, 'candidate');
      if ((f !== 'caller' && f !== 'callee') || !candidate) return null;
      return {
        id,
        call_id: callId,
        from: f,
        candidate,
        sdpMid: strOrNull(raw, 'sdpMid'),
        sdpMLineIndex: typeof raw.sdpMLineIndex === 'number' ? raw.sdpMLineIndex : null,
        created_at: str(raw, 'created_at') || nowIso(),
      };
    },
    keep: (item) => item.call_id === callId && item.from === from,
    sort: (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
    onItems: (items) => {
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        onCandidate(item);
      }
    },
    maxItems: 120,
  });
}

export async function markDirectCallMissedInFirestore(call: LiveCallSession): Promise<void> {
  await updateContractorCallInFirestore(call.id, { status: 'missed', ended_at: nowIso() }, call);
  const calleeIsContractor = call.caller_role !== 'contractor';
  const customerEmail = (call.caller_email || '').trim().toLowerCase();
  await writeInboxAlertInFirestore({
    id: `inbox_missed_${call.id}`,
    recipient_role: calleeIsContractor ? 'contractor' : 'customer',
    contractor_id: call.contractor_id,
    customer_email: customerEmail,
    kind: 'missed_call',
    title: calleeIsContractor
      ? `Missed call: ${firstName(call.caller_name)}`
      : `Missed call: ${firstName(call.contractor_name)}`,
    body: 'Open the chat to reply.',
    call_id: call.id,
    booking_id: null,
    thread_id: call.thread_id || buildChatThreadId(call.contractor_id, customerEmail),
  });
}

export async function endDirectCallInFirestore(call: LiveCallSession): Promise<void> {
  await updateContractorCallInFirestore(call.id, { status: 'ended', ended_at: nowIso() }, call);
}

export async function notifyChatRecipientInFirestore(
  message: InAppChatMessage,
  toRole: 'contractor' | 'customer',
): Promise<void> {
  await writeInboxAlertInFirestore({
    id: `inbox_msg_${message.id}`,
    recipient_role: toRole,
    contractor_id: message.contractor_id,
    customer_email: message.customer_email,
    kind: 'message',
    title: `Message from ${firstName(message.sender_name)}`,
    body: message.body.slice(0, 140),
    call_id: message.call_id ?? null,
    booking_id: message.booking_id ?? null,
    thread_id: message.thread_id,
  });
}

export type ProPhoto = {
  id: string;
  contractor_id: string;
  contractor_name: string;
  caption: string;
  image_data: string;
  width: number;
  height: number;
  created_at: string;
};

function toProPhoto(id: string, data: Record<string, unknown>): ProPhoto | null {
  const image = str(data, 'image_data');
  if (!image.startsWith('data:image/jpeg;base64,')) return null;
  return {
    id,
    contractor_id: str(data, 'contractor_id'),
    contractor_name: str(data, 'contractor_name'),
    caption: str(data, 'caption'),
    image_data: image,
    width: Number(data.width) || 0,
    height: Number(data.height) || 0,
    created_at: str(data, 'created_at'),
  };
}

export async function fetchProPhotosFromFirestore(contractorId: string): Promise<ProPhoto[]> {
  if (!firestoreDb) return [];
  const db = firestoreDb;
  const normId = normalizeContractorId(contractorId);
  const photos = await raceTimeout(
    (async () => {
      await ensureSignedInForWrites();
      const snap = await getDocs(
        query(collection(db, 'pro_photos'), where('contractor_id', '==', normId), limit(PRO_PHOTO_LIMIT)),
      );
      return snap.docs.map((d) => toProPhoto(d.id, d.data())).filter((p): p is ProPhoto => p !== null);
    })(),
    [] as ProPhoto[],
    8000,
  );
  return photos.sort((a, z) => Date.parse(z.created_at) - Date.parse(a.created_at));
}

export async function addProPhotoInFirestore(input: {
  contractor: AreaContractorProfile;
  caption: string;
  image: { dataUrl: string; width: number; height: number };
}): Promise<ProPhoto> {
  if (!firestoreDb) throw new Error('Photos need the live database.');
  if (input.image.dataUrl.length > PRO_PHOTO_MAX_CHARS) throw new Error('That photo is too large. Try another one.');
  await ensureSignedInForWrites();
  const created_at = nowIso();
  const photo: ProPhoto = {
    id: proPhotoId(input.contractor.id, Date.now()),
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    caption: clampCaption(input.caption),
    image_data: input.image.dataUrl,
    width: input.image.width,
    height: input.image.height,
    created_at,
  };
  await setDoc(doc(firestoreDb, 'pro_photos', photo.id), photo);
  return photo;
}

export async function deleteProPhotoInFirestore(photoId: string): Promise<void> {
  if (!firestoreDb) return;
  await ensureSignedInForWrites();
  await deleteDoc(doc(firestoreDb, 'pro_photos', photoId));
}

export async function updateBookingDetailsInFirestore(input: {
  booking: CalendarBooking;
  contractor: AreaContractorProfile;
  startsAt: Date;
  endsAt: Date;
  description: string;
}): Promise<void> {
  const starts_at = input.startsAt.toISOString();
  const ends_at = input.endsAt.toISOString();
  const description = input.description.trim().slice(0, 2000) || input.booking.description;
  const timeChanged =
    Date.parse(starts_at) !== Date.parse(input.booking.starts_at) ||
    Date.parse(ends_at) !== Date.parse(input.booking.ends_at);
  const notifyCustomer = timeChanged && Boolean(input.booking.customer_email) && input.booking.source !== 'personal';
  if (notifyCustomer) {
    await rescheduleBookingInFirestore({
      booking: { ...input.booking, description },
      contractor: input.contractor,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    if (description !== input.booking.description) {
      const record: InAppBookingRecord = {
        ...bookingRecordFromCalendar(input.booking),
        status: 'rescheduled',
        starts_at,
        ends_at,
        description,
        summary: description,
        updated_at: nowIso(),
      };
      await saveBookingRecord(record, { description, summary: description, updated_at: record.updated_at });
    }
    return;
  }
  const updated_at = nowIso();
  const record: InAppBookingRecord = {
    ...bookingRecordFromCalendar(input.booking),
    starts_at,
    ends_at,
    description,
    summary: description,
    updated_at,
  };
  await saveBookingRecord(record, {
    starts_at,
    ends_at,
    description,
    summary: description,
    updated_at,
    contractor_id: record.contractor_id,
    customer_email: record.customer_email,
  });
}

export async function createPersonalEventInFirestore(input: {
  contractor: AreaContractorProfile;
  title: string;
  note: string;
  startsAt: Date;
  endsAt: Date;
}): Promise<CalendarBooking> {
  const now = nowIso();
  const title = input.title.trim().slice(0, 120) || 'Busy';
  const note = input.note.trim().slice(0, 1000);
  const description = note ? `${title} · ${note}` : title;
  const record: InAppBookingRecord = {
    id: personalEventId(input.contractor.id, Date.now()),
    contractor_id: normalizeContractorId(input.contractor.id),
    contractor_name: input.contractor.name,
    business_name: input.contractor.business_name,
    trade: input.contractor.trade,
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    selection_mode: 'personal',
    description,
    address: '',
    callout_cents: 0,
    hourly_cents: 0,
    status: 'confirmed',
    summary: description,
    starts_at: input.startsAt.toISOString(),
    ends_at: input.endsAt.toISOString(),
    source: 'personal',
    call_id: null,
    created_at: now,
    updated_at: now,
  };
  await saveBookingRecord(record);
  return {
    id: record.id,
    contractor_id: record.contractor_id,
    contractor_name: record.contractor_name,
    business_name: record.business_name,
    trade: input.contractor.trade,
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    description,
    address: '',
    starts_at: record.starts_at,
    ends_at: record.ends_at,
    status: 'confirmed',
    source: 'personal',
    created_at: now,
    updated_at: now,
  };
}

export type CalendarWriter = 'web' | 'android';

export async function setCalendarWriterInFirestore(contractorId: string, writer: CalendarWriter): Promise<void> {
  if (!firestoreDb) return;
  const db = firestoreDb;
  const id = normalizeContractorId(contractorId);
  const now = nowIso();
  await ensureSignedInForWrites();
  await setDoc(
    doc(db, 'calendar_links', id),
    { contractor_id: id, writer, [`${writer}_linked_at`]: now, updated_at: now },
    { merge: true },
  );
}

export function subscribeCalendarWriterInFirestore(
  contractorId: string,
  onWriter: (writer: CalendarWriter | null) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onWriter(null);
    return () => {};
  }
  return onSnapshot(
    doc(firestoreDb, 'calendar_links', normalizeContractorId(contractorId)),
    (snap) => {
      const writer = snap.data()?.writer;
      onWriter(writer === 'web' || writer === 'android' ? writer : null);
    },
    () => onWriter(null),
  );
}
