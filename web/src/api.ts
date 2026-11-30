import { z } from 'zod';
import {
  analyzePhotoWithFirebaseAI,
  approveRecordInFirestore,
  bookContractorInAppInFirestore,
  buildChatThreadId,
  confirmGooglePayQuoteInFirestore,
  createBookingInFirestore,
  createInCallEstimateQuoteInFirestore,
  createServiceRequestInFirestore,
  DEMO_SF_CUSTOMER_ACCOUNTS,
  deriveNameFromEmail,
  fetchPhotoFromFirestore,
  generateProviderAiChatReply,
  generateQuoteFromRequestInFirestore,
  getQuoteFromFirestore,
  getRememberedCustomerContractorId,
  listAreaContractorsFromFirestore,
  listInAppBookingsLocal,
  listRecordsFromFirestore,
  listRememberedAccountsLocal,
  loadAccountFromFirestore,
  lookupCustomerInFirestore,
  markRequestSoldInFirestore,
  normalizeContractorId,
  recordTelemetryToFirestore,
  rememberCustomerPreferredContractor,
  resolveAccountBindingInFirestore,
  SAMPLE_AREA_CONTRACTORS,
  saveAccountToFirestore,
  saveFieldTechLogInFirestore,
  seedDemoWorkspaceInFirestore,
  selectContractorIdForEmail,
  findOwnContractorProfileInFirestore,
  createContractorProfileInFirestore,
  buildNewContractorProfile,
  ownContractorIdForUid,
  type NewContractorInput,
  sendChatMessageInFirestore,
  startCallToCustomerInFirestore,
  startContractorCallInFirestore,
  subscribeChatMessagesInFirestore,
  subscribeContractorCalendarInFirestore,
  upsertLiveCallBookingInFirestore,
  subscribeLiveCallsInFirestore,
  subscribeRecordsFromFirestore,
  subscribeSingleCallInFirestore,
  subscribeTelemetry as subscribeTelemetryStore,
  updateContractorCallInFirestore,
  type AccountBindingRecord,
  type AreaContractorProfile,
  type InAppBookingRecord,
  type ChatScope,
  type InAppChatMessage,
  type LiveCallSession,
  type QuoteSettlementMethod,
} from './firestoreStore';
import { firebaseAuth } from './firebase';

export type { QuoteSettlementMethod };

export const serviceTypes = ['hvac', 'plumbing', 'electrical'] as const;
export type ServiceType = (typeof serviceTypes)[number];

export type RequestInput = {
  customer_name: string;
  phone: string;
  service_type: ServiceType;
  description: string;
  address?: string;
  photo?: { media_type: string; image_base64: string };
  urgency?: string;
  summary?: string;
  preferred_contractor_id?: string;
  preferred_contractor_name?: string;
  selection_mode?: string;
};

export type SyncStatus = {
  fromCache: boolean;
  hasPendingWrites: boolean;
};

const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const base = z.object({ id: z.string().min(1), created_at: timestamp });

export const receiptSchema = base.extend({ status: z.literal('new') });
export type Receipt = z.infer<typeof receiptSchema>;

export const visionAnalysisSchema = z.object({
  equipment: z.string(),
  issue: z.string(),
  uncertainty: z.string(),
  recommended_actions: z.array(z.string()),
  review_required: z.literal(true),
});
export type VisionAnalysis = z.infer<typeof visionAnalysisSchema>;

const requestSchema = base.extend({
  customer_name: z.string(),
  phone: z.string(),
  service_type: z.enum(serviceTypes),
  description: z.string(),
  address: z.string().nullish(),
  customer_email: z.string().nullish(),
  status: z.string(),
  urgency: z.string().optional(),
  ai_summary: z.string().optional(),
  photo_available: z.boolean().optional(),
  photo_analysis_status: z.enum(['pending', 'ready', 'unavailable']).optional(),
  photo_analysis: visionAnalysisSchema.optional(),
  booking_summary: z.string().optional(),
  estimate_cents: z.number().int().nonnegative().optional(),
});

