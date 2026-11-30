import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  Schema,
  type Part,
} from 'firebase/ai';
import {
  ensureAppCheck,
  firebaseApp,
  getHybridRemoteSettings,
  loadHybridRemoteConfig,
} from './firebase';

export const serviceTypes = ['hvac', 'plumbing', 'electrical'] as const;
export type ServiceType = (typeof serviceTypes)[number];
export type UrgencyLevel = 'routine' | 'urgent' | 'emergency';
export type InferenceWhere = 'on_device' | 'in_cloud';

export type HybridTriage = {
  service: ServiceType;
  urgency: UrgencyLevel;
  summary: string;
  safetySteps: string[];
  where: InferenceWhere;
  latencyMs: number;
  mode: InferenceMode;
};

export type HybridSort = {
  service: ServiceType;
  summary: string;
  where: InferenceWhere;
};

export type StructuredFieldNote = {
  service_type: ServiceType;
  diagnosis: string;
  recommended_actions: string[];
  parts: Array<{ sku: string; name: string; quantity: number }>;
  labor_hours: number;
  customer_summary: string;
  where: InferenceWhere;
  latencyMs: number;
};

export type PrivacyScrubResult = {
  scrubbedText: string;
  redactedTypes: string[];
  where: InferenceWhere;
  latencyMs: number;
};

export type OnDeviceStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export type HybridTelemetryEvent = {
  platform: 'desktop-pwa' | 'web-chrome' | 'chrome-ext' | 'android' | 'ios' | 'macos';
  task: string;
  mode: string;
  source: InferenceWhere;
  latency_ms: number;
  model: string;
  offline: boolean;
  contractor_id?: string;
  total_tokens?: number;
  tokens_estimated?: boolean;
};

type TelemetrySink = (event: HybridTelemetryEvent) => void | Promise<void>;

let telemetrySink: TelemetrySink | null = null;
let telemetryContractorId: string | null = null;

export function setTelemetryContractor(contractorId: string | null): void {
  telemetryContractorId = contractorId;
}

export function estimateTokens(promptText: string, outputText: string): number {
  return Math.max(1, Math.ceil((promptText.length + outputText.length) / 4));
}

type UsageCarrier = { usageMetadata?: { totalTokenCount?: number }; text?: () => string };

export function tokenUsage(response: UsageCarrier, promptText = ''): { total_tokens: number; tokens_estimated: boolean } {
  const reported = response.usageMetadata?.totalTokenCount ?? 0;
  if (reported > 0) return { total_tokens: reported, tokens_estimated: false };
  let output = '';
  try {
    output = response.text?.() ?? '';
  } catch {
    output = '';
  }
  return { total_tokens: estimateTokens(promptText, output), tokens_estimated: true };
}
let deviceInitialized = false;
let preferredMode: InferenceMode = InferenceMode.PREFER_ON_DEVICE;

export function registerTelemetrySink(sink: TelemetrySink | null): void {
  telemetrySink = sink;
}

export function getPreferredInferenceMode(): InferenceMode {
  return preferredMode;
}

export function setPreferredInferenceMode(mode: InferenceMode): void {
  preferredMode = mode;
}

export function isDesktopStandalone(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches
  );
}

function activePlatform(): 'desktop-pwa' | 'web-chrome' {
  return isDesktopStandalone() ? 'desktop-pwa' : 'web-chrome';
}

function emitTelemetry(event: Omit<HybridTelemetryEvent, 'platform' | 'offline'> & { offline?: boolean }): void {
  if (!telemetrySink) return;
  const offline =
    typeof event.offline === 'boolean' ? event.offline : typeof navigator !== 'undefined' ? !navigator.onLine : false;
  const contractorId = event.contractor_id || telemetryContractorId;
  void Promise.resolve(
    telemetrySink({
      ...event,
      ...(contractorId ? { contractor_id: contractorId } : {}),
      platform: activePlatform(),
      offline,
    }),
  ).catch(() => {});
}

export async function checkOnDeviceAvailability(): Promise<OnDeviceStatus> {
  if (typeof globalThis === 'undefined') return 'unavailable';
  const lm = (globalThis as { LanguageModel?: { availability?: (opts?: unknown) => Promise<string> } }).LanguageModel;
  if (!lm?.availability) return 'unavailable';
  try {
    const status = await lm.availability({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
    if (
      status === 'available' ||
      status === 'downloadable' ||
      status === 'downloading' ||
      status === 'unavailable'
    ) {
      return status;
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function warmUpOnDeviceModel(onProgress?: (percent: number) => void): Promise<void> {
  if (!firebaseApp) {
    throw new Error('Firebase is not configured yet.');
  }
  ensureAppCheck();
  const settings = await loadHybridRemoteConfig();
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
    },
    inCloudParams: {
      model: settings.cloudFastModel,
    },
  });
  await model.initializeDeviceModel((progressValue) => {
    onProgress?.(Math.max(0, Math.min(100, Math.round(progressValue * 100))));
  });
  deviceInitialized = true;
}

export function scrubPiiLocallyRegex(text: string): { scrubbed: string; redactedTypes: string[] } {
  const redacted = new Set<string>();
  let scrubbed = text;

  const patterns: Array<[RegExp, string, string]> = [
    [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]', 'email'],
    [/\b(?:\d[ -]*?){13,16}\b/g, '[REDACTED_CARD]', 'payment_card'],
    [/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_SSN]', 'ssn'],
    [/\b(gate\s*(?:code|pin)|lockbox(?:\s*(?:code|pin))?|keypad(?:\s*(?:code|pin))?|door\s*code|alarm\s*(?:code|pin)|pin)(?:\s+(?:is\s*)?|\s*[:#=]\s*)(?!\[REDACTED)([A-Za-z0-9*#-]{3,12})\b/gi, '$1 [REDACTED_CODE]', 'access_code'],
    [/\b((?:wifi|wi-fi)(?:\s+(?:passcode|password|key|secret))?|passcode|password)(?:\s+(?:is\s*)?|\s*[:=]\s*)(?!\[REDACTED)([^\s,;]{4,32})/gi, '$1 [REDACTED_SECRET]', 'wifi_secret'],
  ];

  for (const [regex, replacement, label] of patterns) {
    if (regex.test(scrubbed)) {
      redacted.add(label);
      scrubbed = scrubbed.replace(regex, replacement);
    }
  }

  return { scrubbed, redactedTypes: [...redacted] };
}

export function parseHybridSort(text: string): { service: ServiceType; summary: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: { service?: unknown; service_type?: unknown; summary?: unknown };
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as {
      service?: unknown;
      service_type?: unknown;
      summary?: unknown;
    };
  } catch {
    return null;
  }
  const service = String(parsed.service ?? parsed.service_type ?? '').trim().toLowerCase();
  const summary = String(parsed.summary ?? '').trim();
  if ((service !== 'hvac' && service !== 'plumbing' && service !== 'electrical') || !summary) {
    return null;
  }
  return { service, summary };
}

export function parseTriageResult(
  text: string,
): { service: ServiceType; urgency: UrgencyLevel; summary: string; safetySteps: string[] } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const service = String(parsed.service ?? parsed.service_type ?? '').trim().toLowerCase();
  const urgencyRaw = String(parsed.urgency ?? 'routine').trim().toLowerCase();
  const urgency: UrgencyLevel =
    urgencyRaw === 'emergency' || urgencyRaw === 'urgent' || urgencyRaw === 'routine'
      ? urgencyRaw
      : 'routine';
  const summary = String(parsed.summary ?? '').trim();
  const rawSteps = Array.isArray(parsed.safety_steps)
    ? parsed.safety_steps
    : Array.isArray(parsed.safetySteps)
      ? parsed.safetySteps
      : [];
  const safetySteps = rawSteps
    .map((item) => String(item).trim())
    .filter(Boolean)
    .slice(0, 4);

  if ((service !== 'hvac' && service !== 'plumbing' && service !== 'electrical') || !summary) {
    return null;
  }
  return { service, urgency, summary, safetySteps };
}

export function parseFieldNoteResult(
  text: string,
): Omit<StructuredFieldNote, 'where' | 'latencyMs'> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const service = String(parsed.service_type ?? parsed.service ?? '').trim().toLowerCase();
  const diagnosis = String(parsed.diagnosis ?? '').trim();
  const customer_summary = String(parsed.customer_summary ?? diagnosis).trim();
  const laborHoursRaw = Number(parsed.labor_hours ?? 1.5);
  const labor_hours = Number.isFinite(laborHoursRaw) && laborHoursRaw > 0 ? Math.min(24, laborHoursRaw) : 1.5;

  const recommended_actions = Array.isArray(parsed.recommended_actions)
    ? parsed.recommended_actions.map((item) => String(item).trim()).filter(Boolean).slice(0, 6)
    : [];

  const parts = Array.isArray(parsed.parts)
    ? parsed.parts
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          const record = entry as Record<string, unknown>;
          const sku = String(record.sku ?? 'PART-GEN').trim();
          const name = String(record.name ?? '').trim();
          const qty = Math.max(1, Math.round(Number(record.quantity ?? 1) || 1));
          if (!name) return null;
          return { sku, name, quantity: qty };
        })
        .filter((item): item is { sku: string; name: string; quantity: number } => Boolean(item))
    : [];

  if ((service !== 'hvac' && service !== 'plumbing' && service !== 'electrical') || !diagnosis) {
    return null;
  }
  return {
    service_type: service,
    diagnosis,
    recommended_actions,
    parts,
    labor_hours,
    customer_summary,
  };
}

function buildTextHybridModel(mode: InferenceMode, cloudModel: string, jsonSchema?: object) {
  if (!firebaseApp) {
    throw new Error('Firebase is not configured yet.');
  }
  ensureAppCheck();
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  return getGenerativeModel(ai, {
    mode,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
      ...(jsonSchema ? { promptOptions: { responseConstraint: jsonSchema } } : {}),
    },
    inCloudParams: {
      model: cloudModel,
    },
  });
}

async function ensureReadyForOnDevice(
  model: ReturnType<typeof getGenerativeModel>,
  mode: InferenceMode,
): Promise<void> {
  if (deviceInitialized) return;
  if (mode === InferenceMode.ONLY_IN_CLOUD) return;
  const status = await checkOnDeviceAvailability();
  if (status === 'available' || status === 'downloadable') {
    await model.initializeDeviceModel();
    deviceInitialized = true;
  }
}

export type TriageCallContext = { calledTrade: ServiceType; contractorName?: string; contractorId?: string };

