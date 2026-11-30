import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InferenceMode, InferenceSource } from 'firebase/ai';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REMOTE_SETTINGS,
  ensureAppCheck,
  getAppCheckStatus,
  isFirebaseConfigured,
  isLocalhostOrigin,
} from '../firebase';
import * as hybridModule from '../hybrid';
import {
  calculateTelemetrySavings,
  countDocumentSections,
  createSyntheticEquipmentBlob,
  createSyntheticEquipmentPreviewUrl,
  createSyntheticEquipmentSvg,
  createSyntheticEquipmentSvgBlob,
  ESTIMATED_CLOUD_CALL_USD,
  getPreferredInferenceMode,
  inspectHybridRoutingDecision,
  parseDocumentAnalysisResult,
  parseFieldNoteResult,
  parseHybridSort,
  parseTriageResult,
  scrubPiiLocallyRegex,
  resolveDocumentInferenceMode,
  selectEscalationMode,
  splitDocumentIntoChunks,
  setPreferredInferenceMode,
  SYNTHETIC_EQUIPMENT_SAMPLES,
} from '../hybrid';
import { HYBRID_LAB_PRESETS, HybridLabDrawer } from '../HybridLabDrawer';

describe('Firebase AI Logic hybrid engine', () => {
  it('defaults Remote Config cloud models to gemini-3.5-flash-lite and gemini-3.5-flash', () => {
    expect(DEFAULT_REMOTE_SETTINGS.cloudFastModel).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_REMOTE_SETTINGS.cloudVisionModel).toBe('gemini-3.5-flash');
    expect(DEFAULT_REMOTE_SETTINGS.complexPromptCharThreshold).toBe(1200);
  });

  it('identifies localhost and loopback origins for App Check debug readiness', () => {
    expect(isLocalhostOrigin('localhost')).toBe(true);
    expect(isLocalhostOrigin('127.0.0.1')).toBe(true);
    expect(isLocalhostOrigin('[::1]')).toBe(true);
    expect(isLocalhostOrigin('sitesight-hybrid.web.app')).toBe(false);

    if (isFirebaseConfigured()) {
      expect(getAppCheckStatus('127.0.0.1')).not.toBe('unconfigured');
      expect(ensureAppCheck('localhost')).not.toBe('unconfigured');
    } else {
      expect(getAppCheckStatus('127.0.0.1')).toBe('unconfigured');
    }
  });

  it('renders HybridLabDrawer with Smart Escalator, Streaming Copilot, Race Arena, and Savings Meter', () => {
    render(createElement(HybridLabDrawer, { open: true, onClose: () => {} }));
    expect(screen.getByRole('dialog', { name: 'Firebase AI Logic Hybrid Lab' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Analyze with Smart Escalator/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stream Safety Checklist/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run Side-by-Side Race/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Cost and privacy savings meter')).toBeInTheDocument();
  });

  it('reads a service and summary from model text', () => {
    expect(
      parseHybridSort('Here is the result {"service":"electrical","summary":"A burned outlet needs a look."}'),
    ).toEqual({
      service: 'electrical',
      summary: 'A burned outlet needs a look.',
    });
  });

  it('rejects a reply that is not one of the three trades', () => {
    expect(parseHybridSort('{"service":"roofing","summary":"A leak."}')).toBeNull();
  });

  it('parses full emergency triage with shutoff safety steps', () => {
    expect(
      parseTriageResult(
        '{"service":"plumbing","urgency":"emergency","summary":"Gas odor near water heater.","safety_steps":["Shut gas valve off","Open garage door"]}',
      ),
    ).toEqual({
      service: 'plumbing',
      urgency: 'emergency',
      summary: 'Gas odor near water heater.',
      safetySteps: ['Shut gas valve off', 'Open garage door'],
    });
  });

  it('parses technician dead-zone field note JSON including SKUs', () => {
    expect(
      parseFieldNoteResult(
        JSON.stringify({
          service_type: 'hvac',
          diagnosis: 'Failed 45/5 dual run capacitor.',
          recommended_actions: ['Replace capacitor', 'Test amp draw'],
          parts: [{ sku: 'HVAC-CAP-455', name: '45/5 Capacitor', quantity: 1 }],
          labor_hours: 1.5,
          customer_summary: 'Replaced condenser capacitor; unit cooling normally.',
        }),
      ),
    ).toEqual({
      service_type: 'hvac',
      diagnosis: 'Failed 45/5 dual run capacitor.',
      recommended_actions: ['Replace capacitor', 'Test amp draw'],
      parts: [{ sku: 'HVAC-CAP-455', name: '45/5 Capacitor', quantity: 1 }],
      labor_hours: 1.5,
      customer_summary: 'Replaced condenser capacitor; unit cooling normally.',
    });
  });

  it('scrubs gate codes, alarm PINs, Wi-Fi secrets, and emails locally on-device', () => {
    const result = scrubPiiLocallyRegex(
      'Water heater leak. Gate code is 4821# and alarm pin 9012, wifi password mysecret, email test@example.com.',
    );
    expect(result.scrubbed).toContain('[REDACTED_CODE]');
    expect(result.scrubbed).toContain('[REDACTED_SECRET]');
    expect(result.scrubbed).toContain('[REDACTED_EMAIL]');
    expect(result.scrubbed).not.toContain('4821#');
    expect(result.scrubbed).not.toContain('9012');
    expect(result.scrubbed).not.toContain('test@example.com');
    expect(result.redactedTypes).toEqual(expect.arrayContaining(['access_code', 'wifi_secret', 'email']));
  });

  it('routes compact documents (<= 1200 chars) to PREFER_ON_DEVICE and escalates (> 1200 chars) when online', () => {
    const compact = selectEscalationMode('Short HVAC capacitor note', { threshold: 1200, online: true });
    expect(compact.mode).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(compact.escalated).toBe(false);

    const exactBoundary = selectEscalationMode('x'.repeat(1200), { threshold: 1200, online: true });
    expect(exactBoundary.mode).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(exactBoundary.escalated).toBe(false);

    const complexOnline = selectEscalationMode('x'.repeat(1201), { threshold: 1200, online: true });
    expect(complexOnline.mode).toBe(InferenceMode.PREFER_IN_CLOUD);
    expect(complexOnline.escalated).toBe(true);

    const complexOffline = selectEscalationMode('x'.repeat(1850), { threshold: 1200, online: false });
    expect(complexOffline.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(complexOffline.escalated).toBe(false);
    expect(complexOffline.chunkedOffline).toBe(true);
    expect(complexOffline.online).toBe(false);

    const compactOffline = selectEscalationMode('Short note', { threshold: 1200, online: false });
    expect(compactOffline.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(compactOffline.chunkedOffline).toBe(false);

    const threeSections = selectEscalationMode('SECTION 1 fan\n\nSECTION 2 coil\n\nSECTION 3 board', {
      threshold: 1200,
      online: true,
    });
    expect(threeSections.sectionCount).toBe(3);
    expect(threeSections.escalated).toBe(true);
    expect(threeSections.mode).toBe(InferenceMode.PREFER_IN_CLOUD);
  });

  it('never lets a Dead-Zone or ONLY_ON_DEVICE document analysis reach the cloud', () => {
    const offline = selectEscalationMode('x'.repeat(2400), { threshold: 1200, online: false });
    expect(resolveDocumentInferenceMode(offline, InferenceMode.ONLY_IN_CLOUD)).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(resolveDocumentInferenceMode(offline, InferenceMode.PREFER_IN_CLOUD)).toBe(InferenceMode.ONLY_ON_DEVICE);
    const online = selectEscalationMode('x'.repeat(2400), { threshold: 1200, online: true });
    expect(resolveDocumentInferenceMode(online, InferenceMode.ONLY_ON_DEVICE)).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(resolveDocumentInferenceMode(online)).toBe(InferenceMode.PREFER_IN_CLOUD);
  });

  it('splits long manuals into bounded on-device chunks that keep every section', () => {
    const manual = ['SECTION 1 ' + 'a '.repeat(500), 'SECTION 2 ' + 'b '.repeat(500), 'SECTION 3 short'].join('\n\n');
    const chunks = splitDocumentIntoChunks(manual, 1100);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1100);
    expect(chunks.join(' ')).toContain('SECTION 3 short');
    expect(splitDocumentIntoChunks('   ')).toEqual([]);
  });

  it('parses structured service manual findings', () => {
    const parsed = parseDocumentAnalysisResult(
      JSON.stringify({
        equipment: 'Carrier 96AF2V Condensing Furnace',
        key_findings: ['Check flame rod > 1.5 uA DC', 'Prime condensate trap'],
        safety_warnings: ['Lock out 120VAC breaker'],
        recommended_specs: 'Manifold 3.2-3.5 in. w.c. high fire',
      }),
    );
    expect(parsed).toEqual({
      equipment: 'Carrier 96AF2V Condensing Furnace',
      keyFindings: ['Check flame rod > 1.5 uA DC', 'Prime condensate trap'],
      safetyWarnings: ['Lock out 120VAC breaker'],
      recommendedSpecs: 'Manifold 3.2-3.5 in. w.c. high fire',
    });
  });

  it('calculates cost and privacy savings from live hybrid telemetry runs', () => {
    expect(calculateTelemetrySavings([])).toEqual({
      totalRuns: 0,
      onDeviceRuns: 0,
      inCloudRuns: 0,
      offlineRuns: 0,
      onDeviceSharePercent: 0,
      avgOnDeviceLatencyMs: 0,
      avgCloudLatencyMs: 0,
      estimatedCloudCostSavedUsd: 0,
      privatePromptsKeptLocal: 0,
    });

    const summary = calculateTelemetrySavings([
      { source: 'on_device', latency_ms: 90, offline: true, task: 'emergency_triage' },
      { source: 'on_device', latency_ms: 110, offline: false, task: 'privacy_scrub' },
      { source: 'on_device', latency_ms: 130, offline: false, task: 'doc_escalator_local' },
      { source: 'in_cloud', latency_ms: 780, offline: false, task: 'doc_escalator_cloud' },
    ]);

    expect(summary.totalRuns).toBe(4);
    expect(summary.onDeviceRuns).toBe(3);
    expect(summary.inCloudRuns).toBe(1);
    expect(summary.offlineRuns).toBe(1);
    expect(summary.onDeviceSharePercent).toBe(75);
    expect(summary.avgOnDeviceLatencyMs).toBe(110);
    expect(summary.avgCloudLatencyMs).toBe(780);
    expect(summary.privatePromptsKeptLocal).toBe(3);
    expect(summary.estimatedCloudCostSavedUsd).toBe(Number((3 * ESTIMATED_CLOUD_CALL_USD).toFixed(5)));
  });

  it('loads 1-click Emergency, Dead-Zone, and Escalation presets across HybridLabDrawer workbenches', async () => {
    expect(HYBRID_LAB_PRESETS).toHaveLength(3);
    render(createElement(HybridLabDrawer, { open: true, onClose: () => {} }));
    const user = userEvent.setup();

    expect(screen.getByRole('group', { name: /Hybrid Lab 1-Click Sample Presets/i })).toBeInTheDocument();

    // 1. Sub-Basement Dead-Zone locks mode to ONLY_ON_DEVICE and loads vault scenarios
    const deadZoneBtn = screen.getByRole('button', { name: /Sub-Basement Dead-Zone/i });
    await user.click(deadZoneBtn);
    expect(deadZoneBtn).toHaveAttribute('aria-pressed', 'true');
    expect(getPreferredInferenceMode()).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect((screen.getByLabelText('Test PII scrubber note') as HTMLTextAreaElement).value).toContain(
      '0 bars cell/Wi-Fi',
    );
    expect((screen.getByLabelText('Safety procedure scenario') as HTMLTextAreaElement).value).toContain(
      'zero-signal concrete sub-basement vault',
    );
    expect((screen.getByLabelText('Hybrid race prompt') as HTMLTextAreaElement).value).toContain(
      'Zero-connectivity basement mechanical vault',
    );

    // 2. Burst Main & 240V Flood loads >1200-char OEM manual to trigger Smart Escalator cloud preview
    const floodBtn = screen.getByRole('button', { name: /Burst Main & 240V Flood/i });
    await user.click(floodBtn);
    expect(floodBtn).toHaveAttribute('aria-pressed', 'true');
    expect(deadZoneBtn).toHaveAttribute('aria-pressed', 'false');
    expect(getPreferredInferenceMode()).toBe(InferenceMode.PREFER_ON_DEVICE);
    const manualField = screen.getByLabelText('Service manual or field document') as HTMLTextAreaElement;
    expect(manualField.value.length).toBeGreaterThan(1200);

    // 3. Gas Leak Emergency loads multi-hazard gas/panel scenario
    const gasBtn = screen.getByRole('button', { name: /Gas Leak Emergency/i });
    await user.click(gasBtn);
    expect(gasBtn).toHaveAttribute('aria-pressed', 'true');
    expect((screen.getByLabelText('Test PII scrubber note') as HTMLTextAreaElement).value).toContain(
      'Sulfur gas odor',
    );

    setPreferredInferenceMode(InferenceMode.PREFER_ON_DEVICE);
  });

  it('generates deterministic synthetic equipment SVGs and Canvas/SVG Blobs for all 3 judge presets', async () => {
    expect(SYNTHETIC_EQUIPMENT_SAMPLES).toHaveLength(3);
    expect(SYNTHETIC_EQUIPMENT_SAMPLES.map((sample) => sample.label)).toEqual([
      'Corroded 50G Water Heater Valve',
      'Arcing 200A Breaker Lug',
      'Frosted Heat Pump TXV Nameplate',
    ]);

    for (const sample of SYNTHETIC_EQUIPMENT_SAMPLES) {
      const svg = createSyntheticEquipmentSvg(sample);
      expect(svg).toContain('<svg ');
      expect(svg).toContain('</svg>');
      expect(svg).toContain(sample.manufacturer);
      expect(svg).toContain(sample.modelNumber);
      expect(svg).toContain(sample.serialNumber);
      expect(svg).toContain(`${sample.thermalPeakF}F`);

      const previewUrl = createSyntheticEquipmentPreviewUrl(sample);
      expect(previewUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);

      const svgBlob = createSyntheticEquipmentSvgBlob(sample);
      expect(svgBlob.type).toBe('image/svg+xml');
      expect(svgBlob.size).toBeGreaterThan(500);

      const asset = await createSyntheticEquipmentBlob(sample);
      expect(asset.renderer).toBe('svg');
      expect(asset.mediaType).toBe('image/svg+xml');
      expect(asset.blob.size).toBeGreaterThan(500);
      expect(asset.imageBase64.length).toBeGreaterThan(200);
      expect(asset.previewDataUrl).toBe(`data:image/svg+xml;base64,${asset.imageBase64}`);
      expect(asset.width).toBe(640);
      expect(asset.height).toBe(380);
    }

    const fakeGradient = { addColorStop: vi.fn() };
    const fakeCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      createLinearGradient: vi.fn(() => fakeGradient),
      createRadialGradient: vi.fn(() => fakeGradient),
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
      toDataURL: vi.fn(() => 'data:image/png;base64,iVBORw0KGgo='),
      toBlob: vi.fn((cb: BlobCallback) => cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }))),
    } as unknown as HTMLCanvasElement;

    const canvasAsset = await createSyntheticEquipmentBlob(SYNTHETIC_EQUIPMENT_SAMPLES[1]!, {
      canvas: mockCanvas,
    });
    expect(canvasAsset.renderer).toBe('canvas');
    expect(canvasAsset.mediaType).toBe('image/png');
    expect(canvasAsset.imageBase64).toBe('iVBORw0KGgo=');
    expect(canvasAsset.blob.type).toBe('image/png');
    expect(canvasAsset.byteSize).toBe(4);
    expect(fakeCtx.fillText).toHaveBeenCalledWith('QO140M200PC', 28, 134);
  });

  it('deterministically inspects hybrid routing decisions and verifies TLA+ and Lean 4 invariants', () => {
    expect(countDocumentSections('')).toBe(0);
    expect(countDocumentSections('Single compact HVAC capacitor note')).toBe(1);
    expect(
      countDocumentSections('SECTION 1: Gas valve\n\nSECTION 2: Condensate trap\n\nSECTION 3: Flame rod'),
    ).toBe(3);

    const localCompact = inspectHybridRoutingDecision({
      text: 'Condenser humming. Gate code is 4821# and email owner@example.com.',
      activeMode: InferenceMode.PREFER_ON_DEVICE,
      online: true,
      onDeviceStatus: 'available',
      threshold: 1200,
    });
    expect(localCompact.charCount).toBe(66);
    expect(localCompact.sectionCount).toBe(1);
    expect(localCompact.piiTypes).toEqual(expect.arrayContaining(['access_code', 'email']));
    expect(localCompact.predictedSource).toBe(InferenceSource.ON_DEVICE);
    expect(localCompact.leanEscalationMode).toBe('PreferOnDevice');
    expect(localCompact.invariants.map((item) => item.id)).toEqual([
      'NoUnredactedCloudLeak',
      'StrictOnDeviceDeadZoneSafety',
      'selectEscalationMode_sound',
    ]);
    expect(localCompact.invariants.every((item) => item.holds)).toBe(true);

    const escalatedManual = inspectHybridRoutingDecision({
      text: [
        'SECTION 1: Combustion air lockout E4',
        'SECTION 2: Condensate pressure switch check',
        'SECTION 3: Flame rod microamp verification — contact tech@example.com',
      ].join('\n\n'),
      activeMode: InferenceMode.PREFER_ON_DEVICE,
      online: true,
      onDeviceStatus: 'available',
      threshold: 1200,
    });
    expect(escalatedManual.sectionCount).toBe(3);
    expect(escalatedManual.escalated).toBe(true);
    expect(escalatedManual.predictedSource).toBe(InferenceSource.IN_CLOUD);
    expect(escalatedManual.leanEscalationMode).toBe('OnlyInCloud');
    expect(escalatedManual.piiTypes).toContain('email');
    expect(escalatedManual.invariants.every((item) => item.holds)).toBe(true);

    const deadZoneStrict = inspectHybridRoutingDecision({
      text: 'x'.repeat(1600),
      activeMode: InferenceMode.PREFER_ON_DEVICE,
      online: false,
      onDeviceStatus: 'available',
      threshold: 1200,
    });
    expect(deadZoneStrict.connectivity).toBe('DeadZone');
    expect(deadZoneStrict.predictedSource).toBe(InferenceSource.ON_DEVICE);
    expect(deadZoneStrict.leanEscalationMode).toBe('OnlyOnDevice');
    expect(deadZoneStrict.escalated).toBe(false);
    expect(deadZoneStrict.invariants.every((item) => item.holds)).toBe(true);

    const offlineBlockedCloud = inspectHybridRoutingDecision({
      text: '200A main breaker arcing',
      activeMode: InferenceMode.ONLY_IN_CLOUD,
      online: false,
      onDeviceStatus: 'available',
      threshold: 1200,
    });
    expect(offlineBlockedCloud.predictedSource).toBe('blocked');
    const deadZoneInvariant = offlineBlockedCloud.invariants.find(
      (item) => item.id === 'StrictOnDeviceDeadZoneSafety',
    );
    expect(deadZoneInvariant?.holds).toBe(true);
    expect(deadZoneInvariant?.status).toBe('blocked_offline');

    const strictOnDeviceOnline = inspectHybridRoutingDecision({
      text: 'x'.repeat(2000),
      activeMode: InferenceMode.ONLY_ON_DEVICE,
      online: true,
      onDeviceStatus: 'unavailable',
      threshold: 1200,
    });
    expect(strictOnDeviceOnline.predictedSource).toBe(InferenceSource.ON_DEVICE);
    expect(strictOnDeviceOnline.leanEscalationMode).toBe('OnlyOnDevice');
    expect(strictOnDeviceOnline.invariants.every((item) => item.holds)).toBe(true);
  });

  it('previews synthetic equipment presets, diagnoses via Gemini Multimodal, and updates Routing Decision Inspector live', async () => {
    const analyzeSpy = vi.spyOn(hybridModule, 'analyzeEquipmentPhoto').mockResolvedValueOnce({
      equipment: 'Square D QO140M200PC 200A Load Center',
      issue: 'Thermal arcing and carbonized pitting on B-phase main lug (268F peak).',
      uncertainty: 'Physical torque and megger insulation test required onsite.',
      recommended_actions: [
        'De-energize upstream utility disconnect before opening deadfront',
        'Inspect aluminum feeder strands and replace damaged main lug assembly',
      ],
      review_required: true,
      where: 'in_cloud',
      latencyMs: 312,
    });

    render(createElement(HybridLabDrawer, { open: true, onClose: () => {} }));
    const user = userEvent.setup();

    expect(
      screen.getByRole('region', { name: 'Deterministic Hybrid Routing Decision Inspector' }),
    ).toBeInTheDocument();
    expect(screen.getByText('NoUnredactedCloudLeak')).toBeInTheDocument();
    expect(screen.getByText('StrictOnDeviceDeadZoneSafety')).toBeInTheDocument();
    expect(screen.getByText('selectEscalationMode_sound')).toBeInTheDocument();
    expect(screen.getByTestId('inspector-pii-types')).toHaveTextContent('access_code');
    expect(screen.getByTestId('inspector-pii-types')).toHaveTextContent('email');
    expect(screen.getByTestId('inspector-connectivity')).toHaveTextContent('Online');

    await user.click(screen.getByRole('button', { name: /Simulate Dead-Zone/i }));
    expect(screen.getByTestId('inspector-connectivity')).toHaveTextContent('DeadZone');
    expect(screen.getByTestId('inspector-predicted-source')).toHaveTextContent('ON_DEVICE');

    await user.click(screen.getByRole('button', { name: /Burst Main & 240V Flood/i }));
    expect(screen.getByTestId('inspector-connectivity')).toHaveTextContent('Online');
    expect(Number(screen.getByTestId('inspector-section-count').textContent)).toBeGreaterThanOrEqual(4);
    expect(screen.getByTestId('inspector-predicted-source')).toHaveTextContent('IN_CLOUD');

    expect(
      screen.getByRole('region', {
        name: 'Multimodal Equipment Nameplate and Thermal Fault Generator',
      }),
    ).toBeInTheDocument();

    const waterHeaterBtn = screen.getByRole('button', { name: /Corroded 50G Water Heater Valve/i });
    const breakerLugBtn = screen.getByRole('button', { name: /Arcing 200A Breaker Lug/i });
    const heatPumpBtn = screen.getByRole('button', { name: /Frosted Heat Pump TXV Nameplate/i });

    expect(waterHeaterBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByAltText(
        'Synthetic equipment nameplate and thermal fault preview: Corroded 50G Water Heater Valve',
      ),
    ).toBeInTheDocument();

    await user.click(heatPumpBtn);
    expect(heatPumpBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByAltText(
        'Synthetic equipment nameplate and thermal fault preview: Frosted Heat Pump TXV Nameplate',
      ),
    ).toBeInTheDocument();

    await user.click(breakerLugBtn);
    expect(breakerLugBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByAltText('Synthetic equipment nameplate and thermal fault preview: Arcing 200A Breaker Lug'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Diagnose with Gemini Multimodal/i }));

    await waitFor(() => expect(analyzeSpy).toHaveBeenCalledTimes(1));
    expect(analyzeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        media_type: 'image/svg+xml',
        image_base64: expect.any(String),
      }),
      expect.stringContaining('200A 120/240V'),
    );
    expect(await screen.findByText('Square D QO140M200PC 200A Load Center')).toBeInTheDocument();
    expect(
      screen.getByText(/Thermal arcing and carbonized pitting on B-phase main lug/i),
    ).toBeInTheDocument();

    setPreferredInferenceMode(InferenceMode.PREFER_ON_DEVICE);
  });

  it('assigns distinct sequential emails across all 9 SF contractors and remembers repeat & direct logins', async () => {
    const { SAMPLE_AREA_CONTRACTORS, selectContractorIdForEmail } = await import('../api');
    const rosterIds = SAMPLE_AREA_CONTRACTORS.map((c) => c.id);
    expect(rosterIds).toHaveLength(9);
    const bindings: Array<{ email: string; contractor_id: string }> = [];
    const emails = [
      'one@gmail.com',
      'two@gmail.com',
      'three@gmail.com',
      'four@gmail.com',
      'five@gmail.com',
      'six@gmail.com',
      'seven@gmail.com',
      'eight@gmail.com',
      'nine@gmail.com',
    ];

    emails.forEach((email, idx) => {
      const assigned = selectContractorIdForEmail(email, bindings, rosterIds);
      expect(assigned).toBe(rosterIds[idx]);
      bindings.push({ email, contractor_id: assigned });
    });

    expect(selectContractorIdForEmail('TWO@GMAIL.COM', bindings, rosterIds)).toBe(rosterIds[1]);
    expect(selectContractorIdForEmail('five@gmail.com', bindings, rosterIds)).toBe(rosterIds[4]);
    expect(selectContractorIdForEmail('marcus@sitesight.app', bindings, rosterIds)).toBe('crew_marcus');
    expect(selectContractorIdForEmail('andre@sitesight.app', bindings, rosterIds)).toBe('crew_andre');
  });
});