const inboxSchema = base.extend({
  kind: z.string(),
  from: z.string(),
  to: z.string(),
  service_type: z.string().optional(),
  body: z.string().nullish(),
  transcript: z.string().nullish(),
  provider: z.string(),
});

const partSchema = z.object({
  inventory_id: z.string(),
  name: z.string(),
  sku: z.string(),
  quantity: z.number().int().nonnegative(),
  unit_price_cents: z.number().int().nonnegative().optional(),
  unit_cost_cents: z.number().int().nonnegative().nullish(),
});

export const quoteTierIds = ['good', 'better', 'best'] as const;
export type QuoteTierId = (typeof quoteTierIds)[number];

export type QuoteTierSelection = {
  tier: QuoteTierId;
  tier_label: string;
  total_cents: number;
};

const quoteSchema = base.extend({
  customer_name: z.string(),
  description: z.string(),
  service_type: z.enum(serviceTypes).optional(),
  status: z.string(),
  total_cents: z.number().int().nonnegative(),
  labor_cents: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  disclaimer: z.string(),
  estimate_source: z.string(),
  parts: z.array(partSchema),
  selected_tier: z.enum(quoteTierIds).optional(),
  selected_tier_label: z.string().optional(),
  good_cents: z.number().int().nonnegative().optional(),
  better_cents: z.number().int().nonnegative().optional(),
  best_cents: z.number().int().nonnegative().optional(),
});

const inventorySchema = base.extend({
  name: z.string(),
  sku: z.string(),
  quantity: z.number().int().nonnegative(),
  service_type: z.enum(serviceTypes).optional(),
});

const orderSchema = base.extend({
  quote_id: z.string(),
  supplier: z.string(),
  status: z.string(),
  total_cents: z.number().int().nonnegative().nullable(),
  currency: z.literal('USD'),
  items: z.array(partSchema),
});

const bookingSchema = base.extend({
  customer_name: z.string(),
  phone: z.string(),
  customer_email: z.string().nullish(),
  service_type: z.enum(serviceTypes),
  description: z.string(),
  address: z.string().nullish(),
  contractor_name: z.string(),
  contractor_trade: z.string(),
  city: z.string(),
  starts_at: timestamp,
  ends_at: timestamp,
  estimate_cents: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  disclaimer: z.string(),
  status: z.string(),
  summary: z.string(),
});

const contractorSchema = base.extend({
  name: z.string(),
  email: z.string().nullish(),
  phone: z.string(),
  city: z.string(),
  trade: z.enum(serviceTypes),
  business_name: z.string().optional(),
  bio: z.string(),
  callout_cents: z.number().int().nonnegative(),
  hourly_cents: z.number().int().nonnegative(),
  visit_hours: z.number().int().nonnegative(),
  status: z.string(),
});

const customerInteractionSchema = z.object({
  at: timestamp,
  kind: z.string(),
  service_type: z.string(),
  summary: z.string(),
  contractor_name: z.string().nullish(),
});

const customerSchema = base.extend({
  customer_name: z.string(),
  phone: z.string(),
  preferred_contractor_name: z.string().nullish(),
  preferred_trade: z.string().nullish(),
  address: z.string().nullish(),
  email: z.string().nullish(),
  interactions: z.array(customerInteractionSchema),
});

const telemetrySchema = base.extend({
  platform: z.string(),
  task: z.string(),
  mode: z.string(),
  source: z.enum(['on_device', 'in_cloud']),
  latency_ms: z.number().nonnegative(),
  model: z.string(),
  offline: z.boolean().optional(),
});

export const schemas = {
  requests: requestSchema,
  inbox: inboxSchema,
  quotes: quoteSchema,
  inventory: inventorySchema,
  orders: orderSchema,
  calendar: bookingSchema,
  crew: contractorSchema,
  customers: customerSchema,
};