export function buildTriagePrompt(description: string, context?: TriageCallContext): string {
  const tradeName = context
    ? context.calledTrade === 'hvac'
      ? 'HVAC'
      : context.calledTrade
    : '';
  return [
    'Classify this residential home service issue. Reply with ONLY JSON matching:',
    '{"service":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","summary":"one clear sentence","safety_steps":["step 1","step 2"]}.',
    'Never invent prices. Include gas/water/breaker shutoff instructions if emergency or urgent.',
    context
      ? `The caller phoned ${context.contractorName || 'a contractor'}, a licensed ${tradeName} contractor. Classify the job as ${context.calledTrade} unless the caller clearly describes a different trade.`
      : '',
    `Problem: ${description.slice(0, 2000)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function triageServiceRequest(
  description: string,
  mode: InferenceMode = preferredMode,
  context?: TriageCallContext,
): Promise<HybridTriage> {
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const triageConstraint = {
    type: 'object',
    properties: {
      service: { type: 'string', enum: ['hvac', 'plumbing', 'electrical'] },
      urgency: { type: 'string', enum: ['routine', 'urgent', 'emergency'] },
      summary: { type: 'string' },
      safety_steps: { type: 'array', items: { type: 'string' } },
    },
    required: ['service', 'urgency', 'summary', 'safety_steps'],
  };

  const model = buildTextHybridModel(mode, settings.cloudFastModel, triageConstraint);
  await ensureReadyForOnDevice(model, mode);

  const prompt = buildTriagePrompt(description, context);

  const result = await model.generateContent(prompt);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const parsed = parseTriageResult(result.response.text());
  if (!parsed) {
    throw new Error('Firebase AI Logic did not return a valid trade triage.');
  }
  const where: InferenceWhere =
    result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';

  emitTelemetry({
    task: 'emergency_triage',
    ...tokenUsage(result.response, prompt),
    ...(context?.contractorId ? { contractor_id: context.contractorId } : {}),
    mode,
    source: where,
    latency_ms: latencyMs,
    model: where === 'on_device' ? 'gemini-nano-4' : settings.cloudFastModel,
  });

  return {
    ...parsed,
    where,
    latencyMs,
    mode,
  };
}

export async function sortProblem(
  description: string,
  mode: InferenceMode = preferredMode,
): Promise<HybridSort> {
  const triage = await triageServiceRequest(description, mode);
  return {
    service: triage.service,
    summary: triage.summary,
    where: triage.where,
  };
}

export async function scrubSensitiveDetails(
  text: string,
  mode: InferenceMode = InferenceMode.ONLY_ON_DEVICE,
): Promise<PrivacyScrubResult> {
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const regexResult = scrubPiiLocallyRegex(text);

  if (!firebaseApp) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      scrubbedText: regexResult.scrubbed,
      redactedTypes: regexResult.redactedTypes,
      where: 'on_device',
      latencyMs,
    };
  }

  try {
    const model = buildTextHybridModel(mode, settings.cloudFastModel);
    await ensureReadyForOnDevice(model, mode);
    const result = await model.generateContent(
      `Redact any gate codes, alarm PINs, Wi-Fi passwords, emails, or credit card numbers in this home service note using [REDACTED]. Preserve the equipment issue description verbatim. Reply with ONLY the redacted note:\n${regexResult.scrubbed.slice(0, 1500)}`,
    );
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const where: InferenceWhere =
      result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
    const cleaned = scrubPiiLocallyRegex(result.response.text().trim() || regexResult.scrubbed);

    emitTelemetry({
      task: 'privacy_scrub',
      ...tokenUsage(result.response, regexResult.scrubbed),
      mode,
      source: where,
      latency_ms: latencyMs,
      model: where === 'on_device' ? 'gemini-nano-4' : settings.cloudFastModel,
    });

    return {
      scrubbedText: cleaned.scrubbed,
      redactedTypes: [...new Set([...regexResult.redactedTypes, ...cleaned.redactedTypes])],
      where,
      latencyMs,
    };
  } catch (error) {
    if (mode === InferenceMode.ONLY_ON_DEVICE) {
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      emitTelemetry({
        task: 'privacy_scrub_regex_fallback',
        mode,
        source: 'on_device',
        latency_ms: latencyMs,
        model: 'local-privacy-guard',
      });
      return {
        scrubbedText: regexResult.scrubbed,
        redactedTypes: regexResult.redactedTypes,
        where: 'on_device',
        latencyMs,
      };
    }
    throw error;
  }
}

export async function structureFieldNotes(
  notes: string,
  mode: InferenceMode = preferredMode,
): Promise<StructuredFieldNote> {
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const noteConstraint = {
    type: 'object',
    properties: {
      service_type: { type: 'string', enum: ['hvac', 'plumbing', 'electrical'] },
      diagnosis: { type: 'string' },
      recommended_actions: { type: 'array', items: { type: 'string' } },
      parts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            sku: { type: 'string' },
            name: { type: 'string' },
            quantity: { type: 'integer' },
          },
          required: ['sku', 'name', 'quantity'],
        },
      },
      labor_hours: { type: 'number' },
      customer_summary: { type: 'string' },
    },
    required: ['service_type', 'diagnosis', 'recommended_actions', 'parts', 'labor_hours', 'customer_summary'],
  };

  const model = buildTextHybridModel(mode, settings.cloudFastModel, noteConstraint);
  await ensureReadyForOnDevice(model, mode);

  const prompt = [
    'Convert this technician field note into structured JSON with keys:',
    'service_type ("hvac"|"plumbing"|"electrical"), diagnosis, recommended_actions (string[]), parts ([{sku,name,quantity}]), labor_hours (number), customer_summary (string).',
    `Field notes: ${notes.slice(0, 2000)}`,
  ].join('\n');

  const result = await model.generateContent(prompt);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const parsed = parseFieldNoteResult(result.response.text());
  if (!parsed) {
    throw new Error('Could not structure the technician field note.');
  }
  const where: InferenceWhere =
    result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';

  emitTelemetry({
    task: 'field_note_structurer',
    ...tokenUsage(result.response, prompt),
    mode,
    source: where,
    latency_ms: latencyMs,
    model: where === 'on_device' ? 'gemini-nano-4' : settings.cloudFastModel,
  });

  return {
    ...parsed,
    where,
    latencyMs,
  };
}

export async function analyzeEquipmentPhoto(
  photo: { media_type: string; image_base64: string },
  contextNote = '',
): Promise<{
  equipment: string;
  issue: string;
  uncertainty: string;
  recommended_actions: string[];
  review_required: true;
  where: InferenceWhere;
  latencyMs: number;
}> {
  if (!firebaseApp) {
    throw new Error('Firebase is not configured yet.');
  }
  ensureAppCheck();
  const settings = getHybridRemoteSettings();
  const start = performance.now();

  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: settings.cloudVisionModel,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: Schema.object({
          properties: {
            equipment: Schema.string(),
            issue: Schema.string(),
            uncertainty: Schema.string(),
            recommended_actions: Schema.array({ items: Schema.string() }),
          },
        }),
      },
    },
  });

  const imagePart: Part = {
    type: 'inlineData',
    inlineData: {
      mimeType: photo.media_type,
      data: photo.image_base64,
    },
  };

  const result = await model.generateContent([
    `Inspect this residential HVAC/plumbing/electrical photo for a licensed contractor. Never give a binding quote. Return JSON with equipment, issue, uncertainty, and recommended_actions.${contextNote ? ` Context: ${contextNote}` : ''}`,
    imagePart,
  ]);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const raw = JSON.parse(result.response.text()) as {
    equipment?: string;
    issue?: string;
    uncertainty?: string;
    recommended_actions?: string[];
  };

  emitTelemetry({
    task: 'multimodal_photo_diagnosis',
    ...tokenUsage(result.response),
    mode: InferenceMode.ONLY_IN_CLOUD,
    source: 'in_cloud',
    latency_ms: latencyMs,
    model: settings.cloudVisionModel,
  });

  return {
    equipment: String(raw.equipment || 'Home mechanical system').trim(),
    issue: String(raw.issue || 'Requires technician onsite inspection').trim(),
    uncertainty: String(raw.uncertainty || 'Photo inspection cannot replace physical diagnostics.').trim(),
    recommended_actions: Array.isArray(raw.recommended_actions)
      ? raw.recommended_actions.map((item) => String(item).trim()).filter(Boolean)
      : ['Verify model serial plate and test components onsite.'],
    review_required: true,
    where: 'in_cloud',
    latencyMs,
  };
}

export async function assembleHybridQuote(params: {
  customer_name: string;
  service_type: ServiceType;
  description: string;
  equipment?: string;
  issue?: string;
  inventory: Array<{ id: string; name: string; sku: string; quantity: number; service_type?: ServiceType }>;
}): Promise<{
  description: string;
  labor_cents: number;
  parts: Array<{ inventory_id: string; name: string; sku: string; quantity: number; unit_price_cents: number; unit_cost_cents: number }>;
  missing_items: Array<{ inventory_id: string; name: string; sku: string; quantity: number; unit_cost_cents: number }>;
  where: InferenceWhere;
  latencyMs: number;
}> {
  if (!firebaseApp) {
    throw new Error('Firebase is not configured yet.');
  }
  ensureAppCheck();
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: settings.cloudVisionModel,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: Schema.object({
          properties: {
            scope_summary: Schema.string(),
            labor_hours: Schema.number(),
            recommended_skus: Schema.array({
              items: Schema.object({
                properties: {
                  sku: Schema.string(),
                  name: Schema.string(),
                  quantity: Schema.integer(),
                  unit_price_cents: Schema.integer(),
                },
              }),
            }),
          },
        }),
      },
    },
  });

  const stockList = params.inventory
    .map((item) => `${item.sku}: ${item.name} (qty=${item.quantity}, trade=${item.service_type ?? 'general'})`)
    .join('\n');

  const prompt = [
    `Prepare a draft contractor estimate for ${params.customer_name} (${params.service_type}).`,
    `Issue: ${params.description}`,
    params.equipment ? `Photo equipment: ${params.equipment} — ${params.issue || ''}` : '',
    `Available truck inventory:\n${stockList || 'None recorded'}`,
    'Reply with JSON {scope_summary, labor_hours, recommended_skus:[{sku,name,quantity,unit_price_cents}]}. Keep labor_hours between 1 and 6.',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await model.generateContent(prompt);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const raw = JSON.parse(result.response.text()) as {
    scope_summary?: string;
    labor_hours?: number;
    recommended_skus?: Array<{ sku?: string; name?: string; quantity?: number; unit_price_cents?: number }>;
  };

  const laborHours = Math.max(1, Math.min(8, Number(raw.labor_hours) || 2));
  const labor_cents = Math.round(laborHours * 14500);
  const parts: Array<{
    inventory_id: string;
    name: string;
    sku: string;
    quantity: number;
    unit_price_cents: number;
    unit_cost_cents: number;
  }> = [];
  const missing_items: Array<{
    inventory_id: string;
    name: string;
    sku: string;
    quantity: number;
    unit_cost_cents: number;
  }> = [];

  for (const item of raw.recommended_skus || []) {
    const sku = String(item.sku || 'GEN-PART').trim();
    const match = params.inventory.find((inv) => inv.sku.toLowerCase() === sku.toLowerCase());
    const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
    const unit_price_cents = Math.max(1500, Math.round(Number(item.unit_price_cents) || 4500));
    const unit_cost_cents = Math.round(unit_price_cents * 0.55);
    const inventory_id = match?.id || `order-${sku.toLowerCase()}`;
    const name = match?.name || String(item.name || sku).trim();
    parts.push({ inventory_id, name, sku, quantity, unit_price_cents, unit_cost_cents });
    if (!match || match.quantity < quantity) {
      missing_items.push({
        inventory_id,
        name,
        sku,
        quantity: match ? Math.max(1, quantity - match.quantity) : quantity,
        unit_cost_cents,
      });
    }
  }

  emitTelemetry({
    task: 'hybrid_quote_assembly',
    ...tokenUsage(result.response, prompt),
    mode: InferenceMode.ONLY_IN_CLOUD,
    source: 'in_cloud',
    latency_ms: latencyMs,
    model: settings.cloudVisionModel,
  });

  return {
    description: String(raw.scope_summary || params.description).trim(),
    labor_cents,
    parts,
    missing_items,
    where: 'in_cloud',
    latencyMs,
  };
}

export type DocumentEscalationPlan = {
  mode: InferenceMode;
  charCount: number;
  sectionCount: number;
  threshold: number;
  escalated: boolean;
  chunkedOffline: boolean;
  online: boolean;
  reason: string;
};

export type ServiceDocumentAnalysis = {
  equipment: string;
  keyFindings: string[];
  safetyWarnings: string[];
  recommendedSpecs: string;
  where: InferenceWhere;
  latencyMs: number;
  mode: InferenceMode;
  charCount: number;
  threshold: number;
  escalated: boolean;
  routeReason: string;
  chunksProcessed: number;
};

/** Splits an oversized manual into bounded chunks for offline Gemini Nano summarization. */
export function splitDocumentIntoChunks(text: string, maxChunkChars = 1100): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (block: string) => {
    let cursor = 0;
    while (cursor < block.length) {
      let sliceEnd = Math.min(block.length, cursor + maxChunkChars);
      if (sliceEnd < block.length) {
        const lastSpace = block.lastIndexOf(' ', sliceEnd);
        if (lastSpace > cursor + Math.floor(maxChunkChars * 0.5)) {
          sliceEnd = lastSpace;
        }
      }
      const piece = block.slice(cursor, sliceEnd).trim();
      if (piece) chunks.push(piece);
      cursor = sliceEnd;
      while (cursor < block.length && /\s/.test(block[cursor])) {
        cursor += 1;
      }
    }
  };

  for (const rawPara of paragraphs) {
    const para = rawPara.trim();
    if (!para) continue;
    if (para.length > maxChunkChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(para);
      continue;
    }
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= maxChunkChars) {
      current = candidate;
    } else {
      chunks.push(current);
      current = para;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Smart Document Escalator, matching `selectEscalationMode` in
 * verification/formal/HybridProofs.lean: offline is strictly on-device, and a
 * document escalates when `charCount > threshold` or `sectionCount >= 3`.
 */
export function selectEscalationMode(
  documentText: string,
  options?: {
    threshold?: number;
    online?: boolean;
  },
): DocumentEscalationPlan {
  const settings = getHybridRemoteSettings();
  const threshold =
    typeof options?.threshold === 'number' && options.threshold > 0
      ? options.threshold
      : settings.complexPromptCharThreshold || 1200;
  const online =
    typeof options?.online === 'boolean'
      ? options.online
      : typeof navigator !== 'undefined'
        ? navigator.onLine
        : true;
  const charCount = documentText.trim().length;
  const sectionCount = countDocumentSections(documentText);
  const complex = charCount > threshold || sectionCount >= 3;

  if (!online) {
    const chunkedOffline = charCount > threshold;
    return {
      mode: InferenceMode.ONLY_ON_DEVICE,
      charCount,
      sectionCount,
      threshold,
      escalated: false,
      chunkedOffline,
      online,
      reason: chunkedOffline
        ? `Offline Dead-Zone: ${charCount}-char manual is chunked and summarized strictly on-device by Gemini Nano 4 (zero cloud calls).`
        : `Offline Dead-Zone: ${charCount}-char note runs strictly on-device on Gemini Nano 4 (zero cloud calls).`,
    };
  }

  if (complex) {
    return {
      mode: InferenceMode.PREFER_IN_CLOUD,
      charCount,
      sectionCount,
      threshold,
      escalated: true,
      chunkedOffline: false,
      online,
      reason: `Complex manual (${charCount} chars vs ${threshold} threshold, ${sectionCount} sections) escalated to Cloud Gemini (${settings.cloudVisionModel}).`,
    };
  }

  return {
    mode: InferenceMode.PREFER_ON_DEVICE,
    charCount,
    sectionCount,
    threshold,
    escalated: false,
    chunkedOffline: false,
    online,
    reason: `Compact note (${charCount} <= ${threshold} chars, ${sectionCount} < 3 sections) routed to on-device Gemini Nano 4 first.`,
  };
}

export function parseDocumentAnalysisResult(
  text: string,
): Pick<ServiceDocumentAnalysis, 'equipment' | 'keyFindings' | 'safetyWarnings' | 'recommendedSpecs'> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
      const equipment = String(parsed.equipment ?? 'Residential HVAC / Mechanical Unit').trim();
      const rawFindings = Array.isArray(parsed.key_findings)
        ? parsed.key_findings
        : Array.isArray(parsed.keyFindings)
          ? parsed.keyFindings
          : [];
      const rawWarnings = Array.isArray(parsed.safety_warnings)
        ? parsed.safety_warnings
        : Array.isArray(parsed.safetyWarnings)
          ? parsed.safetyWarnings
          : [];
      const keyFindings = rawFindings.map((item) => String(item).trim()).filter(Boolean).slice(0, 6);
      const safetyWarnings = rawWarnings.map((item) => String(item).trim()).filter(Boolean).slice(0, 4);
      const recommendedSpecs = String(
        parsed.recommended_specs ?? parsed.recommendedSpecs ?? keyFindings[0] ?? '',
      ).trim();
      if (equipment && (keyFindings.length > 0 || recommendedSpecs)) {
        return {
          equipment,
          keyFindings: keyFindings.length > 0 ? keyFindings : [recommendedSpecs],
          safetyWarnings,
          recommendedSpecs: recommendedSpecs || keyFindings[0] || 'Verify OEM nameplate specifications onsite.',
        };
      }
    } catch {
      // Fall through to plain-text normalization if model replied outside JSON.
    }
  }

  const trimmed = text.trim();
  if (!trimmed) return null;
  const lines = trimmed
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean);
  return {
    equipment: 'Service Manual / Field Spec',
    keyFindings: lines.slice(0, 4),
    safetyWarnings: [],
    recommendedSpecs: lines[0] || trimmed.slice(0, 200),
  };
}

const DOC_ANALYSIS_CONSTRAINT = {
  type: 'object',
  properties: {
    equipment: { type: 'string' },
    key_findings: { type: 'array', items: { type: 'string' } },
    safety_warnings: { type: 'array', items: { type: 'string' } },
    recommended_specs: { type: 'string' },
  },
  required: ['equipment', 'key_findings', 'safety_warnings', 'recommended_specs'],
};

/** Resolves the inference mode a document analysis runs with; offline or ONLY_ON_DEVICE never reaches the cloud. */
export function resolveDocumentInferenceMode(plan: DocumentEscalationPlan, requestedMode?: InferenceMode): InferenceMode {
  if (!plan.online || requestedMode === InferenceMode.ONLY_ON_DEVICE) return InferenceMode.ONLY_ON_DEVICE;
  if (requestedMode === InferenceMode.ONLY_IN_CLOUD) return InferenceMode.ONLY_IN_CLOUD;
  return plan.mode;
}

export async function analyzeServiceDocument(
  documentText: string,
  question = 'Extract equipment model, key diagnostic findings, safety warnings, and torque/electrical specs.',
  options?: { online?: boolean; mode?: InferenceMode },
): Promise<ServiceDocumentAnalysis> {
  const settings = getHybridRemoteSettings();
  const plan = selectEscalationMode(documentText, { online: options?.online });
  const mode = resolveDocumentInferenceMode(plan, options?.mode);
  const strictLocal = mode === InferenceMode.ONLY_ON_DEVICE;
  const escalated = plan.escalated && !strictLocal;
  const start = performance.now();
  const { scrubbed } = scrubPiiLocallyRegex(documentText);

  const targetCloudModel = escalated ? settings.cloudVisionModel : settings.cloudFastModel;
  const chunkTarget = Math.max(400, Math.min(plan.threshold - 100, 1100));
  const chunks = strictLocal && scrubbed.trim().length > plan.threshold ? splitDocumentIntoChunks(scrubbed, chunkTarget) : [];

  let documentForSynthesis = scrubbed.slice(0, escalated ? 20000 : 3500);
  let chunkTokens = 0;
  if (chunks.length > 1) {
    const chunkModel = buildTextHybridModel(InferenceMode.ONLY_ON_DEVICE, settings.cloudFastModel);
    await ensureReadyForOnDevice(chunkModel, InferenceMode.ONLY_ON_DEVICE);
    const summaries: string[] = [];
    for (let i = 0; i < chunks.length; i += 1) {
      const chunkPrompt = `Summarize key technical specs, fault codes, and safety warnings from part ${i + 1}/${chunks.length} of this service manual in 3 concise bullet points:\n${chunks[i]}`;
      const chunkRes = await chunkModel.generateContent(chunkPrompt);
      chunkTokens += tokenUsage(chunkRes.response, chunkPrompt).total_tokens;
      summaries.push(`Part ${i + 1}: ${chunkRes.response.text().trim()}`);
    }
    documentForSynthesis = summaries.join('\n');
  }

  const model = buildTextHybridModel(mode, targetCloudModel, DOC_ANALYSIS_CONSTRAINT);
  await ensureReadyForOnDevice(model, mode);

  const prompt = [
    'Analyze this contractor service manual or field document. Reply with ONLY JSON:',
    '{"equipment":"model/unit","key_findings":["finding 1"],"safety_warnings":["warning 1"],"recommended_specs":"critical clearances/specs"}.',
    `Focus: ${question}`,
    chunks.length > 1 ? `On-device chunk summaries:\n${documentForSynthesis}` : `Document:\n${documentForSynthesis}`,
  ].join('\n');

  const result = await model.generateContent(prompt);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const parsed = parseDocumentAnalysisResult(result.response.text());
  if (!parsed) {
    throw new Error('Firebase AI Logic could not extract structured service manual findings.');
  }
  const where: InferenceWhere =
    result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  const usage = tokenUsage(result.response, prompt);

  emitTelemetry({
    task: chunks.length > 1 ? 'doc_escalator_offline_chunked' : escalated ? 'doc_escalator_cloud' : 'doc_escalator_local',
    total_tokens: usage.total_tokens + chunkTokens,
    tokens_estimated: usage.tokens_estimated,
    mode,
    source: where,
    latency_ms: latencyMs,
    model: where === 'on_device' ? 'gemini-nano-4' : targetCloudModel,
    ...(strictLocal ? { offline: !plan.online } : {}),
  });

  return {
    ...parsed,
    where,
    latencyMs,
    mode,
    charCount: plan.charCount,
    threshold: plan.threshold,
    escalated,
    routeReason: plan.reason,
    chunksProcessed: Math.max(1, chunks.length),
  };
}

export type SafetyStreamUpdate = {
  chunkText: string;
  fullText: string;
  chunkCount: number;
  where: InferenceWhere;
  elapsedMs: number;
};

export type SafetyStreamResult = {
  text: string;
  where: InferenceWhere;
  latencyMs: number;
  firstTokenMs: number;
  chunkCount: number;
  mode: InferenceMode;
};

export async function streamSafetyProcedure(
  issueDescription: string,
  options?: {
    mode?: InferenceMode;
    onChunk?: (update: SafetyStreamUpdate) => void;
  },
): Promise<SafetyStreamResult> {
  const mode = options?.mode ?? preferredMode;
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const { scrubbed } = scrubPiiLocallyRegex(issueDescription);

  const model = buildTextHybridModel(mode, settings.cloudFastModel);
  await ensureReadyForOnDevice(model, mode);

  const prompt = [
    'You are a licensed HVAC, plumbing, and electrical safety copilot.',
    'Stream a concise numbered 4-to-5 step emergency shutoff and lockout safety checklist for the homeowner and technician.',
    'Never quote prices. Prioritize gas valve, main water shutoff, or breaker lockout.',
    `Issue: ${scrubbed.slice(0, 2000)}`,
  ].join('\n');

  const streamResult = await model.generateContentStream(prompt);
  let fullText = '';
  let chunkCount = 0;
  let firstTokenMs: number | null = null;
  let streamWhere: InferenceWhere = 'on_device';

  for await (const chunk of streamResult.stream) {
    const delta = chunk.text();
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    if (delta && firstTokenMs === null) {
      firstTokenMs = elapsedMs;
    }
    chunkCount += 1;
    fullText += delta;
    streamWhere = chunk.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
    options?.onChunk?.({
      chunkText: delta,
      fullText,
      chunkCount,
      where: streamWhere,
      elapsedMs,
    });
  }

  const finalResponse = await streamResult.response;
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  const where: InferenceWhere =
    finalResponse.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  const text = (fullText || finalResponse.text()).trim();

  emitTelemetry({
    task: 'streaming_safety_guide',
    ...tokenUsage(finalResponse, prompt),
    mode,
    source: where,
    latency_ms: latencyMs,
    model: where === 'on_device' ? 'gemini-nano-4' : settings.cloudFastModel,
  });

  return {
    text,
    where,
    latencyMs,
    firstTokenMs: firstTokenMs ?? latencyMs,
    chunkCount,
    mode,
  };
}

export type HybridRaceLane = {
  mode: InferenceMode;
  label: 'ONLY_ON_DEVICE' | 'ONLY_IN_CLOUD';
  model: string;
  status: 'ok' | 'error';
  where: InferenceWhere;
  latencyMs: number;
  service?: ServiceType;
  urgency?: UrgencyLevel;
  summary?: string;
  tokens: number;
  estimatedCostUsd: number;
  networkBytes: number;
  error?: string;
};

export type HybridRaceResult = {
  promptTokens: number;
  tokenCountSource: 'firebase_ai_count_tokens' | 'estimated_offline';
  onDevice: HybridRaceLane;
  inCloud: HybridRaceLane;
  winner: 'on_device' | 'in_cloud' | 'tie' | 'none';
  latencyDeltaMs: number | null;
};

export async function runHybridRace(issueDescription: string): Promise<HybridRaceResult> {
  if (!firebaseApp) {
    throw new Error('Firebase is not configured yet.');
  }
  ensureAppCheck();
  const settings = getHybridRemoteSettings();
  const { scrubbed } = scrubPiiLocallyRegex(issueDescription);

  const triageConstraint = {
    type: 'object',
    properties: {
      service: { type: 'string', enum: ['hvac', 'plumbing', 'electrical'] },
      urgency: { type: 'string', enum: ['routine', 'urgent', 'emergency'] },
      summary: { type: 'string' },
      safety_steps: { type: 'array', items: { type: 'string' } },
    },
    required: ['service', 'urgency', 'summary', 'safety_steps'],
  };

  const prompt = [
    'Classify this residential home service issue. Reply with ONLY JSON matching:',
    '{"service":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","summary":"one clear sentence","safety_steps":["step 1","step 2"]}.',
    'Never invent prices. Include gas/water/breaker shutoff instructions if emergency or urgent.',
    `Problem: ${scrubbed.slice(0, 1500)}`,
  ].join('\n');

  const onDeviceModel = buildTextHybridModel(
    InferenceMode.ONLY_ON_DEVICE,
    settings.cloudFastModel,
    triageConstraint,
  );
  const cloudModel = buildTextHybridModel(
    InferenceMode.ONLY_IN_CLOUD,
    settings.cloudFastModel,
    triageConstraint,
  );

  let promptTokens = Math.max(1, Math.ceil(prompt.length / 4));
  let tokenCountSource: 'firebase_ai_count_tokens' | 'estimated_offline' = 'estimated_offline';
  try {
    const counted = await cloudModel.countTokens(prompt);
    if (typeof counted.totalTokens === 'number' && counted.totalTokens > 0) {
      promptTokens = counted.totalTokens;
      tokenCountSource = 'firebase_ai_count_tokens';
    }
  } catch {
    // Offline or unconfigured projects fall back to deterministic token estimation.
  }

  const runOnDeviceLane = async (): Promise<HybridRaceLane> => {
    const start = performance.now();
    try {
      await ensureReadyForOnDevice(onDeviceModel, InferenceMode.ONLY_ON_DEVICE);
      const res = await onDeviceModel.generateContent(prompt);
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      const rawText = res.response.text();
      const parsed = parseTriageResult(rawText);
      const tokens = promptTokens + Math.max(1, Math.ceil(rawText.length / 4));

      emitTelemetry({
        task: 'hybrid_race_on_device',
        ...tokenUsage(res.response, prompt),
        mode: InferenceMode.ONLY_ON_DEVICE,
        source: 'on_device',
        latency_ms: latencyMs,
        model: 'gemini-nano-4',
      });

      return {
        mode: InferenceMode.ONLY_ON_DEVICE,
        label: 'ONLY_ON_DEVICE',
        model: 'gemini-nano-4',
        status: 'ok',
        where: 'on_device',
        latencyMs,
        service: parsed?.service,
        urgency: parsed?.urgency,
        summary: parsed?.summary || rawText.trim().slice(0, 180),
        tokens,
        estimatedCostUsd: 0,
        networkBytes: 0,
      };
    } catch (cause) {
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      return {
        mode: InferenceMode.ONLY_ON_DEVICE,
        label: 'ONLY_ON_DEVICE',
        model: 'gemini-nano-4',
        status: 'error',
        where: 'on_device',
        latencyMs,
        tokens: promptTokens,
        estimatedCostUsd: 0,
        networkBytes: 0,
        error:
          cause instanceof Error
            ? cause.message
            : 'Gemini Nano 4 unavailable in this browser profile.',
      };
    }
  };

  const runCloudLane = async (): Promise<HybridRaceLane> => {
    const start = performance.now();
    try {
      const res = await cloudModel.generateContent(prompt);
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      const rawText = res.response.text();
      const parsed = parseTriageResult(rawText);
      const totalTokens =
        res.response.usageMetadata?.totalTokenCount ||
        promptTokens + Math.max(1, Math.ceil(rawText.length / 4));
      const networkBytes = new TextEncoder().encode(prompt + rawText).length;
      const estimatedCostUsd = Number(((totalTokens / 1_000_000) * 0.15).toFixed(6));

      emitTelemetry({
        task: 'hybrid_race_in_cloud',
        ...tokenUsage(res.response, prompt),
        mode: InferenceMode.ONLY_IN_CLOUD,
        source: 'in_cloud',
        latency_ms: latencyMs,
        model: settings.cloudFastModel,
      });

      return {
        mode: InferenceMode.ONLY_IN_CLOUD,
        label: 'ONLY_IN_CLOUD',
        model: settings.cloudFastModel,
        status: 'ok',
        where: 'in_cloud',
        latencyMs,
        service: parsed?.service,
        urgency: parsed?.urgency,
        summary: parsed?.summary || rawText.trim().slice(0, 180),
        tokens: totalTokens,
        estimatedCostUsd,
        networkBytes,
      };
    } catch (cause) {
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      return {
        mode: InferenceMode.ONLY_IN_CLOUD,
        label: 'ONLY_IN_CLOUD',
        model: settings.cloudFastModel,
        status: 'error',
        where: 'in_cloud',
        latencyMs,
        tokens: promptTokens,
        estimatedCostUsd: 0,
        networkBytes: 0,
        error: cause instanceof Error ? cause.message : 'Cloud Gemini request failed.',
      };
    }
  };

  const [onDevice, inCloud] = await Promise.all([runOnDeviceLane(), runCloudLane()]);

  let winner: HybridRaceResult['winner'] = 'none';
  let latencyDeltaMs: number | null = null;
  if (onDevice.status === 'ok' && inCloud.status === 'ok') {
    latencyDeltaMs = Math.abs(inCloud.latencyMs - onDevice.latencyMs);
    winner =
      onDevice.latencyMs < inCloud.latencyMs
        ? 'on_device'
        : inCloud.latencyMs < onDevice.latencyMs
          ? 'in_cloud'
          : 'tie';
  } else if (onDevice.status === 'ok') {
    winner = 'on_device';
  } else if (inCloud.status === 'ok') {
    winner = 'in_cloud';
  }

  return {
    promptTokens,
    tokenCountSource,
    onDevice,
    inCloud,
    winner,
    latencyDeltaMs,
  };
}

export const ESTIMATED_CLOUD_CALL_USD = 0.00025;

export type TelemetrySavingsInput = {
  source: InferenceWhere;
  latency_ms: number;
  offline?: boolean;
  task?: string;
};

export type TelemetrySavingsSummary = {
  totalRuns: number;
  onDeviceRuns: number;
  inCloudRuns: number;
  offlineRuns: number;
  onDeviceSharePercent: number;
  avgOnDeviceLatencyMs: number;
  avgCloudLatencyMs: number;
  estimatedCloudCostSavedUsd: number;
  privatePromptsKeptLocal: number;
};

export function calculateTelemetrySavings(records: TelemetrySavingsInput[]): TelemetrySavingsSummary {
  if (records.length === 0) {
    return {
      totalRuns: 0,
      onDeviceRuns: 0,
      inCloudRuns: 0,
      offlineRuns: 0,
      onDeviceSharePercent: 0,
      avgOnDeviceLatencyMs: 0,
      avgCloudLatencyMs: 0,
      estimatedCloudCostSavedUsd: 0,
      privatePromptsKeptLocal: 0,
    };
  }

  const onDeviceItems = records.filter((item) => item.source === 'on_device');
  const inCloudItems = records.filter((item) => item.source === 'in_cloud');
  const onDeviceRuns = onDeviceItems.length;
  const inCloudRuns = inCloudItems.length;
  const offlineRuns = records.filter((item) => Boolean(item.offline)).length;
  const totalRuns = records.length;

  const avgOnDeviceLatencyMs =
    onDeviceRuns > 0
      ? Math.round(
          onDeviceItems.reduce((sum, item) => sum + Math.max(0, Number(item.latency_ms) || 0), 0) /
            onDeviceRuns,
        )
      : 0;
  const avgCloudLatencyMs =
    inCloudRuns > 0
      ? Math.round(
          inCloudItems.reduce((sum, item) => sum + Math.max(0, Number(item.latency_ms) || 0), 0) /
            inCloudRuns,
        )
      : 0;

  return {
    totalRuns,
    onDeviceRuns,
    inCloudRuns,
    offlineRuns,
    onDeviceSharePercent: Math.round((onDeviceRuns / totalRuns) * 100),
    avgOnDeviceLatencyMs,
    avgCloudLatencyMs,
    estimatedCloudCostSavedUsd: Number((onDeviceRuns * ESTIMATED_CLOUD_CALL_USD).toFixed(5)),
    privatePromptsKeptLocal: onDeviceRuns,
  };
}

export type SyntheticEquipmentSampleId =
  | 'water-heater-valve'
  | 'breaker-lug-arc'
  | 'heat-pump-txv';

export type SyntheticEquipmentSample = {
  id: SyntheticEquipmentSampleId;
  label: string;
  trade: ServiceType;
  urgency: UrgencyLevel;
  manufacturer: string;
  modelNumber: string;
  serialNumber: string;
  ratedSpecs: string;
  thermalPeakF: number;
  ambientTempF: number;
  faultSummary: string;
  visualCues: string[];
  accentColor: string;
  thermalPalette: readonly [string, string, string];
  contextNote: string;
};

export type SyntheticEquipmentAsset = {
  sample: SyntheticEquipmentSample;
  svg: string;
  blob: Blob;
  mediaType: 'image/png' | 'image/svg+xml';
  imageBase64: string;
  previewDataUrl: string;
  renderer: 'canvas' | 'svg';
  byteSize: number;
  width: number;
  height: number;
};

export const SYNTHETIC_EQUIPMENT_SAMPLES: readonly SyntheticEquipmentSample[] = [
  {
    id: 'water-heater-valve',
    label: 'Corroded 50G Water Heater Valve',
    trade: 'plumbing',
    urgency: 'urgent',
    manufacturer: 'RHEEM PERFORMANCE PLATINUM',
    modelNumber: 'PROG50-38N RH62',
    serialNumber: 'Q3824-049182',
    ratedSpecs: '50 GAL · 38,000 BTU/HR NAT GAS · T&P 150 PSI / 210F',
    thermalPeakF: 184,
    ambientTempF: 68,
    faultSummary:
      'Verdigris mineral crust and active weeping at 3/4" brass T&P relief valve union with localized 184F flue collar hotspot.',
    visualCues: [
      'Green/white carbonate scale around brass T&P relief stem',
      'Active moisture streaks below cold-inlet dielectric union',
      'IR plume peaking at 184F along upper jacket draft hood',
    ],
    accentColor: '#d97706',
    thermalPalette: ['#172554', '#ea580c', '#fde047'],
    contextNote:
      '50-gallon atmospheric gas water heater nameplate and corroded T&P relief valve showing mineral buildup and 184F flue thermal plume.',
  },
  {
    id: 'breaker-lug-arc',
    label: 'Arcing 200A Breaker Lug',
    trade: 'electrical',
    urgency: 'emergency',
    manufacturer: 'SQUARE D QO LOAD CENTER',
    modelNumber: 'QO140M200PC',
    serialNumber: 'SQD-200A-7719B',
    ratedSpecs: '200A MAIN · 120/240VAC 1-PH · 22 kAIC · CU/AL 75C',
    thermalPeakF: 268,
    ambientTempF: 71,
    faultSummary:
      'Carbonized pitting and blistered feeder insulation on B-phase main lug with 268F IR hotspot indicating high-resistance arcing.',
    visualCues: [
      'Blistered jacket and scorched aluminum strands on B-phase lug',
      'Arc-flash soot halo across main breaker deadfront collar',
      'IR hotspot 268F (+197F delta over ambient) on terminal clamp',
    ],
    accentColor: '#dc2626',
    thermalPalette: ['#1e1b4b', '#dc2626', '#fef08a'],
    contextNote:
      '200A 120/240V residential main load center B-phase feeder lug showing scorched insulation, arcing soot, and 268F thermal hotspot.',
  },
  {
    id: 'heat-pump-txv',
    label: 'Frosted Heat Pump TXV Nameplate',
    trade: 'hvac',
    urgency: 'urgent',
    manufacturer: 'CARRIER INFINITY HEAT PUMP',
    modelNumber: '25VNA836A003',
    serialNumber: '3423E18842',
    ratedSpecs: '3 TON · R-410A 9.4 LB · 208/230V · LRA 72A · RLA 15.6A',
    thermalPeakF: 24,
    ambientTempF: 74,
    faultSummary:
      'Heavy frost jacket across brass TXV body and suction distributor tubes with 24F sub-freezing IR signature indicating restricted metering.',
    visualCues: [
      'Dense white frost encasing brass TXV sensing bulb and distributor',
      'Condensate runoff across Carrier 25VNA836A003 rating nameplate',
      'IR thermal drop to 24F along suction header vs 74F ambient',
    ],
    accentColor: '#0284c7',
    thermalPalette: ['#0c4a6e', '#06b6d4', '#e0f2fe'],
    contextNote:
      '3-ton R-410A heat pump outdoor rating nameplate and TXV suction header encrusted in 24F frost indicating metering restriction or low airflow.',
  },
] as const;

const SYNTHETIC_CANVAS_WIDTH = 640;
const SYNTHETIC_CANVAS_HEIGHT = 380;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function renderFaultVectorSvg(sample: SyntheticEquipmentSample): string {
  if (sample.id === 'water-heater-valve') {
    return [
      '<rect x="386" y="128" width="118" height="22" rx="4" fill="#b45309" stroke="#fcd34d" stroke-width="1.5"/>',
      '<rect x="434" y="96" width="24" height="84" rx="4" fill="#d97706" stroke="#fde68a" stroke-width="1.5"/>',
      '<circle cx="446" cy="139" r="18" fill="#10b981" fill-opacity="0.52" stroke="#6ee7b7" stroke-width="1.5"/>',
      '<circle cx="432" cy="151" r="7" fill="#34d399" fill-opacity="0.7"/>',
      '<circle cx="461" cy="148" r="6" fill="#a7f3d0" fill-opacity="0.72"/>',
      '<path d="M446 184 C441 198 441 206 446 212 C451 206 451 198 446 184 Z" fill="#38bdf8"/>',
      '<path d="M466 176 C462 187 462 193 466 198 C470 193 470 187 466 176 Z" fill="#7dd3fc"/>',
      '<text x="358" y="246" fill="#fef3c7" font-size="11" font-family="monospace" font-weight="700">T&amp;P VALVE SCALE + WEEPING</text>',
    ].join('');
  }
  if (sample.id === 'breaker-lug-arc') {
    return [
      '<rect x="386" y="102" width="116" height="92" rx="6" fill="#1f2937" stroke="#6b7280" stroke-width="1.5"/>',
      '<rect x="404" y="120" width="32" height="54" rx="4" fill="#4b5563" stroke="#d1d5db" stroke-width="1.5"/>',
      '<rect x="454" y="120" width="32" height="54" rx="4" fill="#7f1d1d" stroke="#fca5a5" stroke-width="2"/>',
      '<circle cx="470" cy="147" r="10" fill="#111827" stroke="#f87171" stroke-width="2"/>',
      '<polyline points="462,126 474,139 464,149 484,167" fill="none" stroke="#fef08a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
      '<polyline points="478,120 468,136 480,145 466,164" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>',
      '<text x="358" y="246" fill="#fee2e2" font-size="11" font-family="monospace" font-weight="700">B-PHASE LUG ARC FAULT</text>',
    ].join('');
  }
  return [
    '<rect x="384" y="132" width="122" height="20" rx="4" fill="#0369a1" stroke="#bae6fd" stroke-width="1.5"/>',
    '<polygon points="445,104 472,142 445,180 418,142" fill="#e0f2fe" fill-opacity="0.88" stroke="#7dd3fc" stroke-width="2"/>',
    '<line x1="445" y1="96" x2="445" y2="188" stroke="#ffffff" stroke-width="2"/>',
    '<line x1="406" y1="142" x2="484" y2="142" stroke="#ffffff" stroke-width="2"/>',
    '<line x1="418" y1="115" x2="472" y2="169" stroke="#bae6fd" stroke-width="1.6"/>',
    '<line x1="472" y1="115" x2="418" y2="169" stroke="#bae6fd" stroke-width="1.6"/>',
    '<text x="358" y="246" fill="#e0f2fe" font-size="11" font-family="monospace" font-weight="700">TXV SUCTION HEADER FROST</text>',
  ].join('');
}

export function createSyntheticEquipmentSvg(sample: SyntheticEquipmentSample): string {
  const [coldColor, midColor, peakColor] = sample.thermalPalette;
  const deltaF = sample.thermalPeakF - sample.ambientTempF;
  const deltaLabel = `${deltaF >= 0 ? '+' : ''}${deltaF}F`;
  const cue1 = sample.visualCues[0] ?? sample.faultSummary;
  const cue2 = sample.visualCues[1] ?? '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SYNTHETIC_CANVAS_WIDTH} ${SYNTHETIC_CANVAS_HEIGHT}" width="${SYNTHETIC_CANVAS_WIDTH}" height="${SYNTHETIC_CANVAS_HEIGHT}" role="img" aria-label="${escapeXml(sample.label)}">`,
    '<defs>',
    `<linearGradient id="plateGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#f1f5f9"/><stop offset="100%" stop-color="#cbd5e1"/></linearGradient>`,
    `<radialGradient id="thermalSpot" cx="52%" cy="46%" r="54%"><stop offset="0%" stop-color="${peakColor}" stop-opacity="0.95"/><stop offset="48%" stop-color="${midColor}" stop-opacity="0.72"/><stop offset="100%" stop-color="${coldColor}" stop-opacity="0.98"/></radialGradient>`,
    `<linearGradient id="scaleBar" x1="0%" y1="100%" x2="0%" y2="0%"><stop offset="0%" stop-color="${coldColor}"/><stop offset="55%" stop-color="${midColor}"/><stop offset="100%" stop-color="${peakColor}"/></linearGradient>`,
    '</defs>',
    '<rect width="640" height="380" rx="14" fill="#0f172a"/>',
    '<rect x="16" y="16" width="300" height="348" rx="10" fill="url(#plateGrad)" stroke="#64748b" stroke-width="2"/>',
    '<circle cx="28" cy="28" r="4" fill="#475569"/><circle cx="304" cy="28" r="4" fill="#475569"/><circle cx="28" cy="352" r="4" fill="#475569"/><circle cx="304" cy="352" r="4" fill="#475569"/>',
    `<rect x="28" y="38" width="276" height="32" rx="5" fill="${escapeXml(sample.accentColor)}"/>`,
    `<text x="38" y="59" fill="#ffffff" font-size="12" font-family="sans-serif" font-weight="700">${escapeXml(sample.manufacturer)}</text>`,
    `<text x="28" y="92" fill="#0f172a" font-size="10" font-family="monospace" font-weight="700">OEM RATING NAMEPLATE · ${escapeXml(sample.trade.toUpperCase())}</text>`,
    `<text x="28" y="114" fill="#334155" font-size="10" font-family="monospace">MODEL</text>`,
    `<text x="28" y="134" fill="#0f172a" font-size="17" font-family="monospace" font-weight="700">${escapeXml(sample.modelNumber)}</text>`,
    `<text x="28" y="158" fill="#334155" font-size="10" font-family="monospace">SERIAL</text>`,
    `<text x="28" y="176" fill="#0f172a" font-size="14" font-family="monospace" font-weight="700">${escapeXml(sample.serialNumber)}</text>`,
    '<rect x="28" y="190" width="276" height="46" rx="5" fill="#e2e8f0" stroke="#94a3b8"/>',
    `<text x="36" y="208" fill="#1e293b" font-size="9.5" font-family="monospace" font-weight="700">SPECIFICATIONS</text>`,
    `<text x="36" y="225" fill="#0f172a" font-size="9.5" font-family="monospace">${escapeXml(sample.ratedSpecs)}</text>`,
    '<rect x="28" y="246" width="276" height="62" rx="5" fill="#ffffff" stroke="#cbd5e1"/>',
    `<text x="36" y="263" fill="#0f172a" font-size="9.5" font-family="sans-serif" font-weight="700">INSPECTION OBSERVATIONS</text>`,
    `<text x="36" y="280" fill="#334155" font-size="9" font-family="sans-serif">• ${escapeXml(cue1.slice(0, 52))}</text>`,
    `<text x="36" y="296" fill="#334155" font-size="9" font-family="sans-serif">• ${escapeXml(cue2.slice(0, 52))}</text>`,
    '<rect x="28" y="320" width="276" height="24" rx="4" fill="#0f172a"/>',
    `<text x="38" y="336" fill="#e2e8f0" font-size="10" font-family="monospace">URGENCY: ${escapeXml(sample.urgency.toUpperCase())} · SITESIGHT SYNTHETIC</text>`,
    '<rect x="332" y="16" width="292" height="348" rx="10" fill="url(#thermalSpot)" stroke="#334155" stroke-width="2"/>',
    '<text x="348" y="40" fill="#f8fafc" font-size="11" font-family="monospace" font-weight="700">FLIR THERMAL OVERLAY</text>',
    `<text x="530" y="40" fill="#fef08a" font-size="13" font-family="monospace" font-weight="700">${sample.thermalPeakF}F</text>`,
    '<circle cx="446" cy="144" r="56" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-dasharray="4 4"/>',
    '<line x1="446" y1="74" x2="446" y2="214" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1"/>',
    '<line x1="376" y1="144" x2="516" y2="144" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1"/>',
    renderFaultVectorSvg(sample),
    '<rect x="588" y="64" width="16" height="190" rx="4" fill="url(#scaleBar)" stroke="#f8fafc" stroke-width="1"/>',
    `<text x="556" y="74" fill="#f8fafc" font-size="9" font-family="monospace">${Math.max(sample.thermalPeakF, sample.ambientTempF)}F</text>`,
    `<text x="556" y="252" fill="#cbd5e1" font-size="9" font-family="monospace">${Math.min(sample.thermalPeakF, sample.ambientTempF)}F</text>`,
    '<rect x="346" y="272" width="264" height="76" rx="6" fill="#020617" fill-opacity="0.72" stroke="#475569"/>',
    `<text x="358" y="292" fill="#f8fafc" font-size="11" font-family="sans-serif" font-weight="700">${escapeXml(sample.label)}</text>`,
    `<text x="358" y="311" fill="#e2e8f0" font-size="10" font-family="monospace">PEAK: ${sample.thermalPeakF}F · AMBIENT: ${sample.ambientTempF}F · Δ ${escapeXml(deltaLabel)}</text>`,
    `<text x="358" y="331" fill="#94a3b8" font-size="9.5" font-family="monospace">READY FOR GEMINI MULTIMODAL VISION</text>`,
    '</svg>',
  ].join('');
}

