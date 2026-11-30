import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import contract from '../../../tools/client-flow-contract.json';
import {
  AI_ANSWER_AFTER_MS,
  appendTranscript,
  billTotalCents,
  buildCallerLocation,
  buildPostCallMessage,
  buildThreadSummaries,
  callerTurnsText,
  clampCaption,
  fallbackCallSummary,
  fitWithin,
  filterInventory,
  GOOGLE_STUN_SERVERS,
  LABOR_RATES_CENTS_PER_HOUR,
  MAX_CALL_TRANSCRIPT,
  mergeInventory,
  PRO_PHOTO_EXAMPLES,
  PRO_PHOTO_MAX_CHARS,
  proPhotoId,
  SAMPLE_INVENTORY,
  skuForCustomItem,
  type TranscriptEntry,
} from '../clientFlow';
import { freeSlots, listBookableSlots, nextFreeSlot } from '../contractorCalendar';
import { buildChatThreadId, isAiLiveCallStatus, isRingingCallStatus } from '../firestoreStore';
import { LiveTranscriptAccumulator } from '../geminiLiveVoice';
import {
  buildCallSummaryPrompt,
  buildTriagePrompt,
  parseBillItemsResult,
  parseCallSummaryResult,
  scrubPiiLocallyRegex,
} from '../hybrid';

describe('client flow contract', () => {
  it('builds chat thread ids exactly like the shared contract examples', () => {
    for (const example of contract.chat.thread_id_examples) {
      expect(buildChatThreadId(example.contractorId, example.customerEmail)).toBe(example.thread_id);
    }
  });

  it('uses only the Google STUN servers listed in the contract', () => {
    expect(GOOGLE_STUN_SERVERS).toEqual(contract.call.rtc.stun);
  });

  it('treats both ringing spellings as ringing so web and native apps interoperate', () => {
    expect(isRingingCallStatus('ringing')).toBe(true);
    expect(isRingingCallStatus('ringing_ai_answering')).toBe(true);
    expect(isAiLiveCallStatus('ai_triaging')).toBe(true);
    expect(isAiLiveCallStatus('ended')).toBe(false);
  });

  it('answers AI calls after two rings of 2 s on and 4 s off', () => {
    expect(AI_ANSWER_AFTER_MS).toBe(8000);
  });
});

describe('call record helpers', () => {
  it('builds a caller location with a Google Maps link', () => {
    const loc = buildCallerLocation(37.774912, -122.419416, 12.4);
    expect(loc).toEqual({
      lat: 37.77491,
      lng: -122.41942,
      accuracy_m: 12,
      label: '37.77491, -122.41942 (±12 m)',
      maps_url: 'https://maps.google.com/?q=37.77491,-122.41942',
    });
  });

  it('caps the transcript at 60 entries and drops blank turns', () => {
    let list: TranscriptEntry[] = [];
    for (let i = 0; i < 75; i += 1) list = appendTranscript(list, { role: 'customer', text: `turn ${i}`, at: 'x' });
    list = appendTranscript(list, { role: 'ai', text: '   ', at: 'x' });
    expect(list).toHaveLength(MAX_CALL_TRANSCRIPT);
    expect(list[0].text).toBe('turn 15');
    expect(callerTurnsText(list)).toContain('turn 74');
  });

  it('writes a short post-call message whose map link survives the PII scrubber', () => {
    const body = buildPostCallMessage({
      customerName: 'Alex Mercer',
      summary: 'Breaker trips when the dryer runs.',
      urgency: 'urgent',
      location: buildCallerLocation(37.7749, -122.4194, 10),
      proposedTime: 'Today 10:00 AM',
    });
    expect(body).toContain('Call summary for Alex');
    expect(body).toContain('Proposed visit: Today 10:00 AM');
    expect(body.length).toBeLessThanOrEqual(2000);
    expect(scrubPiiLocallyRegex(body).scrubbed).toContain('https://maps.google.com/?q=37.7749,-122.4194');
  });

  it('includes the called trade in the triage prompt', () => {
    const prompt = buildTriagePrompt('lights flicker and the panel buzzes', {
      calledTrade: 'electrical',
      contractorName: 'Devon Brooks',
    });
    expect(prompt).toContain('licensed electrical contractor');
    expect(prompt).toContain('Classify the job as electrical');
    expect(buildTriagePrompt('leak')).not.toContain('licensed');
  });
});

describe('Gemini Live transcription accumulator', () => {
  it('joins fragments into one caller turn and one AI turn', () => {
    const acc = new LiveTranscriptAccumulator();
    expect(acc.push({ inputTranscription: { text: 'My breaker ' } })).toEqual([]);
    expect(acc.push({ inputTranscription: { text: 'keeps tripping' } })).toEqual([]);
    expect(acc.push({ outputTranscription: { text: 'Is anything ' } })).toEqual([
      { role: 'customer', text: 'My breaker keeps tripping' },
    ]);
    acc.push({ outputTranscription: { text: 'sparking?' } });
    expect(acc.push({ turnComplete: true })).toEqual([{ role: 'ai', text: 'Is anything sparking?' }]);
    acc.push({ inputTranscription: { text: 'No' } });
    expect(acc.flushAll()).toEqual([{ role: 'customer', text: 'No' }]);
  });
});