export type Section = keyof typeof schemas;
export type ServiceRequest = z.infer<typeof requestSchema>;
export type InboxItem = z.infer<typeof inboxSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type InventoryItem = z.infer<typeof inventorySchema>;
export type Order = z.infer<typeof orderSchema>;
export type Booking = z.infer<typeof bookingSchema>;
export type ContractorProfile = z.infer<typeof contractorSchema>;
export type CustomerProfile = z.infer<typeof customerSchema>;
export type TelemetryRecord = z.infer<typeof telemetrySchema>;

export type Records = {
  requests: ServiceRequest[];
  inbox: InboxItem[];
  quotes: Quote[];
  inventory: InventoryItem[];
  orders: Order[];
  calendar: Booking[];
  crew: ContractorProfile[];
  customers: CustomerProfile[];
};

const bookingReceiptSchema = z.object({
  id: z.string().min(1),
  status: z.literal('booked'),
  starts_at: timestamp,
  ends_at: timestamp,
  contractor_name: z.string(),
  contractor_trade: z.string(),
  estimate_cents: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  summary: z.string(),
  disclaimer: z.string(),
});
export type BookingReceipt = z.infer<typeof bookingReceiptSchema>;

export type CustomerAccount = {
  email: string;
  display_name: string;
  profile: CustomerProfile | null;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return 'Something went wrong. Please try again.';
}

export function lookupCustomer(phone: string): Promise<CustomerProfile | null> {
  return lookupCustomerInFirestore(phone);
}

export function loadAccount(): Promise<CustomerAccount> {
  const user = firebaseAuth?.currentUser;
  if (!user) {
    return Promise.resolve({ email: '', display_name: '', profile: null });
  }
  return loadAccountFromFirestore(user.uid, user.email || '', user.displayName || 'Customer');
}

export function saveAccount(body: {
  customer_name: string;
  phone: string;
  address?: string;
}): Promise<CustomerProfile> {
  const user = firebaseAuth?.currentUser;
  if (!user) {
    return Promise.reject(new ApiError('Sign in first to save your home profile.', 401));
  }
  return saveAccountToFirestore(user.uid, user.email || '', body);
}

export function submitRequest(input: RequestInput): Promise<Receipt> {
  return createServiceRequestInFirestore(input);
}

export function bookCall(
  input: Omit<RequestInput, 'phone'> & { phone?: string; email?: string; media_note?: string },
): Promise<BookingReceipt> {
  return createBookingInFirestore(input);
}

export function listRecords<K extends Section>(section: K): Promise<Records[K]> {
  return listRecordsFromFirestore(section);
}

export function subscribeRecords<K extends Section>(
  section: K,
  onData: (items: Records[K], sync: SyncStatus) => void,
  onError: (cause: unknown) => void,
): () => void {
  return subscribeRecordsFromFirestore(section, onData, onError);
}

export function approveRecord(section: 'quotes' | 'orders', id: string) {
  return approveRecordInFirestore(section, id);
}

export function markRequestSold(id: string) {
  return markRequestSoldInFirestore(id);
}

export function fetchPhoto(id: string): Promise<Blob> {
  return fetchPhotoFromFirestore(id);
}

export function analyzePhoto(id: string, photo: Blob): Promise<VisionAnalysis> {
  return analyzePhotoWithFirebaseAI(id, photo);
}

export function generateQuoteFromRequest(request: ServiceRequest): Promise<Quote> {
  return generateQuoteFromRequestInFirestore(request);
}

export function getQuote(quoteId: string): Promise<Quote | null> {
  return getQuoteFromFirestore(quoteId);
}

export function confirmGooglePayQuote(
  quoteId: string,
  paymentNetwork = 'CARD',
  selection?: QuoteTierSelection,
  method: QuoteSettlementMethod = 'google_pay_test',
): Promise<Quote> {
  return confirmGooglePayQuoteInFirestore(quoteId, paymentNetwork, selection, method);
}

