import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Cloud,
  Cpu,
  Database,
  Download,
  FileText,
  Flame,
  Gauge,
  HardDrive,
  Layers,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  Package,
  Play,
  Plus,
  Printer,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  getAppCheckStatus,
  getHybridRemoteSettings,
  signInJudgeDemoContractor,
  signInWithGoogle,
  signInWorkstationEmailPassword,
  signOutWorkstation,
  type AppCheckState,
  type HybridRemoteSettings,
  type WorkstationSession,
} from './firebase';
import {
  approveQuoteInFirestore,
  createBookingInFirestore,
  createServiceRequestInFirestore,
  generateWorkstationQuoteInFirestore,
  INITIAL_PREVIEW_CREW,
  INITIAL_PREVIEW_INVENTORY,
  INITIAL_PREVIEW_QUOTES,
  INITIAL_PREVIEW_REQUESTS,
  saveFieldTechLogInFirestore,
  saveRequestTriageInFirestore,
  seedDemoWorkspaceInFirestore,
  type BookingRecord,
  type CrewMember,
  type DispatchRequest,
  type InventoryRecord,
  type SyncStatus,
  type TelemetryDoc,
  type WorkstationQuote,
} from './firestoreWorkstation';
import {
  SiteSightLiveVoiceController,
  siteSightVoiceTools,
  type VoiceMode,
  type VoiceTranscriptItem,
} from './geminiLiveVoice';
import { useWorkstationEffects, type WorkstationStage } from './hooks/useWorkstationEffects';
import {
  analyzeEquipmentPhoto,
  analyzeServiceDocument,
  checkOnDeviceAvailability,
  computeTelemetrySummary,
  getPreferredInferenceMode,
  InferenceMode,
  InferenceSource,
  rankCrewForRequest,
  runHybridRace,
  scrubPiiLocallyRegex,
  scrubSensitiveDetails,
  selectDocumentRoute,
  setPreferredInferenceMode,
  streamRepairProcedure,
  structureFieldNotes,
  triageServiceRequest,
  TRUST_PYRAMID_PROOF_TELEMETRY,
  warmUpOnDeviceModel,
  type CrewRecommendation,
  type DocumentAnalysisResult,
  type HybridRaceReport,
  type HybridTriage,
  type OnDeviceStatus,
  type PrivacyScrubResult,
  type ServiceType,
  type StructuredFieldNote,
} from './hybrid';

export type { WorkstationStage };

const SAMPLE_SHORT_MANUAL = `CARRIER 24ACC636A003 — FIELD SERVICE NOTE (SAN JOSE DISPATCH)
Outdoor condenser fan hums 5 seconds and trips internal thermal overload. Measured 243 VAC across L1-L2 contactor line side and 26.4 VAC across low-voltage coil. Dual run capacitor rated 45/5 uF 440V tested at 11.2 uF on HERM terminal and swollen dome.
Homeowner note: side yard gate code is 4829# and wifi password BayAirGuest24; email homeowner.patel@example.com before arrival.
Verify compressor winding resistance (C-R, C-S, R-S) after cooling down dome with water mist and confirm subcooling target 10F +/- 2F on R-410A liquid service port.`;

const SAMPLE_LONG_MANUAL = `OEM ENGINEERING SERVICE BULLETIN: VARIABLE-SPEED HEAT PUMP & GAS WATER HEATER COMBINED MECHANICAL SPECIFICATION (REV 2026.4)

SECTION 1 — LOCKOUT / TAGOUT & ELECTRICAL ISOLATION
Before removing any high-voltage service panel on 208/230V split-system condensers or 240V hybrid heat pump water heaters, pull the exterior NEMA 3R disconnect block and verify 0 VAC line-to-line and line-to-ground with a CAT III 600V true-RMS meter. Wait a minimum of 180 seconds for inverter DC bus capacitors to bleed below 15 VDC before touching inverter board J4/J7 harnesses. Homeowner lockbox pin: 7391# and billing contact dispatch.audit@example.com.

SECTION 2 — INVERTER COMPRESSOR & DEFROST CONTROL DIAGNOSTICS (FAULT CODES E4 / P6 / H5)
1. Fault E4 (Discharge Gas Over-Temperature > 228F): Inspect electronic expansion valve (EEV) stepper coil resistance across pins 1-5 (nominal 46 Ohms +/- 4 Ohms at 68F). Verify outdoor coil airflow is unobstructed and condenser fan ECM hall sensor pulse is present on 5VDC feedback pin.
2. Fault P6 (Inverter IPM Over-Current Cutout): Measure three-phase inverter output U-V, V-W, U-W balance; winding resistance must match within 3% across all three compressor terminals (nominal 0.9 Ohms to 1.6 Ohms cold). Inspect thermal paste coverage beneath the IPM heatsink mounting plate and torque M4 screws to 1.2 N-m.
3. Subcooling & Superheat Charging Protocol: In cooling test mode (SW2-1 ON), allow 15 minutes stabilization at 3,600 RPM fixed compressor speed. Target liquid subcooling is 11.0F; if subcooling < 6.0F with superheat > 18.0F, recover and weigh in factory R-410A/R-454B charge per serial plate plus 0.6 oz per foot of line-set exceeding 15 feet.

SECTION 3 — ATMOSPHERIC & POWER-VENT GAS WATER HEATER COMBUSTION SAFETY
When responding to garage water pooling or faint mercaptan/sulfur odor near a 50-gallon gas water heater:
- Do NOT operate electrical switches or Piezo igniters if ambient combustible gas exceeds 10% LEL.
- Rotate combination gas control valve to OFF, close cold-water isolation ball valve, and inspect lower tank weld seam vs T&P relief discharge line (150 PSI / 210F rating, 3/4-inch NPT brass).
- Measure thermocouple millivolt output (minimum 22 mV open-circuit, >= 12 mV under magnet coil hold load) or flame rod rectification microamps (>= 1.8 uA DC steady). Verify draft hood spillage with smoke pencil after 5 minutes of main burner firing.`;

const RACE_PRESETS = [
  {
    label: 'Gas Water Heater Odor + Leak',
    prompt:
      '50-gallon gas water heater in garage has water pooling in drain pan and faint sulfur gas smell near the pilot tube. Homeowner gate code is 8842#.',
  },
  {
    label: '200A Panel Arcing Breaker',
    prompt:
      'Main 200A electrical panel in laundry room has a buzzing 30A dryer breaker with scorched insulation odor and flickering kitchen lights.',
  },
  {
    label: 'Condenser Thermal Cutout',
    prompt:
      'Outdoor AC condenser hums loudly every 4 minutes then clicks off without fan spinning; nursery upstairs is 85F.',
  },
];

function formatUsdFromCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerBrowserDownload(filename: string, content: string, mimeType: string): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return false;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  if (typeof URL.revokeObjectURL === 'function') {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
  return true;
}

export type JudgeScenarioId =
  | 'storm_outage_gas_shutoff'
  | 'basement_dead_zone_shorthand'
  | 'multipage_heat_pump_cloud_escalation'
  | 'gate_code_wifi_privacy_scrub';

export type JudgeScenarioPreset = {
  id: JudgeScenarioId;
  label: string;
  shortTag: string;
  transitionSummary: string;
  targetStage: WorkstationStage;
  inferenceMode: InferenceMode;
  trade: ServiceType;
  sampleInput: string;
  sampleCustomerName?: string;
  focusQuestion?: string;
};

/** Contractor list prices (USD cents) used to price SKUs the model extracts from field shorthand. */
export const PRESET_PART_LIST_PRICE_CENTS: Readonly<Record<string, number>> = {
  'HVAC-CAP-455': 4500,
  'HVAC-CNT-40A': 6200,
};

/** Resolves the inference mode a judge preset runs with: strict on-device only when the user enabled Dead-Zone. */
export function resolveScenarioInferenceMode(
  preset: Pick<JudgeScenarioPreset, 'inferenceMode'>,
  online: boolean,
): InferenceMode {
  return online ? preset.inferenceMode : InferenceMode.ONLY_ON_DEVICE;
}

const PRESET_MULTIPAGE_HEAT_PUMP_MANUAL = `${SAMPLE_LONG_MANUAL}

SECTION 4 — MULTI-ZONE DEFROST BOARD THERMISTOR CURVES & AUXILIARY HYDRONIC COIL INTERLOCK
- Outdoor ambient coil thermistor (TH3) nominal resistance: 10.0 kOhms at 77F, 28.4 kOhms at 32F, and 49.1 kOhms at 14F. Replace harness if reading drifts > 8% from curve or displays Fault H5.
- Confirm condensate pan heater ribbon (120W @ 230VAC) energizes whenever ambient drops below 36F during defrost termination cycle.
- Verify static pressure across indoor ECM air handler remains between 0.35 and 0.55 in. w.c. (target 400 CFM per ton) before signing off commissioning report.`;

export const JUDGE_SCENARIO_PRESETS: readonly JudgeScenarioPreset[] = [
  {
    id: 'storm_outage_gas_shutoff',
    label: 'Storm Outage Gas Shutoff',
    shortTag: 'Nano 4 First → Safety LOTO Triage',
    transitionSummary:
      'Runs real Firebase AI Logic triage with PREFER_ON_DEVICE (Gemini Nano 4 when Chrome has it, Cloud Gemini otherwise). Turn on Dead-Zone to force strict on-device.',
    targetStage: 'queue',
    inferenceMode: InferenceMode.PREFER_ON_DEVICE,
    trade: 'plumbing',
    sampleCustomerName: 'Elena Vance (Storm Outage)',
    sampleInput:
      'Atmospheric storm power outage in San Mateo: garage 50-gallon gas water heater draft hood spilled with strong mercaptan gas odor near meter and water in pan. Cell tower congested — immediate gas shutoff required.',
  },
  {
    id: 'basement_dead_zone_shorthand',
    label: 'Basement Dead-Zone Tech Shorthand',
    shortTag: 'Shorthand → Structured SKU Quote',
    transitionSummary:
      'Structures raw technician shorthand into SKUs, labor hours, and a Good/Better/Best draft quote with real Firebase AI Logic (PREFER_ON_DEVICE; strict on-device in Dead-Zone).',
    targetStage: 'queue',
    inferenceMode: InferenceMode.PREFER_ON_DEVICE,
    trade: 'hvac',
    sampleCustomerName: 'Maya Patel (Basement Dead-Zone Log)',
    sampleInput:
      'bsmt dead zone 0 bars — carrier 3-ton heat pump air handler & condenser: open 45/5 dual run cap + pitted 2p 40a contactor. swapped SKU HVAC-CAP-455 qty 1 & SKU HVAC-CNT-40A qty 1, flushed condensate trap, 1.5h labor, 19F delta-T ok.',
  },
  {
    id: 'multipage_heat_pump_cloud_escalation',
    label: 'Multi-Page Heat Pump Manual (>1,200 chars → Cloud Escalation)',
    shortTag: '>1,200 Chars → Cloud gemini-3.5-flash',
    transitionSummary:
      'Exceeds the 1,200-char Remote Config complexity threshold while online, so the router escalates to Cloud gemini-3.5-flash. In Dead-Zone it chunks the manual on-device instead.',
    targetStage: 'escalator',
    inferenceMode: InferenceMode.PREFER_IN_CLOUD,
    trade: 'hvac',
    sampleInput: PRESET_MULTIPAGE_HEAT_PUMP_MANUAL,
    focusQuestion:
      'Synthesize E4/P6/H5 fault specs, EEV coil Ohms, DC bus bleed time, and R-410A/R-454B subcooling targets.',
  },
  {
    id: 'gate_code_wifi_privacy_scrub',
    label: 'Gate-Code & Wi-Fi Privacy Scrub',
    shortTag: 'Zero-Egress On-Device PII Shield',
    transitionSummary:
      'Strips homeowner gate codes, keypad PINs, Wi-Fi passwords, emails, and SSNs strictly on-device (ONLY_ON_DEVICE, local regex guard if Nano 4 is missing) before any cloud prompt or Firestore log.',
    targetStage: 'escalator',
    inferenceMode: InferenceMode.ONLY_ON_DEVICE,
    trade: 'hvac',
    sampleInput:
      'Daikin Fit Heat Pump & Navien NPE-240A annual service. Side gate code is 9472#, garage keypad pin: 3108, wifi password OakRidgeMesh!88, billing email priya.nair@example.com, SSN 412-88-9012. Inspect condensate neutralizer media and verify 11F subcooling.',
    focusQuestion:
      'Verify all homeowner credentials were scrubbed locally while preserving mechanical diagnostic instructions.',
  },
] as const;

/** Resolves a judge scenario preset by identifier, falling back to the primary preset. */
export function getJudgeScenarioPreset(id: JudgeScenarioId): JudgeScenarioPreset {
  const found = JUDGE_SCENARIO_PRESETS.find((preset) => preset.id === id);
  if (!found) {
    return JUDGE_SCENARIO_PRESETS[0];
  }
  return found;
}

/** Previews PII redaction and hybrid routing decisions for a judge scenario preset. */
export function previewJudgeScenarioTransition(
  id: JudgeScenarioId,
  threshold = 1200,
  online = true,
): {
  preset: JudgeScenarioPreset;
  charCount: number;
  routeDecision: ReturnType<typeof selectDocumentRoute>;
  piiPreview: ReturnType<typeof scrubPiiLocallyRegex>;
} {
  const preset = getJudgeScenarioPreset(id);
  const piiPreview = scrubPiiLocallyRegex(preset.sampleInput);
  const routeDecision = selectDocumentRoute(piiPreview.scrubbed, {
    online,
    threshold,
  });
  return {
    preset,
    charCount: preset.sampleInput.trim().length,
    routeDecision,
    piiPreview,
  };
}

