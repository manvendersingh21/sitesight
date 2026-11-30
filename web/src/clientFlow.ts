import sampleInventory from './data/sample-inventory.json';
import type { ServiceType } from './hybrid';

export type TranscriptRole = 'customer' | 'ai' | 'contractor';
export type TranscriptEntry = { role: TranscriptRole; text: string; at: string };
export type CallerLocationValue = { lat: number; lng: number; accuracy_m: number; label: string; maps_url: string };

export type BillLineKind = 'labor' | 'part' | 'other';
export type BillLineItem = { label: string; qty: number; unit_cents: number; kind: BillLineKind; sku: string | null };

export type InventoryEntry = {
  id: string;
  sku: string;
  name: string;
  service_type: ServiceType;
  unit_price_cents: number;
  quantity: number;
  contractor_id?: string | null;
};

export type ThreadMessageLike = {
  thread_id: string;
  contractor_id: string;
  contractor_name: string;
  customer_name: string;
  customer_email: string;
  sender_role: 'customer' | 'contractor' | 'ai_assistant';
  body: string;
  created_at: string;
};

export type ThreadBookingLike = { customer_email: string; contractor_id: string; status: string; starts_at: string };

export type ThreadSummary = {
  thread_id: string;
  contractor_id: string;
  contractor_name: string;
  customer_name: string;
  customer_email: string;
  last_body: string;
  last_at: string;
  pending: boolean;
};

export const MAX_CALL_TRANSCRIPT = 60;
export const DIRECT_CALL_TIMEOUT_MS = 25_000;
export const RINGBACK_ON_MS = 2_000;
export const RINGBACK_OFF_MS = 4_000;
export const RINGBACK_RINGS = 2;
export const AI_ANSWER_AFTER_MS = RINGBACK_RINGS * RINGBACK_ON_MS + (RINGBACK_RINGS - 1) * RINGBACK_OFF_MS;
export const GOOGLE_STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

export const LABOR_RATES_CENTS_PER_HOUR: Record<ServiceType, number> = {
  electrical: sampleInventory.labor_rates_cents_per_hour.electrical,
  plumbing: sampleInventory.labor_rates_cents_per_hour.plumbing,
  hvac: sampleInventory.labor_rates_cents_per_hour.hvac,
};

function asServiceType(value: string): ServiceType {
  return value === 'plumbing' || value === 'electrical' ? value : 'hvac';
}

export const SAMPLE_INVENTORY: InventoryEntry[] = sampleInventory.items.map((item) => ({
  id: item.sku,
  sku: item.sku,
  name: item.name,
  service_type: asServiceType(item.service_type),
  unit_price_cents: item.unit_price_cents,
  quantity: item.quantity,
  contractor_id: null,
}));

