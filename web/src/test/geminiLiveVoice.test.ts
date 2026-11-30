import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FunctionCall, FunctionResponse, LiveSession } from 'firebase/ai';
import {
  executeAllLiveToolCalls,
  executeVoiceToolCall,
  LiveTranscriptAccumulator,
  siteSightVoiceTools,
  SiteSightLiveVoiceController,
  tapLiveServerContent,
} from '../geminiLiveVoice';
import * as firestoreStore from '../firestoreStore';
import * as hybrid from '../hybrid';

vi.mock('../firestoreStore', async () => {
  const actual = await vi.importActual<typeof import('../firestoreStore')>('../firestoreStore');
  return {
    ...actual,
    createServiceRequestInFirestore: vi.fn(),
    listRecordsFromFirestore: vi.fn(),
  };
});

vi.mock('../firebase', async () => {
  const actual = await vi.importActual<typeof import('../firebase')>('../firebase');
  return {
    ...actual,
    ensureSignedInForWrites: vi.fn().mockResolvedValue(undefined),
  };
});

beforeEach(() => {
  vi.mocked(firestoreStore.createServiceRequestInFirestore).mockResolvedValue({
    id: 'req_voice_99',
    status: 'new',
    created_at: '2026-11-20T12:00:00Z',
  });
  vi.mocked(firestoreStore.listRecordsFromFirestore).mockResolvedValue([
    {
      id: 'inv_1',
      name: 'Dual Run Capacitor 45/5',
      sku: 'HVAC-CAP-455',
      quantity: 4,
      service_type: 'hvac',
      created_at: '2026-11-20T10:00:00Z',
    },
  ]);
});

describe('SiteSight Live Google Gemini Voice & Tool Calling', () => {
  it('declares Firestore-backed voice tools', () => {
    expect(siteSightVoiceTools.map((tool) => tool.name)).toEqual([
      'create_service_request',
      'book_service_visit',
      'check_truck_inventory',
      'log_field_tech_note',
    ]);
  });

  it('executes create_service_request tool call against Cloud Firestore', async () => {
    const response = await executeVoiceToolCall({
      id: 'call_1',
      name: 'create_service_request',
      args: {
        customer_name: 'Maya Patel',
        phone: '+1 408 555 0142',
        service_type: 'hvac',
        description: 'AC blowing warm air',
      },
    });
    expect(response.name).toBe('create_service_request');
    expect(response.response).toEqual({ status: 'created', request_id: 'req_voice_99' });
  });

  it('executes check_truck_inventory tool call against Cloud Firestore', async () => {
    const response = await executeVoiceToolCall({
      id: 'call_2',
      name: 'check_truck_inventory',
      args: { query: 'capacitor' },
    });
    expect(response.response).toMatchObject({
      items: [expect.objectContaining({ sku: 'HVAC-CAP-455', quantity: 4 })],
    });
  });

  it('falls back to on-device Gemini Nano 4 triage for offline voice turns', async () => {
    vi.spyOn(hybrid, 'triageServiceRequest').mockResolvedValue({
      service: 'plumbing',
      urgency: 'urgent',
      summary: 'Shut off cold supply valve.',
      safetySteps: ['Turn shutoff valve clockwise'],
      where: 'on_device',
      latencyMs: 85,
      mode: 'prefer_on_device' as hybrid.HybridTriage['mode'],
    });
    const controller = new SiteSightLiveVoiceController();
    const reply = await controller.runOfflineVoiceTurn('Basement water heater leaking');
    expect(reply.where).toBe('on_device');
    expect(reply.reply).toContain('PLUMBING');
  });
});

describe('Gemini Live parallel tool calls and transcript tap', () => {
  it('executes every tool call, returns the first response and sends the rest itself', async () => {
    const calls: FunctionCall[] = [
      { id: 'c1', name: 'create_service_request', args: {} },
      { id: 'c2', name: 'check_truck_inventory', args: {} },
      { id: 'c3', name: 'book_service_visit', args: {} },
    ];
    const execute = vi.fn(async (call: FunctionCall): Promise<FunctionResponse> => ({
      id: call.id,
      name: call.name,
      response: { ok: true },
    }));
    const sendExtra = vi.fn(async (_responses: FunctionResponse[]) => undefined);

    const first = await executeAllLiveToolCalls(calls, execute, sendExtra);

    expect(execute).toHaveBeenCalledTimes(3);
    expect(first.id).toBe('c1');
    expect(sendExtra).toHaveBeenCalledTimes(1);
    expect(sendExtra.mock.calls[0][0].map((r) => r.id)).toEqual(['c2', 'c3']);

    const single = await executeAllLiveToolCalls([calls[0]], execute, sendExtra);
    expect(single.id).toBe('c1');
    expect(sendExtra).toHaveBeenCalledTimes(1);
    expect((await executeAllLiveToolCalls([], execute, sendExtra)).name).toBe('noop');
  });

  it('taps input/output transcriptions without swallowing any server message', async () => {
    const messages = [
      { type: 'serverContent' as const, inputTranscription: { text: 'My heater ' } },
      { type: 'serverContent' as const, inputTranscription: { text: 'is leaking' } },
      { type: 'toolCall' as const, functionCalls: [] },
      { type: 'serverContent' as const, outputTranscription: { text: 'Shut the cold valve.' }, turnComplete: true },
    ];
    const fakeSession = {
      async *receive() {
        for (const m of messages) yield m;
      },
    } as unknown as LiveSession;

    const accumulator = new LiveTranscriptAccumulator();
    const turns: Array<{ role: string; text: string }> = [];
    tapLiveServerContent(fakeSession, (message) => turns.push(...accumulator.push(message)));

    const passedThrough: string[] = [];
    for await (const message of fakeSession.receive()) passedThrough.push(message.type);

    expect(passedThrough).toEqual(['serverContent', 'serverContent', 'toolCall', 'serverContent']);
    expect(turns).toEqual([
      { role: 'customer', text: 'My heater is leaking' },
      { role: 'ai', text: 'Shut the cold valve.' },
    ]);
  });
});