describe('bookings', () => {
  it('picks the next free 2-hour slot and skips busy ones', () => {
    const now = new Date(2026, 10, 24, 9, 5);
    const slots = listBookableSlots(now);
    const busy = [
      {
        id: 'b1',
        starts_at: new Date(2026, 10, 24, 10).toISOString(),
        ends_at: new Date(2026, 10, 24, 12).toISOString(),
        status: 'confirmed' as const,
      },
      {
        id: 'b2',
        starts_at: new Date(2026, 10, 24, 12).toISOString(),
        ends_at: new Date(2026, 10, 24, 14).toISOString(),
        status: 'done' as const,
      },
    ];
    expect(nextFreeSlot(slots, busy)?.startsAt.getHours()).toBe(12);
    expect(freeSlots(slots, busy, 'b1')[0].startsAt.getHours()).toBe(10);
  });
});

describe('bills and inventory', () => {
  it('totals qty × unit cents', () => {
    expect(
      billTotalCents([
        { qty: 1.5, unit_cents: 12500 },
        { qty: 2, unit_cents: 6400 },
      ]),
    ).toBe(31550);
  });

  it('parses Gemini bill items in dollars', () => {
    expect(parseBillItemsResult('{"items":[{"label":"breaker","qty":1,"unit_price_dollars":50}]}')).toEqual([
      { label: 'breaker', qty: 1, unit_cents: 5000 },
    ]);
    expect(parseBillItemsResult('not json')).toEqual([]);
  });

  it('bundles an exact copy of tools/sample-inventory.json', () => {
    const toolsCopy = JSON.parse(readFileSync(resolve(__dirname, '../../../tools/sample-inventory.json'), 'utf8'));
    const webCopy = JSON.parse(readFileSync(resolve(__dirname, '../data/sample-inventory.json'), 'utf8'));
    expect(webCopy).toEqual(toolsCopy);
    expect(LABOR_RATES_CENTS_PER_HOUR.electrical).toBe(toolsCopy.labor_rates_cents_per_hour.electrical);
    expect(SAMPLE_INVENTORY).toHaveLength(toolsCopy.items.length);
  });

  it('filters inventory by trade and search, and lets edits override the sample', () => {
    const merged = mergeInventory(SAMPLE_INVENTORY, [
      { ...SAMPLE_INVENTORY.find((i) => i.sku === 'ELC-BRK-20DF')!, unit_price_cents: 7000, id: 'ELC-BRK-20DF' },
    ]);
    const hits = filterInventory(merged, 'electrical', 'breaker');
    expect(hits.map((i) => i.sku).sort()).toEqual(['ELC-BRK-15SP', 'ELC-BRK-20DF']);
    expect(hits.find((i) => i.sku === 'ELC-BRK-20DF')?.unit_price_cents).toBe(7000);
    expect(filterInventory(merged, 'plumbing', 'breaker')).toEqual([]);
    expect(skuForCustomItem('Dryer outlet check', 'electrical')).toBe('ELC-CUSTOM-DRYER-OUTLET-CHECK');
  });
});

describe('thread list', () => {
  it('puts clients with a requested booking first', () => {
    const base = {
      contractor_id: 'crew_devon',
      contractor_name: 'Devon Brooks',
      sender_role: 'customer' as const,
      body: 'hi',
    };
    const threads = buildThreadSummaries(
      [
        { ...base, thread_id: 't1', customer_name: 'Pat', customer_email: 'pat@x.com', created_at: '2026-11-24T18:00:00Z' },
        { ...base, thread_id: 't2', customer_name: 'Alex', customer_email: 'alex@x.com', created_at: '2026-11-24T10:00:00Z' },
      ],
      [{ customer_email: 'alex@x.com', contractor_id: 'crew-devon', status: 'requested', starts_at: '2026-11-25T10:00:00Z' }],
      'contractor',
    );
    expect(threads.map((t) => t.customer_name)).toEqual(['Alex', 'Pat']);
    expect(threads[0].pending).toBe(true);
  });

  it('keeps the post-call chat to a one-line summary instead of the caller transcript', () => {
    const prompt = buildCallSummaryPrompt({ callerText: 'my breaker keeps tripping', trade: 'electrical', contractorName: 'Devon Brooks' });
    expect(prompt).toContain('ONE short sentence');
    const parsed = parseCallSummaryResult('```json\n{"summary":"Breaker trips when the dryer runs.","urgency":"urgent"}\n```');
    expect(parsed).toEqual({ summary: 'Breaker trips when the dryer runs.', urgency: 'urgent' });
    expect(parseCallSummaryResult('{"summary":"' + 'x'.repeat(300) + '"}')?.summary.length).toBeLessThanOrEqual(160);
    expect(parseCallSummaryResult('not json')).toBeNull();
    const fallback = fallbackCallSummary('electrical');
    expect(fallback).toBe('Electrical request. Details are in the call transcript.');
    const body = buildPostCallMessage({ customerName: 'Alex', summary: fallback, urgency: 'routine', location: null, proposedTime: 'Today 10:00 AM' });
    expect(body).not.toContain('Caller said');
  });

  it('follows the shared pro profile photo contract', () => {
    const spec = contract.pro_profile;
    expect(proPhotoId('crew-devon', 1764100000000)).toBe('ph_crew_devon_8235899999999');
    expect(proPhotoId('crew_devon', 1764100000001) < proPhotoId('crew_devon', 1764100000000)).toBe(true);
    expect(PRO_PHOTO_MAX_CHARS).toBe(400000);
    expect(PRO_PHOTO_EXAMPLES).toEqual(spec.example_tiles);
    expect(clampCaption(`  ${'a'.repeat(200)}  `)).toHaveLength(spec.caption_max_chars);
    expect(fitWithin(4000, 3000, 960)).toEqual({ width: 960, height: 720 });
    expect(fitWithin(500, 400, 960)).toEqual({ width: 500, height: 400 });
    expect(spec.never_show).toEqual(['phone', 'email', 'street_address']);
  });
});