export const saveFieldTechLog = saveFieldTechLogInFirestore;
export const seedDemoWorkspace = seedDemoWorkspaceInFirestore;
export const subscribeTelemetry = subscribeTelemetryStore;
export const recordTelemetry = recordTelemetryToFirestore;
export const listAreaContractors = listAreaContractorsFromFirestore;
export const findOwnContractorProfile = findOwnContractorProfileInFirestore;
export const createContractorProfile = createContractorProfileInFirestore;
export const startContractorCall = startContractorCallInFirestore;
export const startCallToCustomer = startCallToCustomerInFirestore;
export const updateContractorCall = updateContractorCallInFirestore;
export const createInCallEstimateQuote = createInCallEstimateQuoteInFirestore;
export const subscribeLiveCalls = subscribeLiveCallsInFirestore;
export const subscribeSingleCall = subscribeSingleCallInFirestore;
export const subscribeChatMessages = subscribeChatMessagesInFirestore;
export const sendChatMessage = sendChatMessageInFirestore;
export const bookContractorInApp = bookContractorInAppInFirestore;
export const subscribeContractorCalendar = subscribeContractorCalendarInFirestore;
export const upsertLiveCallBooking = upsertLiveCallBookingInFirestore;
export const resolveAccountBinding = resolveAccountBindingInFirestore;
export {
  buildChatThreadId,
  DEMO_SF_CUSTOMER_ACCOUNTS,
  deriveNameFromEmail,
  generateProviderAiChatReply,
  getRememberedCustomerContractorId,
  listInAppBookingsLocal,
  listRememberedAccountsLocal,
  normalizeContractorId,
  rememberCustomerPreferredContractor,
  SAMPLE_AREA_CONTRACTORS,
  selectContractorIdForEmail,
  buildNewContractorProfile,
  ownContractorIdForUid,
  type NewContractorInput,
  type AccountBindingRecord,
  type AreaContractorProfile,
  type InAppBookingRecord,
  type ChatScope,
  type InAppChatMessage,
  type LiveCallSession,
};

export {
  addIceCandidateInFirestore as addIceCandidate,
  addProPhotoInFirestore as addProPhoto,
  saveContractorProfileInFirestore as saveContractorProfile,
  subscribeAreaContractorsInFirestore as subscribeAreaContractors,
  createPersonalEventInFirestore as createPersonalEvent,
  setCalendarWriterInFirestore as setCalendarWriter,
  subscribeCalendarWriterInFirestore as subscribeCalendarWriter,
  updateBookingDetailsInFirestore as updateBookingDetails,
  deleteProPhotoInFirestore as deleteProPhoto,
  fetchProPhotosFromFirestore as fetchProPhotos,
  createRequestFromAiCallInFirestore as createRequestFromAiCall,
  endDirectCallInFirestore as endDirectCall,
  isAiLiveCallStatus,
  isFinishedCallStatus,
  isRingingCallStatus,
  markDirectCallMissedInFirestore as markDirectCallMissed,
  markInboxAlertReadInFirestore as markInboxAlertRead,
  notifyChatRecipientInFirestore as notifyChatRecipient,
  MAX_TRANSCRIPT_ENTRIES,
  rescheduleBookingInFirestore as rescheduleBooking,
  saveInventoryItemInFirestore as saveInventoryItem,
  seedSampleInventoryInFirestore as seedSampleInventory,
  sendBillInFirestore as sendBill,
  setBookingStatusInFirestore as setBookingStatus,
  startDirectCallInFirestore as startDirectCall,
  subscribeBillsInFirestore as subscribeBills,
  subscribeCustomerBookingsInFirestore as subscribeCustomerBookings,
  subscribeIceCandidatesInFirestore as subscribeIceCandidates,
  subscribeInboxAlertsInFirestore as subscribeInboxAlerts,
  subscribeInventoryInFirestore as subscribeInventory,
  subscribeTokenUsageInFirestore as subscribeTokenUsage,
  type BillRecord,
  type BillTarget,
  type CalendarWriter,
  type CallerLocation,
  type ProPhoto,
  type CallStatus,
  type CallTranscriptEntry,
  type IceCandidateRecord,
  type InboxAlert,
  type InboxKind,
  type InboxTarget,
  type RtcSessionDescription,
} from './firestoreStore';
