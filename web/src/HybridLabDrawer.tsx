import { useState } from 'react';
import { InferenceMode, InferenceSource } from 'firebase/ai';
import {
  Activity,
  Camera,
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  Flame,
  Gauge,
  GitBranch,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type { TelemetryRecord } from './api';
import {
  describeAppCheckStatus,
  getAppCheckStatus,
  getHybridRemoteSettings,
  isFirebaseConfigured,
  type HybridRemoteSettings,
} from './firebase';
import { useHybridLabSync } from './hooks/useSiteSightEffects';
import {
  analyzeEquipmentPhoto,
  analyzeServiceDocument,
  calculateTelemetrySavings,
  checkOnDeviceAvailability,
  createSyntheticEquipmentBlob,
  createSyntheticEquipmentPreviewUrl,
  getPreferredInferenceMode,
  inspectHybridRoutingDecision,
  runHybridRace,
  scrubSensitiveDetails,
  selectEscalationMode,
  setPreferredInferenceMode,
  streamSafetyProcedure,
  SYNTHETIC_EQUIPMENT_SAMPLES,
  triageServiceRequest,
  warmUpOnDeviceModel,
  type HybridRaceResult,
  type OnDeviceStatus,
  type ServiceDocumentAnalysis,
  type SyntheticEquipmentAsset,
  type SyntheticEquipmentSampleId,
} from './hybrid';

const MODES: Array<{ value: InferenceMode; label: string; hint: string }> = [
  {
    value: InferenceMode.PREFER_ON_DEVICE,
    label: 'PREFER_ON_DEVICE',
    hint: 'Runs Gemini Nano 4 locally first; falls back to Cloud Gemini when unavailable.',
  },
  {
    value: InferenceMode.ONLY_ON_DEVICE,
    label: 'ONLY_ON_DEVICE',
    hint: 'Strict zero-cloud local privacy / offline mode via Gemini Nano 4.',
  },
  {
    value: InferenceMode.PREFER_IN_CLOUD,
    label: 'PREFER_IN_CLOUD',
    hint: 'Uses Cloud Gemini first and falls back to on-device when offline.',
  },
  {
    value: InferenceMode.ONLY_IN_CLOUD,
    label: 'ONLY_IN_CLOUD',
    hint: 'Forces Cloud Gemini via Firebase AI Logic + App Check.',
  },
];

const COMPACT_DOC_SAMPLE =
  'Carrier 24ACC636A003 condenser field tag: compressor humming, dual-run capacitor 45/5 uF +/-5% 440VAC reading 31 uF on HERM terminal. Contactor coil 24VAC intact. Verify subcooling target 10F after replacement.';

const COMPLEX_MANUAL_SAMPLE = [
  'OEM INSTALLATION & DIAGNOSTIC SERVICE MANUAL — HIGH-EFFICIENCY CONDENSING GAS FURNACE SERIES 96AF2V (MODELS 060V17, 080V17, 100V21)',
  'SECTION 1: COMBUSTION AIR, VENTING & LOCKOUT CODES. Fault Code E4 / 33: Limit circuit open or flame rollout switch tripped. Technicians must inspect heat exchanger primary cells, verify static pressure across evaporator coil does not exceed 0.50 in. w.c., and confirm gas manifold pressure is calibrated between 3.2 and 3.5 in. w.c. on high fire (natural gas) and 1.6 in. w.c. on low fire.',
  'SECTION 2: CONDENSATE TRAP & PRESSURE SWITCH DIAGNOSTICS. Fault Code 24 / Pressure Switch Stuck Open: Inspect PVC intake and exhaust terminations for ice or debris blockage, prime condensate trap completely before restart, and verify induced draft blower amperage against nameplate FLA.',
  'SECTION 3: ELECTRICAL CLEARANCES & FLAME SENSOR MICROAMP THRESHOLDS. Disconnect 120VAC branch circuit breaker and lock out service switch prior to removing blower door. Flame rectification current must measure between 1.5 uA and 6.0 uA DC in series with flame rod lead; clean sinteredoxide rod only with fine steel wool if reading drops below 1.2 uA. Torque gas valve inlet union to OEM specification and soap-test all joints before restoring occupancy.',
  'SECTION 4: ECM BLOWER TAP SCHEDULE & TEMPERATURE RISE. Confirm supply-to-return temperature rise stays strictly within 35F-65F nameplate window after 12 minutes of continuous high-stage firing.',
].join('\n\n');

export type HybridLabPreset = {
  id: string;
  label: string;
  badge: 'EMERGENCY' | 'DEAD-ZONE' | 'ESCALATION';
  mode: InferenceMode;
  summary: string;
  piiInput: string;
  docInput: string;
  safetyInput: string;
  racePrompt: string;
};

export const HYBRID_LAB_PRESETS: HybridLabPreset[] = [
  {
    id: 'gas-leak-emergency',
    label: 'Gas Leak Emergency',
    badge: 'EMERGENCY',
    mode: InferenceMode.PREFER_ON_DEVICE,
    summary: 'Multi-hazard gas odor + buzzing breaker panel routed on-device first with local PII scrubbing.',
    piiInput:
      'EMERGENCY: Sulfur gas odor by basement water heater shutoff. Gate code is 6412#, alarm pin 8830, homeowner clara.v@example.com.',
    docInput:
      'Rheem PROG50-38N RH62 atmospheric gas water heater tag: faint mercaptan odor near gas control union, T&P valve 150 PSI / 210F weeping, verify shutoff cock & draft hood.',
    safetyInput:
      'Active natural gas odor near basement water heater pilot while adjacent 200A breaker panel is buzzing — avoid operating electrical switches.',
    racePrompt:
      'Sulfur gas smell in basement mechanical room near water heater and buzzing subpanel; sequence immediate shutoff steps.',
  },
  {
    id: 'sub-basement-dead-zone',
    label: 'Sub-Basement Dead-Zone',
    badge: 'DEAD-ZONE',
    mode: InferenceMode.ONLY_ON_DEVICE,
    summary: 'Zero-signal vault scenario locked to ONLY_ON_DEVICE (Gemini Nano 4) with zero cloud egress.',
    piiInput:
      'Dead-zone vault room (0 bars cell/Wi-Fi): Carrier condenser contactor pitted, swapped 45/5 capacitor. Keypad 3109#, wifi password vaultservice26.',
    docInput: COMPACT_DOC_SAMPLE,
    safetyInput:
      'Technician inside zero-signal concrete sub-basement vault with 240VAC condenser disconnect arc-flash hazard and refrigerant oil leak.',
    racePrompt:
      'Zero-connectivity basement mechanical vault: compressor locked rotor 68A LRA, burnt 2-pole contactor, offline diagnosis & SKU list.',
  },
  {
    id: 'burst-main-flood-escalation',
    label: 'Burst Main & 240V Flood',
    badge: 'ESCALATION',
    mode: InferenceMode.PREFER_ON_DEVICE,
    summary: 'Standing water near 240V outlet + >1,200-char OEM manual to trigger Smart Cloud Escalation.',
    piiInput:
      'Main copper riser burst behind laundry wall flooding near 240V dryer receptacle. Lockbox 5520, contact tenantamir@example.com.',
    docInput: COMPLEX_MANUAL_SAMPLE,
    safetyInput:
      'Pressurized 3/4-inch copper main burst in laundry alcove; standing water rising toward energized 240V 30A dryer outlet.',
    racePrompt:
      'Standing water from burst copper supply pipe pooling 2 inches below energized 240V laundry receptacle; emergency water and power shutoff.',
  },
];

type VisionDiagnosisResult = Awaited<ReturnType<typeof analyzeEquipmentPhoto>>;
type InspectorTarget = 'combined' | 'manual' | 'pii';

export function HybridLabDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [status, setStatus] = useState<OnDeviceStatus>('unavailable');
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [simulateDeadZone, setSimulateDeadZone] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<InspectorTarget>('combined');
  const [mode, setMode] = useState<InferenceMode>(getPreferredInferenceMode());
  const [remote, setRemote] = useState<HybridRemoteSettings>(getHybridRemoteSettings());
  const [progress, setProgress] = useState<number | null>(null);
  const [warmupNote, setWarmupNote] = useState('');
  const [activePresetId, setActivePresetId] = useState('');
  const [presetStatus, setPresetStatus] = useState('');
  const [piiInput, setPiiInput] = useState(
    'Water heater leaking in garage. Gate code is 4821# and alarm pin 9012. Call me at homeowner@example.com.',
  );
  const [piiOutput, setPiiOutput] = useState('');
  const [benchmarkNote, setBenchmarkNote] = useState('');

  const [selectedEquipmentId, setSelectedEquipmentId] = useState<SyntheticEquipmentSampleId>(
    SYNTHETIC_EQUIPMENT_SAMPLES[0]!.id,
  );
  const [equipmentAsset, setEquipmentAsset] = useState<SyntheticEquipmentAsset | null>(null);
  const [equipmentDiagnosis, setEquipmentDiagnosis] = useState<VisionDiagnosisResult | null>(null);
  const [equipmentError, setEquipmentError] = useState('');
  const [equipmentStatus, setEquipmentStatus] = useState('');

  const [docInput, setDocInput] = useState(COMPACT_DOC_SAMPLE);
  const [docAnalysis, setDocAnalysis] = useState<ServiceDocumentAnalysis | null>(null);
  const [docError, setDocError] = useState('');

  const [safetyInput, setSafetyInput] = useState(
    'Strong gas odor near basement furnace shutoff valve while breaker panel is buzzing.',
  );
  const [streamedSafety, setStreamedSafety] = useState('');
  const [safetyMeta, setSafetyMeta] = useState('');

  const [racePrompt, setRacePrompt] = useState(
    'Main water supply pipe burst behind laundry wall; floor drain overflowing near 240V dryer outlet.',
  );
  const [raceResult, setRaceResult] = useState<HybridRaceResult | null>(null);
  const [raceError, setRaceError] = useState('');

  const [telemetry, setTelemetry] = useState<TelemetryRecord[]>([]);
  const [busy, setBusy] = useState(false);

  useHybridLabSync({
    open,
    setStatus,
    setRemote,
    setTelemetry,
    setOnline,
  });

  if (!open) return null;

  const effectiveOnline = online && !simulateDeadZone;
  const inspectedText =
    inspectorTarget === 'manual'
      ? docInput
      : inspectorTarget === 'pii'
        ? piiInput
        : [piiInput.trim(), docInput.trim()].filter(Boolean).join('\n');

  const routingInspection = inspectHybridRoutingDecision({
    text: inspectedText,
    activeMode: mode,
    online: effectiveOnline,
    onDeviceStatus: status,
    threshold: remote.complexPromptCharThreshold,
    cloudFastModel: remote.cloudFastModel,
    cloudVisionModel: remote.cloudVisionModel,
  });

  const selectedEquipment =
    SYNTHETIC_EQUIPMENT_SAMPLES.find((sample) => sample.id === selectedEquipmentId) ??
    SYNTHETIC_EQUIPMENT_SAMPLES[0]!;
  const equipmentPreviewUrl =
    equipmentAsset?.sample.id === selectedEquipment.id
      ? equipmentAsset.previewDataUrl
      : createSyntheticEquipmentPreviewUrl(selectedEquipment);

  const escalationPreview = selectEscalationMode(docInput, {
    threshold: remote.complexPromptCharThreshold,
    online: effectiveOnline,
  });
  const savings = calculateTelemetrySavings(telemetry);

  async function handleWarmup() {
    setWarmupNote('');
    setProgress(0);
    try {
      await warmUpOnDeviceModel((pct) => setProgress(pct));
      setProgress(100);
      setStatus('available');
      setWarmupNote('Gemini Nano 4 initialized and cached on this device.');
    } catch (cause) {
      setProgress(null);
      setWarmupNote(
        cause instanceof Error
          ? cause.message
          : 'Enable chrome://flags/#optimization-guide-on-device-model (BypassPerfRequirement), #prompt-api-for-gemini-nano, and on Chrome Canary "Gemma 4 for Built-in AI", then relaunch to warm up the on-device model.',
      );
    }
  }

  async function runPrivacyScrub() {
    setBusy(true);
    try {
      const result = await scrubSensitiveDetails(piiInput, InferenceMode.ONLY_ON_DEVICE);
      setPiiOutput(
        `[${result.where.toUpperCase()} · ${result.latencyMs}ms · Redacted: ${result.redactedTypes.join(', ') || 'none'}] ${result.scrubbedText}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function applyLabPreset(preset: HybridLabPreset) {
    setActivePresetId(preset.id);
    setMode(preset.mode);
    setPreferredInferenceMode(preset.mode);
    setSimulateDeadZone(preset.badge === 'DEAD-ZONE');
    setPiiInput(preset.piiInput);
    setDocInput(preset.docInput);
    setSafetyInput(preset.safetyInput);
    setRacePrompt(preset.racePrompt);
    setPiiOutput('');
    setBenchmarkNote('');
    setDocAnalysis(null);
    setDocError('');
    setStreamedSafety('');
    setSafetyMeta('');
    setRaceResult(null);
    setRaceError('');
    setPresetStatus(`Preset active: ${preset.label} (${preset.mode}) — ${preset.summary}`);
  }

  function handleSelectEquipment(sampleId: SyntheticEquipmentSampleId) {
    setSelectedEquipmentId(sampleId);
    setEquipmentDiagnosis(null);
    setEquipmentError('');
    setEquipmentStatus('');
  }

  async function handleGenerateEquipmentAsset() {
    setBusy(true);
    setEquipmentError('');
    try {
      const asset = await createSyntheticEquipmentBlob(selectedEquipment);
      setEquipmentAsset(asset);
      setEquipmentStatus(
        `Generated ${asset.mediaType} (${asset.renderer.toUpperCase()}, ${asset.byteSize} bytes) for ${selectedEquipment.modelNumber}.`,
      );
    } catch (cause) {
      setEquipmentError(
        cause instanceof Error ? cause.message : 'Could not render synthetic equipment asset.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDiagnoseEquipment() {
    setBusy(true);
    setEquipmentError('');
    setEquipmentDiagnosis(null);
    try {
      const asset = await createSyntheticEquipmentBlob(selectedEquipment);
      setEquipmentAsset(asset);
      setEquipmentStatus(
        `Rendered ${asset.mediaType} (${asset.renderer.toUpperCase()}, ${asset.byteSize} bytes) — invoking Cloud Gemini Multimodal…`,
      );
      const result = await analyzeEquipmentPhoto(
        {
          media_type: asset.mediaType,
          image_base64: asset.imageBase64,
        },
        selectedEquipment.contextNote,
      );
      setEquipmentDiagnosis(result);
      setEquipmentStatus(
        `Diagnosed ${selectedEquipment.label} via ${result.where.toUpperCase()} (${result.latencyMs}ms).`,
      );
    } catch (cause) {
      setEquipmentError(
        cause instanceof Error ? cause.message : 'Gemini Multimodal equipment diagnosis failed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function runBenchmark() {
    setBusy(true);
    setBenchmarkNote('');
    try {
      const result = await triageServiceRequest(safetyInput, mode);
      setBenchmarkNote(
        `Source: ${result.where.toUpperCase()} · ${result.latencyMs}ms · Trade: ${result.service.toUpperCase()} (${result.urgency}) — ${result.summary}`,
      );
    } catch (cause) {
      setBenchmarkNote(cause instanceof Error ? cause.message : 'Benchmark failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyzeDocument() {
    setBusy(true);
    setDocError('');
    setDocAnalysis(null);
    try {
      const result = await analyzeServiceDocument(docInput, undefined, { online: effectiveOnline, mode });
      setDocAnalysis(result);
    } catch (cause) {
      setDocError(cause instanceof Error ? cause.message : 'Document analysis failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStreamSafety() {
    setBusy(true);
    setStreamedSafety('');
    setSafetyMeta('Streaming safety checklist…');
    try {
      const result = await streamSafetyProcedure(safetyInput, {
        mode,
        onChunk: (update) => {
          setStreamedSafety(update.fullText);
          setSafetyMeta(
            `Streaming [${update.where.toUpperCase()}] · ${update.chunkCount} chunks · ${update.elapsedMs}ms`,
          );
        },
      });
      setStreamedSafety(result.text);
      setSafetyMeta(
        `Completed [${result.where.toUpperCase()}] · TTFT ${result.firstTokenMs}ms · Total ${result.latencyMs}ms · ${result.chunkCount} chunks`,
      );
    } catch (cause) {
      setSafetyMeta(cause instanceof Error ? cause.message : 'Streaming safety procedure failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunRace() {
    setBusy(true);
    setRaceError('');
    setRaceResult(null);
    try {
      const result = await runHybridRace(racePrompt);
      setRaceResult(result);
    } catch (cause) {
      setRaceError(cause instanceof Error ? cause.message : 'Side-by-side race failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Firebase AI Logic Hybrid Lab">
      <aside className="lab-drawer">
        <div className="lab-header">
          <div>
            <p className="eyebrow">FIREBASE AI LOGIC · #BUILDHYBRIDAI 2026</p>
            <h2>Hybrid AI Control & Telemetry Lab</h2>
          </div>
          <button type="button" className="button secondary small-button" onClick={onClose} aria-label="Close Hybrid Lab">
            <X size={16} />
          </button>
        </div>

        <section className="lab-section preset-bar" role="group" aria-label="Hybrid Lab 1-Click Sample Presets">
          <span className="preset-bar-label">
            <Zap size={13} /> 1-CLICK JUDGE SCENARIO PRESETS (EMERGENCY &amp; DEAD-ZONE)
          </span>
          <div className="preset-chip-row">
            {HYBRID_LAB_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`preset-chip ${activePresetId === preset.id ? 'active' : ''}`}
                disabled={busy}
                aria-pressed={activePresetId === preset.id}
                onClick={() => applyLabPreset(preset)}
              >
                <span
                  className={`preset-chip-tag ${preset.badge === 'EMERGENCY' ? 'emergency' : preset.badge === 'DEAD-ZONE' ? 'dead-zone' : 'escalation'}`}
                >
                  {preset.badge}
                </span>
                {preset.label}
              </button>
            ))}
          </div>
          {presetStatus && (
            <p className="small preset-status" role="status">
              {presetStatus}
            </p>
          )}
        </section>

        <section className="lab-section">
          <h3>1. On-Device Gemini Nano 4 Runtime</h3>
          <p className="small">
            Browser status: <strong>{status}</strong> · Firebase configured:{' '}
            <strong>{isFirebaseConfigured() ? 'yes' : 'no'}</strong> ·{' '}
            <strong data-testid="lab-app-check-status">{describeAppCheckStatus(getAppCheckStatus())}</strong>
          </p>
          <div className="button-row" style={{ marginTop: 10 }}>
            <button type="button" className="button primary small-button" onClick={() => void handleWarmup()}>
              <Download size={15} /> Warm up Gemini Nano 4
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => void checkOnDeviceAvailability().then(setStatus)}
            >
              <RefreshCw size={15} /> Re-check availability
            </button>
          </div>
          {progress !== null && (
            <progress max={100} value={progress} style={{ width: '100%', marginTop: 10 }} />
          )}
          {warmupNote && <p className="small" role="status">{warmupNote}</p>}
        </section>

        <section className="lab-section">
          <h3>2. Live InferenceMode Routing</h3>
          <div className="mode-grid">
            {MODES.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`mode-card ${mode === item.value ? 'active' : ''}`}
                onClick={() => {
                  setMode(item.value);
                  setPreferredInferenceMode(item.value);
                }}
              >
                <strong>{item.label}</strong>
                <span>{item.hint}</span>
              </button>
            ))}
          </div>
          <p className="small" style={{ marginTop: 8 }}>
            <ShieldCheck size={13} /> Remote Config models: Fast <code>{remote.cloudFastModel}</code> · Vision{' '}
            <code>{remote.cloudVisionModel}</code> · Gemini Live <code>{remote.liveVoiceModel}</code> ({remote.liveVoiceName})
          </p>
        </section>

        <section
          className="lab-section"
          aria-label="Deterministic Hybrid Routing Decision Inspector"
        >
          <h3>
            <GitBranch size={15} /> 3. Deterministic Hybrid Routing Decision Inspector
          </h3>
          <div className="inspector-toolbar">
            <div className="preset-chip-row" role="group" aria-label="Inspector payload source">
              {(
                [
                  { id: 'combined', label: 'Combined Inputs' },
                  { id: 'manual', label: 'Manual Only' },
                  { id: 'pii', label: 'PII Note Only' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`preset-chip ${inspectorTarget === option.id ? 'active' : ''}`}
                  aria-pressed={inspectorTarget === option.id}
                  onClick={() => setInspectorTarget(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`preset-chip ${simulateDeadZone ? 'active' : ''}`}
              aria-pressed={simulateDeadZone}
              onClick={() => setSimulateDeadZone((prev) => !prev)}
            >
              {effectiveOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
              {simulateDeadZone ? 'Dead-Zone Simulated' : 'Simulate Dead-Zone'}
            </button>
          </div>

          <div className="routing-inspector-grid">
            <div className="routing-stat">
              <span className="routing-stat-label">charCount</span>
              <strong data-testid="inspector-char-count">
                {routingInspection.charCount} / {routingInspection.threshold}
              </strong>
            </div>
            <div className="routing-stat">
              <span className="routing-stat-label">sectionCount</span>
              <strong data-testid="inspector-section-count">{routingInspection.sectionCount}</strong>
            </div>
            <div className="routing-stat">
              <span className="routing-stat-label">piiTypes</span>
              <strong data-testid="inspector-pii-types">
                {routingInspection.piiTypes.length > 0 ? routingInspection.piiTypes.join(', ') : 'none'}
              </strong>
            </div>
            <div className="routing-stat">
              <span className="routing-stat-label">Connectivity</span>
              <strong data-testid="inspector-connectivity">
                {routingInspection.connectivity} ({routingInspection.online ? 'online' : 'offline'})
              </strong>
            </div>
            <div className="routing-stat">
              <span className="routing-stat-label">Active Mode</span>
              <strong data-testid="inspector-active-mode">{routingInspection.activeMode}</strong>
            </div>
            <div className="routing-stat">
              <span className="routing-stat-label">Predicted InferenceSource</span>
              <span
                data-testid="inspector-predicted-source"
                className={`source-pill ${
                  routingInspection.predictedSource === InferenceSource.ON_DEVICE
                    ? 'on-device'
                    : routingInspection.predictedSource === InferenceSource.IN_CLOUD
                      ? 'in-cloud'
                      : 'blocked'
                }`}
              >
                {routingInspection.predictedSource === InferenceSource.ON_DEVICE
                  ? 'ON_DEVICE'
                  : routingInspection.predictedSource === InferenceSource.IN_CLOUD
                    ? 'IN_CLOUD'
                    : 'BLOCKED'}
              </span>
            </div>
          </div>

          <p className="small" role="status">
            <strong>Target:</strong> <code>{routingInspection.targetModel}</code> ·{' '}
            {routingInspection.decisionSummary}
          </p>

          <div
            className="invariant-list"
            role="list"
            aria-label="Formal TLA+ and Lean 4 Invariant Guarantees"
          >
            {routingInspection.invariants.map((invariant) => (
              <div key={invariant.id} className="invariant-card" role="listitem">
                <div className="invariant-card-top">
                  <code>{invariant.id}</code>
                  <span className="invariant-spec">{invariant.spec}</span>
                  <span
                    className={`source-pill ${
                      invariant.status === 'blocked_offline' ? 'blocked' : 'on-device'
                    }`}
                  >
                    <CheckCircle2 size={11} />{' '}
                    {invariant.status === 'blocked_offline' ? 'GUARD BLOCKED' : 'VERIFIED'}
                  </span>
                </div>
                <p className="small">{invariant.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section
          className="lab-section"
          aria-label="Multimodal Equipment Nameplate and Thermal Fault Generator"
        >
          <h3>
            <Camera size={15} /> 4. Multimodal Equipment Nameplate &amp; Thermal Fault Generator
          </h3>
          <p className="small">
            Generate deterministic synthetic OEM nameplates + IR thermal overlays for 1-click Gemini Multimodal
            Vision inspection without requiring physical hardware on site.
          </p>
          <div
            className="preset-chip-row"
            role="group"
            aria-label="1-Click Synthetic Equipment Presets"
            style={{ marginTop: 10 }}
          >
            {SYNTHETIC_EQUIPMENT_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                className={`preset-chip ${selectedEquipment.id === sample.id ? 'active' : ''}`}
                disabled={busy}
                aria-pressed={selectedEquipment.id === sample.id}
                onClick={() => handleSelectEquipment(sample.id)}
              >
                <span
                  className={`preset-chip-tag ${
                    sample.urgency === 'emergency'
                      ? 'emergency'
                      : sample.trade === 'hvac'
                        ? 'escalation'
                        : 'dead-zone'
                  }`}
                >
                  {sample.trade.toUpperCase()}
                </span>
                {sample.label}
              </button>
            ))}
          </div>

          <div className="equipment-preview-frame">
            <img
              src={equipmentPreviewUrl}
              alt={`Synthetic equipment nameplate and thermal fault preview: ${selectedEquipment.label}`}
            />
            <div className="equipment-meta-row">
              <span>
                <strong>{selectedEquipment.manufacturer}</strong> · Model <code>{selectedEquipment.modelNumber}</code>
              </span>
              <span>
                Thermal Peak <strong>{selectedEquipment.thermalPeakF}°F</strong> (Ambient {selectedEquipment.ambientTempF}°F)
              </span>
            </div>
            {equipmentAsset && equipmentAsset.sample.id === selectedEquipment.id && (
              <div className="equipment-meta-row">
                <span>
                  Asset: <strong>{equipmentAsset.renderer.toUpperCase()}</strong> ({equipmentAsset.mediaType})
                </span>
                <span>
                  {equipmentAsset.width}×{equipmentAsset.height}px · {equipmentAsset.byteSize} bytes
                </span>
              </div>
            )}
          </div>

          <ul className="equipment-cues">
            {selectedEquipment.visualCues.map((cue) => (
              <li key={cue}>{cue}</li>
            ))}
          </ul>

          <div className="button-row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="button secondary small-button"
              disabled={busy}
              onClick={() => void handleGenerateEquipmentAsset()}
            >
              <Camera size={14} /> Render Canvas/SVG Blob
            </button>
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => void handleDiagnoseEquipment()}
            >
              <Sparkles size={14} /> Diagnose with Gemini Multimodal
            </button>
          </div>

          {equipmentStatus && (
            <p className="small" style={{ marginTop: 8 }} role="status">
              {equipmentStatus}
            </p>
          )}
          {equipmentError && (
            <p className="notice error" role="status">
              {equipmentError}
            </p>
          )}
          {equipmentDiagnosis && (
            <div className="triage-card" role="status">
              <div className="triage-card-top">
                <strong>{equipmentDiagnosis.equipment}</strong>
                <span className={`source-pill ${equipmentDiagnosis.where === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                  {equipmentDiagnosis.where.toUpperCase()} · {equipmentDiagnosis.latencyMs}ms
                </span>
              </div>
              <p className="small" style={{ marginTop: 4 }}>
                <strong>Fault:</strong> {equipmentDiagnosis.issue}
              </p>
              <p className="small" style={{ marginTop: 4 }}>
                <strong>Uncertainty:</strong> {equipmentDiagnosis.uncertainty}
              </p>
              {equipmentDiagnosis.recommended_actions.length > 0 && (
                <ul>
                  {equipmentDiagnosis.recommended_actions.map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="lab-section">
          <h3>5. On-Device Privacy Shield (Gate Codes & PII)</h3>
          <textarea
            rows={2}
            value={piiInput}
            onChange={(event) => setPiiInput(event.target.value)}
            aria-label="Test PII scrubber note"
          />
          <div className="button-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="button secondary small-button"
              disabled={busy}
              onClick={() => void runPrivacyScrub()}
            >
              <Lock size={14} /> Scrub locally on-device
            </button>
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => void runBenchmark()}
            >
              <Cpu size={14} /> Run Hybrid Triage Benchmark
            </button>
          </div>
          {piiOutput && <p className="notice" role="status">{piiOutput}</p>}
          {benchmarkNote && <p className="notice" role="status">{benchmarkNote}</p>}
        </section>

        <section className="lab-section">
          <h3>
            <FileText size={15} /> 6. Smart Document Complexity Escalator
          </h3>
          <div className="escalator-meta">
            <span className="small">
              Length: <strong>{escalationPreview.charCount}</strong> / {escalationPreview.threshold} chars
            </span>
            <span className={`source-pill ${escalationPreview.escalated ? 'in-cloud' : 'on-device'}`}>
              {escalationPreview.mode.toUpperCase()}
            </span>
          </div>
          <div className="button-row" style={{ marginBottom: 8 }}>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => setDocInput(COMPACT_DOC_SAMPLE)}
            >
              Load Compact Tag (&lt;= {escalationPreview.threshold})
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => setDocInput(COMPLEX_MANUAL_SAMPLE)}
            >
              Load OEM Manual (&gt; {escalationPreview.threshold})
            </button>
          </div>
          <textarea
            rows={3}
            value={docInput}
            onChange={(event) => setDocInput(event.target.value)}
            aria-label="Service manual or field document"
          />
          <div className="button-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => void handleAnalyzeDocument()}
            >
              <Sparkles size={14} /> Analyze with Smart Escalator
            </button>
          </div>
          {docError && <p className="notice error" role="status">{docError}</p>}
          {docAnalysis && (
            <div className="triage-card" role="status">
              <div className="triage-card-top">
                <strong>{docAnalysis.equipment}</strong>
                <span className={`source-pill ${docAnalysis.where === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                  {docAnalysis.where.toUpperCase()} · {docAnalysis.latencyMs}ms
                </span>
              </div>
              <p className="small" style={{ marginTop: 4 }}>{docAnalysis.routeReason}</p>
              <p className="small" style={{ marginTop: 6 }}>
                <strong>Specs:</strong> {docAnalysis.recommendedSpecs}
              </p>
              {docAnalysis.keyFindings.length > 0 && (
                <ul>
                  {docAnalysis.keyFindings.map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="lab-section">
          <h3>
            <Flame size={15} /> 7. Streaming Safety Copilot
          </h3>
          <textarea
            rows={2}
            value={safetyInput}
            onChange={(event) => setSafetyInput(event.target.value)}
            aria-label="Safety procedure scenario"
          />
          <div className="button-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => void handleStreamSafety()}
            >
              <Flame size={14} /> Stream Safety Checklist
            </button>
          </div>
          {safetyMeta && <p className="small" style={{ marginTop: 8 }} role="status">{safetyMeta}</p>}
          {streamedSafety && <pre className="stream-box">{streamedSafety}</pre>}
        </section>

        <section className="lab-section">
          <h3>
            <Gauge size={15} /> 8. Side-by-Side Hybrid Race Arena
          </h3>
          <textarea
            rows={2}
            value={racePrompt}
            onChange={(event) => setRacePrompt(event.target.value)}
            aria-label="Hybrid race prompt"
          />
          <div className="button-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => void handleRunRace()}
            >
              <Gauge size={14} /> Run Side-by-Side Race
            </button>
          </div>
          {raceError && <p className="notice error" role="status">{raceError}</p>}
          {raceResult && (
            <div style={{ marginTop: 10 }} role="status">
              <p className="small">
                Prompt tokens (<code>countTokens</code>): <strong>{raceResult.promptTokens}</strong>
                {raceResult.winner !== 'none' && (
                  <>
                    {' '}· Fastest: <strong>{raceResult.winner.toUpperCase()}</strong>
                    {raceResult.latencyDeltaMs !== null ? ` (Δ ${raceResult.latencyDeltaMs}ms)` : ''}
                  </>
                )}
              </p>
              <div className="race-grid">
                {[raceResult.onDevice, raceResult.inCloud].map((lane) => (
                  <div key={lane.label} className="race-lane">
                    <div className="triage-card-top">
                      <strong>{lane.label}</strong>
                      <span className={`source-pill ${lane.where === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                        {lane.latencyMs}ms
                      </span>
                    </div>
                    <p className="small">
                      Model: <code>{lane.model}</code> · {lane.tokens} tok · ${lane.estimatedCostUsd.toFixed(5)} ·{' '}
                      {lane.networkBytes} B
                    </p>
                    {lane.status === 'ok' ? (
                      <p className="small" style={{ color: 'var(--dark)' }}>
                        {lane.service ? `${lane.service.toUpperCase()} (${lane.urgency}) — ` : ''}
                        {lane.summary}
                      </p>
                    ) : (
                      <p className="small">{lane.error}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="lab-section">
          <h3>
            <Activity size={15} /> 9. Cost & Privacy Savings Meter + Live Telemetry
          </h3>
          <div className="savings-grid" aria-label="Cost and privacy savings meter">
            <div className="savings-stat">
              <strong>{savings.onDeviceSharePercent}%</strong>
              <span>On-Device Share ({savings.onDeviceRuns}/{savings.totalRuns})</span>
            </div>
            <div className="savings-stat">
              <strong>${savings.estimatedCloudCostSavedUsd.toFixed(4)}</strong>
              <span>Cloud Spend Saved ($0 Local)</span>
            </div>
            <div className="savings-stat">
              <strong>{savings.privatePromptsKeptLocal}</strong>
              <span>Zero-Egress Local Prompts</span>
            </div>
            <div className="savings-stat">
              <strong>
                {savings.avgOnDeviceLatencyMs || '—'}ms / {savings.avgCloudLatencyMs || '—'}ms
              </strong>
              <span>Avg Local vs Cloud Latency</span>
            </div>
          </div>
          <p className="small" style={{ marginTop: 10 }}>
            Live runs from Desktop PWA, Chrome Extension, Android, iOS, and macOS:
          </p>
          <div className="telemetry-list">
            {telemetry.length === 0 ? (
              <p className="small">Run triage, privacy scrub, or field note structuring to record live telemetry.</p>
            ) : (
              telemetry.slice(0, 8).map((entry) => (
                <div key={entry.id} className="telemetry-row">
                  <span>
                    <strong>{entry.platform}</strong> · {entry.task}
                  </span>
                  <span className={`source-pill ${entry.source === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                    {entry.source.toUpperCase()} · {Math.round(entry.latency_ms)}ms
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
