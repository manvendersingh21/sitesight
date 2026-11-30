import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { ensureSignedInForWrites, firebaseStorage, firestoreDb } from './firebase';
import {
  assembleHybridQuote,
  registerTelemetrySink,
  type HybridTelemetryEvent,
  type ServiceType,
  type UrgencyLevel,
} from './hybrid';

export type SyncStatus = {
  fromCache: boolean;
  hasPendingWrites: boolean;
  liveConnected: boolean;
};

export type DispatchRequest = {
  id: string;
  created_at: string;
  customer_name: string;
  phone: string;
  address?: string | null;
  service_type: ServiceType;
  description: string;
  status: string;
  urgency?: UrgencyLevel | string;
  ai_summary?: string;
  safety_steps?: string[];
  estimate_cents?: number;
  assigned_crew_id?: string;
  assigned_crew_name?: string;
  photo_analysis?: {
    equipment: string;
    issue: string;
    uncertainty: string;
    recommended_actions: string[];
    review_required: true;
  };
};

export type WorkstationQuote = {
  id: string;
  created_at: string;
  customer_name: string;
  description: string;
  service_type?: ServiceType;
  status: string;
  total_cents: number;
  labor_cents: number;
  currency: 'USD';
  disclaimer: string;
  estimate_source: string;
  parts: Array<{
    inventory_id: string;
    name: string;
    sku: string;
    quantity: number;
    unit_price_cents?: number;
  }>;
};

export type InventoryRecord = {
  id: string;
  created_at: string;
  name: string;
  sku: string;
  quantity: number;
  service_type?: ServiceType;
};

export type CrewMember = {
  id: string;
  created_at: string;
  name: string;
  business_name?: string;
  city: string;
  trade: ServiceType;
  phone: string;
  hourly_cents: number;
  status: string;
};

export type BookingRecord = {
  id: string;
  created_at: string;
  customer_name: string;
  phone: string;
  address?: string | null;
  service_type: ServiceType;
  description: string;
  contractor_id?: string;
  contractor_name: string;
  city: string;
  starts_at: string;
  ends_at: string;
  estimate_cents: number;
  status: string;
  summary: string;
};

export type TelemetryDoc = {
  id: string;
  created_at: string;
  platform: string;
  task: string;
  mode: string;
  source: 'on_device' | 'in_cloud';
  latency_ms: number;
  model: string;
  offline?: boolean;
  tokens?: number;
  cost_usd?: number;
  network_bytes?: number;
};

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeDoc<T extends Record<string, unknown>>(id: string, data: Record<string, unknown>): T {
  return {
    ...data,
    id,
    created_at: typeof data.created_at === 'string' ? data.created_at : nowIso(),
  } as unknown as T;
}