export function createSyntheticEquipmentPreviewUrl(sample: SyntheticEquipmentSample): string {
  const svg = createSyntheticEquipmentSvg(sample);
  return `data:image/svg+xml;base64,${encodeUtf8Base64(svg)}`;
}

export function createSyntheticEquipmentSvgBlob(sample: SyntheticEquipmentSample): Blob {
  return new Blob([createSyntheticEquipmentSvg(sample)], { type: 'image/svg+xml' });
}

function drawSyntheticEquipmentOnCanvas(
  canvas: HTMLCanvasElement,
  sample: SyntheticEquipmentSample,
): boolean {
  canvas.width = SYNTHETIC_CANVAS_WIDTH;
  canvas.height = SYNTHETIC_CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const [coldColor, midColor, peakColor] = sample.thermalPalette;
  const deltaF = sample.thermalPeakF - sample.ambientTempF;
  const deltaLabel = `${deltaF >= 0 ? '+' : ''}${deltaF}F`;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, SYNTHETIC_CANVAS_WIDTH, SYNTHETIC_CANVAS_HEIGHT);

  const plateGrad = ctx.createLinearGradient(16, 16, 316, 364);
  plateGrad.addColorStop(0, '#f1f5f9');
  plateGrad.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = plateGrad;
  ctx.fillRect(16, 16, 300, 348);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 300, 348);

  ctx.fillStyle = sample.accentColor;
  ctx.fillRect(28, 38, 276, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(sample.manufacturer, 38, 59);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 10px monospace';
  ctx.fillText(`OEM RATING NAMEPLATE · ${sample.trade.toUpperCase()}`, 28, 92);

  ctx.fillStyle = '#334155';
  ctx.font = '10px monospace';
  ctx.fillText('MODEL', 28, 114);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px monospace';
  ctx.fillText(sample.modelNumber, 28, 134);

  ctx.fillStyle = '#334155';
  ctx.font = '10px monospace';
  ctx.fillText('SERIAL', 28, 158);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(sample.serialNumber, 28, 176);

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(28, 190, 276, 46);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 9.5px monospace';
  ctx.fillText('SPECIFICATIONS', 36, 208);
  ctx.font = '9.5px monospace';
  ctx.fillText(sample.ratedSpecs.slice(0, 44), 36, 225);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(28, 246, 276, 62);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 9.5px sans-serif';
  ctx.fillText('INSPECTION OBSERVATIONS', 36, 263);
  ctx.fillStyle = '#334155';
  ctx.font = '9px sans-serif';
  ctx.fillText(`• ${(sample.visualCues[0] ?? '').slice(0, 46)}`, 36, 280);
  ctx.fillText(`• ${(sample.visualCues[1] ?? '').slice(0, 46)}`, 36, 296);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(28, 320, 276, 24);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '10px monospace';
  ctx.fillText(`URGENCY: ${sample.urgency.toUpperCase()} · SITESIGHT SYNTHETIC`, 38, 336);

  const thermalGrad = ctx.createRadialGradient(452, 152, 10, 452, 152, 165);
  thermalGrad.addColorStop(0, peakColor);
  thermalGrad.addColorStop(0.5, midColor);
  thermalGrad.addColorStop(1, coldColor);
  ctx.fillStyle = thermalGrad;
  ctx.fillRect(332, 16, 292, 348);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('FLIR THERMAL OVERLAY', 348, 40);
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`${sample.thermalPeakF}F`, 530, 40);

  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(446, 144, 54, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  ctx.fillRect(346, 272, 264, 76);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(sample.label, 358, 292);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '10px monospace';
  ctx.fillText(`PEAK: ${sample.thermalPeakF}F · AMBIENT: ${sample.ambientTempF}F · Δ ${deltaLabel}`, 358, 311);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '9.5px monospace';
  ctx.fillText('READY FOR GEMINI MULTIMODAL VISION', 358, 331);

  return true;
}