export function tradeLabel(trade: ServiceType): string {
  if (trade === 'hvac') return 'HVAC';
  if (trade === 'plumbing') return 'Plumbing';
  return 'Electrical';
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export function appendTranscript(list: TranscriptEntry[], entry: TranscriptEntry): TranscriptEntry[] {
  const text = entry.text.trim();
  if (!text) return list;
  return [...list, { ...entry, text }].slice(-MAX_CALL_TRANSCRIPT);
}

export function buildCallerLocation(lat: number, lng: number, accuracyM: number): CallerLocationValue {
  const la = Number(lat.toFixed(5));
  const ln = Number(lng.toFixed(5));
  const acc = Math.max(0, Math.round(accuracyM));
  return {
    lat: la,
    lng: ln,
    accuracy_m: acc,
    label: `${la}, ${ln} (±${acc} m)`,
    maps_url: `https://maps.google.com/?q=${la},${ln}`,
  };
}

export function geolocationErrorMessage(code: number): string {
  if (code === 1) return 'Location is blocked. Allow it in your browser settings or type your address.';
  if (code === 3) return 'Location timed out. Try again or type your address.';
  return 'Location is unavailable right now. Type your address instead.';
}

export function callerTurnsText(transcript: TranscriptEntry[]): string {
  return transcript
    .filter((t) => t.role === 'customer')
    .map((t) => t.text)
    .join(' ')
    .slice(-1800);
}

export const PRO_PHOTO_LIMIT = 24;
export const PRO_PHOTO_MAX_CHARS = 400000;
export const PRO_PHOTO_MAX_EDGE_PX = 960;
export const PRO_PHOTO_CAPTION_MAX = 120;

export const PRO_PHOTO_EXAMPLES: Record<ServiceType, string[]> = {
  electrical: ['Panel upgrade', 'Outlet & GFCI repair', 'EV charger install'],
  plumbing: ['Leak repair', 'Water heater swap', 'Drain clearing'],
  hvac: ['AC tune-up', 'Furnace repair', 'Thermostat install'],
};

export function proPhotoId(contractorId: string, epochMs: number): string {
  const reverse = String(Math.max(0, 9999999999999 - Math.floor(epochMs))).padStart(13, '0');
  return `ph_${contractorId.trim().replaceAll('-', '_')}_${reverse}`;
}

export function clampCaption(caption: string): string {
  return caption.trim().replace(/\s+/g, ' ').slice(0, PRO_PHOTO_CAPTION_MAX);
}

export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const USAGE_TIME_ZONE = 'America/Los_Angeles';

export function usageDayKey(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: USAGE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function previousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return prev.toISOString().slice(0, 10);
}

export function usageDocId(contractorId: string, dayKey: string): string {
  return `${contractorId.trim().replaceAll('-', '_')}_${dayKey}`;
}

export type DailyTokenUsage = {
  cloud_tokens: number;
  on_device_tokens: number;
  cloud_runs: number;
  on_device_runs: number;
};

export const EMPTY_TOKEN_USAGE: DailyTokenUsage = { cloud_tokens: 0, on_device_tokens: 0, cloud_runs: 0, on_device_runs: 0 };

export function savedTokensNote(usage: DailyTokenUsage): string {
  if (usage.on_device_tokens > 0) return 'Ran on your device with Gemini Nano instead of the cloud.';
  if (usage.cloud_runs > 0) return 'Gemini Nano is not available on your devices yet, so everything ran in the cloud.';
  return 'No AI used.';
}

export const CALL_SUMMARY_TIMEOUT_MS = 8000;

export function fallbackCallSummary(trade: ServiceType): string {
  return `${tradeLabel(trade)} request. Details are in the call transcript.`;
}

export function buildPostCallMessage(input: {
  customerName: string;
  summary: string;
  urgency: string;
  location: CallerLocationValue | null;
  proposedTime: string;
}): string {
  const lines = [
    `Call summary for ${firstName(input.customerName)}: ${input.summary}`,
    `Urgency: ${input.urgency}`,
    input.location ? `Location: ${input.location.maps_url}` : '',
    `Proposed visit: ${input.proposedTime} (ASAP)`,
  ].filter(Boolean);
  return lines.join('\n').slice(0, 1900);
}

export function billTotalCents(lines: Array<Pick<BillLineItem, 'qty' | 'unit_cents'>>): number {
  return Math.round(
    lines.reduce((sum, line) => {
      const qty = Number.isFinite(line.qty) ? Math.max(0, line.qty) : 0;
      const unit = Number.isFinite(line.unit_cents) ? Math.max(0, line.unit_cents) : 0;
      return sum + qty * unit;
    }, 0),
  );
}

export function laborLine(trade: ServiceType, hours = 1): BillLineItem {
  return { label: 'Labor', qty: hours, unit_cents: LABOR_RATES_CENTS_PER_HOUR[trade], kind: 'labor', sku: null };
}

export function inventoryLine(item: InventoryEntry): BillLineItem {
  return { label: item.name, qty: 1, unit_cents: item.unit_price_cents, kind: 'part', sku: item.sku };
}

export function mergeInventory(sample: InventoryEntry[], remote: InventoryEntry[]): InventoryEntry[] {
  const bySku = new Map<string, InventoryEntry>();
  for (const item of sample) bySku.set(item.sku, item);
  for (const item of remote) bySku.set(item.sku, { ...bySku.get(item.sku), ...item });
  return Array.from(bySku.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function filterInventory(items: InventoryEntry[], trade: ServiceType, queryText: string): InventoryEntry[] {
  const q = queryText.trim().toLowerCase();
  return items.filter(
    (item) =>
      item.service_type === trade &&
      (!q || item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q)),
  );
}

export function skuForCustomItem(label: string, trade: ServiceType): string {
  const slug = label
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  const prefix = trade === 'electrical' ? 'ELC' : trade === 'plumbing' ? 'PLM' : 'HVAC';
  return `${prefix}-CUSTOM-${slug || 'ITEM'}`;
}

export function buildThreadSummaries(
  messages: ThreadMessageLike[],
  bookings: ThreadBookingLike[],
  perspective: 'contractor' | 'customer',
): ThreadSummary[] {
  const byThread = new Map<string, ThreadSummary>();
  const sorted = messages.slice().sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const m of sorted) {
    byThread.set(m.thread_id, {
      thread_id: m.thread_id,
      contractor_id: m.contractor_id,
      contractor_name: m.contractor_name,
      customer_name: m.customer_name,
      customer_email: m.customer_email.trim().toLowerCase(),
      last_body: m.body,
      last_at: m.created_at,
      pending: false,
    });
  }
  const list = Array.from(byThread.values()).map((t) => ({
    ...t,
    pending:
      perspective === 'contractor'
        ? bookings.some(
            (b) =>
              b.customer_email.trim().toLowerCase() === t.customer_email &&
              b.contractor_id.replaceAll('-', '_') === t.contractor_id.replaceAll('-', '_') &&
              b.status === 'requested',
          )
        : false,
  }));
  return list.sort((a, b) => {
    if (a.pending !== b.pending) return a.pending ? -1 : 1;
    return Date.parse(b.last_at) - Date.parse(a.last_at);
  });
}

export type RateUnit = 'flat' | 'per_hour' | 'starting_at';
export type RateItem = { id: string; label: string; price_cents: number; unit: RateUnit };

export const MAX_RATE_ITEMS = 12;
export const MAX_SPECIALTIES = 6;
export const BIO_MAX = 280;
export const LICENSE_MAX = 40;
export const RANGE_MAX = 40;
export const RATE_LABEL_MAX = 60;
export const RATE_PRICE_MAX_CENTS = 10_000_000;

export const TRADE_DEFAULT_RATES: Record<ServiceType, { callout: number; hourly: number }> = {
  hvac: { callout: 8900, hourly: 14500 },
  plumbing: { callout: 9500, hourly: 13500 },
  electrical: { callout: 9900, hourly: 15500 },
};

export const SPECIALTY_SUGGESTIONS: Record<ServiceType, string[]> = {
  electrical: ['Panel upgrades', 'EV chargers', 'Outlets & switches', 'Lighting', 'Breaker repair', 'Ceiling fans', 'Rewiring'],
  plumbing: ['Leak repair', 'Drain clearing', 'Water heaters', 'Faucets & fixtures', 'Toilets', 'Sewer lines', 'Repiping'],
  hvac: ['AC repair', 'Furnace repair', 'Heat pumps', 'Thermostats', 'Duct cleaning', 'Tune-ups', 'Mini-splits'],
};

export const SERVICE_SUGGESTIONS: Record<ServiceType, Array<Omit<RateItem, 'id'>>> = {
  electrical: [
    { label: 'Outlet or switch install', price_cents: 12000, unit: 'flat' },
    { label: 'Ceiling fan install', price_cents: 18000, unit: 'flat' },
    { label: 'EV charger install', price_cents: 65000, unit: 'starting_at' },
    { label: 'Panel upgrade', price_cents: 180000, unit: 'starting_at' },
  ],
  plumbing: [
    { label: 'Drain clearing', price_cents: 15000, unit: 'flat' },
    { label: 'Faucet replacement', price_cents: 18000, unit: 'flat' },
    { label: 'Leak repair', price_cents: 16000, unit: 'starting_at' },
    { label: 'Water heater install', price_cents: 140000, unit: 'starting_at' },
  ],
  hvac: [
    { label: 'AC tune-up', price_cents: 12900, unit: 'flat' },
    { label: 'Thermostat install', price_cents: 16000, unit: 'flat' },
    { label: 'Furnace repair', price_cents: 18000, unit: 'starting_at' },
    { label: 'Duct cleaning', price_cents: 35000, unit: 'starting_at' },
  ],
};

export function typicalRangeFor(calloutCents: number, hourlyCents: number): string {
  const low = Math.round((calloutCents + hourlyCents) / 100);
  const high = Math.round((calloutCents + 2 * hourlyCents) / 100);
  return '$' + low + '–$' + high;
}

function wholeDollars(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? '$' + dollars.toLocaleString('en-US') : formatUsd(cents);
}

export function formatRateItem(item: Pick<RateItem, 'price_cents' | 'unit'>): string {
  const price = wholeDollars(item.price_cents);
  if (item.unit === 'per_hour') return price + '/hr';
  if (item.unit === 'starting_at') return 'from ' + price;
  return price;
}

export function newRateItemId(epochMs: number, index: number): string {
  return 'rate_' + epochMs + '_' + index;
}

export function parseRateItems(raw: unknown): RateItem[] {
  if (!Array.isArray(raw)) return [];
  const items: RateItem[] = [];
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || items.length >= MAX_RATE_ITEMS) return;
    const r = entry as Record<string, unknown>;
    const label = String(r.label ?? '').trim().slice(0, RATE_LABEL_MAX);
    const price = Math.round(Number(r.price_cents));
    const unit: RateUnit = r.unit === 'per_hour' || r.unit === 'starting_at' ? r.unit : 'flat';
    if (!label || !Number.isFinite(price) || price < 0 || price > RATE_PRICE_MAX_CENTS) return;
    items.push({ id: typeof r.id === 'string' && r.id ? r.id : newRateItemId(0, index), label, price_cents: price, unit });
  });
  return items;
}

export function validateRateItems(items: RateItem[]): string {
  if (items.length > MAX_RATE_ITEMS) return 'Up to ' + MAX_RATE_ITEMS + ' services.';
  for (const item of items) {
    if (!item.label.trim()) return 'Every service needs a name.';
    if (item.label.trim().length > RATE_LABEL_MAX) return 'Service names are 60 characters at most.';
    if (!Number.isFinite(item.price_cents) || item.price_cents < 0 || item.price_cents > RATE_PRICE_MAX_CENTS) {
      return 'Check the price for ' + item.label.trim() + '.';
    }
  }
  return '';
}

export function dollarsToCents(value: string): number {
  const n = Number(value.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : Number.NaN;
}

export const ADDRESS_MIN = 5;
export const ADDRESS_MAX = 160;

export function cityFromAddress(address: string): string {
  const parts = address.split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return 'San Francisco';
  const rest = parts.slice(1).join(', ').replace(/\s*\b\d{5}(?:-\d{4})?\b\s*$/, '').trim();
  return rest.replace(/,\s*$/, '') || 'San Francisco';
}