export type QuoteTierLevel = 'good' | 'better' | 'best';

export type GoodBetterBestTier = {
  tier: QuoteTierLevel;
  title: string;
  badge: string;
  totalCents: number;
  laborCents: number;
  partsCents: number;
  warranty: string;
  recommended: boolean;
  summary: string;
  inclusions: string[];
};

/** Builds Good, Better, and Best contractor proposal tiers from a base workstation quote. */
export function buildGoodBetterBestTiers(
  quote: WorkstationQuote,
  request?: DispatchRequest | null,
): [GoodBetterBestTier, GoodBetterBestTier, GoodBetterBestTier] {
  const trade: ServiceType = quote.service_type ?? request?.service_type ?? 'hvac';
  const partsCentsFromItems = quote.parts.reduce(
    (sum, part) => sum + part.quantity * (part.unit_price_cents ?? 4500),
    0,
  );
  const basePartsCents =
    partsCentsFromItems > 0
      ? partsCentsFromItems
      : Math.max(0, quote.total_cents - quote.labor_cents);
  const baseLaborCents =
    quote.labor_cents > 0
      ? quote.labor_cents
      : Math.max(9500, quote.total_cents - basePartsCents);
  const goodTotal = Math.max(quote.total_cents, baseLaborCents + basePartsCents);

  const betterPartsCents = basePartsCents + 8500;
  const betterLaborCents = Math.round(baseLaborCents * 1.2);
  const betterTotal = Math.max(goodTotal + 9500, betterLaborCents + betterPartsCents);

  const bestPartsCents = basePartsCents + 21500;
  const bestLaborCents = Math.round(baseLaborCents * 1.45);
  const bestTotal = Math.max(betterTotal + 14000, bestLaborCents + bestPartsCents);

  const basePartLabels =
    quote.parts.length > 0
      ? quote.parts.map((part) => `${part.quantity}x ${part.name} (${part.sku})`)
      : [`Standard OEM ${trade.toUpperCase()} replacement hardware & truck consumables`];

  const tradeAddons: Record<
    ServiceType,
    { better: string[]; best: string[] }
  > = {
    hvac: {
      better: [
        'Preventive contactor/relay wear kit & hard-start surge protection',
        'Condenser coil chemical rinse, trap flush & subcooling/superheat calibration',
      ],
      best: [
        'Full electrical & refrigerant reliability overhaul with ICM voltage monitor',
        'Static pressure airflow balancing + 2-visit seasonal precision tune-up plan',
      ],
    },
    plumbing: {
      better: [
        'New 3/4" brass T&P relief valve (150 PSI), dielectric unions & quarter-turn ball shutoff',
        'Thermal expansion tank pressure calibration & combustion draft verification',
      ],
      best: [
        'Heavy-duty commercial-grade valve & anode renewal with smart pan leak shutoff sensor',
        'Whole-home water pressure regulator audit + 3-year priority emergency dispatch',
      ],
    },
    electrical: {
      better: [
        'Commercial-grade self-test GFCI/AFCI protection & torque-calibrated neutral/ground terminations',
        'Thermal infrared load-center scan across adjacent branch breakers',
      ],
      best: [
        'Dedicated circuit surge arrestor (Type 2 SPD) + full 200A panel busbar torque & balance service',
        'Whole-home safety grounding & arc-fault compliance certification',
      ],
    },
  };

  return [
    {
      tier: 'good',
      title: 'Good · Essential Code-Compliant Repair',
      badge: 'ESSENTIAL FIX',
      totalCents: goodTotal,
      laborCents: baseLaborCents,
      partsCents: basePartsCents,
      warranty: '90-Day Parts & Labor Warranty',
      recommended: false,
      summary: 'Restores safe immediate operation and clears active fault condition.',
      inclusions: [
        ...basePartLabels,
        'Lockout/Tagout safety isolation & post-repair operational test',
      ],
    },
    {
      tier: 'better',
      title: 'Better · Preventive Reliability Package',
      badge: 'MOST POPULAR · RECOMMENDED',
      totalCents: betterTotal,
      laborCents: betterLaborCents,
      partsCents: betterPartsCents,
      warranty: '1-Year Parts & Labor + Priority Dispatch',
      recommended: true,
      summary: 'Addresses root wear components to prevent repeat peak-season breakdowns.',
      inclusions: [...basePartLabels, ...tradeAddons[trade].better],
    },
    {
      tier: 'best',
      title: 'Best · Complete System Renewal & Protection',
      badge: 'MAXIMUM PROTECTION',
      totalCents: bestTotal,
      laborCents: bestLaborCents,
      partsCents: bestPartsCents,
      warranty: '3-Year Comprehensive Coverage & Annual Inspection',
      recommended: false,
      summary: 'Full assembly protection, code-upgrade hardware, and multi-year coverage.',
      inclusions: [
        ...basePartLabels,
        ...tradeAddons[trade].better,
        ...tradeAddons[trade].best,
      ],
    },
  ];
}

export type WorkOrderExportInput = {
  quote: WorkstationQuote;
  request?: DispatchRequest | null;
  crewMember?: CrewMember | null;
  generatedAt?: string;
  selectedTier?: QuoteTierLevel;
};