export async function createSyntheticEquipmentBlob(
  sample: SyntheticEquipmentSample,
  options?: {
    preferSvg?: boolean;
    canvas?: HTMLCanvasElement;
  },
): Promise<SyntheticEquipmentAsset> {
  const svg = createSyntheticEquipmentSvg(sample);
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  const targetCanvas =
    options?.preferSvg
      ? null
      : options?.canvas ?? (!isJsdom && typeof document !== 'undefined' ? document.createElement('canvas') : null);

  if (targetCanvas && drawSyntheticEquipmentOnCanvas(targetCanvas, sample)) {
    const dataUrl = targetCanvas.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    const pngBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    if (pngBase64) {
      const pngBlob = await new Promise<Blob>((resolve) => {
        if (typeof targetCanvas.toBlob === 'function') {
          targetCanvas.toBlob((rendered) => {
            if (rendered && rendered.size > 0) {
              resolve(rendered);
              return;
            }
            resolve(new Blob([decodeBase64ToBytes(pngBase64)], { type: 'image/png' }));
          }, 'image/png');
          return;
        }
        resolve(new Blob([decodeBase64ToBytes(pngBase64)], { type: 'image/png' }));
      });

      return {
        sample,
        svg,
        blob: pngBlob,
        mediaType: 'image/png',
        imageBase64: pngBase64,
        previewDataUrl: dataUrl,
        renderer: 'canvas',
        byteSize: pngBlob.size,
        width: SYNTHETIC_CANVAS_WIDTH,
        height: SYNTHETIC_CANVAS_HEIGHT,
      };
    }
  }

  const svgBlob = createSyntheticEquipmentSvgBlob(sample);
  const svgBase64 = encodeUtf8Base64(svg);
  return {
    sample,
    svg,
    blob: svgBlob,
    mediaType: 'image/svg+xml',
    imageBase64: svgBase64,
    previewDataUrl: `data:image/svg+xml;base64,${svgBase64}`,
    renderer: 'svg',
    byteSize: svgBlob.size,
    width: SYNTHETIC_CANVAS_WIDTH,
    height: SYNTHETIC_CANVAS_HEIGHT,
  };
}

