import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REMOTE_SETTINGS,
  getAppCheckStatus,
  type AppCheckState,
  type HybridRemoteSettings,
  type WorkstationSession,
} from '../firebase';
import {
  INITIAL_PREVIEW_CREW,
  INITIAL_PREVIEW_INVENTORY,
  INITIAL_PREVIEW_QUOTES,
  INITIAL_PREVIEW_REQUESTS,
  recordTelemetryToFirestore,
  type BookingRecord,
  type CrewMember,
  type DispatchRequest,
  type InventoryRecord,
  type SyncStatus,
  type TelemetryDoc,
  type WorkstationQuote,
} from '../firestoreWorkstation';
import {
  useWorkstationBootstrap,
  useWorkstationShortcuts,
  useWorkstationSubscriptions,
  type StoppableVoiceSession,
  type WorkstationStage,
} from '../hooks/useWorkstationEffects';
import {
  computeTelemetrySummary,
  estimateBayAreaEtaMinutes,
  inferRequiredSkusForRequest,
  InferenceMode,
  matchCrewByPreference,
  parseDocumentAnalysis,
  parseFieldNoteResult,
  parseTriageResult,
  rankCrewForRequest,
  runHybridRace,
  scrubPiiLocallyRegex,
  selectDocumentRoute,
  splitDocumentIntoChunks,
  streamRepairProcedure,
  TRUST_PYRAMID_PROOF_TELEMETRY,
  type CrewCandidateInput,
  type OnDeviceStatus,
} from '../hybrid';
import {
  buildGoodBetterBestTiers,
  buildTelemetryReportPayload,
  formatPrintableWorkOrderHtml,
  formatTelemetryReportJson,
  getJudgeScenarioPreset,
  JUDGE_SCENARIO_PRESETS,
  previewJudgeScenarioTransition,
  resolveScenarioInferenceMode,
  WorkstationApp,
} from '../WorkstationApp';

/** Hand-written test fixture only; never shipped to the UI or Firestore. */
const SAMPLE_TELEMETRY_FIXTURE: TelemetryDoc[] = [
  {
    id: 'seed_tel_1',
    created_at: new Date(Date.now() - 4 * 60_000).toISOString(),
    platform: 'desktop-workstation',
    task: 'manual_escalator_nano',
    mode: 'prefer_on_device',
    source: 'on_device',
    latency_ms: 142,
    model: 'gemini-nano-4',
    offline: false,
    cost_usd: 0,
    network_bytes: 0,
  },
  {
    id: 'seed_tel_2',
    created_at: new Date(Date.now() - 6 * 60_000).toISOString(),
    platform: 'android',
    task: 'emergency_triage',
    mode: 'prefer_on_device',
    source: 'on_device',
    latency_ms: 168,
    model: 'gemini-nano-4',
    offline: true,
    cost_usd: 0,
    network_bytes: 0,
  },
  {
    id: 'seed_tel_3',
    created_at: new Date(Date.now() - 9 * 60_000).toISOString(),
    platform: 'macos',
    task: 'streaming_repair_copilot',
    mode: 'prefer_on_device',
    source: 'on_device',
    latency_ms: 129,
    model: 'apple-foundation-on-device',
    offline: false,
    cost_usd: 0,
  },
  {
    id: 'seed_tel_4',
    created_at: new Date(Date.now() - 12 * 60_000).toISOString(),
    platform: 'desktop-workstation',
    task: 'manual_escalator_cloud',
    mode: 'prefer_in_cloud',
    source: 'in_cloud',
    latency_ms: 684,
    model: 'gemini-3.5-flash',
    offline: false,
  },
  {
    id: 'seed_tel_5',
    created_at: new Date(Date.now() - 16 * 60_000).toISOString(),
    platform: 'chrome-ext',
    task: 'privacy_scrub',
    mode: 'only_on_device',
    source: 'on_device',
    latency_ms: 94,
    model: 'gemini-nano-4',
    offline: false,
    cost_usd: 0,
  },
];