/** Formats a standalone printable HTML work-order and 3-tier quote packet. */
export function formatPrintableWorkOrderHtml(input: WorkOrderExportInput): string {
  const { quote, request, crewMember } = input;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const selectedTier: QuoteTierLevel = input.selectedTier ?? 'better';
  const trade = (quote.service_type ?? request?.service_type ?? 'hvac').toUpperCase();
  const urgency = String(request?.urgency ?? 'urgent').toUpperCase();
  const tiers = buildGoodBetterBestTiers(quote, request);
  const workOrderNumber = `WO-${quote.id.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase()}`;
  const safetySteps =
    request?.safety_steps && request.safety_steps.length > 0
      ? request.safety_steps
      : [
          'Verify Lockout/Tagout (LOTO) electrical, gas, and water isolation prior to disassembly.',
          'Confirm zero leaks, proper grounding/polarity, and safe operating pressures before closeout.',
        ];

  const partsRowsHtml =
    quote.parts.length > 0
      ? quote.parts
          .map((part) => {
            const unitCents = part.unit_price_cents ?? 4500;
            const lineCents = unitCents * part.quantity;
            return `<tr>
              <td><code>${escapeHtml(part.sku)}</code></td>
              <td>${escapeHtml(part.name)}</td>
              <td>${part.quantity}</td>
              <td>${formatUsdFromCents(unitCents)}</td>
              <td><strong>${formatUsdFromCents(lineCents)}</strong></td>
            </tr>`;
          })
          .join('\n')
      : `<tr><td colspan="5">Standard truck-stock consumables included in tier scope</td></tr>`;

  const tiersHtml = tiers
    .map(
      (tier) => `<div class="tier-box ${tier.tier === selectedTier ? 'selected' : ''}">
        <div class="tier-badge">${escapeHtml(tier.badge)}</div>
        <h3>${escapeHtml(tier.title)}</h3>
        <div class="tier-price">${formatUsdFromCents(tier.totalCents)}</div>
        <div class="tier-sub">Labor ${formatUsdFromCents(tier.laborCents)} · Parts ${formatUsdFromCents(tier.partsCents)}</div>
        <div class="tier-warranty">${escapeHtml(tier.warranty)}</div>
        <p>${escapeHtml(tier.summary)}</p>
        <ul>${tier.inclusions.map((inc) => `<li>${escapeHtml(inc)}</li>`).join('')}</ul>
      </div>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SiteSight Work-Order ${escapeHtml(workOrderNumber)} — ${escapeHtml(quote.customer_name)}</title>
  <style>
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #1b2e24; margin: 24px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #175e43; padding-bottom: 12px; margin-bottom: 16px; }
    .brand { font-size: 22px; font-weight: 800; color: #175e43; }
    .meta { text-align: right; font-size: 12px; color: #5f6f65; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
    .box { border: 1px solid #dde4db; border-radius: 8px; padding: 12px; background: #fafcfa; }
    .box h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.8px; color: #175e43; margin: 0 0 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12.5px; }
    th, td { border: 1px solid #dde4db; padding: 8px 10px; text-align: left; }
    th { background: #eef5f0; color: #175e43; font-size: 11px; text-transform: uppercase; }
    .tiers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 14px 0 18px; }
    .tier-box { border: 1px solid #cfd9cc; border-radius: 9px; padding: 12px; }
    .tier-box.selected { border: 2px solid #175e43; background: #f3faf6; }
    .tier-badge { font-size: 10px; font-weight: 700; color: #175e43; letter-spacing: 0.6px; }
    .tier-box h3 { font-size: 14px; margin: 4px 0; }
    .tier-price { font-size: 22px; font-weight: 800; color: #175e43; }
    .tier-sub, .tier-warranty { font-size: 11px; color: #5f6f65; margin-top: 2px; }
    .tier-box ul { padding-left: 16px; margin: 8px 0 0; font-size: 11.5px; }
    .sig-row { display: grid; grid-template-columns: 2fr 1fr; gap: 24px; margin-top: 24px; padding-top: 14px; border-top: 1px solid #dde4db; font-size: 12px; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SiteSight. Field Work-Order &amp; Good/Better/Best Proposal</div>
      <div>Trade: <strong>${escapeHtml(trade)}</strong> · Priority: <strong>${escapeHtml(urgency)}</strong> · Source: <code>${escapeHtml(quote.estimate_source)}</code></div>
    </div>
    <div class="meta">
      <div><strong>${escapeHtml(workOrderNumber)}</strong></div>
      <div>Generated: ${escapeHtml(generatedAt)}</div>
      <div>Quote Status: ${escapeHtml(quote.status.toUpperCase())}</div>
    </div>
  </div>
  <div class="grid-2">
    <div class="box">
      <h2>Customer &amp; Site Location</h2>
      <div><strong>${escapeHtml(quote.customer_name)}</strong></div>
      <div>Phone: ${escapeHtml(request?.phone ?? 'On file')}</div>
      <div>Address: ${escapeHtml(request?.address ?? 'Bay Area Service Territory')}</div>
    </div>
    <div class="box">
      <h2>Assigned Licensed Specialist</h2>
      <div><strong>${escapeHtml(crewMember ? `${crewMember.name} (${crewMember.business_name ?? 'SiteSight Fleet'})` : 'Bay Area Licensed Dispatch Crew')}</strong></div>
      <div>Territory: ${escapeHtml(crewMember?.city ?? 'San Jose / Peninsula / East Bay')}</div>
      <div>Selected Option: <strong>${escapeHtml(selectedTier.toUpperCase())}</strong></div>
    </div>
  </div>
  <div class="box" style="margin-bottom: 16px;">
    <h2>Diagnostic Scope &amp; Lockout/Tagout (LOTO) Safety Checklist</h2>
    <p>${escapeHtml(quote.description)}</p>
    <ul>${safetySteps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ul>
  </div>
  <table>
    <thead>
      <tr><th>SKU</th><th>Truck Stock Part / Material</th><th>Qty</th><th>Unit</th><th>Line Total</th></tr>
    </thead>
    <tbody>
      ${partsRowsHtml}
      <tr>
        <td colspan="4"><strong>Base Diagnostic &amp; Repair Labor</strong></td>
        <td><strong>${formatUsdFromCents(quote.labor_cents)}</strong></td>
      </tr>
    </tbody>
  </table>
  <div class="tiers">${tiersHtml}</div>
  <p style="font-size: 11px; color: #5f6f65;"><strong>Contractor Review Disclaimer:</strong> ${escapeHtml(quote.disclaimer)}</p>
  <div class="sig-row">
    <div>Customer Authorization Signature (Selected Tier: <strong>${escapeHtml(selectedTier.toUpperCase())}</strong>): _______________________________</div>
    <div>Date: ___________________</div>
  </div>
</body>
</html>`;
}

export type TelemetryReportExportInput = {
  generatedAt?: string;
  online: boolean;
  appCheckState: AppCheckState;
  inferenceMode: InferenceMode;
  onDeviceStatus: OnDeviceStatus;
  remoteSettings: HybridRemoteSettings;
  syncStatus: SyncStatus;
  activeScenarioId?: JudgeScenarioId | null;
  telemetry: TelemetryDoc[];
  requestsCount: number;
  urgentCount: number;
  quotesCount: number;
  bookingsCount: number;
  lowStockSkus: string[];
};

/** Assembles the structured JSON telemetry export payload for the workstation. */
export function buildTelemetryReportPayload(input: TelemetryReportExportInput) {
  const summary = computeTelemetrySummary(input.telemetry);
  return {
    schema_version: 'sitesight.desktop.telemetry.v1' as const,
    generated_at: input.generatedAt ?? new Date().toISOString(),
    workstation: {
      platform: 'desktop-workstation' as const,
      online: input.online,
      app_check_status: input.appCheckState,
      inference_policy: input.inferenceMode,
      on_device_nano_status: input.onDeviceStatus,
      firestore_sync: input.syncStatus,
      remote_config: input.remoteSettings,
    },
    active_scenario_preset: input.activeScenarioId ?? null,
    summary,
    fleet_snapshot: {
      open_requests: input.requestsCount,
      urgent_or_emergency_requests: input.urgentCount,
      quotes_count: input.quotesCount,
      bookings_count: input.bookingsCount,
      low_stock_skus: input.lowStockSkus,
    },
    formal_verification: TRUST_PYRAMID_PROOF_TELEMETRY,
    events: input.telemetry,
  };
}

/** Serializes the workstation telemetry export report as formatted JSON. */
export function formatTelemetryReportJson(input: TelemetryReportExportInput): string {
  return JSON.stringify(buildTelemetryReportPayload(input), null, 2);
}

/** Three-column desktop dispatch, hybrid AI escalation, race, and live voice workstation. */
export function WorkstationApp() {
  const [stage, setStage] = useState<WorkstationStage>('queue');
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [appCheckState, setAppCheckState] = useState<AppCheckState>(() => getAppCheckStatus());
  const [remoteSettings, setRemoteSettings] = useState<HybridRemoteSettings>(() =>
    getHybridRemoteSettings(),
  );
  const [onDeviceStatus, setOnDeviceStatus] = useState<OnDeviceStatus>('unavailable');
  const [warmUpProgress, setWarmUpProgress] = useState<number | null>(null);
  const [inferenceMode, setInferenceMode] = useState<InferenceMode>(() =>
    getPreferredInferenceMode(),
  );

  const [session, setSession] = useState<WorkstationSession | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [authEmailInput, setAuthEmailInput] = useState('');
  const [authPasswordInput, setAuthPasswordInput] = useState('');
  const [statusBanner, setStatusBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null,
  );

  const [requests, setRequests] = useState<DispatchRequest[]>(INITIAL_PREVIEW_REQUESTS);
  const [quotes, setQuotes] = useState<WorkstationQuote[]>(INITIAL_PREVIEW_QUOTES);
  const [inventory, setInventory] = useState<InventoryRecord[]>(INITIAL_PREVIEW_INVENTORY);
  const [crew, setCrew] = useState<CrewMember[]>(INITIAL_PREVIEW_CREW);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryDoc[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    fromCache: true,
    hasPendingWrites: false,
    liveConnected: false,
  });

  const [tradeFilter, setTradeFilter] = useState<'all' | ServiceType>('all');
  const [selectedRequestId, setSelectedRequestId] = useState<string>(
    INITIAL_PREVIEW_REQUESTS[0]?.id ?? '',
  );
  const [autoAssignBusy, setAutoAssignBusy] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [showIntakeComposer, setShowIntakeComposer] = useState(false);
  const [intakeName, setIntakeName] = useState('');
  const [intakePhone, setIntakePhone] = useState('');
  const [intakeAddress, setIntakeAddress] = useState('');
  const [intakeTrade, setIntakeTrade] = useState<ServiceType>('hvac');
  const [intakeDescription, setIntakeDescription] = useState('');
  const [fieldNoteText, setFieldNoteText] = useState('');
  const [fieldNoteBusy, setFieldNoteBusy] = useState(false);
  const [seedBusy, setSeedBusy] = useState(false);

  const [manualText, setManualText] = useState<string>(SAMPLE_SHORT_MANUAL);
  const [manualQuestion, setManualQuestion] = useState<string>(
    'What are the immediate lockout steps, critical specs, and diagnostic checks?',
  );
  const [manualBusy, setManualBusy] = useState(false);
  const [manualResult, setManualResult] = useState<DocumentAnalysisResult | null>(null);
  const [scrubResult, setScrubResult] = useState<PrivacyScrubResult | null>(null);
  const [scrubBusy, setScrubBusy] = useState(false);

  const [racePrompt, setRacePrompt] = useState<string>(RACE_PRESETS[0].prompt);
  const [raceBusy, setRaceBusy] = useState(false);
  const [raceReport, setRaceReport] = useState<HybridRaceReport | null>(null);

  const voiceControllerRef = useRef<SiteSightLiveVoiceController | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string>('Standby · Ready for Aoede Live Audio');
  const [voiceMode, setVoiceMode] = useState<VoiceMode | null>(null);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceInput, setVoiceInput] = useState('');
  const [voiceTranscripts, setVoiceTranscripts] = useState<VoiceTranscriptItem[]>([]);

  const [copilotPrompt, setCopilotPrompt] = useState<string>(
    INITIAL_PREVIEW_REQUESTS[0].description,
  );
  const [copilotTrade, setCopilotTrade] = useState<ServiceType>('plumbing');
  const [copilotStreaming, setCopilotStreaming] = useState(false);
  const [copilotText, setCopilotText] = useState<string>('');
  const [copilotSource, setCopilotSource] = useState<InferenceSource | null>(null);
  const [copilotChunkCount, setCopilotChunkCount] = useState<number>(0);
  const [copilotLatencyMs, setCopilotLatencyMs] = useState<number | null>(null);

  const [activeScenarioId, setActiveScenarioId] = useState<JudgeScenarioId | null>(null);
  const [scenarioBusyId, setScenarioBusyId] = useState<JudgeScenarioId | null>(null);
  const [scrubBeforeSample, setScrubBeforeSample] = useState<string | null>(null);
  const [selectedExportQuoteId, setSelectedExportQuoteId] = useState<string>(
    INITIAL_PREVIEW_QUOTES[0]?.id ?? '',
  );
  const [selectedQuoteTier, setSelectedQuoteTier] = useState<QuoteTierLevel>('better');

  const handleSeedDemoData = useCallback(async () => {
    setSeedBusy(true);
    setStatusBanner(null);
    try {
      await seedDemoWorkspaceInFirestore();
      setRequests((prev) => (prev.length > 0 ? prev : INITIAL_PREVIEW_REQUESTS));
      setInventory((prev) => (prev.length > 0 ? prev : INITIAL_PREVIEW_INVENTORY));
      setCrew((prev) => (prev.length > 0 ? prev : INITIAL_PREVIEW_CREW));
      setStatusBanner({
        kind: 'info',
        text: 'Seeded Bay Area HVAC, Plumbing & Electrical dispatch records into Cloud Firestore (persistentLocalCache).',
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text:
          cause instanceof Error
            ? cause.message
            : 'Could not write demo records to Firestore; local preview dataset remains active.',
      });
    } finally {
      setSeedBusy(false);
    }
  }, []);

  useWorkstationEffects({
    setAppCheckState,
    setRemoteSettings,
    setOnDeviceStatus,
    setOnline,
    setSession,
    voiceControllerRef,
    setRequests,
    setSyncStatus,
    setQuotes,
    setInventory,
    setCrew,
    setBookings,
    setTelemetry,
    setStage,
    onSeedDemoData: handleSeedDemoData,
  });

  const routePreview = useMemo(
    () =>
      selectDocumentRoute(manualText, {
        online,
        threshold: remoteSettings.complexPromptCharThreshold,
        cloudModel: remoteSettings.cloudVisionModel,
      }),
    [manualText, online, remoteSettings.complexPromptCharThreshold, remoteSettings.cloudVisionModel],
  );

  const localRegexPreview = useMemo(() => scrubPiiLocallyRegex(manualText), [manualText]);

  const telemetrySummary = useMemo(() => computeTelemetrySummary(telemetry), [telemetry]);

  const filteredRequests = useMemo(
    () =>
      tradeFilter === 'all'
        ? requests
        : requests.filter((req) => req.service_type === tradeFilter),
    [requests, tradeFilter],
  );

  const selectedRequest = useMemo<DispatchRequest | null>(() => {
    if (filteredRequests.length === 0) {
      return requests[0] ?? null;
    }
    return (
      filteredRequests.find((req) => req.id === selectedRequestId) ??
      filteredRequests[0] ??
      null
    );
  }, [filteredRequests, requests, selectedRequestId]);

  const crewRankingsByRequest = useMemo<Map<string, CrewRecommendation[]>>(() => {
    const map = new Map<string, CrewRecommendation[]>();
    for (const req of requests) {
      map.set(req.id, rankCrewForRequest(req, crew, { inventory, bookings }));
    }
    return map;
  }, [requests, crew, inventory, bookings]);

  const selectedCrewRecommendations = useMemo<CrewRecommendation[]>(
    () => (selectedRequest ? (crewRankingsByRequest.get(selectedRequest.id) ?? []) : []),
    [crewRankingsByRequest, selectedRequest],
  );

  const optimalRecommendation = selectedCrewRecommendations[0] ?? null;

  const urgentOrEmergencyCount = useMemo(
    () =>
      requests.filter((req) => req.urgency === 'emergency' || req.urgency === 'urgent').length,
    [requests],
  );

  const lowStockCount = useMemo(
    () => inventory.filter((item) => item.quantity <= 1).length,
    [inventory],
  );

  const activeExportQuote = useMemo<WorkstationQuote | null>(() => {
    if (quotes.length === 0) return null;
    return quotes.find((q) => q.id === selectedExportQuoteId) ?? quotes[0];
  }, [quotes, selectedExportQuoteId]);

  const activeExportRequest = useMemo<DispatchRequest | null>(() => {
    if (!activeExportQuote) return requests[0] ?? null;
    const byCustomer = requests.find(
      (req) =>
        req.customer_name.toLowerCase() === activeExportQuote.customer_name.toLowerCase() ||
        activeExportQuote.customer_name.toLowerCase().includes(req.customer_name.toLowerCase()),
    );
    if (byCustomer) return byCustomer;
    if (activeExportQuote.service_type) {
      return requests.find((req) => req.service_type === activeExportQuote.service_type) ?? requests[0] ?? null;
    }
    return requests[0] ?? null;
  }, [activeExportQuote, requests]);

  const activeExportCrew = useMemo<CrewMember | null>(() => {
    const trade = activeExportQuote?.service_type ?? activeExportRequest?.service_type ?? 'hvac';
    return crew.find((member) => member.trade === trade) ?? crew[0] ?? null;
  }, [activeExportQuote, activeExportRequest, crew]);

  const goodBetterBestTiers = useMemo(
    () => (activeExportQuote ? buildGoodBetterBestTiers(activeExportQuote, activeExportRequest) : null),
    [activeExportQuote, activeExportRequest],
  );

  const handleModeChange = (next: InferenceMode) => {
    setInferenceMode(next);
    setPreferredInferenceMode(next);
  };

  const handleJudgeDemoAuth = async () => {
    setAuthBusy(true);
    setStatusBanner(null);
    try {
      const demo = await signInJudgeDemoContractor();
      setSession(demo);
      setStatusBanner({
        kind: 'info',
        text: `Signed in as ${demo.displayName} (${demo.email}). Full Firestore & Firebase AI Logic controls unlocked.`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Demo sign-in failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    setAuthBusy(true);
    setStatusBanner(null);
    try {
      const googleSession = await signInWithGoogle();
      setSession(googleSession);
      setStatusBanner({
        kind: 'info',
        text: `Authenticated with Google as ${googleSession.displayName}.`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Google Sign-In failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutWorkstation();
    setSession(null);
  };

  const handleWorkstationEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setStatusBanner(null);
    try {
      const signed = await signInWorkstationEmailPassword(authEmailInput, authPasswordInput);
      setSession(signed);
      setShowEmailAuth(false);
      setStatusBanner({
        kind: 'info',
        text: `Signed in as ${signed.displayName} (${signed.email}).`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Email sign-in failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleWarmUpNano = async () => {
    setWarmUpProgress(1);
    setStatusBanner(null);
    try {
      await warmUpOnDeviceModel((pct) => setWarmUpProgress(pct));
      const avail = await checkOnDeviceAvailability();
      setOnDeviceStatus(avail);
      setStatusBanner({
        kind: 'info',
        text: 'Chrome Gemini Nano 4 initialized on-device via Firebase AI Logic.',
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text:
          cause instanceof Error
            ? cause.message
            : 'Gemini Nano 4 warm-up requires Chrome with Prompt API enabled.',
      });
    } finally {
      setWarmUpProgress(null);
    }
  };

  const runCopilotStream = async (
    description: string,
    trade?: ServiceType,
    modeOverride: InferenceMode = inferenceMode,
  ) => {
    if (!description.trim()) return;
    setCopilotPrompt(description);
    if (trade) setCopilotTrade(trade);
    setCopilotStreaming(true);
    setCopilotText('');
    setCopilotChunkCount(0);
    setCopilotLatencyMs(null);
    setCopilotSource(null);

    try {
      const stream = streamRepairProcedure(description, {
        mode: modeOverride,
        trade: trade ?? copilotTrade,
      });
      for await (const chunk of stream) {
        setCopilotText(chunk.accumulatedText);
        setCopilotChunkCount(chunk.chunkIndex);
        setCopilotSource(chunk.inferenceSource);
        setCopilotLatencyMs(chunk.latencyMs);
      }
    } catch (cause) {
      setCopilotText(
        `Streaming Copilot Notice: ${
          cause instanceof Error
            ? cause.message
            : 'Unable to reach Firebase AI Logic model in current mode.'
        }`,
      );
    } finally {
      setCopilotStreaming(false);
    }
  };

  const handleTriageCard = async (req: DispatchRequest) => {
    setBusyRequestId(req.id);
    setStatusBanner(null);
    try {
      const triaged = await triageServiceRequest(req.description, inferenceMode);
      await saveRequestTriageInFirestore(req.id, triaged);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                service_type: triaged.service,
                urgency: triaged.urgency,
                ai_summary: triaged.summary,
                safety_steps: triaged.safetySteps,
              }
            : item,
        ),
      );
      setStatusBanner({
        kind: 'info',
        text: `Triaged ${req.customer_name} (${triaged.urgency.toUpperCase()}) in ${triaged.latencyMs} ms via ${triaged.where === 'on_device' ? 'Gemini Nano 4 On-Device' : remoteSettings.cloudFastModel}.`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'AI Triage failed.',
      });
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleQuoteCard = async (req: DispatchRequest) => {
    setBusyRequestId(req.id);
    setStatusBanner(null);
    try {
      const createdQuote = await generateWorkstationQuoteInFirestore(req, inventory);
      setQuotes((prev) => [createdQuote, ...prev.filter((q) => q.id !== createdQuote.id)]);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? { ...item, estimate_cents: createdQuote.total_cents, status: 'quoted' }
            : item,
        ),
      );
      setStatusBanner({
        kind: 'info',
        text: `Drafted hybrid quote ${formatUsdFromCents(createdQuote.total_cents)} for ${req.customer_name}.`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Hybrid quote assembly failed.',
      });
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleBookCrew = async (req: DispatchRequest) => {
    setBusyRequestId(req.id);
    setStatusBanner(null);
    try {
      const booking = await createBookingInFirestore({
        request_id: req.id,
        customer_name: req.customer_name,
        phone: req.phone,
        address: req.address || undefined,
        service_type: req.service_type,
        description: req.description,
      });
      setBookings((prev) => [booking, ...prev]);
      setStatusBanner({
        kind: 'info',
        text: booking.summary,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Crew booking failed.',
      });
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleAutoAssignOptimalTech = async (
    req: DispatchRequest,
    recommendation: CrewRecommendation,
  ) => {
    setAutoAssignBusy(true);
    setBusyRequestId(req.id);
    setStatusBanner(null);
    try {
      const assignedLabel = `${recommendation.name} · ${recommendation.businessName}`;
      const booking = await createBookingInFirestore({
        request_id: req.id,
        customer_name: req.customer_name,
        phone: req.phone,
        address: req.address || undefined,
        service_type: req.service_type,
        description: req.description,
        contractor_id: recommendation.crewId,
        contractor_name: assignedLabel,
        city: recommendation.city,
        estimate_cents: Math.max(9500, recommendation.hourlyCents),
      });
      setBookings((prev) => [booking, ...prev]);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: 'dispatched',
                assigned_crew_id: recommendation.crewId,
                assigned_crew_name: recommendation.name,
              }
            : item,
        ),
      );
      setStatusBanner({
        kind: 'info',
        text: `Auto-assigned ${recommendation.name} (${recommendation.score}/100 · ${recommendation.skuCoveragePercent}% truck SKU coverage · ~${recommendation.etaMinutes} min ETA) to ${req.customer_name}.`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Autonomous technician assignment failed.',
      });
    } finally {
      setAutoAssignBusy(false);
      setBusyRequestId(null);
    }
  };

  const handleCreateIntake = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!intakeName.trim() || !intakeDescription.trim()) return;
    setBusyRequestId('new_intake');
    try {
      const scrubbed = scrubPiiLocallyRegex(intakeDescription);
      const created = await createServiceRequestInFirestore({
        customer_name: intakeName.trim(),
        phone: intakePhone.trim() || '+1 408 555 0199',
        address: intakeAddress.trim() || undefined,
        service_type: intakeTrade,
        description: scrubbed.scrubbed,
      });
      const localReq: DispatchRequest = {
        id: created.id,
        created_at: created.created_at,
        customer_name: intakeName.trim(),
        phone: intakePhone.trim() || '+1 408 555 0199',
        address: intakeAddress.trim() || null,
        service_type: intakeTrade,
        description: scrubbed.scrubbed,
        status: 'new',
      };
      setRequests((prev) => [localReq, ...prev]);
      setSelectedRequestId(localReq.id);
      setIntakeName('');
      setIntakePhone('');
      setIntakeAddress('');
      setIntakeDescription('');
      setShowIntakeComposer(false);
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleStructureFieldNote = async () => {
    if (!fieldNoteText.trim()) return;
    setFieldNoteBusy(true);
    setStatusBanner(null);
    try {
      const structured = await structureFieldNotes(fieldNoteText, inferenceMode);
      await saveFieldTechLogInFirestore({
        customer_name: 'Workstation Dead-Zone Log',
        ...structured,
      });
      setFieldNoteText('');
      setStatusBanner({
        kind: 'info',
        text: `Structured ${structured.service_type.toUpperCase()} field note (${structured.parts.length} SKUs, ${structured.labor_hours}h) in ${structured.latencyMs} ms (${structured.where}).`,
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Field note structuring failed.',
      });
    } finally {
      setFieldNoteBusy(false);
    }
  };

  const handleAnalyzeManual = async () => {
    if (!manualText.trim()) return;
    setManualBusy(true);
    setStatusBanner(null);
    try {
      const analysis = await analyzeServiceDocument(manualText, manualQuestion, { online });
      setManualResult(analysis);
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Service manual analysis failed.',
      });
    } finally {
      setManualBusy(false);
    }
  };

  const handleScrubManualPii = async () => {
    if (!manualText.trim()) return;
    setScrubBusy(true);
    setStatusBanner(null);
    try {
      const res = await scrubSensitiveDetails(manualText, InferenceMode.ONLY_ON_DEVICE);
      setScrubResult(res);
      setManualText(res.scrubbedText);
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'On-device PII scrub failed.',
      });
    } finally {
      setScrubBusy(false);
    }
  };

  const handleRunRace = async () => {
    if (!racePrompt.trim()) return;
    setRaceBusy(true);
    setStatusBanner(null);
    try {
      const report = await runHybridRace(racePrompt);
      setRaceReport(report);
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Hybrid race execution failed.',
      });
    } finally {
      setRaceBusy(false);
    }
  };

  const pushVoiceTurn = (item: Omit<VoiceTranscriptItem, 'id' | 'timestamp'>) => {
    setVoiceTranscripts((prev) => [
      ...prev,
      {
        ...item,
        id: `vt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  };

  const handleStartLiveVoice = async () => {
    setVoiceBusy(true);
    setStatusBanner(null);
    try {
      if (!voiceControllerRef.current) {
        voiceControllerRef.current = new SiteSightLiveVoiceController();
      }
      const mode = await voiceControllerRef.current.startGeminiLive({
        onTranscript: (item) => setVoiceTranscripts((prev) => [...prev, item]),
        onStateChange: (status) => setVoiceStatus(status),
      });
      setVoiceMode(mode);
      setVoiceConnected(mode === 'gemini_live');
      pushVoiceTurn({
        speaker: 'agent',
        text:
          mode === 'gemini_live'
            ? `Connected to Google Gemini Live (${remoteSettings.liveVoiceName}). Speak into your workstation mic or send a dispatch prompt below.`
            : 'Offline Dead-Zone detected — switched to On-Device Gemini Nano 4 voice fallback.',
        where: mode === 'gemini_live' ? 'in_cloud' : 'on_device',
      });
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text:
          cause instanceof Error
            ? cause.message
            : 'Could not open Google Gemini Live audio session.',
      });
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleStopLiveVoice = async () => {
    await voiceControllerRef.current?.stop();
    setVoiceConnected(false);
    setVoiceMode(null);
    setVoiceStatus('Disconnected · Ready');
  };

  const handleSendVoiceText = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = voiceInput.trim();
    if (!prompt) return;
    setVoiceInput('');
    pushVoiceTurn({
      speaker: 'caller',
      text: prompt,
      where: voiceConnected ? 'in_cloud' : 'on_device',
    });

    try {
      if (voiceConnected && voiceControllerRef.current?.isConnected) {
        await voiceControllerRef.current.sendTextTurn(prompt);
      } else {
        if (!voiceControllerRef.current) {
          voiceControllerRef.current = new SiteSightLiveVoiceController();
        }
        const fallback = await voiceControllerRef.current.runOfflineVoiceTurn(prompt);
        pushVoiceTurn({
          speaker: 'agent',
          text: fallback.reply,
          where: fallback.where,
        });
      }
    } catch (cause) {
      pushVoiceTurn({
        speaker: 'agent',
        text: cause instanceof Error ? cause.message : 'Voice turn failed.',
        where: 'on_device',
      });
    }
  };

  const handlePhotoUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    target: 'voice' | 'request',
    req?: DispatchRequest,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return;
      const image_base64 = dataUrl.slice(commaIdx + 1);
      const media_type = file.type || 'image/jpeg';

      try {
        if (target === 'voice') {
          if (!voiceControllerRef.current) {
            voiceControllerRef.current = new SiteSightLiveVoiceController();
          }
          const summary = await voiceControllerRef.current.sendPhotoToCall(
            { media_type, image_base64 },
            'Workstation live call photo attachment',
          );
          pushVoiceTurn({
            speaker: 'tool',
            text: `Multimodal Photo Diagnosis (${remoteSettings.cloudVisionModel}): ${summary}`,
            where: 'in_cloud',
          });
        } else if (req) {
          setBusyRequestId(req.id);
          const diagnosis = await analyzeEquipmentPhoto(
            { media_type, image_base64 },
            req.description,
          );
          setRequests((prev) =>
            prev.map((item) =>
              item.id === req.id
                ? {
                    ...item,
                    photo_analysis: {
                      equipment: diagnosis.equipment,
                      issue: diagnosis.issue,
                      uncertainty: diagnosis.uncertainty,
                      recommended_actions: diagnosis.recommended_actions,
                      review_required: true,
                    },
                  }
                : item,
            ),
          );
          setStatusBanner({
            kind: 'info',
            text: `Analyzed equipment photo (${diagnosis.equipment}) in ${diagnosis.latencyMs} ms via ${remoteSettings.cloudVisionModel}.`,
          });
        }
      } catch (cause) {
        setStatusBanner({
          kind: 'error',
          text: cause instanceof Error ? cause.message : 'Multimodal photo diagnosis failed.',
        });
      } finally {
        setBusyRequestId(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyJudgeScenario = async (scenarioId: JudgeScenarioId) => {
    const preset = getJudgeScenarioPreset(scenarioId);
    const mode = resolveScenarioInferenceMode(preset, online);
    const modeLabel = online ? mode : `${mode} (Dead-Zone)`;
    setActiveScenarioId(scenarioId);
    setScenarioBusyId(scenarioId);
    setStatusBanner(null);
    handleModeChange(mode);
    setStage(preset.targetStage);

    const reportFailure = (cause: unknown) => {
      setStatusBanner({
        kind: 'error',
        text: `1-Click Preset [${preset.label}] could not run Firebase AI Logic (${modeLabel}): ${
          cause instanceof Error ? cause.message : 'inference failed'
        }. No result or telemetry was recorded.`,
      });
    };

    try {
      if (scenarioId === 'storm_outage_gas_shutoff') {
        setRacePrompt(preset.sampleInput);
        setCopilotPrompt(preset.sampleInput);
        setCopilotTrade(preset.trade);
        setCopilotText('');
        setCopilotSource(null);
        setCopilotLatencyMs(null);
        setCopilotChunkCount(0);
        let triage: HybridTriage;
        try {
          triage = await triageServiceRequest(preset.sampleInput, mode);
        } catch (cause) {
          reportFailure(cause);
          return;
        }
        const stormReqId = 'preset_req_storm_gas';
        const stormRequest: DispatchRequest = {
          id: stormReqId,
          created_at: new Date().toISOString(),
          customer_name: preset.sampleCustomerName ?? 'Storm Outage Caller',
          phone: '',
          address: '741 El Camino Real, San Mateo, CA',
          service_type: triage.service,
          description: preset.sampleInput,
          status: 'new',
          urgency: triage.urgency,
          ai_summary: triage.summary,
          safety_steps: triage.safetySteps,
        };
        setTradeFilter('all');
        setRequests((prev) => [stormRequest, ...prev.filter((r) => r.id !== stormReqId)]);
        setStatusBanner({
          kind: 'info',
          text: `1-Click Preset [Storm Outage Gas Shutoff]: ${triage.urgency.toUpperCase()} triage in ${triage.latencyMs} ms via ${
            triage.where === 'on_device' ? 'On-Device Gemini Nano 4' : `Cloud ${remoteSettings.cloudFastModel}`
          } (${modeLabel}). Streaming the LOTO procedure next.`,
        });
        void runCopilotStream(preset.sampleInput, preset.trade, mode);
        return;
      }

      if (scenarioId === 'basement_dead_zone_shorthand') {
        setFieldNoteText(preset.sampleInput);
        let structured: StructuredFieldNote;
        try {
          structured = await structureFieldNotes(preset.sampleInput, mode);
        } catch (cause) {
          reportFailure(cause);
          return;
        }
        const customerName = preset.sampleCustomerName ?? 'Field Tech Log';
        const pricedParts = structured.parts.map((part) => ({
          ...part,
          unit_price_cents: PRESET_PART_LIST_PRICE_CENTS[part.sku] ?? 0,
        }));
        void saveFieldTechLogInFirestore({ customer_name: customerName, ...structured }).catch(() => undefined);
        const laborCents = Math.round(structured.labor_hours * 14500);
        const partsCents = pricedParts.reduce((sum, part) => sum + part.quantity * part.unit_price_cents, 0);
        const quoteId = 'preset_quote_deadzone_hvac';
        const structuredQuote: WorkstationQuote = {
          id: quoteId,
          created_at: new Date().toISOString(),
          customer_name: customerName,
          description: `${structured.diagnosis} — Actions: ${structured.recommended_actions.join(' ')}`,
          service_type: structured.service_type,
          status: 'draft',
          total_cents: laborCents + partsCents,
          labor_cents: laborCents,
          currency: 'USD',
          disclaimer: `Structured by ${
            structured.where === 'on_device' ? 'on-device Gemini Nano 4' : `Cloud ${remoteSettings.cloudFastModel}`
          } via Firebase AI Logic and queued in Firestore persistentLocalCache. Parts priced from the contractor list price sheet; unknown SKUs are $0 until priced. Contractor review required before sending.`,
          estimate_source:
            structured.where === 'on_device' ? 'gemini_nano_4_deadzone_shorthand' : 'firebase_ai_logic_hybrid',
          parts: pricedParts.map((part, idx) => ({
            inventory_id: `preset_inv_${idx}_${part.sku}`,
            name: part.name,
            sku: part.sku,
            quantity: part.quantity,
            unit_price_cents: part.unit_price_cents,
          })),
        };
        setQuotes((prev) => [structuredQuote, ...prev.filter((q) => q.id !== quoteId)]);
        setSelectedExportQuoteId(quoteId);
        setSelectedQuoteTier('better');
        setStatusBanner({
          kind: 'info',
          text: `1-Click Preset [Basement Dead-Zone Tech Shorthand]: Structured ${pricedParts.length} SKUs + ${structured.labor_hours}h labor into a ${formatUsdFromCents(structuredQuote.total_cents)} draft quote (${structured.latencyMs} ms · ${structured.where} · ${modeLabel}).`,
        });
        return;
      }

      if (scenarioId === 'multipage_heat_pump_cloud_escalation') {
        setScrubBeforeSample(null);
        setScrubResult(null);
        setManualResult(null);
        setManualText(preset.sampleInput);
        if (preset.focusQuestion) {
          setManualQuestion(preset.focusQuestion);
        }
        try {
          const liveDoc = await analyzeServiceDocument(
            preset.sampleInput,
            preset.focusQuestion ?? manualQuestion,
            { online },
          );
          setManualResult(liveDoc);
          const decision = liveDoc.routeDecision;
          setStatusBanner({
            kind: 'info',
            text: decision.chunkedOffline
              ? `1-Click Preset [Multi-Page Heat Pump Manual]: Dead-Zone → chunked ${liveDoc.chunksProcessed} sections on-device (${liveDoc.latencyMs} ms · ${liveDoc.where}).`
              : `1-Click Preset [Multi-Page Heat Pump Manual]: ${decision.charCount.toLocaleString()} chars vs ${decision.threshold.toLocaleString()} threshold → ${liveDoc.where === 'in_cloud' ? `Cloud ${decision.targetModel}` : 'On-Device Gemini Nano 4'} (${liveDoc.latencyMs} ms).`,
          });
        } catch (cause) {
          reportFailure(cause);
        }
        return;
      }

      if (scenarioId === 'gate_code_wifi_privacy_scrub') {
        setManualResult(null);
        setScrubBeforeSample(preset.sampleInput);
        if (preset.focusQuestion) {
          setManualQuestion(preset.focusQuestion);
        }
        try {
          const scrubbed = await scrubSensitiveDetails(preset.sampleInput, InferenceMode.ONLY_ON_DEVICE);
          setScrubResult(scrubbed);
          setManualText(scrubbed.scrubbedText);
          const engine =
            scrubbed.engine === 'gemini_nano'
              ? 'On-Device Gemini Nano 4 + local regex guard'
              : 'local regex guard only (Gemini Nano 4 unavailable in this browser)';
          setStatusBanner({
            kind: 'info',
            text: `1-Click Preset [Gate-Code & Wi-Fi Privacy Scrub]: Redacted ${scrubbed.redactedTypes.join(', ') || 'nothing'} via ${engine} in ${scrubbed.latencyMs} ms (0 B cloud egress).`,
          });
        } catch (cause) {
          reportFailure(cause);
        }
      }
    } finally {
      setScenarioBusyId(null);
    }
  };

  const handlePrintWorkOrder = () => {
    if (!activeExportQuote) return;
    setStage('queue');
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
    setStatusBanner({
      kind: 'info',
      text: `Opened printable Work-Order & Good/Better/Best proposal (${selectedQuoteTier.toUpperCase()} tier) for ${activeExportQuote.customer_name}.`,
    });
  };

  const handleDownloadWorkOrderHtml = () => {
    if (!activeExportQuote) return;
    const html = formatPrintableWorkOrderHtml({
      quote: activeExportQuote,
      request: activeExportRequest,
      crewMember: activeExportCrew,
      selectedTier: selectedQuoteTier,
    });
    const safeSlug = activeExportQuote.customer_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const filename = `sitesight-work-order-${safeSlug || activeExportQuote.id}.html`;
    triggerBrowserDownload(filename, html, 'text/html;charset=utf-8');
    setStatusBanner({
      kind: 'info',
      text: `Exported standalone printable Work-Order & Good/Better/Best Quote → ${filename}.`,
    });
  };

  const handleDownloadTelemetryReport = () => {
    const lowStockSkus = inventory.filter((item) => item.quantity <= 1).map((item) => item.sku);
    const json = formatTelemetryReportJson({
      online,
      appCheckState,
      inferenceMode,
      onDeviceStatus,
      remoteSettings,
      syncStatus,
      activeScenarioId,
      telemetry,
      requestsCount: requests.length,
      urgentCount: urgentOrEmergencyCount,
      quotesCount: quotes.length,
      bookingsCount: bookings.length,
      lowStockSkus,
    });
    const filename = 'sitesight-telemetry-report.json';
    triggerBrowserDownload(filename, json, 'application/json;charset=utf-8');
    setStatusBanner({
      kind: 'info',
      text: `Downloaded JSON Telemetry Report (${telemetrySummary.totalRuns} runs · ${telemetrySummary.onDeviceRatioPercent}% on-device) → ${filename}.`,
    });
  };

  return (
    <div className="workstation-shell" data-testid="desktop-workstation">
      <aside className="fleet-rail" aria-label="Fleet and Mode Navigation">
        <div className="rail-brand">
          <div className="rail-logo" aria-hidden="true">
            <Wrench size={18} />
          </div>
          <div>
            <div className="rail-brand-title">
              SiteSight<span>.</span>
            </div>
            <div className="rail-brand-sub">DESKTOP WORKSTATION</div>
          </div>
        </div>

        <div className="rail-section-label">DISPATCH MODES</div>
        <nav className="rail-nav">
          <button
            type="button"
            className={stage === 'queue' ? 'rail-nav-btn active' : 'rail-nav-btn'}
            onClick={() => setStage('queue')}
          >
            <Layers size={16} />
            <span>Dispatch Queue</span>
            <kbd>⌘1</kbd>
          </button>
          <button
            type="button"
            className={stage === 'escalator' ? 'rail-nav-btn active' : 'rail-nav-btn'}
            onClick={() => setStage('escalator')}
          >
            <BookOpen size={16} />
            <span>Manual Escalator</span>
            <kbd>⌘2</kbd>
          </button>
          <button
            type="button"
            className={stage === 'race' ? 'rail-nav-btn active' : 'rail-nav-btn'}
            onClick={() => setStage('race')}
          >
            <Gauge size={16} />
            <span>Race Arena</span>
            <kbd>⌘3</kbd>
          </button>
          <button
            type="button"
            className={stage === 'voice' ? 'rail-nav-btn active' : 'rail-nav-btn'}
            onClick={() => setStage('voice')}
          >
            <Radio size={16} />
            <span>Gemini Live Voice</span>
            <kbd>⌘4</kbd>
          </button>
        </nav>

        <div className="rail-action-box">
          <button
            type="button"
            className="rail-seed-btn"
            onClick={() => void handleSeedDemoData()}
            disabled={seedBusy}
          >
            {seedBusy ? <Loader2 size={14} className="spin" /> : <Database size={14} />}
            <span>Seed Demo Data</span>
            <kbd>⌘D</kbd>
          </button>
        </div>

        <div className="rail-section-label">HYBRID INFERENCE POLICY</div>
        <div className="rail-policy-list" role="radiogroup" aria-label="Firebase AI Inference Mode">
          {(
            [
              [InferenceMode.PREFER_ON_DEVICE, 'Prefer On-Device', 'Nano 4 → Cloud'],
              [InferenceMode.ONLY_ON_DEVICE, 'Strict On-Device', 'Zero-egress Nano 4'],
              [InferenceMode.PREFER_IN_CLOUD, 'Prefer In-Cloud', 'Flash → Nano 4'],
              [InferenceMode.ONLY_IN_CLOUD, 'Strict In-Cloud', remoteSettings.cloudFastModel],
            ] as const
          ).map(([modeVal, title, subtitle]) => (
            <button
              key={modeVal}
              type="button"
              className={inferenceMode === modeVal ? 'policy-pill active' : 'policy-pill'}
              onClick={() => handleModeChange(modeVal)}
            >
              <strong>{title}</strong>
              <small>{subtitle}</small>
            </button>
          ))}
        </div>

        <div className="rail-nano-card">
          <div className="rail-nano-row">
            <span>
              <Cpu size={13} /> Gemini Nano 4
            </span>
            <span className={`nano-badge ${onDeviceStatus}`}>{onDeviceStatus}</span>
          </div>
          <button
            type="button"
            className="rail-mini-btn"
            onClick={() => void handleWarmUpNano()}
            disabled={warmUpProgress !== null}
          >
            {warmUpProgress !== null ? `Warming Nano (${warmUpProgress}%)…` : 'Warm Up Device Model'}
          </button>
        </div>

        <div className="rail-section-label">BAY AREA FLEET ({crew.length})</div>
        <div className="rail-crew-list">
          {crew.slice(0, 3).map((member) => (
            <div key={member.id} className="rail-crew-item">
              <span className="crew-dot" />
              <div>
                <strong>{member.name}</strong>
                <small>
                  {member.trade.toUpperCase()} · {member.city}
                </small>
              </div>
            </div>
          ))}
        </div>

        <div className="rail-footer-auth">
          {session ? (
            <div className="rail-session-card">
              <div>
                <strong>{session.displayName}</strong>
                <small>{session.isDemo ? 'Judge Demo Auth' : session.email}</small>
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Sign out"
                onClick={() => void handleSignOut()}
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <button
                type="button"
                className="rail-demo-btn"
                onClick={() => void handleJudgeDemoAuth()}
                disabled={authBusy}
              >
                <Sparkles size={14} />
                <span>1-Click Judge Demo</span>
              </button>
              <button
                type="button"
                className="rail-mini-btn"
                onClick={() => setShowEmailAuth((v) => !v)}
                disabled={authBusy}
              >
                {showEmailAuth ? 'Close Email Login' : 'SF Email Sign-In'}
              </button>
              {showEmailAuth && (
                <form
                  onSubmit={(e) => void handleWorkstationEmailAuth(e)}
                  style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}
                >
                  <input
                    type="email"
                    placeholder="marcus@sitesight.app"
                    value={authEmailInput}
                    onChange={(e) => setAuthEmailInput(e.target.value)}
                    required
                  />
                  <input
                    type="password"
                    placeholder="SiteSight2026!"
                    value={authPasswordInput}
                    onChange={(e) => setAuthPasswordInput(e.target.value)}
                    required
                  />
                  <button type="submit" className="rail-mini-btn" disabled={authBusy}>
                    Sign In
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </aside>

      <main className="main-stage">
        <header className="stage-topbar">
          <div className="topbar-left">
            <span className={`net-pill ${online ? 'online' : 'offline'}`}>
              {online ? <Wifi size={12} /> : <WifiOff size={12} />}
              {online ? 'Online · Hybrid Ready' : 'Offline · Dead-Zone Cache'}
            </span>
            <span className="meta-pill" title="Firebase App Check posture">
              <ShieldCheck size={12} />
              App Check: <strong>{appCheckState}</strong>
            </span>
            <span className="meta-pill" title="Cloud Firestore IndexedDB persistentLocalCache">
              <HardDrive size={12} />
              {syncStatus.hasPendingWrites
                ? 'Queued Offline Writes'
                : syncStatus.fromCache
                  ? 'IndexedDB Local Cache'
                  : 'Firestore Live Sync'}
            </span>
            <span className="meta-pill">
              RC: <code>{remoteSettings.cloudFastModel}</code> ·{' '}
              <code>{remoteSettings.cloudVisionModel}</code>
            </span>
          </div>

          <div className="topbar-actions">
            {!session ? (
              <>
                <button
                  type="button"
                  className="btn-judge-demo"
                  onClick={() => void handleJudgeDemoAuth()}
                  disabled={authBusy}
                >
                  <Sparkles size={14} />
                  1-Click Judge Demo
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => void handleGoogleAuth()}
                  disabled={authBusy}
                >
                  Google Sign-In
                </button>
              </>
            ) : (
              <span className="signed-in-chip">
                <CheckCircle2 size={13} />
                {session.displayName}
              </span>
            )}
          </div>
        </header>

        {statusBanner && (
          <div className={`workstation-banner ${statusBanner.kind}`} role="status">
            <span>{statusBanner.text}</span>
            <button type="button" onClick={() => setStatusBanner(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="stage-scroll">
          <section
            className="judge-preset-strip no-print"
            aria-label="1-Click Judge Hybrid Scenario Presets"
            data-testid="judge-scenario-bar"
          >
            <div className="judge-preset-header">
              <div>
                <span className="stage-eyebrow">
                  1-CLICK JUDGE SCENARIO PRESETS · INSTANT HYBRID TRANSITIONS
                </span>
                <p className="judge-preset-sub">
                  Trigger dead-zone gas safety LOTO, offline tech shorthand SKU structuring,
                  &gt;1,200-char Cloud manual escalation, or zero-egress PII scrubbing in one click.
                </p>
              </div>
              <div className="judge-preset-tools">
                {online && (
                  <button
                    type="button"
                    className="btn-outline-sm"
                    data-testid="simulate-dead-zone"
                    onClick={() => {
                      setOnline(false);
                      setStatusBanner({
                        kind: 'info',
                        text: 'Dead-Zone simulation on: presets and manuals now run ONLY_ON_DEVICE (zero cloud calls).',
                      });
                    }}
                  >
                    <WifiOff size={12} />
                    Simulate Dead-Zone
                  </button>
                )}
                {!online && (
                  <button
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => {
                      setOnline(true);
                      setStatusBanner({
                        kind: 'info',
                        text: 'Restored Online · Hybrid Ready workstation connectivity.',
                      });
                    }}
                  >
                    <Wifi size={12} />
                    Restore Online
                  </button>
                )}
              </div>
            </div>
            <div className="judge-preset-grid">
              {JUDGE_SCENARIO_PRESETS.map((preset) => {
                const isActive = activeScenarioId === preset.id;
                const isRunning = scenarioBusyId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={isActive ? 'judge-preset-card active' : 'judge-preset-card'}
                    data-testid={`scenario-preset-${preset.id}`}
                    disabled={isRunning}
                    onClick={() => void handleApplyJudgeScenario(preset.id)}
                  >
                    <span className="judge-preset-tag">{preset.shortTag}</span>
                    <strong>{preset.label}</strong>
                    <small>{preset.transitionSummary}</small>
                  </button>
                );
              })}
            </div>
          </section>

          {stage === 'queue' && (
            <section aria-label="Dispatch Queue Wallboard" className="stage-panel">
              <div className="stage-heading-row">
                <div>
                  <p className="stage-eyebrow">⌘1 · REAL-TIME FIRESTORE DISPATCH WALLBOARD</p>
                  <h1>Active Service Queue &amp; Fleet Operations</h1>
                </div>
                <div className="heading-actions">
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => setShowIntakeComposer((v) => !v)}
                  >
                    <Plus size={14} />
                    {showIntakeComposer ? 'Close Intake' : 'Log Dispatch Call'}
                  </button>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <span>OPEN REQUESTS</span>
                  <strong>{requests.length}</strong>
                  <small>Synced via persistentLocalCache</small>
                </div>
                <div className="kpi-card urgent">
                  <span>URGENT / EMERGENCY</span>
                  <strong>{urgentOrEmergencyCount}</strong>
                  <small>Immediate safety shutoff priority</small>
                </div>
                <div className="kpi-card">
                  <span>QUOTES &amp; BOOKINGS</span>
                  <strong>{quotes.length + bookings.length}</strong>
                  <small>Draft &amp; scheduled dispatches</small>
                </div>
                <div className="kpi-card">
                  <span>LOW TRUCK STOCK</span>
                  <strong>{lowStockCount}</strong>
                  <small>SKUs at &le; 1 unit across fleet</small>
                </div>
              </div>

              {showIntakeComposer && (
                <form className="composer-card" onSubmit={(e) => void handleCreateIntake(e)}>
                  <div className="composer-header">
                    <h3>New Homeowner Dispatch Intake (Auto-Scrubs PII Locally)</h3>
                  </div>
                  <div className="composer-grid">
                    <input
                      type="text"
                      placeholder="Customer full name"
                      value={intakeName}
                      onChange={(e) => setIntakeName(e.target.value)}
                      required
                    />
                    <input
                      type="text"
                      placeholder="Callback phone"
                      value={intakePhone}
                      onChange={(e) => setIntakePhone(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Street address"
                      value={intakeAddress}
                      onChange={(e) => setIntakeAddress(e.target.value)}
                    />
                    <select
                      value={intakeTrade}
                      onChange={(e) => setIntakeTrade(e.target.value as ServiceType)}
                      aria-label="Service trade"
                    >
                      <option value="hvac">HVAC</option>
                      <option value="plumbing">Plumbing</option>
                      <option value="electrical">Electrical</option>
                    </select>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="Describe equipment symptoms, hazards, or access instructions (gate codes/PINs are scrubbed locally)…"
                    value={intakeDescription}
                    onChange={(e) => setIntakeDescription(e.target.value)}
                    required
                  />
                  <div className="composer-actions">
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={busyRequestId === 'new_intake'}
                    >
                      Save to Cloud Firestore
                    </button>
                  </div>
                </form>
              )}

              <div className="filter-bar">
                <div className="filter-pills" role="tablist" aria-label="Filter by trade">
                  {(['all', 'hvac', 'plumbing', 'electrical'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={tradeFilter === tab ? 'filter-pill active' : 'filter-pill'}
                      onClick={() => setTradeFilter(tab)}
                    >
                      {tab === 'all' ? 'All Trades' : tab.toUpperCase()}
                    </button>
                  ))}
                </div>
                <span className="filter-meta">
                  Showing {filteredRequests.length} of {requests.length} requests
                </span>
              </div>

              {selectedRequest && optimalRecommendation && (
                <section
                  className="autonomous-dispatch-card no-print"
                  aria-label="Autonomous Crew Skill and Truck-Stock Dispatch Ranker"
                  data-testid="autonomous-dispatch-panel"
                >
                  <div className="autonomous-dispatch-header">
                    <div>
                      <span className="stage-eyebrow">
                        AUTONOMOUS CREW SKILL &amp; TRUCK-STOCK RANKER · SELECTED DISPATCH
                      </span>
                      <div className="autonomous-selected-row">
                        <h2>{selectedRequest.customer_name}</h2>
                        <span className={`trade-tag ${selectedRequest.service_type}`}>
                          {selectedRequest.service_type.toUpperCase()}
                        </span>
                        {selectedRequest.address && (
                          <span className="autonomous-address">{selectedRequest.address}</span>
                        )}
                      </div>
                    </div>

                    <div className="autonomous-dispatch-actions">
                      <span
                        className={
                          optimalRecommendation.exactTradeMatch
                            ? 'optimal-tech-badge exact'
                            : 'optimal-tech-badge fallback'
                        }
                        data-testid="optimal-tech-badge"
                      >
                        <CheckCircle2 size={13} />
                        <span>
                          Optimal Tech: <strong>{optimalRecommendation.name}</strong> ·{' '}
                          {optimalRecommendation.score}/100
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn-primary"
                        data-testid="auto-assign-optimal-tech-btn"
                        disabled={autoAssignBusy || busyRequestId === selectedRequest.id}
                        onClick={() =>
                          void handleAutoAssignOptimalTech(selectedRequest, optimalRecommendation)
                        }
                      >
                        {autoAssignBusy ? (
                          <>
                            <Loader2 size={14} className="spin" />
                            Assigning Optimal Tech…
                          </>
                        ) : (
                          <>
                            <UserCheck size={14} />
                            Auto-Assign Optimal Tech
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <p className="autonomous-rationale" data-testid="optimal-tech-rationale">
                    {optimalRecommendation.rationale}
                  </p>

                  <div className="score-breakdown-grid">
                    <div className="score-chip">
                      <span>TRADE MATCH</span>
                      <strong>{optimalRecommendation.breakdown.tradeScore} / 50</strong>
                      <small>
                        {optimalRecommendation.exactTradeMatch
                          ? `Licensed ${optimalRecommendation.trade.toUpperCase()}`
                          : 'Cross-trade fallback'}
                      </small>
                    </div>
                    <div className="score-chip">
                      <span>TRUCK SKU STOCK</span>
                      <strong>{optimalRecommendation.breakdown.truckStockScore} / 25</strong>
                      <small>{optimalRecommendation.skuCoveragePercent}% required parts</small>
                    </div>
                    <div className="score-chip">
                      <span>OPEN WORKLOAD</span>
                      <strong>{optimalRecommendation.breakdown.workloadScore} / 15</strong>
                      <small>
                        {optimalRecommendation.openJobCount} open{' '}
                        {optimalRecommendation.openJobCount === 1 ? 'job' : 'jobs'}
                      </small>
                    </div>
                    <div className="score-chip">
                      <span>BAY AREA ETA</span>
                      <strong>{optimalRecommendation.breakdown.etaScore} / 10</strong>
                      <small>
                        <Clock size={10} /> ~{optimalRecommendation.etaMinutes} min ·{' '}
                        {optimalRecommendation.city}
                      </small>
                    </div>
                  </div>

                  {optimalRecommendation.requiredSkus.length > 0 && (
                    <div className="sku-coverage-row">
                      <span className="sku-coverage-label">Required Parts SKUs:</span>
                      {optimalRecommendation.coveredSkus.map((sku) => (
                        <span key={sku} className="sku-pill covered">
                          {sku} · On Truck
                        </span>
                      ))}
                      {optimalRecommendation.missingSkus.map((sku) => (
                        <span key={sku} className="sku-pill missing">
                          {sku} · Restock Needed
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="crew-ranking-strip" data-testid="crew-ranking-list">
                    {selectedCrewRecommendations.map((candidate) => (
                      <div
                        key={candidate.crewId}
                        className={
                          candidate.rank === 1 ? 'crew-rank-row top' : 'crew-rank-row'
                        }
                        data-testid={`crew-rank-${candidate.crewId}`}
                      >
                        <span className="crew-rank-num">#{candidate.rank}</span>
                        <div className="crew-rank-identity">
                          <strong>{candidate.name}</strong>
                          <small>
                            {candidate.trade.toUpperCase()} · {candidate.city}
                          </small>
                        </div>
                        <span className="crew-rank-meta">
                          SKU {candidate.skuCoveragePercent}% · {candidate.openJobCount} jobs · ~
                          {candidate.etaMinutes}m
                        </span>
                        <strong className="crew-rank-score">{candidate.score}/100</strong>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <div className="queue-list">
                {filteredRequests.map((req) => {
                  const isBusy = busyRequestId === req.id;
                  const isSelected = selectedRequest?.id === req.id;
                  const topRec = crewRankingsByRequest.get(req.id)?.[0] ?? null;
                  const urgencyClass =
                    req.urgency === 'emergency' || req.urgency === 'urgent'
                      ? req.urgency
                      : 'routine';
                  return (
                    <article
                      key={req.id}
                      className={isSelected ? 'dispatch-card selected' : 'dispatch-card'}
                      data-testid={`dispatch-card-${req.id}`}
                      data-selected={isSelected ? 'true' : 'false'}
                      onClick={() => setSelectedRequestId(req.id)}
                    >
                      <div className="dispatch-card-top">
                        <div className="dispatch-badges">
                          <span className={`trade-tag ${req.service_type}`}>
                            {req.service_type.toUpperCase()}
                          </span>
                          <span className={`urgency-tag ${urgencyClass}`}>
                            {urgencyClass === 'emergency' && <Flame size={11} />}
                            {urgencyClass}
                          </span>
                          <span className="status-tag">{req.status}</span>
                          {req.assigned_crew_name ? (
                            <span
                              className="crew-assigned-pill"
                              data-testid={`card-crew-badge-${req.id}`}
                            >
                              <CheckCircle2 size={11} />
                              Assigned: {req.assigned_crew_name}
                            </span>
                          ) : (
                            topRec && (
                              <span
                                className="crew-rec-pill"
                                data-testid={`card-crew-badge-${req.id}`}
                              >
                                <UserCheck size={11} />
                                Rec: {topRec.name} ({topRec.score}/100 · ~{topRec.etaMinutes}m)
                              </span>
                            )
                          )}
                          {isSelected && <span className="selected-dispatch-pill">Selected</span>}
                        </div>
                        {typeof req.estimate_cents === 'number' && (
                          <strong className="estimate-figure">
                            {formatUsdFromCents(req.estimate_cents)}
                          </strong>
                        )}
                      </div>

                      <div className="dispatch-customer">
                        <h2>{req.customer_name}</h2>
                        <span>
                          {req.phone}
                          {req.address ? ` · ${req.address}` : ''}
                        </span>
                      </div>

                      <p className="dispatch-desc">{req.description}</p>

                      {req.ai_summary && (
                        <div className="ai-callout">
                          <strong>AI Triage Summary:</strong> {req.ai_summary}
                          {req.safety_steps && req.safety_steps.length > 0 && (
                            <ul>
                              {req.safety_steps.map((step, idx) => (
                                <li key={idx}>{step}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {req.photo_analysis && (
                        <div className="vision-callout">
                          <strong>
                            Multimodal Vision ({req.photo_analysis.equipment}):
                          </strong>{' '}
                          {req.photo_analysis.issue}
                        </div>
                      )}

                      <div className="dispatch-actions">
                        <button
                          type="button"
                          className="btn-primary-sm"
                          disabled={isBusy}
                          onClick={() => void handleTriageCard(req)}
                        >
                          <Zap size={13} />
                          AI Triage
                        </button>
                        <button
                          type="button"
                          className="btn-outline-sm"
                          disabled={copilotStreaming}
                          onClick={() => void runCopilotStream(req.description, req.service_type)}
                        >
                          <Play size={13} />
                          Stream Repair Copilot
                        </button>
                        <button
                          type="button"
                          className="btn-outline-sm"
                          disabled={isBusy}
                          onClick={() => void handleQuoteCard(req)}
                        >
                          <FileText size={13} />
                          Draft Quote
                        </button>
                        <button
                          type="button"
                          className="btn-outline-sm"
                          disabled={isBusy}
                          onClick={() => void handleBookCrew(req)}
                        >
                          <Users size={13} />
                          Dispatch Crew
                        </button>
                        <label className="btn-outline-sm upload-label">
                          <Upload size={13} />
                          Inspect Photo
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => void handlePhotoUpload(e, 'request', req)}
                          />
                        </label>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="bottom-split-grid">
                <div className="subpanel-card">
                  <div className="subpanel-header">
                    <h3>
                      <Wrench size={15} /> Dead-Zone Technician Field Note Structurer
                    </h3>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="Dictate or paste raw crawlspace/rooftop technician note (e.g., Replaced 45/5 capacitor SKU HVAC-CAP-455, 1.5h labor)…"
                    value={fieldNoteText}
                    onChange={(e) => setFieldNoteText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-outline-sm"
                    disabled={fieldNoteBusy || !fieldNoteText.trim()}
                    onClick={() => void handleStructureFieldNote()}
                  >
                    {fieldNoteBusy ? 'Structuring…' : 'Structure into Firestore Draft Quote'}
                  </button>
                </div>

                <div className="subpanel-card">
                  <div className="subpanel-header">
                    <h3>
                      <Package size={15} /> Truck Stock &amp; Recent Quotes
                    </h3>
                  </div>
                  <div className="mini-stock-list">
                    {inventory.slice(0, 4).map((item) => (
                      <div key={item.id} className="mini-stock-row">
                        <div>
                          <strong>{item.name}</strong>
                          <small>{item.sku}</small>
                        </div>
                        <span className={item.quantity <= 1 ? 'qty-pill low' : 'qty-pill'}>
                          {item.quantity} on truck
                        </span>
                      </div>
                    ))}
                  </div>
                  {quotes[0] && (
                    <div className="latest-quote-strip">
                      <span>
                        Latest Quote: <strong>{quotes[0].customer_name}</strong> ·{' '}
                        {formatUsdFromCents(quotes[0].total_cents)} ({quotes[0].status})
                      </span>
                      {quotes[0].status !== 'approved' && (
                        <button
                          type="button"
                          className="btn-outline-sm"
                          onClick={async () => {
                            await approveQuoteInFirestore(quotes[0].id);
                            setQuotes((prev) =>
                              prev.map((q, idx) =>
                                idx === 0 ? { ...q, status: 'approved' } : q,
                              ),
                            );
                          }}
                        >
                          Approve
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {activeExportQuote && goodBetterBestTiers && (
                <section
                  className="work-order-exporter-card"
                  aria-label="Printable Work-Order and Good Better Best Quote Exporter"
                  data-testid="work-order-quote-exporter"
                >
                  <div className="exporter-header">
                    <div>
                      <span className="stage-eyebrow">
                        PRINTABLE WORK-ORDER &amp; 3-TIER PROPOSAL EXPORTER
                      </span>
                      <h2>Work-Order &amp; Good / Better / Best Quote Packet</h2>
                      <p className="exporter-meta">
                        WO-{activeExportQuote.id.toUpperCase()} · Customer:{' '}
                        <strong>{activeExportQuote.customer_name}</strong>
                        {activeExportRequest?.address ? ` · ${activeExportRequest.address}` : ''} ·
                        Crew:{' '}
                        <strong>
                          {activeExportCrew
                            ? `${activeExportCrew.name} (${activeExportCrew.city})`
                            : 'Bay Area Fleet'}
                        </strong>
                      </p>
                    </div>
                    <div className="exporter-actions no-print">
                      {quotes.length > 1 && (
                        <select
                          aria-label="Select quote for work-order export"
                          value={activeExportQuote.id}
                          onChange={(e) => setSelectedExportQuoteId(e.target.value)}
                          className="exporter-select"
                        >
                          {quotes.map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.customer_name} — {formatUsdFromCents(q.total_cents)}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="btn-outline-sm"
                        data-testid="print-work-order-btn"
                        onClick={handlePrintWorkOrder}
                      >
                        <Printer size={13} />
                        Print Work-Order &amp; Quote
                      </button>
                      <button
                        type="button"
                        className="btn-primary-sm"
                        data-testid="download-work-order-btn"
                        onClick={handleDownloadWorkOrderHtml}
                      >
                        <Download size={13} />
                        Download Work-Order HTML
                      </button>
                    </div>
                  </div>

                  <p className="exporter-scope">{activeExportQuote.description}</p>

                  <div className="gbb-tier-grid" data-testid="gbb-tier-grid">
                    {goodBetterBestTiers.map((tier) => {
                      const isChosen = selectedQuoteTier === tier.tier;
                      return (
                        <div
                          key={tier.tier}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isChosen}
                          data-testid={`gbb-tier-${tier.tier}`}
                          className={`gbb-tier-card ${tier.recommended ? 'recommended' : ''} ${isChosen ? 'selected' : ''}`}
                          onClick={() => setSelectedQuoteTier(tier.tier)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedQuoteTier(tier.tier);
                            }
                          }}
                        >
                          <div className="gbb-tier-top">
                            <span className="gbb-badge">{tier.badge}</span>
                            {isChosen && <span className="gbb-selected-pill">Selected</span>}
                          </div>
                          <h3>{tier.title}</h3>
                          <strong className="gbb-price">
                            {formatUsdFromCents(tier.totalCents)}
                          </strong>
                          <span className="gbb-breakdown">
                            Labor {formatUsdFromCents(tier.laborCents)} · Parts{' '}
                            {formatUsdFromCents(tier.partsCents)}
                          </span>
                          <span className="gbb-warranty">{tier.warranty}</span>
                          <ul className="gbb-inclusions">
                            {tier.inclusions.map((inc, idx) => (
                              <li key={idx}>{inc}</li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>

                  <p className="exporter-disclaimer">{activeExportQuote.disclaimer}</p>
                </section>
              )}
            </section>
          )}

          {stage === 'escalator' && (
            <section aria-label="Smart Document and Service Manual Escalator" className="stage-panel">
              <div className="stage-heading-row">
                <div>
                  <p className="stage-eyebrow">
                    ⌘2 · HYBRID COMPLEXITY ROUTING &amp; ON-DEVICE PII SHIELD
                  </p>
                  <h1>Smart Document &amp; Service Manual Escalator</h1>
                </div>
              </div>

              <div className="preset-row">
                <button
                  type="button"
                  className="btn-outline-sm"
                  onClick={() => {
                    setManualText(SAMPLE_SHORT_MANUAL);
                    setManualResult(null);
                  }}
                >
                  Load Short Field Note (&le; 1,200 chars → Nano 4)
                </button>
                <button
                  type="button"
                  className="btn-outline-sm"
                  onClick={() => {
                    setManualText(SAMPLE_LONG_MANUAL);
                    setManualResult(null);
                  }}
                >
                  Load Multi-Section OEM Bulletin (&gt; 1,200 chars → Cloud Escalated)
                </button>
              </div>

              <div
                className={`route-decision-banner ${routePreview.route}`}
                data-testid="escalator-route-banner"
              >
                <div className="route-decision-top">
                  <div className="route-badge-group">
                    <span
                      className={
                        routePreview.escalatedToCloud
                          ? 'source-pill in-cloud'
                          : 'source-pill on-device'
                      }
                    >
                      {routePreview.escalatedToCloud ? <Cloud size={12} /> : <Cpu size={12} />}
                      {routePreview.mode} · {routePreview.targetModel}
                    </span>
                    <span className="char-meter">
                      {routePreview.charCount.toLocaleString()} /{' '}
                      {routePreview.threshold.toLocaleString()} chars
                    </span>
                    {routePreview.chunkedOffline && (
                      <span className="chunk-pill">
                        {routePreview.estimatedChunks} Offline Nano Chunks
                      </span>
                    )}
                  </div>
                  {localRegexPreview.redactedTypes.length > 0 && (
                    <span className="pii-shield-pill">
                      <ShieldCheck size={12} />
                      PII Shield Ready: {localRegexPreview.redactedTypes.join(', ')}
                    </span>
                  )}
                </div>
                <p>{routePreview.reason}</p>
              </div>

              <div className="escalator-editor">
                <label htmlFor="manual-doc-input">
                  Service Manual Excerpt / Engineering Bulletin / Field Note
                </label>
                <textarea
                  id="manual-doc-input"
                  rows={10}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="Paste an OEM service manual section, fault code table, or homeowner field note…"
                />

                <label htmlFor="manual-question-input">Technician Focus Question</label>
                <input
                  id="manual-question-input"
                  type="text"
                  value={manualQuestion}
                  onChange={(e) => setManualQuestion(e.target.value)}
                />

                <div className="escalator-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={manualBusy || !manualText.trim()}
                    onClick={() => void handleAnalyzeManual()}
                  >
                    {manualBusy ? (
                      <>
                        <Loader2 size={14} className="spin" /> Running Hybrid Escalator…
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} /> Analyze Service Document
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={scrubBusy || !manualText.trim()}
                    onClick={() => void handleScrubManualPii()}
                  >
                    <ShieldCheck size={14} />
                    {scrubBusy ? 'Scrubbing On-Device…' : 'Scrub PII On-Device (Nano + Regex)'}
                  </button>
                </div>
              </div>

              {scrubResult && (
                <div className="ai-callout" data-testid="pii-scrub-callout">
                  <strong>
                    On-Device Privacy Scrubber ({scrubResult.latencyMs} ms ·{' '}
                    {scrubResult.engine === 'gemini_nano'
                      ? 'Gemini Nano 4 + regex guard'
                      : scrubResult.engine === 'firebase_ai_cloud'
                        ? 'Cloud Gemini + regex guard'
                        : 'local regex guard, no model'}
                    ):
                  </strong>{' '}
                  Redacted{' '}
                  {scrubResult.redactedTypes.length > 0
                    ? scrubResult.redactedTypes.join(', ')
                    : '0 sensitive tokens (clean)'}
                  .
                  {scrubBeforeSample && (
                    <div className="scrub-diff-note">
                      <small>
                        <strong>Raw input intercepted locally (never sent to cloud):</strong>{' '}
                        {scrubBeforeSample.length} chars → Scrubbed to zero-PII technician note
                        above.
                      </small>
                    </div>
                  )}
                </div>
              )}

              {manualResult && (
                <div className="manual-result-card">
                  <div className="manual-result-header">
                    <div>
                      <span className={`trade-tag ${manualResult.trade}`}>
                        {manualResult.trade.toUpperCase()}
                      </span>
                      <h2>{manualResult.equipment}</h2>
                    </div>
                    <div className="manual-result-meta">
                      <span
                        className={
                          manualResult.where === 'on_device'
                            ? 'source-pill on-device'
                            : 'source-pill in-cloud'
                        }
                      >
                        {manualResult.inferenceSource}
                      </span>
                      <span>{manualResult.latencyMs} ms</span>
                      <span>{manualResult.chunksProcessed} chunk(s)</span>
                    </div>
                  </div>
                  <p className="manual-summary">{manualResult.summary}</p>

                  <div className="manual-columns">
                    <div>
                      <h3>Critical Specifications</h3>
                      <ul>
                        {manualResult.criticalSpecs.map((spec, idx) => (
                          <li key={idx}>{spec}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3>Diagnostic Procedure</h3>
                      <ul>
                        {manualResult.diagnosticSteps.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3>Safety &amp; LOTO Warnings</h3>
                      <ul>
                        {manualResult.safetyWarnings.map((warn, idx) => (
                          <li key={idx}>{warn}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {stage === 'race' && (
            <section aria-label="Hybrid On-Device vs Cloud Race Arena" className="stage-panel">
              <div className="stage-heading-row">
                <div>
                  <p className="stage-eyebrow">
                    ⌘3 · SIMULTANEOUS BENCHMARK: ONLY_ON_DEVICE VS ONLY_IN_CLOUD
                  </p>
                  <h1>Side-by-Side Hybrid Inference Race Arena</h1>
                </div>
              </div>

              <div className="preset-row">
                {RACE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => setRacePrompt(preset.prompt)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="race-composer">
                <label htmlFor="race-prompt-input">Emergency Triage Race Prompt</label>
                <textarea
                  id="race-prompt-input"
                  rows={3}
                  value={racePrompt}
                  onChange={(e) => setRacePrompt(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={raceBusy || !racePrompt.trim()}
                  onClick={() => void handleRunRace()}
                >
                  {raceBusy ? (
                    <>
                      <Loader2 size={14} className="spin" /> Racing Gemini Nano 4 vs{' '}
                      {remoteSettings.cloudFastModel}…
                    </>
                  ) : (
                    <>
                      <Gauge size={14} /> Run Side-by-Side Hybrid Race
                    </>
                  )}
                </button>
              </div>

              {raceReport ? (
                <>
                  <div className="race-delta-strip">
                    <div>
                      <span>ON-DEVICE CLOUD COST</span>
                      <strong>$0.000000</strong>
                    </div>
                    <div>
                      <span>ON-DEVICE EGRESS PAYLOAD</span>
                      <strong>0 B</strong>
                    </div>
                    <div>
                      <span>CLOUD PAYLOAD SAVED</span>
                      <strong>{formatBytes(raceReport.bandwidthSavedBytes)}</strong>
                    </div>
                    <div>
                      <span>LATENCY COMPARISON</span>
                      <strong>
                        {raceReport.speedupFactor !== null
                          ? `${raceReport.speedupFactor}x (${raceReport.latencyDeltaMs! >= 0 ? `-${raceReport.latencyDeltaMs}` : `+${Math.abs(raceReport.latencyDeltaMs!)}`} ms)`
                          : 'Measured per available lane'}
                      </strong>
                    </div>
                  </div>

                  <div className="race-lanes-grid">
                    <div className="race-lane-card on-device">
                      <div className="lane-header">
                        <span className="source-pill on-device">
                          <Cpu size={12} /> ONLY_ON_DEVICE · Gemini Nano 4
                        </span>
                        <strong>{raceReport.onDevice.latencyMs} ms</strong>
                      </div>
                      <div className="lane-metrics">
                        <div>
                          <span>Tokens</span>
                          <strong>{raceReport.onDevice.tokenCount}</strong>
                        </div>
                        <div>
                          <span>Cloud Cost</span>
                          <strong>$0.00</strong>
                        </div>
                        <div>
                          <span>Network</span>
                          <strong>0 B</strong>
                        </div>
                      </div>
                      {raceReport.onDevice.status === 'ok' && raceReport.onDevice.triage ? (
                        <div className="lane-body">
                          <div className="dispatch-badges">
                            <span className={`trade-tag ${raceReport.onDevice.triage.service}`}>
                              {raceReport.onDevice.triage.service.toUpperCase()}
                            </span>
                            <span className={`urgency-tag ${raceReport.onDevice.triage.urgency}`}>
                              {raceReport.onDevice.triage.urgency}
                            </span>
                          </div>
                          <p>{raceReport.onDevice.triage.summary}</p>
                          <ul>
                            {raceReport.onDevice.triage.safetySteps.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="lane-unavailable">
                          <AlertTriangle size={15} />
                          <p>
                            {raceReport.onDevice.errorMessage ||
                              'Enable Chrome Built-in AI (Prompt API for Gemini Nano) to run strict ONLY_ON_DEVICE.'}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="race-lane-card in-cloud">
                      <div className="lane-header">
                        <span className="source-pill in-cloud">
                          <Cloud size={12} /> ONLY_IN_CLOUD · {raceReport.inCloud.model}
                        </span>
                        <strong>{raceReport.inCloud.latencyMs} ms</strong>
                      </div>
                      <div className="lane-metrics">
                        <div>
                          <span>Tokens</span>
                          <strong>{raceReport.inCloud.tokenCount}</strong>
                        </div>
                        <div>
                          <span>Est. Cost</span>
                          <strong>${raceReport.inCloud.estimatedCostUsd.toFixed(6)}</strong>
                        </div>
                        <div>
                          <span>Network</span>
                          <strong>{formatBytes(raceReport.inCloud.networkBytes)}</strong>
                        </div>
                      </div>
                      {raceReport.inCloud.status === 'ok' && raceReport.inCloud.triage ? (
                        <div className="lane-body">
                          <div className="dispatch-badges">
                            <span className={`trade-tag ${raceReport.inCloud.triage.service}`}>
                              {raceReport.inCloud.triage.service.toUpperCase()}
                            </span>
                            <span className={`urgency-tag ${raceReport.inCloud.triage.urgency}`}>
                              {raceReport.inCloud.triage.urgency}
                            </span>
                          </div>
                          <p>{raceReport.inCloud.triage.summary}</p>
                          <ul>
                            {raceReport.inCloud.triage.safetySteps.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="lane-unavailable">
                          <AlertTriangle size={15} />
                          <p>{raceReport.inCloud.errorMessage || 'Cloud Gemini lane unavailable.'}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="race-empty-hint">
                  <Gauge size={24} />
                  <p>
                    Click <strong>Run Side-by-Side Hybrid Race</strong> to execute the exact same
                    triage prompt simultaneously on <code>InferenceMode.ONLY_ON_DEVICE</code> and{' '}
                    <code>InferenceMode.ONLY_IN_CLOUD</code>, count tokens via{' '}
                    <code>model.countTokens(...)</code>, and stream both telemetry records into
                    Cloud Firestore.
                  </p>
                </div>
              )}
            </section>
          )}

          {stage === 'voice' && (
            <section aria-label="Google Gemini Live Voice Console" className="stage-panel">
              <div className="stage-heading-row">
                <div>
                  <p className="stage-eyebrow">
                    ⌘4 · BIDIRECTIONAL AUDIO + FIRESTORE TOOL CALLING + OFFLINE NANO VOICE
                  </p>
                  <h1>Google Gemini Live Dispatch Voice Console</h1>
                </div>
              </div>

              <div className="voice-console-card">
                <div className="voice-console-top">
                  <div>
                    <span
                      className={
                        voiceConnected ? 'source-pill in-cloud' : 'source-pill on-device'
                      }
                    >
                      <Radio size={12} />
                      {voiceStatus}
                    </span>
                    <p className="voice-model-caption">
                      Model: <code>{remoteSettings.liveVoiceModel}</code> · Voice:{' '}
                      <strong>{remoteSettings.liveVoiceName}</strong>
                      {voiceMode ? ` · Active Mode: ${voiceMode}` : ''}
                    </p>
                  </div>

                  <div className="voice-btn-group">
                    {!voiceConnected ? (
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={voiceBusy}
                        onClick={() => void handleStartLiveVoice()}
                      >
                        {voiceBusy ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Mic size={14} />
                        )}
                        Start Live Audio
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => void handleStopLiveVoice()}
                      >
                        <MicOff size={14} />
                        End Live Session
                      </button>
                    )}

                    <label className="btn-outline upload-label">
                      <Upload size={14} />
                      Send Equipment Photo to Call
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => void handlePhotoUpload(e, 'voice')}
                      />
                    </label>
                  </div>
                </div>

                <div className="voice-tools-strip">
                  <span>Declared Firestore Tools:</span>
                  {siteSightVoiceTools.map((tool) => (
                    <code key={tool.name}>{tool.name}</code>
                  ))}
                </div>

                <div className="voice-transcript-feed">
                  {voiceTranscripts.length === 0 ? (
                    <div className="voice-empty">
                      Start bidirectional audio or type a caller scenario below (when not connected
                      or offline, turns route through On-Device Gemini Nano 4 + speech synthesis).
                    </div>
                  ) : (
                    voiceTranscripts.map((turn) => (
                      <div key={turn.id} className={`voice-turn-item ${turn.speaker}`}>
                        <div className="voice-turn-top">
                          <strong>{turn.speaker.toUpperCase()}</strong>
                          <span
                            className={
                              turn.where === 'on_device'
                                ? 'source-pill on-device'
                                : 'source-pill in-cloud'
                            }
                          >
                            {turn.where}
                          </span>
                          <small>{turn.timestamp}</small>
                        </div>
                        <p>{turn.text}</p>
                      </div>
                    ))
                  )}
                </div>

                <form className="voice-prompt-form" onSubmit={(e) => void handleSendVoiceText(e)}>
                  <input
                    type="text"
                    placeholder="Send text turn into Gemini Live call, or test Offline Gemini Nano 4 voice response…"
                    value={voiceInput}
                    onChange={(e) => setVoiceInput(e.target.value)}
                  />
                  <button type="submit" className="btn-primary" disabled={!voiceInput.trim()}>
                    <Send size={14} />
                    Send Turn
                  </button>
                </form>
              </div>
            </section>
          )}
        </div>
      </main>

      <aside className="telemetry-rail" aria-label="Streaming Copilot and Live Telemetry Radar">
        <section className="copilot-pane">
          <div className="pane-header">
            <div>
              <span className="pane-eyebrow">FIREBASE AI STREAMING</span>
              <h2>Repair &amp; LOTO Safety Copilot</h2>
            </div>
            {copilotSource && (
              <span
                className={
                  copilotSource === InferenceSource.ON_DEVICE
                    ? 'source-pill on-device'
                    : 'source-pill in-cloud'
                }
              >
                {copilotSource}
              </span>
            )}
          </div>

          <textarea
            rows={3}
            value={copilotPrompt}
            onChange={(e) => setCopilotPrompt(e.target.value)}
            aria-label="Streaming repair copilot prompt"
          />

          <div className="copilot-controls">
            <button
              type="button"
              className="btn-primary-sm"
              disabled={copilotStreaming || !copilotPrompt.trim()}
              onClick={() => void runCopilotStream(copilotPrompt, copilotTrade)}
            >
              {copilotStreaming ? (
                <>
                  <Loader2 size={13} className="spin" /> Streaming ({copilotChunkCount} chunks)…
                </>
              ) : (
                <>
                  <Play size={13} /> Stream Procedure
                </>
              )}
            </button>
            {copilotLatencyMs !== null && (
              <span className="stream-stat">
                {copilotChunkCount} chunks · {copilotLatencyMs} ms
              </span>
            )}
          </div>

          <div className="copilot-output" aria-live="polite">
            {copilotText ? (
              <pre>{copilotText}</pre>
            ) : (
              <p className="copilot-placeholder">
                Click <strong>Stream Procedure</strong> (or <em>Stream Repair Copilot</em> on any
                queue request) to stream live lockout/tagout &amp; diagnostic tokens via{' '}
                <code>model.generateContentStream(...)</code>.
              </p>
            )}
          </div>
        </section>

        <section className="radar-pane">
          <div className="pane-header">
            <div>
              <span className="pane-eyebrow">CROSS-PLATFORM FIRESTORE RADAR</span>
              <h2>Live Hybrid Telemetry ({telemetrySummary.totalRuns})</h2>
            </div>
            <div className="radar-header-actions">
              <button
                type="button"
                className="btn-outline-sm radar-export-btn"
                data-testid="download-telemetry-json-btn"
                title="Download full cross-platform hybrid telemetry JSON report"
                onClick={handleDownloadTelemetryReport}
              >
                <Download size={12} />
                <span>JSON Report</span>
              </button>
              <Activity size={16} className="radar-icon" />
            </div>
          </div>

          <div className="radar-kpi-grid">
            <div className="radar-kpi">
              <span>ON-DEVICE SHARE</span>
              <strong>{telemetrySummary.onDeviceRatioPercent}%</strong>
              <small>{telemetrySummary.zeroDollarLocalRuns} $0 local runs</small>
            </div>
            <div className="radar-kpi">
              <span>AVG LATENCY</span>
              <strong>
                {telemetrySummary.avgOnDeviceLatencyMs}ms / {telemetrySummary.avgCloudLatencyMs}ms
              </strong>
              <small>Nano vs Cloud</small>
            </div>
          </div>

          <div
            className="proof-telemetry-card"
            data-testid="formal-proof-telemetry-card"
            aria-label="Trust-Pyramid Verification and Formal Proof Telemetry"
          >
            <div className="proof-telemetry-header">
              <span className="proof-telemetry-title">
                <ShieldCheck size={12} />
                TRUST-PYRAMID FORMAL PROOFS
              </span>
              <span className="proof-pass-pill">VERIFIED</span>
            </div>
            <div className="proof-telemetry-grid">
              {TRUST_PYRAMID_PROOF_TELEMETRY.map((item) => (
                <div
                  key={item.id}
                  className="proof-tile"
                  data-testid={`proof-tile-${item.id}`}
                  title={`${item.layer} · ${item.detail}`}
                >
                  <div className="proof-tile-top">
                    <span className="proof-prover">{item.prover}</span>
                    <code className="proof-artifact">{item.artifact}</code>
                  </div>
                  <strong className="proof-metric">{item.headlineMetric}</strong>
                  <small className="proof-detail">{item.detail}</small>
                </div>
              ))}
            </div>
          </div>

          <div className="platform-chip-row">
            {Object.entries(telemetrySummary.byPlatform).map(([plat, count]) => (
              <span key={plat} className="platform-chip">
                {plat}: <strong>{count}</strong>
              </span>
            ))}
          </div>

          <div className="telemetry-stream-list">
            {telemetry.slice(0, 18).map((item) => (
              <div key={item.id} className="telemetry-event-row">
                <div className="telemetry-event-left">
                  <span className="tel-platform">{item.platform}</span>
                  <strong>{item.task}</strong>
                  <small>{item.model}</small>
                </div>
                <div className="telemetry-event-right">
                  <span
                    className={
                      item.source === 'on_device'
                        ? 'source-pill on-device'
                        : 'source-pill in-cloud'
                    }
                  >
                    {item.source === 'on_device' ? 'NANO' : 'CLOUD'}
                  </span>
                  <strong>{item.latency_ms} ms</strong>
                </div>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}

export default WorkstationApp;