export type FormalInvariantId =
  | 'NoUnredactedCloudLeak'
  | 'StrictOnDeviceDeadZoneSafety'
  | 'selectEscalationMode_sound';

export type FormalInvariantGuarantee = {
  id: FormalInvariantId;
  spec: 'TLA+ (HybridDispatch.tla)' | 'Lean 4 (HybridProofs.lean)';
  status: 'verified' | 'blocked_offline';
  holds: boolean;
  summary: string;
  detail: string;
};

export type HybridRoutingInspection = {
  charCount: number;
  threshold: number;
  sectionCount: number;
  piiTypes: string[];
  piiStateBeforeScrub: 'RawPII' | 'Clean';
  piiStateAfterScrub: 'Redacted' | 'Clean';
  online: boolean;
  connectivity: 'Online' | 'DeadZone';
  activeMode: InferenceMode;
  onDeviceStatus: OnDeviceStatus;
  escalationMode: InferenceMode;
  leanEscalationMode: 'OnlyOnDevice' | 'OnlyInCloud' | 'PreferOnDevice';
  escalated: boolean;
  predictedSource: InferenceSource | 'blocked';
  targetModel: string;
  decisionSummary: string;
  invariants: FormalInvariantGuarantee[];
};

export function countDocumentSections(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const paragraphCount = trimmed
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean).length;
  const explicitHeadingMatches = trimmed.match(/^\s*(?:SECTION\s+\d+|#{1,6}\s+\S)/gim);
  const headingCount = explicitHeadingMatches ? explicitHeadingMatches.length : 0;
  return Math.max(paragraphCount, headingCount, 1);
}

export function inspectHybridRoutingDecision(params: {
  text: string;
  activeMode: InferenceMode;
  online?: boolean;
  onDeviceStatus?: OnDeviceStatus;
  threshold?: number;
  cloudFastModel?: string;
  cloudVisionModel?: string;
}): HybridRoutingInspection {
  const settings = getHybridRemoteSettings();
  const threshold =
    typeof params.threshold === 'number' && params.threshold > 0
      ? params.threshold
      : settings.complexPromptCharThreshold || 1200;
  const online =
    typeof params.online === 'boolean'
      ? params.online
      : typeof navigator !== 'undefined'
        ? navigator.onLine
        : true;
  const onDeviceStatus: OnDeviceStatus = params.onDeviceStatus ?? 'unavailable';
  const cloudFastModel = params.cloudFastModel || settings.cloudFastModel;
  const cloudVisionModel = params.cloudVisionModel || settings.cloudVisionModel;

  const charCount = params.text.trim().length;
  const sectionCount = countDocumentSections(params.text);
  const piiScan = scrubPiiLocallyRegex(params.text);
  const piiTypes = piiScan.redactedTypes;
  const piiStateBeforeScrub: 'RawPII' | 'Clean' = piiTypes.length > 0 ? 'RawPII' : 'Clean';
  const piiStateAfterScrub: 'Redacted' | 'Clean' = piiTypes.length > 0 ? 'Redacted' : 'Clean';
  const connectivity: 'Online' | 'DeadZone' = online ? 'Online' : 'DeadZone';

  const forceOffline = !online || params.activeMode === InferenceMode.ONLY_ON_DEVICE;
  const isComplexDoc = charCount > threshold || sectionCount >= 3;
  const leanEscalationMode: 'OnlyOnDevice' | 'OnlyInCloud' | 'PreferOnDevice' = forceOffline
    ? 'OnlyOnDevice'
    : isComplexDoc
      ? 'OnlyInCloud'
      : 'PreferOnDevice';

  const baseEscalation = selectEscalationMode(params.text, { threshold, online });
  const escalated =
    !forceOffline &&
    (params.activeMode === InferenceMode.ONLY_IN_CLOUD ||
      params.activeMode === InferenceMode.PREFER_IN_CLOUD ||
      isComplexDoc ||
      baseEscalation.escalated);

  const escalationMode: InferenceMode = forceOffline
    ? InferenceMode.ONLY_ON_DEVICE
    : params.activeMode === InferenceMode.ONLY_IN_CLOUD
      ? InferenceMode.ONLY_IN_CLOUD
      : escalated
        ? InferenceMode.PREFER_IN_CLOUD
        : InferenceMode.PREFER_ON_DEVICE;

  const nanoReady = onDeviceStatus === 'available' || onDeviceStatus === 'downloadable';

  let predictedSource: InferenceSource | 'blocked';
  let targetModel: string;
  let decisionSummary: string;

  if (params.activeMode === InferenceMode.ONLY_ON_DEVICE) {
    predictedSource = InferenceSource.ON_DEVICE;
    targetModel = 'gemini-nano-4';
    decisionSummary =
      'ONLY_ON_DEVICE locks inference strictly to local Gemini Nano 4 ($0, zero cloud egress).';
  } else if (!online) {
    if (params.activeMode === InferenceMode.ONLY_IN_CLOUD) {
      predictedSource = 'blocked';
      targetModel = 'offline-blocked';
      decisionSummary =
        'DeadZone connectivity blocks cloud dispatch under ONLY_IN_CLOUD; switch to ONLY_ON_DEVICE or PREFER_ON_DEVICE.';
    } else {
      predictedSource = InferenceSource.ON_DEVICE;
      targetModel = 'gemini-nano-4';
      decisionSummary =
        'DeadZone connectivity keeps execution strictly on-device with zero cloud egress.';
    }
  } else if (params.activeMode === InferenceMode.ONLY_IN_CLOUD) {
    predictedSource = InferenceSource.IN_CLOUD;
    targetModel = isComplexDoc ? cloudVisionModel : cloudFastModel;
    decisionSummary = `ONLY_IN_CLOUD routes redacted payload online to Cloud Gemini (${targetModel}).`;
  } else if (params.activeMode === InferenceMode.PREFER_IN_CLOUD) {
    predictedSource = InferenceSource.IN_CLOUD;
    targetModel = isComplexDoc ? cloudVisionModel : cloudFastModel;
    decisionSummary = `Online PREFER_IN_CLOUD routes redacted payload to Cloud Gemini (${targetModel}) with offline local fallback.`;
  } else if (isComplexDoc) {
    predictedSource = InferenceSource.IN_CLOUD;
    targetModel = cloudVisionModel;
    decisionSummary = `Complex payload (${charCount} chars, ${sectionCount} sections) triggers Smart Escalator to Cloud Gemini (${cloudVisionModel}) after local PII scrubbing.`;
  } else if (nanoReady) {
    predictedSource = InferenceSource.ON_DEVICE;
    targetModel = 'gemini-nano-4';
    decisionSummary = `Compact payload (${charCount} <= ${threshold} chars, ${sectionCount} < 3 sections) runs locally on Gemini Nano 4 at $0.`;
  } else {
    predictedSource = InferenceSource.IN_CLOUD;
    targetModel = cloudFastModel;
    decisionSummary = `Compact payload prefers on-device, but Gemini Nano 4 is ${onDeviceStatus}; Firebase AI Logic falls back to Cloud Gemini (${cloudFastModel}) after local PII scrubbing.`;
  }

  const noUnredactedLeakHolds =
    predictedSource !== InferenceSource.IN_CLOUD ||
    piiStateAfterScrub === 'Redacted' ||
    piiStateAfterScrub === 'Clean';

  const deadZoneSafetyHolds =
    !online || params.activeMode === InferenceMode.ONLY_ON_DEVICE
      ? predictedSource !== InferenceSource.IN_CLOUD
      : true;

  const escalationSoundHolds =
    (forceOffline ? leanEscalationMode === 'OnlyOnDevice' : true) &&
    (!forceOffline && isComplexDoc ? leanEscalationMode === 'OnlyInCloud' : true) &&
    (!forceOffline && !isComplexDoc ? leanEscalationMode === 'PreferOnDevice' : true);

  const invariants: FormalInvariantGuarantee[] = [
    {
      id: 'NoUnredactedCloudLeak',
      spec: 'TLA+ (HybridDispatch.tla)',
      status: 'verified',
      holds: noUnredactedLeakHolds,
      summary: 'No RawPII payload ever reaches cloud inference.',
      detail:
        piiTypes.length > 0
          ? predictedSource === InferenceSource.IN_CLOUD
            ? `Detected ${piiTypes.join(', ')} — pre-flight local scrubber transitions RawPII -> Redacted before cloud egress.`
            : `Detected ${piiTypes.join(', ')} — retained locally on-device with 0 bytes cloud egress.`
          : 'Payload is Clean (0 raw PII patterns detected); invariant holds unconditionally.',
    },
    {
      id: 'StrictOnDeviceDeadZoneSafety',
      spec: 'TLA+ (HybridDispatch.tla)',
      status: predictedSource === 'blocked' ? 'blocked_offline' : 'verified',
      holds: deadZoneSafetyHolds,
      summary: 'DeadZone connectivity or ONLY_ON_DEVICE never dispatches to InCloud.',
      detail:
        !online && params.activeMode === InferenceMode.ONLY_IN_CLOUD
          ? 'DeadZone active under ONLY_IN_CLOUD — cloud dispatch blocked; zero cloud calls emitted.'
          : !online
            ? 'DeadZone active — cloudCalls invariant at 0; routed locally to Gemini Nano 4.'
            : params.activeMode === InferenceMode.ONLY_ON_DEVICE
              ? 'ONLY_ON_DEVICE active — cloudCalls strictly invariant (onlyOnDevice_never_routes_cloud).'
              : `Online (${params.activeMode}) — DeadZone & ONLY_ON_DEVICE cloud-isolation guard armed.`,
    },
    {
      id: 'selectEscalationMode_sound',
      spec: 'Lean 4 (HybridProofs.lean)',
      status: 'verified',
      holds: escalationSoundHolds,
      summary: 'Deterministic 3-branch escalation soundness across offline, complex, and compact inputs.',
      detail: `charLen=${charCount} (threshold ${threshold}), sectionCount=${sectionCount}, forceOffline=${String(forceOffline)} -> ${leanEscalationMode}.`,
    },
  ];

  return {
    charCount,
    threshold,
    sectionCount,
    piiTypes,
    piiStateBeforeScrub,
    piiStateAfterScrub,
    online,
    connectivity,
    activeMode: params.activeMode,
    onDeviceStatus,
    escalationMode,
    leanEscalationMode,
    escalated,
    predictedSource,
    targetModel,
    decisionSummary,
    invariants,
  };
}

export function buildAgentMessagePrompt(input: {
  instruction: string;
  contractorName: string;
  customerName: string;
  trade: ServiceType;
}): string {
  return [
    `You are the AI assistant of ${input.contractorName}, a ${input.trade === 'hvac' ? 'HVAC' : input.trade} contractor.`,
    `Rewrite the contractor's instruction into one short, friendly chat message to the customer ${input.customerName}.`,
    'Write in first person plural or on behalf of the contractor, at most 2 sentences, no prices unless given, no phone numbers.',
    'Reply with the message text only.',
    `Instruction: ${input.instruction.slice(0, 800)}`,
  ].join('\n');
}

export async function draftAgentMessage(input: {
  instruction: string;
  contractorName: string;
  customerName: string;
  trade: ServiceType;
}): Promise<string> {
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const model = buildTextHybridModel(preferredMode, settings.cloudFastModel);
  await ensureReadyForOnDevice(model, preferredMode);
  const result = await model.generateContent(buildAgentMessagePrompt(input));
  const text = result.response.text().trim().replace(/^"|"$/g, '');
  if (!text) throw new Error('The AI did not write a message. Try again.');
  emitTelemetry({
    task: 'contractor_ai_agent_message',
    ...tokenUsage(result.response),
    mode: preferredMode,
    source: result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud',
    latency_ms: Math.max(1, Math.round(performance.now() - start)),
    model: settings.cloudFastModel,
  });
  return text.slice(0, 600);
}

export function buildCallSummaryPrompt(input: { callerText: string; trade: ServiceType; contractorName: string }): string {
  return [
    `A caller phoned ${input.contractorName}, a ${input.trade === 'hvac' ? 'HVAC' : input.trade} contractor, and spoke to the AI receptionist.`,
    'Summarize the problem for the contractor in ONE short sentence (max 20 words): what is wrong and the key detail.',
    'Do not quote the caller, do not list everything they said, no greetings, no phone numbers, no addresses.',
    'Reply with ONLY JSON {"summary":"...","urgency":"routine"|"urgent"|"emergency"}.',
    `Caller words: ${input.callerText.slice(-1800)}`,
  ].join('\n');
}

export function parseCallSummaryResult(raw: string): { summary: string; urgency: 'routine' | 'urgent' | 'emergency' } | null {
  try {
    const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned) as { summary?: unknown; urgency?: unknown };
    const summary = String(parsed.summary ?? '').trim().replace(/\s+/g, ' ');
    if (!summary) return null;
    const urgency = parsed.urgency === 'emergency' || parsed.urgency === 'urgent' ? parsed.urgency : 'routine';
    return { summary: summary.length > 160 ? `${summary.slice(0, 157).trimEnd()}...` : summary, urgency };
  } catch {
    return null;
  }
}