describe('SiteSight Desktop Hybrid AI Engine & Workstation', () => {
  it('configures Gemini 3.5 & Aoede Remote Config defaults and debug_ready App Check on localhost', () => {
    expect(DEFAULT_REMOTE_SETTINGS.cloudFastModel).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_REMOTE_SETTINGS.cloudVisionModel).toBe('gemini-3.5-flash');
    expect(DEFAULT_REMOTE_SETTINGS.liveVoiceModel).toBe(
      'gemini-2.5-flash-native-audio-preview-12-2025',
    );
    expect(DEFAULT_REMOTE_SETTINGS.liveVoiceName).toBe('Aoede');
    expect(DEFAULT_REMOTE_SETTINGS.complexPromptCharThreshold).toBe(1200);
    expect(getAppCheckStatus()).toBe('debug_ready');
  });

  it('routes compact documents (<= 1200 chars) to PREFER_ON_DEVICE Gemini Nano 4', () => {
    const shortNote = 'Condenser capacitor 45/5 uF swollen; compressor hums and clicks off.';
    const decision = selectDocumentRoute(shortNote, { online: true, threshold: 1200 });
    expect(decision.route).toBe('on_device_nano');
    expect(decision.mode).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(decision.targetModel).toBe('gemini-nano-4');
    expect(decision.escalatedToCloud).toBe(false);
    expect(decision.chunkedOffline).toBe(false);
    expect(decision.estimatedChunks).toBe(1);
  });

  it('escalates long service manuals (> 1200 chars) to PREFER_IN_CLOUD gemini-3.5-flash when online', () => {
    const longManual = 'SECTION 1: INVERTER HEAT PUMP DIAGNOSTICS. '.repeat(40);
    expect(longManual.length).toBeGreaterThan(1200);

    const decision = selectDocumentRoute(longManual, { online: true, threshold: 1200 });
    expect(decision.route).toBe('cloud_escalated');
    expect(decision.mode).toBe(InferenceMode.PREFER_IN_CLOUD);
    expect(decision.targetModel).toBe('gemini-3.5-flash');
    expect(decision.escalatedToCloud).toBe(true);
    expect(decision.chunkedOffline).toBe(false);
  });

  it('falls back to chunked ONLY_ON_DEVICE Nano summarization when > 1200 chars and offline', () => {
    const longManual = Array.from(
      { length: 6 },
      (_, idx) => `Paragraph ${idx + 1}: Check EEV stepper resistance 46 Ohms and LOTO disconnect. `.repeat(6),
    ).join('\n\n');
    expect(longManual.length).toBeGreaterThan(1200);

    const decision = selectDocumentRoute(longManual, { online: false, threshold: 1200 });
    expect(decision.route).toBe('offline_chunked_nano');
    expect(decision.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(decision.chunkedOffline).toBe(true);
    expect(decision.estimatedChunks).toBeGreaterThanOrEqual(2);

    const chunks = splitDocumentIntoChunks(longManual, 1100);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((chunk) => chunk.length <= 1100)).toBe(true);
  });

  it('scrubs gate codes, lockbox PINs, Wi-Fi secrets, emails, cards, and SSNs locally', () => {
    const raw =
      'Water heater leaking. Gate code is 4912#, lockbox pin: 8820, wifi password SuperSecret99, email owner@example.com, SSN 123-45-6789.';
    const result = scrubPiiLocallyRegex(raw);
    expect(result.scrubbed).not.toContain('4912#');
    expect(result.scrubbed).not.toContain('8820');
    expect(result.scrubbed).not.toContain('SuperSecret99');
    expect(result.scrubbed).not.toContain('owner@example.com');
    expect(result.scrubbed).not.toContain('123-45-6789');
    expect(result.redactedTypes).toEqual(
      expect.arrayContaining(['access_code', 'wifi_secret', 'email', 'ssn']),
    );
  });

  it('parses structured triage, field notes, and service manual JSON payloads accurately', () => {
    const triage = parseTriageResult(
      '{"service":"plumbing","urgency":"emergency","summary":"Gas odor by water heater.","safety_steps":["Turn gas control OFF","Ventilate area"]}',
    );
    expect(triage).toEqual({
      service: 'plumbing',
      urgency: 'emergency',
      summary: 'Gas odor by water heater.',
      safetySteps: ['Turn gas control OFF', 'Ventilate area'],
    });

    const fieldNote = parseFieldNoteResult(
      JSON.stringify({
        service_type: 'hvac',
        diagnosis: 'Open 45/5 dual run capacitor.',
        recommended_actions: ['Install new 45/5 capacitor', 'Verify subcooling'],
        parts: [{ sku: 'HVAC-CAP-455', name: '45/5 Capacitor', quantity: 1 }],
        labor_hours: 1.5,
        customer_summary: 'Replaced run capacitor and verified cooling.',
      }),
    );
    expect(fieldNote?.service_type).toBe('hvac');
    expect(fieldNote?.parts[0]?.sku).toBe('HVAC-CAP-455');

    const manual = parseDocumentAnalysis(
      JSON.stringify({
        trade: 'electrical',
        equipment: 'Square D QO 200A Main Load Center',
        summary: 'Verify zero voltage across main lugs before replacing branch GFCI.',
        critical_specs: ['Torque neutral lug to 20 lb-in'],
        diagnostic_steps: ['Measure L1-N and L2-N'],
        safety_warnings: ['De-energize main 200A breaker'],
      }),
    );
    expect(manual?.trade).toBe('electrical');
    expect(manual?.equipment).toContain('200A');
  });

  it('computes cross-platform telemetry ratios and $0 local run counts', () => {
    const summary = computeTelemetrySummary([
      { platform: 'desktop-workstation', source: 'on_device', latency_ms: 120, offline: false },
      { platform: 'android', source: 'on_device', latency_ms: 180, offline: true },
      { platform: 'desktop-workstation', source: 'in_cloud', latency_ms: 600, offline: false },
    ]);
    expect(summary.totalRuns).toBe(3);
    expect(summary.onDeviceRuns).toBe(2);
    expect(summary.zeroDollarLocalRuns).toBe(2);
    expect(summary.offlineDeadZoneRuns).toBe(1);
    expect(summary.onDeviceRatioPercent).toBe(67);
    expect(summary.avgOnDeviceLatencyMs).toBe(150);
    expect(summary.avgCloudLatencyMs).toBe(600);
  });

  it('renders the 3-column Workstation cleanly before sign-in and switches stages seamlessly', async () => {
    expect(typeof streamRepairProcedure).toBe('function');
    expect(typeof runHybridRace).toBe('function');

    render(React.createElement(WorkstationApp));

    expect(screen.getByTestId('desktop-workstation')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Active Service Queue & Fleet Operations/i }),
    ).toBeInTheDocument();
    const demoButtons = screen.getAllByRole('button', { name: /1-Click Judge Demo/i });
    expect(demoButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Manual Escalator/i }));
    expect(
      screen.getByRole('heading', { name: /Smart Document & Service Manual Escalator/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('escalator-route-banner')).toHaveTextContent(/gemini-nano-4/i);

    fireEvent.click(
      screen.getByRole('button', { name: /Load Multi-Section OEM Bulletin/i }),
    );
    expect(screen.getByTestId('escalator-route-banner')).toHaveTextContent(/gemini-3.5-flash/i);

    fireEvent.keyDown(window, { key: '3', ctrlKey: true });
    expect(
      screen.getByRole('heading', { name: /Side-by-Side Hybrid Inference Race Arena/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Gemini Live Voice/i }));
    expect(
      screen.getByRole('heading', { name: /Google Gemini Live Dispatch Voice Console/i }),
    ).toBeInTheDocument();

    fireEvent.click(demoButtons[0]);
    await waitFor(() => {
      expect(screen.getAllByText(/Judge Demo Contractor/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('evaluates all four 1-Click Judge Scenario Preset helpers across hybrid transitions', () => {
    expect(JUDGE_SCENARIO_PRESETS).toHaveLength(4);

    const storm = previewJudgeScenarioTransition('storm_outage_gas_shutoff', 1200);
    expect(storm.preset.targetStage).toBe('queue');
    expect(storm.preset.inferenceMode).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(resolveScenarioInferenceMode(storm.preset, true)).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(resolveScenarioInferenceMode(storm.preset, false)).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(storm.routeDecision.route).toBe('on_device_nano');

    const shorthand = previewJudgeScenarioTransition('basement_dead_zone_shorthand', 1200);
    expect(shorthand.preset.targetStage).toBe('queue');
    expect(Object.keys(shorthand.preset)).not.toContain('fallbackFieldNote');
    expect(shorthand.preset.inferenceMode).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(shorthand.charCount).toBeLessThanOrEqual(1200);
    expect(shorthand.routeDecision.route).toBe('on_device_nano');

    const heatPump = previewJudgeScenarioTransition('multipage_heat_pump_cloud_escalation', 1200);
    expect(heatPump.preset.targetStage).toBe('escalator');
    expect(resolveScenarioInferenceMode(heatPump.preset, true)).toBe(InferenceMode.PREFER_IN_CLOUD);
    expect(previewJudgeScenarioTransition('multipage_heat_pump_cloud_escalation', 1200, false).routeDecision.chunkedOffline).toBe(true);
    expect(heatPump.charCount).toBeGreaterThan(1200);
    expect(heatPump.routeDecision.route).toBe('cloud_escalated');
    expect(heatPump.routeDecision.targetModel).toBe('gemini-3.5-flash');
    expect(heatPump.routeDecision.escalatedToCloud).toBe(true);

    const privacy = previewJudgeScenarioTransition('gate_code_wifi_privacy_scrub', 1200);
    expect(getJudgeScenarioPreset('gate_code_wifi_privacy_scrub').inferenceMode).toBe(
      InferenceMode.ONLY_ON_DEVICE,
    );
    expect(privacy.piiPreview.scrubbed).not.toContain('9472#');
    expect(privacy.piiPreview.scrubbed).not.toContain('3108');
    expect(privacy.piiPreview.scrubbed).not.toContain('OakRidgeMesh!88');
    expect(privacy.piiPreview.scrubbed).not.toContain('priya.nair@example.com');
    expect(privacy.piiPreview.scrubbed).not.toContain('412-88-9012');
    expect(privacy.piiPreview.redactedTypes).toEqual(
      expect.arrayContaining(['access_code', 'wifi_secret', 'email', 'ssn']),
    );
  });

  it('formats Good/Better/Best printable Work-Order HTML and JSON Telemetry Report payloads cleanly', () => {
    const sampleQuote = {
      ...INITIAL_PREVIEW_QUOTES[0],
      customer_name: 'Maya Patel <Panel & HVAC>',
    };
    const tiers = buildGoodBetterBestTiers(sampleQuote, INITIAL_PREVIEW_REQUESTS[1]);
    expect(tiers).toHaveLength(3);
    expect(tiers[0].tier).toBe('good');
    expect(tiers[1].tier).toBe('better');
    expect(tiers[1].recommended).toBe(true);
    expect(tiers[2].tier).toBe('best');
    expect(tiers[0].totalCents).toBeLessThan(tiers[1].totalCents);
    expect(tiers[1].totalCents).toBeLessThan(tiers[2].totalCents);

    const html = formatPrintableWorkOrderHtml({
      quote: sampleQuote,
      request: INITIAL_PREVIEW_REQUESTS[1],
      crewMember: INITIAL_PREVIEW_CREW[0],
      generatedAt: '2026-11-21T04:40:00.000Z',
      selectedTier: 'better',
    });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('WO-DEMO_QUOTE_1');
    expect(html).toContain('Maya Patel &lt;Panel &amp; HVAC&gt;');
    expect(html).not.toContain('<Panel & HVAC>');
    expect(html).toContain('HVAC-CAP-455');
    expect(html).toContain('Good · Essential Code-Compliant Repair');
    expect(html).toContain('Better · Preventive Reliability Package');
    expect(html).toContain('Best · Complete System Renewal &amp; Protection');
    expect(html).toContain('@media print');

    const reportInput = {
      generatedAt: '2026-11-21T04:40:00.000Z',
      online: true,
      appCheckState: 'debug_ready' as const,
      inferenceMode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceStatus: 'available' as const,
      remoteSettings: DEFAULT_REMOTE_SETTINGS,
      syncStatus: { fromCache: false, hasPendingWrites: false, liveConnected: true },
      activeScenarioId: 'multipage_heat_pump_cloud_escalation' as const,
      telemetry: SAMPLE_TELEMETRY_FIXTURE,
      requestsCount: 3,
      urgentCount: 3,
      quotesCount: 1,
      bookingsCount: 0,
      lowStockSkus: ['HVAC-CNT-40A', 'ELC-GFCI-20'],
    };
    const payload = buildTelemetryReportPayload(reportInput);
    expect(payload.schema_version).toBe('sitesight.desktop.telemetry.v1');
    expect(payload.summary.totalRuns).toBe(SAMPLE_TELEMETRY_FIXTURE.length);
    expect(payload.summary.onDeviceRuns).toBe(4);
    expect(payload.fleet_snapshot.low_stock_skus).toEqual(['HVAC-CNT-40A', 'ELC-GFCI-20']);

    const parsedJson = JSON.parse(formatTelemetryReportJson(reportInput)) as typeof payload;
    expect(parsedJson.active_scenario_preset).toBe('multipage_heat_pump_cloud_escalation');
    expect(parsedJson.workstation.remote_config.cloudVisionModel).toBe('gemini-3.5-flash');
  });

  it('executes 1-Click Judge Scenario buttons and triggers Work-Order & Telemetry exports in WorkstationApp', async () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: printSpy,
    });
    const createUrlSpy = vi.fn(() => 'blob:sitesight-export');
    const revokeUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeUrlSpy,
    });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    render(React.createElement(WorkstationApp));

    expect(screen.getByTestId('judge-scenario-bar')).toBeInTheDocument();
    expect(screen.getByTestId('work-order-quote-exporter')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('scenario-preset-storm_outage_gas_shutoff'));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/could not run Firebase AI Logic/i);
    });
    expect(screen.getByRole('status')).toHaveTextContent(/No result or telemetry was recorded/i);
    expect(screen.queryByText(/Elena Vance \(Storm Outage\)/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('simulate-dead-zone'));
    expect(screen.getByText(/Offline · Dead-Zone Cache/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('scenario-preset-basement_dead_zone_shorthand'));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/only_on_device \(Dead-Zone\)/i);
    });
    fireEvent.click(screen.getByRole('button', { name: /Restore Online/i }));

    fireEvent.click(screen.getByTestId('gbb-tier-best'));
    fireEvent.click(screen.getByTestId('print-work-order-btn'));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('download-work-order-btn'));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByTestId('scenario-preset-multipage_heat_pump_cloud_escalation'),
    );
    await waitFor(() => {
      expect(screen.getByTestId('escalator-route-banner')).toHaveTextContent(/gemini-3.5-flash/i);
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/could not run Firebase AI Logic/i);
    });
    expect(
      screen.queryByText(/Variable-Speed Inverter Heat Pump & Hybrid Mechanical System/i),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('scenario-preset-gate_code_wifi_privacy_scrub'));
    await waitFor(() => {
      expect(screen.getByTestId('pii-scrub-callout')).toHaveTextContent(/access_code/i);
    });
    expect(screen.getByTestId('pii-scrub-callout')).toHaveTextContent(/local regex guard, no model/i);
    const manualTextarea = screen.getByLabelText(
      /Service Manual Excerpt \/ Engineering Bulletin \/ Field Note/i,
    ) as HTMLTextAreaElement;
    expect(manualTextarea.value).not.toContain('9472#');
    expect(manualTextarea.value).not.toContain('OakRidgeMesh!88');

    fireEvent.click(screen.getByTestId('download-telemetry-json-btn'));
    expect(createUrlSpy).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);
  });

  it('manages bootstrap connectivity, Firestore subscriptions, and keyboard shortcuts via custom hooks', async () => {
    const stopSpy = vi.fn(() => Promise.resolve());
    const voiceControllerRef: { current: StoppableVoiceSession | null } = {
      current: { stop: stopSpy },
    };
    const setAppCheckState = vi.fn<(value: React.SetStateAction<AppCheckState>) => void>();
    const setRemoteSettings = vi.fn<(value: React.SetStateAction<HybridRemoteSettings>) => void>();
    const setOnDeviceStatus = vi.fn<(value: React.SetStateAction<OnDeviceStatus>) => void>();
    const setOnline = vi.fn<(value: React.SetStateAction<boolean>) => void>();
    const setSession = vi.fn<(value: React.SetStateAction<WorkstationSession | null>) => void>();

    const bootstrapHook = renderHook(() =>
      useWorkstationBootstrap({
        setAppCheckState,
        setRemoteSettings,
        setOnDeviceStatus,
        setOnline,
        setSession,
        voiceControllerRef,
      }),
    );

    await waitFor(() => {
      expect(setAppCheckState).toHaveBeenCalledWith('debug_ready');
      expect(setRemoteSettings).toHaveBeenCalledWith(DEFAULT_REMOTE_SETTINGS);
      expect(setOnDeviceStatus).toHaveBeenCalledWith('unavailable');
    });

    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    expect(setOnline).toHaveBeenNthCalledWith(1, false);
    expect(setOnline).toHaveBeenNthCalledWith(2, true);

    bootstrapHook.unmount();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(setOnline).toHaveBeenCalledTimes(2);

    const subHook = renderHook(() => {
      const [requests, setRequests] = React.useState<DispatchRequest[]>([]);
      const [syncStatus, setSyncStatus] = React.useState<SyncStatus>({
        fromCache: false,
        hasPendingWrites: false,
        liveConnected: false,
      });
      const [quotes, setQuotes] = React.useState<WorkstationQuote[]>([]);
      const [inventory, setInventory] = React.useState<InventoryRecord[]>([]);
      const [crew, setCrew] = React.useState<CrewMember[]>([]);
      const [bookings, setBookings] = React.useState<BookingRecord[]>([]);
      const [telemetry, setTelemetry] = React.useState<TelemetryDoc[]>([]);

      useWorkstationSubscriptions({
        setRequests,
        setSyncStatus,
        setQuotes,
        setInventory,
        setCrew,
        setBookings,
        setTelemetry,
      });

      return { requests, syncStatus, quotes, inventory, crew, bookings, telemetry };
    });

    expect(subHook.result.current.requests).toHaveLength(INITIAL_PREVIEW_REQUESTS.length);
    expect(subHook.result.current.quotes).toHaveLength(INITIAL_PREVIEW_QUOTES.length);
    expect(subHook.result.current.inventory).toHaveLength(INITIAL_PREVIEW_INVENTORY.length);
    expect(subHook.result.current.crew).toHaveLength(INITIAL_PREVIEW_CREW.length);
    expect(subHook.result.current.syncStatus.fromCache).toBe(true);

    await act(async () => {
      await recordTelemetryToFirestore({
        platform: 'desktop-workstation',
        task: 'hook_subscription_probe',
        mode: InferenceMode.ONLY_ON_DEVICE,
        source: 'on_device',
        latency_ms: 29,
        model: 'gemini-nano-4',
        offline: true,
        cost_usd: 0,
        network_bytes: 0,
      });
    });
    expect(subHook.result.current.telemetry[0]?.task).toBe('hook_subscription_probe');
    subHook.unmount();

    const setStage = vi.fn<(value: React.SetStateAction<WorkstationStage>) => void>();
    const onSeedDemoData = vi.fn();
    const shortcutsHook = renderHook(() =>
      useWorkstationShortcuts({ setStage, onSeedDemoData }),
    );

    fireEvent.keyDown(window, { key: '2', metaKey: true });
    fireEvent.keyDown(window, { key: '4', ctrlKey: true });
    fireEvent.keyDown(window, { key: '1', metaKey: true });
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    fireEvent.keyDown(window, { key: '2' });

    expect(setStage).toHaveBeenNthCalledWith(1, 'escalator');
    expect(setStage).toHaveBeenNthCalledWith(2, 'voice');
    expect(setStage).toHaveBeenNthCalledWith(3, 'queue');
    expect(setStage).toHaveBeenCalledTimes(3);
    expect(onSeedDemoData).toHaveBeenCalledTimes(1);

    shortcutsHook.unmount();
    fireEvent.keyDown(window, { key: '3', ctrlKey: true });
    expect(setStage).toHaveBeenCalledTimes(3);
  });

  it('deterministically ranks Bay Area technicians by exact trade match, truck SKU coverage, open jobs, and ETA', () => {
    expect(rankCrewForRequest(INITIAL_PREVIEW_REQUESTS[0], [])).toEqual([]);

    const hvacReq = INITIAL_PREVIEW_REQUESTS[1];
    const previewRanked = rankCrewForRequest(hvacReq, INITIAL_PREVIEW_CREW, {
      inventory: INITIAL_PREVIEW_INVENTORY,
      bookings: [],
    });
    expect(previewRanked).toHaveLength(3);
    expect(previewRanked[0].crewId).toBe('crew_elena');
    expect(previewRanked[0].rank).toBe(1);
    expect(previewRanked[0].exactTradeMatch).toBe(true);
    expect(previewRanked[0].requiredSkus).toContain('HVAC-CAP-455');
    expect(previewRanked[0].coveredSkus).toEqual(['HVAC-CAP-455']);
    expect(previewRanked[0].missingSkus).toEqual([]);
    expect(previewRanked[0].skuCoveragePercent).toBe(100);
    expect(previewRanked[0].etaMinutes).toBe(14);
    expect(previewRanked[0].score).toBe(100);
    expect(previewRanked[0].rationale).toContain('Exact HVAC match');

    const electricalReq = INITIAL_PREVIEW_REQUESTS[2];
    const electricalRanked = rankCrewForRequest(electricalReq, INITIAL_PREVIEW_CREW, {
      inventory: INITIAL_PREVIEW_INVENTORY,
    });
    expect(electricalRanked[0].crewId).toBe('crew_devon');
    expect(electricalRanked[0].exactTradeMatch).toBe(true);
    expect(electricalRanked[0].skuCoveragePercent).toBe(0);
    expect(electricalRanked[0].missingSkus).toEqual(['ELC-GFCI-20']);
    expect(electricalRanked[0].score).toBe(75);
    expect(electricalRanked[0].score).toBeGreaterThan(electricalRanked[1].score);

    const competingHvacTechs: CrewCandidateInput[] = [
      {
        id: 'tech_low_stock',
        name: 'Jordan Lee',
        business_name: 'Bay Comfort HVAC',
        city: 'San Jose',
        trade: 'hvac',
        truck_stock_skus: [],
        open_jobs: 0,
        eta_minutes: 12,
      },
      {
        id: 'tech_partial_stock_busy',
        name: 'Samira Patel',
        business_name: 'Peninsula Air',
        city: 'San Mateo',
        trade: 'hvac',
        truck_stock_skus: ['HVAC-CAP-455'],
        open_jobs: 2,
        eta_minutes: 38,
      },
      {
        id: 'tech_full_stock_ready',
        name: 'Elena Morales',
        business_name: 'South Bay Air & Heat',
        city: 'San Jose',
        trade: 'hvac',
        truck_stock_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
        open_jobs: 0,
        eta_minutes: 15,
      },
      {
        id: 'tech_wrong_trade_next_door',
        name: 'Marcus Chen',
        business_name: 'Peninsula Flow Plumbing',
        city: 'San Jose',
        trade: 'plumbing',
        truck_stock_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
        open_jobs: 0,
        eta_minutes: 5,
      },
    ];

    const multiPartReq = {
      service_type: 'hvac' as const,
      address: '418 Willow Glen Way, San Jose, CA',
      description: 'Condenser hums and pitted 40A contactor with swollen 45/5 dual run capacitor.',
      required_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
    };

    const forward = rankCrewForRequest(multiPartReq, competingHvacTechs, {
      bookings: [
        { contractor_id: 'tech_partial_stock_busy', contractor_name: 'Samira Patel', status: 'booked' },
        { contractor_id: 'tech_full_stock_ready', contractor_name: 'Elena Morales', status: 'completed' },
      ],
    });
    const reversed = rankCrewForRequest(multiPartReq, [...competingHvacTechs].reverse(), {
      bookings: [
        { contractor_id: 'tech_partial_stock_busy', contractor_name: 'Samira Patel', status: 'booked' },
        { contractor_id: 'tech_full_stock_ready', contractor_name: 'Elena Morales', status: 'completed' },
      ],
    });

    expect(forward).toEqual(reversed);
    expect(forward.map((rec) => rec.crewId)).toEqual([
      'tech_full_stock_ready',
      'tech_partial_stock_busy',
      'tech_low_stock',
      'tech_wrong_trade_next_door',
    ]);
    expect(forward[0].breakdown).toEqual({
      tradeScore: 50,
      truckStockScore: 25,
      workloadScore: 15,
      etaScore: 10,
      totalScore: 100,
    });
    expect(forward[1].score).toBe(75);
    expect(forward[2].score).toBe(75);
    expect(forward[1].openJobCount).toBe(3);
    expect(forward[1].skuCoveragePercent).toBe(50);
    expect(forward[2].skuCoveragePercent).toBe(0);
    expect(forward[3].exactTradeMatch).toBe(false);

    const workloadAndEtaRanked = rankCrewForRequest(
      multiPartReq,
      [
        {
          id: 'tech_busy_far',
          name: 'Alex Busy',
          city: 'Oakland',
          trade: 'hvac',
          truck_stock_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
          open_jobs: 3,
          eta_minutes: 58,
        },
        {
          id: 'tech_free_far',
          name: 'Jordan Far',
          city: 'Oakland',
          trade: 'hvac',
          truck_stock_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
          open_jobs: 0,
          eta_minutes: 58,
        },
        {
          id: 'tech_free_near',
          name: 'Taylor Near',
          city: 'San Jose',
          trade: 'hvac',
          truck_stock_skus: ['HVAC-CAP-455', 'HVAC-CNT-40A'],
          open_jobs: 0,
          eta_minutes: 14,
        },
      ],
    );
    expect(workloadAndEtaRanked.map((rec) => rec.crewId)).toEqual([
      'tech_free_near',
      'tech_free_far',
      'tech_busy_far',
    ]);
    expect(workloadAndEtaRanked[0].breakdown.etaScore).toBeGreaterThan(
      workloadAndEtaRanked[1].breakdown.etaScore,
    );
    expect(workloadAndEtaRanked[1].breakdown.workloadScore).toBeGreaterThan(
      workloadAndEtaRanked[2].breakdown.workloadScore,
    );

    for (const rec of forward) {
      const sum =
        rec.breakdown.tradeScore +
        rec.breakdown.truckStockScore +
        rec.breakdown.workloadScore +
        rec.breakdown.etaScore;
      expect(sum).toBe(rec.breakdown.totalScore);
      expect(rec.score).toBe(rec.breakdown.totalScore);
      expect(rec.rationale.length).toBeGreaterThan(20);
    }

    expect(estimateBayAreaEtaMinutes('San Jose', '418 Willow Glen Way, San Jose, CA')).toBe(14);
    expect(estimateBayAreaEtaMinutes('Oakland', '418 Willow Glen Way, San Jose, CA')).toBeGreaterThan(50);
    expect(inferRequiredSkusForRequest(hvacReq, INITIAL_PREVIEW_INVENTORY)).toEqual(['HVAC-CAP-455']);
  });

  it('supports selecting dispatch requests and 1-click Auto-Assign Optimal Tech in WorkstationApp', async () => {
    render(React.createElement(WorkstationApp));

    const panel = screen.getByTestId('autonomous-dispatch-panel');
    expect(panel).toBeInTheDocument();
    expect(screen.getByTestId('optimal-tech-badge')).toHaveTextContent(/Marcus Chen/i);
    expect(screen.getByTestId('optimal-tech-badge')).toHaveTextContent(/100\/100/i);
    expect(screen.getByTestId('optimal-tech-rationale')).toHaveTextContent(/PLM-TPR-075/i);
    expect(screen.getByTestId('dispatch-card-demo_req_plumbing')).toHaveAttribute(
      'data-selected',
      'true',
    );

    fireEvent.click(screen.getByTestId('dispatch-card-demo_req_electrical'));
    expect(screen.getByTestId('dispatch-card-demo_req_electrical')).toHaveAttribute(
      'data-selected',
      'true',
    );
    expect(screen.getByTestId('optimal-tech-badge')).toHaveTextContent(/Devon Brooks/i);
    expect(panel).toHaveTextContent(/ELC-GFCI-20 · Restock Needed/i);

    fireEvent.click(screen.getByTestId('dispatch-card-demo_req_hvac'));
    expect(screen.getByTestId('optimal-tech-badge')).toHaveTextContent(/Elena Morales/i);
    expect(screen.getByTestId('optimal-tech-badge')).toHaveTextContent(/100\/100/i);

    fireEvent.click(screen.getByTestId('auto-assign-optimal-tech-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('card-crew-badge-demo_req_hvac')).toHaveTextContent(
        /Assigned: Elena Morales/i,
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent(/Auto-assigned Elena Morales/i);
    expect(screen.getByTestId('crew-rank-crew_elena')).toHaveTextContent(/1 jobs/i);
    expect(screen.queryByText(/autonomous_crew_ranker/i)).not.toBeInTheDocument();
  });

  it('renders the Trust-Pyramid Verification & Formal Proof Telemetry card across stages and telemetry exports', () => {
    expect(TRUST_PYRAMID_PROOF_TELEMETRY).toHaveLength(4);

    render(React.createElement(WorkstationApp));

    const proofCard = screen.getByTestId('formal-proof-telemetry-card');
    expect(proofCard).toBeInTheDocument();
    expect(screen.getByTestId('proof-tile-tlc')).toHaveTextContent(/TLA\+ TLC/i);
    expect(screen.getByTestId('proof-tile-tlc')).toHaveTextContent(/389,200 distinct states/i);
    expect(screen.getByTestId('proof-tile-lean4')).toHaveTextContent(/Lean 4/i);
    expect(screen.getByTestId('proof-tile-lean4')).toHaveTextContent(/0 sorry/i);
    expect(screen.getByTestId('proof-tile-z3')).toHaveTextContent(/Z3/i);
    expect(screen.getByTestId('proof-tile-z3')).toHaveTextContent(/UNSAT/i);
    expect(screen.getByTestId('proof-tile-fast_check')).toHaveTextContent(/fast-check/i);
    expect(screen.getByTestId('proof-tile-fast_check')).toHaveTextContent(/15\/15 \(45k runs\)/i);

    fireEvent.click(screen.getByRole('button', { name: /Race Arena/i }));
    expect(screen.getByTestId('formal-proof-telemetry-card')).toBeInTheDocument();

    const payload = buildTelemetryReportPayload({
      generatedAt: '2026-11-21T09:30:00.000Z',
      online: true,
      appCheckState: 'debug_ready',
      inferenceMode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceStatus: 'available',
      remoteSettings: DEFAULT_REMOTE_SETTINGS,
      syncStatus: { fromCache: false, hasPendingWrites: false, liveConnected: true },
      telemetry: SAMPLE_TELEMETRY_FIXTURE,
      requestsCount: 3,
      urgentCount: 3,
      quotesCount: 1,
      bookingsCount: 1,
      lowStockSkus: ['HVAC-CNT-40A', 'ELC-GFCI-20'],
    });
    expect(payload.formal_verification).toHaveLength(4);
    expect(payload.formal_verification[0].headlineMetric).toBe('389,200 distinct states');
  });

  it('filters crew by cheapest, A-Z starting letter, and previous contractor preference', () => {
    const cheap = matchCrewByPreference(INITIAL_PREVIEW_CREW, { mode: 'cheapest' });
    expect(cheap[0].hourly_cents).toBeLessThanOrEqual(cheap[cheap.length - 1].hourly_cents ?? 999999);
    const byLetter = matchCrewByPreference(INITIAL_PREVIEW_CREW, {
      mode: 'alphabet',
      letter: 'M',
    });
    expect(byLetter.some((m) => m.name === 'Marcus Chen')).toBe(true);
    const rated = matchCrewByPreference(
      [
        { id: 'a', name: 'A', rating: 4.6, eta_minutes: 10 },
        { id: 'b', name: 'B', rating: 4.9, eta_minutes: 30 },
        { id: 'c', name: 'C', rating: 4.9, eta_minutes: 15 },
      ],
      { mode: 'highest_rated' },
    );
    expect(rated.map((m) => m.id)).toEqual(['c', 'b', 'a']);
  });
});