export const INITIAL_PREVIEW_REQUESTS: DispatchRequest[] = [
  {
    id: 'demo_req_plumbing',
    created_at: new Date(Date.now() - 18 * 60_000).toISOString(),
    customer_name: 'Carlos Ramirez',
    phone: '+1 650 555 0188',
    address: '92 Laurel Ave, San Mateo, CA',
    service_type: 'plumbing',
    description:
      '50-gallon gas water heater in garage has water pooling in the drain pan and faint sulfur smell near pilot assembly.',
    status: 'new',
    urgency: 'emergency',
    ai_summary: 'Active tank seam leak with potential pilot gas odor — shut off gas control & cold inlet immediately.',
    safety_steps: [
      'Rotate gas control knob to OFF and ventilate garage.',
      'Close cold-water supply valve above water heater.',
    ],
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
  {
    id: 'demo_req_hvac',
    created_at: new Date(Date.now() - 42 * 60_000).toISOString(),
    customer_name: 'Maya Patel',
    phone: '+1 408 555 0142',
    address: '418 Willow Glen Way, San Jose, CA',
    service_type: 'hvac',
    description:
      'Outdoor condenser fan hums for 5 seconds then clicks off on thermal overload. Indoor temp 83F.',
    status: 'new',
    urgency: 'urgent',
    ai_summary: 'Suspected failed 45/5 uF dual run capacitor causing compressor/fan thermal cutout.',
  },
  {
    id: 'demo_req_electrical',
    created_at: new Date(Date.now() - 9 * 60_000).toISOString(),
    customer_name: 'Hannah Kim',
    phone: '+1 510 555 0119',
    address: '1204 Piedmont Ave, Oakland, CA',
    service_type: 'electrical',
    description:
      'Kitchen 20A GFCI receptacle tripped twice with warm faceplate when espresso machine and microwave run.',
    status: 'new',
    urgency: 'urgent',
    ai_summary: 'Branch circuit overload or loose neutral termination on 20A kitchen small-appliance circuit.',
  },
];

export const INITIAL_PREVIEW_INVENTORY: InventoryRecord[] = [
  {
    id: 'inv_cap_45_5',
    created_at: nowIso(),
    name: 'Dual Run Capacitor 45/5 uF 440V',
    sku: 'HVAC-CAP-455',
    quantity: 6,
    service_type: 'hvac',
  },
  {
    id: 'inv_contactor_2p',
    created_at: nowIso(),
    name: '2-Pole 40A Condenser Contactor',
    sku: 'HVAC-CNT-40A',
    quantity: 1,
    service_type: 'hvac',
  },
  {
    id: 'inv_tp_valve',
    created_at: nowIso(),
    name: '3/4" Brass T&P Relief Valve (150 PSI)',
    sku: 'PLM-TPR-075',
    quantity: 4,
    service_type: 'plumbing',
  },
  {
    id: 'inv_gfci_20a',
    created_at: nowIso(),
    name: '20A Self-Test GFCI Duplex Receptacle',
    sku: 'ELC-GFCI-20',
    quantity: 0,
    service_type: 'electrical',
  },
];

export const INITIAL_PREVIEW_CREW: CrewMember[] = [
  {
    id: 'crew_elena',
    created_at: nowIso(),
    name: 'Elena Morales',
    business_name: 'South Bay Air & Heat',
    city: 'San Jose',
    trade: 'hvac',
    phone: '+1 408 555 0101',
    hourly_cents: 14500,
    status: 'available',
  },
  {
    id: 'crew_marcus',
    created_at: nowIso(),
    name: 'Marcus Chen',
    business_name: 'Peninsula Flow Plumbing',
    city: 'San Mateo',
    trade: 'plumbing',
    phone: '+1 650 555 0102',
    hourly_cents: 15000,
    status: 'available',
  },
  {
    id: 'crew_devon',
    created_at: nowIso(),
    name: 'Devon Brooks',
    business_name: 'Bay Spark Electrical',
    city: 'Oakland',
    trade: 'electrical',
    phone: '+1 510 555 0103',
    hourly_cents: 15500,
    status: 'available',
  },
];

export const INITIAL_PREVIEW_QUOTES: WorkstationQuote[] = [
  {
    id: 'demo_quote_1',
    created_at: new Date(Date.now() - 14 * 60_000).toISOString(),
    customer_name: 'Maya Patel',
    description: 'Replace failed 45/5 dual run capacitor and verify condenser amp draw & subcooling.',
    service_type: 'hvac',
    status: 'draft',
    total_cents: 33500,
    labor_cents: 29000,
    currency: 'USD',
    disclaimer: 'Draft estimate prepared via Firebase AI Logic. Contractor review required before sending.',
    estimate_source: 'firebase_ai_logic_hybrid',
    parts: [
      {
        inventory_id: 'inv_cap_45_5',
        name: 'Dual Run Capacitor 45/5 uF 440V',
        sku: 'HVAC-CAP-455',
        quantity: 1,
        unit_price_cents: 4500,
      },
    ],
  },
];


const localTelemetryListeners = new Set<(event: TelemetryDoc) => void>();

/** Broadcasts a hybrid AI telemetry event locally and persists it to Cloud Firestore. */
export async function recordTelemetryToFirestore(event: HybridTelemetryEvent): Promise<void> {
  const localDoc: TelemetryDoc = {
    id: `local_tel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    created_at: nowIso(),
    ...event,
  };
  for (const listener of localTelemetryListeners) {
    listener(localDoc);
  }
  if (!firestoreDb) return;
  try {
    await addDoc(collection(firestoreDb, 'telemetry'), {
      ...event,
      created_at: localDoc.created_at,
    });
  } catch {}
}

registerTelemetrySink(recordTelemetryToFirestore);

/** Subscribes a listener to locally emitted workstation telemetry events. */
export function onLocalTelemetryEmitted(listener: (event: TelemetryDoc) => void): () => void {
  localTelemetryListeners.add(listener);
  return () => {
    localTelemetryListeners.delete(listener);
  };
}

/** Subscribes to cross-platform hybrid telemetry documents in Cloud Firestore. */
export function subscribeCrossPlatformTelemetry(
  onItems: (items: TelemetryDoc[], sync: SyncStatus) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onItems([], {
      fromCache: true,
      hasPendingWrites: false,
      liveConnected: false,
    });
    return () => {};
  }
  const q = query(collection(firestoreDb, 'telemetry'), orderBy('created_at', 'desc'), limit(35));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const docs = snapshot.docs.map((snap) => normalizeDoc<TelemetryDoc>(snap.id, snap.data()));
      onItems(docs, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
        liveConnected: true,
      });
    },
    () => {
      onItems([], {
        fromCache: true,
        hasPendingWrites: false,
        liveConnected: false,
      });
    },
  );
}

/** Subscribes to a named workstation Cloud Firestore collection with preview fallback. */
export function subscribeWorkstationCollection<T extends Record<string, unknown>>(
  collectionName: 'requests' | 'quotes' | 'inventory' | 'contractors' | 'bookings',
  fallbackItems: T[],
  onData: (items: T[], sync: SyncStatus) => void,
): Unsubscribe {
  if (!firestoreDb) {
    onData(fallbackItems, { fromCache: true, hasPendingWrites: false, liveConnected: false });
    return () => {};
  }
  const orderField = collectionName === 'bookings' ? 'starts_at' : 'created_at';
  const q = query(collection(firestoreDb, collectionName), orderBy(orderField, 'desc'), limit(150));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const items = snapshot.docs.map((snap) => normalizeDoc<T>(snap.id, snap.data()));
      onData(items.length > 0 ? items : fallbackItems, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
        liveConnected: true,
      });
    },
    () => {
      onData(fallbackItems, { fromCache: true, hasPendingWrites: false, liveConnected: false });
    },
  );
}

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/** Creates a dispatch service request in Cloud Firestore and uploads optional photo bytes. */
export async function createServiceRequestInFirestore(input: {
  customer_name: string;
  phone: string;
  service_type: ServiceType;
  description: string;
  address?: string;
  urgency?: string;
  summary?: string;
  safety_steps?: string[];
  photo?: { media_type: string; image_base64: string };
}): Promise<{ id: string; created_at: string }> {
  const created_at = nowIso();
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  if (!firestoreDb) {
    return { id: requestId, created_at };
  }
  await ensureSignedInForWrites();

  let photoPath: string | undefined;
  if (input.photo && firebaseStorage) {
    try {
      const ext = input.photo.media_type === 'image/png' ? 'png' : 'jpg';
      photoPath = `requests/${requestId}/photos/issue.${ext}`;
      await uploadBytes(ref(firebaseStorage, photoPath), base64ToBytes(input.photo.image_base64), {
        contentType: input.photo.media_type,
      });
    } catch {
      photoPath = undefined;
    }
  }

  await setDoc(doc(firestoreDb, 'requests', requestId), {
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
    ...(input.safety_steps ? { safety_steps: input.safety_steps } : {}),
    ...(photoPath ? { photo_path: photoPath } : {}),
  });

  return { id: requestId, created_at };
}

/** Persists AI triage classification and safety steps onto an existing service request. */
export async function saveRequestTriageInFirestore(
  requestId: string,
  triage: {
    service: ServiceType;
    urgency: UrgencyLevel;
    summary: string;
    safetySteps: string[];
  },
): Promise<void> {
  if (!firestoreDb) return;
  await ensureSignedInForWrites();
  await updateDoc(doc(firestoreDb, 'requests', requestId), {
    service_type: triage.service,
    urgency: triage.urgency,
    ai_summary: triage.summary,
    safety_steps: triage.safetySteps,
    updated_at: nowIso(),
  });
}

/** Assembles a hybrid AI contractor quote and writes quote and restock records to Firestore. */
export async function generateWorkstationQuoteInFirestore(
  request: DispatchRequest,
  inventory: InventoryRecord[],
): Promise<WorkstationQuote> {
  const assembled = await assembleHybridQuote({
    customer_name: request.customer_name,
    service_type: request.service_type,
    description: request.description,
    equipment: request.photo_analysis?.equipment,
    issue: request.photo_analysis?.issue,
    inventory,
  });

  const partsTotal = assembled.parts.reduce(
    (sum, part) => sum + part.quantity * part.unit_price_cents,
    0,
  );
  const quoteId = `quote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const created_at = nowIso();
  const quoteDoc: WorkstationQuote = {
    id: quoteId,
    created_at,
    customer_name: request.customer_name,
    description: assembled.description,
    service_type: request.service_type,
    status: 'draft',
    total_cents: assembled.labor_cents + partsTotal,
    labor_cents: assembled.labor_cents,
    currency: 'USD',
    disclaimer:
      'AI-assisted draft estimate via Firebase AI Logic (gemini-3.5-flash). Contractor review required before sending.',
    estimate_source: 'firebase_ai_logic_desktop_workstation',
    parts: assembled.parts,
  };

  if (firestoreDb) {
    await ensureSignedInForWrites();
    const { id: _unused, ...payload } = quoteDoc;
    void _unused;
    await setDoc(doc(firestoreDb, 'quotes', quoteId), payload);
    if (assembled.missing_items.length > 0) {
      const orderId = `order_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(firestoreDb, 'orders', orderId), {
        created_at,
        quote_id: quoteId,
        supplier: 'Bay Area HVAC & Mechanical Supply',
        status: 'draft',
        total_cents: assembled.missing_items.reduce(
          (sum, item) => sum + item.quantity * item.unit_cost_cents,
          0,
        ),
        currency: 'USD',
        items: assembled.missing_items,
      });
    }
    try {
      await updateDoc(doc(firestoreDb, 'requests', request.id), {
        estimate_cents: quoteDoc.total_cents,
        status: 'quoted',
        updated_at: created_at,
      });
    } catch {}
  }

  return quoteDoc;
}

/** Marks a draft quote as contractor-approved in Cloud Firestore. */
export async function approveQuoteInFirestore(quoteId: string): Promise<void> {
  if (!firestoreDb) return;
  await ensureSignedInForWrites();
  await updateDoc(doc(firestoreDb, 'quotes', quoteId), {
    status: 'approved',
    updated_at: nowIso(),
  });
}

/** Schedules a crew dispatch booking window in Cloud Firestore. */
export async function createBookingInFirestore(input: {
  request_id?: string;
  customer_name: string;
  phone?: string;
  email?: string;
  address?: string;
  service_type: ServiceType;
  description: string;
  contractor_id?: string;
  contractor_name?: string;
  city?: string;
  estimate_cents?: number;
}): Promise<BookingRecord> {
  const id = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const created_at = nowIso();
  const contractorByTrade: Record<ServiceType, { name: string; city: string; estimate: number }> = {
    hvac: { name: 'Elena Morales · South Bay Air', city: 'San Jose', estimate: 18500 },
    plumbing: { name: 'Marcus Chen · Peninsula Flow', city: 'San Mateo', estimate: 16500 },
    electrical: { name: 'Devon Brooks · Bay Spark', city: 'Oakland', estimate: 19500 },
  };
  const fallback = contractorByTrade[input.service_type];
  const contractorName = input.contractor_name?.trim() || fallback.name;
  const contractorCity = input.city?.trim() || fallback.city;
  const estimateCents =
    typeof input.estimate_cents === 'number' && input.estimate_cents > 0
      ? Math.round(input.estimate_cents)
      : fallback.estimate;
  const record: BookingRecord = {
    id,
    created_at,
    customer_name: input.customer_name,
    phone: input.phone || 'Workstation Dispatch',
    address: input.address || null,
    service_type: input.service_type,
    description: input.description,
    ...(input.contractor_id ? { contractor_id: input.contractor_id } : {}),
    contractor_name: contractorName,
    city: contractorCity,
    starts_at: start.toISOString(),
    ends_at: end.toISOString(),
    estimate_cents: estimateCents,
    status: 'booked',
    summary: `${contractorName} dispatched for ${input.service_type.toUpperCase()} window.`,
  };

  if (firestoreDb) {
    await ensureSignedInForWrites();
    const { id: _unused, ...payload } = record;
    void _unused;
    await setDoc(doc(firestoreDb, 'bookings', id), {
      ...payload,
      customer_email: input.email || null,
      contractor_trade: input.service_type,
      currency: 'USD',
      disclaimer: 'Dispatched via SiteSight Desktop Workstation.',
    });
    if (input.request_id && input.contractor_id) {
      try {
        await updateDoc(doc(firestoreDb, 'requests', input.request_id), {
          status: 'dispatched',
          assigned_crew_id: input.contractor_id,
          assigned_crew_name: contractorName,
          updated_at: created_at,
        });
      } catch {}
    }
  }

  return record;
}

/** Lists truck stock inventory items from Cloud Firestore with preview fallback. */
export async function listInventoryFromFirestore(): Promise<InventoryRecord[]> {
  if (!firestoreDb) return INITIAL_PREVIEW_INVENTORY;
  try {
    const snap = await getDocs(query(collection(firestoreDb, 'inventory'), limit(100)));
    if (snap.empty) return INITIAL_PREVIEW_INVENTORY;
    return snap.docs.map((item) => normalizeDoc<InventoryRecord>(item.id, item.data()));
  } catch {
    return INITIAL_PREVIEW_INVENTORY;
  }
}

/** Saves a structured field technician log as a draft quote in Cloud Firestore. */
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
  const quoteId = `quote_field_${Date.now()}`;
  if (!firestoreDb) return quoteId;
  await ensureSignedInForWrites();
  const created_at = nowIso();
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

  await setDoc(doc(firestoreDb, 'quotes', quoteId), {
    created_at,
    customer_name: note.customer_name || 'Field Tech Workstation Log',
    description: `${note.diagnosis}\n\nNext steps: ${note.recommended_actions.join('; ')}`,
    service_type: note.service_type,
    status: 'draft',
    total_cents: labor_cents + partsTotal,
    labor_cents,
    currency: 'USD',
    disclaimer: `Captured in ${note.where === 'on_device' ? 'On-Device Gemini Nano 4' : 'Cloud Gemini'} and synced via Firestore persistentLocalCache.`,
    estimate_source: note.where === 'on_device' ? 'gemini_nano_4_on_device' : 'gemini_cloud',
    parts: partsMapped,
  });

  return quoteId;
}

/** Seeds Bay Area demo requests, truck stock, crew, quotes, and telemetry into Firestore. */
export async function seedDemoWorkspaceInFirestore(): Promise<void> {
  if (!firestoreDb) return;
  await ensureSignedInForWrites();
  const batch = writeBatch(firestoreDb);

  for (const req of INITIAL_PREVIEW_REQUESTS) {
    const { id, ...data } = req;
    batch.set(doc(firestoreDb, 'requests', id), { ...data, created_at: nowIso() }, { merge: true });
  }
  for (const inv of INITIAL_PREVIEW_INVENTORY) {
    const { id, ...data } = inv;
    batch.set(doc(firestoreDb, 'inventory', id), data, { merge: true });
  }
  for (const member of INITIAL_PREVIEW_CREW) {
    const { id, ...data } = member;
    batch.set(
      doc(firestoreDb, 'contractors', id),
      {
        ...data,
        email: `${member.id}@sitesight.app`,
        bio: `${member.business_name} licensed Bay Area specialist.`,
        callout_cents: 9500,
        visit_hours: 2,
      },
      { merge: true },
    );
  }
  for (const quote of INITIAL_PREVIEW_QUOTES) {
    const { id, ...data } = quote;
    batch.set(doc(firestoreDb, 'quotes', id), data, { merge: true });
  }

  await batch.commit();
}