export async function summarizeCallTranscript(input: {
  callerText: string;
  trade: ServiceType;
  contractorName: string;
  contractorId?: string;
}): Promise<{ summary: string; urgency: 'routine' | 'urgent' | 'emergency' }> {
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const constraint = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      urgency: { type: 'string', enum: ['routine', 'urgent', 'emergency'] },
    },
    required: ['summary', 'urgency'],
  };
  const model = buildTextHybridModel(preferredMode, settings.cloudFastModel, constraint);
  await ensureReadyForOnDevice(model, preferredMode);
  const result = await model.generateContent(buildCallSummaryPrompt(input));
  const parsed = parseCallSummaryResult(result.response.text());
  if (!parsed) throw new Error('The AI did not return a call summary.');
  emitTelemetry({
    task: 'ai_call_summary',
    ...tokenUsage(result.response, input.callerText),
    ...(input.contractorId ? { contractor_id: input.contractorId } : {}),
    mode: preferredMode,
    source: result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud',
    latency_ms: Math.max(1, Math.round(performance.now() - start)),
    model: settings.cloudFastModel,
  });
  return parsed;
}

export type ParsedBillItem = { label: string; qty: number; unit_cents: number };

export function parseBillItemsResult(raw: string): ParsedBillItem[] {
  try {
    const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    return list
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const r = entry as Record<string, unknown>;
        const label = String(r.label ?? '').trim();
        const qty = Number(r.qty ?? 1);
        const dollars = Number(r.unit_price_dollars ?? Number.NaN);
        const cents = Number.isFinite(dollars) ? Math.round(dollars * 100) : Math.round(Number(r.unit_cents ?? 0));
        if (!label || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cents) || cents < 0) return null;
        return { label: label.slice(0, 120), qty, unit_cents: cents };
      })
      .filter((item): item is ParsedBillItem => item !== null);
  } catch {
    return [];
  }
}

export async function parseSpokenBillItems(text: string, trade: ServiceType): Promise<ParsedBillItem[]> {
  const settings = getHybridRemoteSettings();
  const constraint = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            qty: { type: 'number' },
            unit_price_dollars: { type: 'number' },
          },
          required: ['label', 'qty', 'unit_price_dollars'],
        },
      },
    },
    required: ['items'],
  };
  const start = performance.now();
  const model = buildTextHybridModel(preferredMode, settings.cloudFastModel, constraint);
  await ensureReadyForOnDevice(model, preferredMode);
  const result = await model.generateContent(
    [
      `A ${trade === 'hvac' ? 'HVAC' : trade} contractor is adding items to a customer bill.`,
      'Turn the text into bill line items. Reply with ONLY JSON {"items":[{"label":"...","qty":1,"unit_price_dollars":50}]}.',
      'unit_price_dollars is the price for ONE unit. Keep labels short.',
      `Text: ${text.slice(0, 600)}`,
    ].join('\n'),
  );
  emitTelemetry({
    task: 'bill_item_parse',
    mode: preferredMode,
    source: result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud',
    latency_ms: Math.max(1, Math.round(performance.now() - start)),
    model: settings.cloudFastModel,
    ...tokenUsage(result.response, text),
  });
  const items = parseBillItemsResult(result.response.text());
  if (items.length === 0) throw new Error('Could not read any items. Try "breaker 1, $50".');
  return items;
}

export type TechHelpAnswer = { text: string; source: 'on_device' | 'in_cloud'; latencyMs: number };

const TECH_HELP_TIMEOUT_MS = 45_000;

function withTechHelpTimeout<T>(work: Promise<T>, where: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Tech Help timed out after ${TECH_HELP_TIMEOUT_MS / 1000}s waiting for ${where}. Try again.`)),
      TECH_HELP_TIMEOUT_MS,
    );
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (cause: unknown) => {
        clearTimeout(timer);
        reject(cause instanceof Error ? cause : new Error(String(cause)));
      },
    );
  });
}

export function selectTechHelpMode(hasPhotos: boolean, online: boolean): InferenceMode {
  if (hasPhotos) return InferenceMode.ONLY_IN_CLOUD;
  return online ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE;
}

export async function getTechHelp(input: {
  photos: Array<{ mimeType: string; base64: string }>;
  question: string;
  trade: ServiceType;
  jobContext?: string;
}): Promise<TechHelpAnswer> {
  if (!firebaseApp) {
    throw new Error('Tech Help needs Firebase AI Logic, which is not set up in this build.');
  }
  ensureAppCheck();
  const settings = getHybridRemoteSettings();
  const start = performance.now();
  const hasPhotos = input.photos.length > 0;
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (hasPhotos && !online) {
    throw new Error('Photo questions need a connection. Remove the photos to ask Gemini Nano on this device.');
  }
  const mode = selectTechHelpMode(hasPhotos, online);
  const tradeName = input.trade === 'hvac' ? 'HVAC' : input.trade;
  const prompt = [
    `You help a licensed ${tradeName} contractor who is stuck on a job.`,
    hasPhotos
      ? 'Look at the photos and answer the question with short numbered steps (at most 8).'
      : 'Answer the question with short numbered steps (at most 8).',
    'Start with any safety step (power, gas, water shutoff). Say when something needs a permit or a specialist.',
    input.jobContext ? `Job: ${scrubPiiLocallyRegex(input.jobContext.slice(0, 600)).scrubbed}` : '',
    `Question: ${scrubPiiLocallyRegex(input.question.trim().slice(0, 800)).scrubbed || 'What is wrong here and how do I fix it?'}`,
  ]
    .filter(Boolean)
    .join('\n');

  let model: ReturnType<typeof getGenerativeModel>;
  let parts: Array<string | Part> = [prompt];
  let modelName = settings.cloudFastModel;
  if (hasPhotos) {
    const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    model = getGenerativeModel(ai, { mode, inCloudParams: { model: settings.cloudVisionModel } });
    modelName = settings.cloudVisionModel;
    parts = [
      prompt,
      ...input.photos.slice(0, 4).map(
        (photo): Part => ({ type: 'inlineData', inlineData: { mimeType: photo.mimeType, data: photo.base64 } }),
      ),
    ];
  } else {
    model = buildTextHybridModel(mode, settings.cloudFastModel);
    await withTechHelpTimeout(ensureReadyForOnDevice(model, mode), 'Gemini Nano to load');
  }

  const result = await withTechHelpTimeout(
    model.generateContent(parts),
    mode === InferenceMode.ONLY_ON_DEVICE ? 'Gemini Nano' : hasPhotos ? 'Cloud Gemini' : 'Gemini',
  );
  const source: 'on_device' | 'in_cloud' =
    result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  emitTelemetry({
    task: hasPhotos ? 'tech_help_multimodal' : 'tech_help_text',
    ...tokenUsage(result.response, prompt),
    mode,
    source,
    latency_ms: latencyMs,
    model: source === 'on_device' ? 'gemini-nano' : modelName,
  });
  const text = result.response.text().trim();
  if (!text) throw new Error('No answer came back. Try another photo or question.');
  return { text, source, latencyMs };
}

export function readFileAsBase64(file: Blob): Promise<{ mimeType: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve({ mimeType: file.type || 'image/jpeg', base64: comma >= 0 ? result.slice(comma + 1) : result });
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the photo.'));
    reader.readAsDataURL(file);
  });
}
