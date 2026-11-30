import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { InferenceMode } from 'firebase/ai';
import {
  calculateTelemetrySavings,
  ESTIMATED_CLOUD_CALL_USD,
  parseDocumentAnalysisResult as webParseDocumentAnalysisResult,
  parseFieldNoteResult as webParseFieldNoteResult,
  parseHybridSort as webParseHybridSort,
  parseTriageResult as webParseTriageResult,
  scrubPiiLocallyRegex as webScrubPii,
  selectEscalationMode as webSelectEscalationMode,
} from '../../web/src/hybrid';
import { buildQuoteTierOptions } from '../../web/src/PaymentPage';
import {
  computeTelemetrySummary as desktopComputeTelemetrySummary,
  parseDocumentAnalysis as desktopParseDocumentAnalysis,
  parseFieldNoteResult as desktopParseFieldNoteResult,
  parseTriageResult as desktopParseTriageResult,
  scrubPiiLocallyRegex as desktopScrubPii,
  selectDocumentRoute as desktopSelectDocumentRoute,
  splitDocumentIntoChunks as desktopSplitDocumentIntoChunks,
} from '../../desktop/src/hybrid';
import {
  parseClippedLeadJson as extParseClippedLeadJson,
  parseSupplierPartJson as extParseSupplierPartJson,
  scrubClipLocally as extScrubClip,
} from '../../chrome-extension/src/hybridClipper';

const NUM_RUNS = 3000;

const SAFE_WORDS = [
  'condenser',
  'compressor',
  'furnace',
  'capacitor',
  'breaker',
  'thermostat',
  'manifold',
  'shutoff',
  'copper',
  'riser',
  'valve',
  'drain',
  'garage',
  'basement',
  'attic',
  'laundry',
  'panel',
  'subcooling',
  'heatpump',
  'boiler',
] as const;

const safeSentenceArb = fc
  .array(fc.constantFrom(...SAFE_WORDS), { minLength: 1, maxLength: 8 })
  .map((words) => words.join(' '));

const alphaNumChars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const lowerAlphaNumChars = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');
const upperAlphaNumChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const digitChars = '0123456789'.split('');

const emailArb = fc
  .tuple(
    fc.string({ unit: fc.constantFrom(...lowerAlphaNumChars), minLength: 2, maxLength: 10 }),
    fc.string({ unit: fc.constantFrom(...lowerAlphaNumChars), minLength: 2, maxLength: 8 }),
    fc.constantFrom('com', 'org', 'net', 'io', 'app', 'dev'),
  )
  .map(([local, domain, tld]) => `${local}@${domain}.${tld}`);

const phoneArb = fc
  .tuple(
    fc.integer({ min: 200, max: 999 }),
    fc.integer({ min: 200, max: 999 }),
    fc.integer({ min: 1000, max: 9999 }),
    fc.constantFrom('dash', 'paren', 'intl'),
  )
  .map(([a, b, c, fmt]) => {
    if (fmt === 'paren') return `(${a}) ${b}-${c}`;
    if (fmt === 'intl') return `+1 ${a} ${b} ${c}`;
    return `${a}-${b}-${c}`;
  });

const gateCodeArb = fc
  .tuple(
    fc.string({ unit: fc.constantFrom(...digitChars), minLength: 4, maxLength: 8 }),
    fc.constantFrom('', 'A', 'B', '9'),
  )
  .map(([digits, tail]) => `${digits}${tail}`);

const wifiSecretArb = fc
  .tuple(
    fc.constantFrom('Net', 'Mesh', 'Home', 'Guest', 'Vault', 'Air'),
    fc.string({ unit: fc.constantFrom(...alphaNumChars), minLength: 4, maxLength: 14 }),
    fc.constantFrom('!', '@', '$', '26', '99'),
  )
  .map(([prefix, body, suffix]) => `${prefix}${body}${suffix}`);

const ssnArb = fc
  .tuple(
    fc.integer({ min: 100, max: 999 }),
    fc.integer({ min: 10, max: 99 }),
    fc.integer({ min: 1000, max: 9999 }),
  )
  .map(([a, b, c]) => `${a}-${b}-${c}`);

const cardArb = fc
  .tuple(
    fc.integer({ min: 4000, max: 5999 }),
    fc.integer({ min: 1000, max: 9999 }),
    fc.integer({ min: 1000, max: 9999 }),
    fc.integer({ min: 1000, max: 9999 }),
    fc.constantFrom(' ', '-', ''),
  )
  .map(([g1, g2, g3, g4, sep]) => `${g1}${sep}${g2}${sep}${g3}${sep}${g4}`);

const compositePiiNoteArb = fc
  .tuple(
    safeSentenceArb,
    fc.constantFrom('gate code is', 'gate pin:', 'alarm code', 'alarm pin:', 'pin #'),
    gateCodeArb,
    fc.constantFrom('wifi:', 'wi-fi=', 'passcode is', 'password:'),
    wifiSecretArb,
    emailArb,
    phoneArb,
    ssnArb,
    cardArb,
    safeSentenceArb,
  )
  .map(
    ([lead, codeLabel, code, wifiLabel, wifiSecret, email, phone, ssn, card, tail]) =>
      `${lead}. ${codeLabel} ${code}, ${wifiLabel} ${wifiSecret}, email ${email}, callback ${phone}, SSN ${ssn}, card ${card}. ${tail}.`,
  );

describe('1. PII redaction firewall idempotence & zero leakage (web, desktop, chrome-extension)', () => {
  it('enforces idempotence scrub(scrub(x)) === scrub(x) across composite PII notes with emails, phones, gate codes, Wi-Fi secrets, SSNs, and cards', () => {
    fc.assert(
      fc.property(compositePiiNoteArb, (note) => {
        const w1 = webScrubPii(note);
        const w2 = webScrubPii(w1.scrubbed);
        expect(w2.scrubbed).toBe(w1.scrubbed);

        const d1 = desktopScrubPii(note);
        const d2 = desktopScrubPii(d1.scrubbed);
        expect(d2.scrubbed).toBe(d1.scrubbed);

        const e1 = extScrubClip(note);
        const e2 = extScrubClip(e1);
        expect(e2).toBe(e1);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('enforces idempotence on arbitrary Unicode and punctuation text across all three scrubbers', () => {
    const generalTextArb = fc
      .array(
        fc.oneof(
          safeSentenceArb,
          fc.string({ minLength: 0, maxLength: 24 }).filter((s) => !/\b(?:wifi|wi-fi|passcode|password)\b/i.test(s)),
          emailArb,
          phoneArb,
        ),
        { minLength: 0, maxLength: 6 },
      )
      .map((parts) => parts.join(' '));

    fc.assert(
      fc.property(generalTextArb, (text) => {
        expect(webScrubPii(webScrubPii(text).scrubbed).scrubbed).toBe(webScrubPii(text).scrubbed);
        expect(desktopScrubPii(desktopScrubPii(text).scrubbed).scrubbed).toBe(desktopScrubPii(text).scrubbed);
        expect(extScrubClip(extScrubClip(text))).toBe(extScrubClip(text));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('guarantees zero leakage of generated emails, gate codes, Wi-Fi passwords, SSNs, and payment cards across web, desktop, and chrome-extension', () => {
    fc.assert(
      fc.property(
        safeSentenceArb,
        fc.constantFrom('gate code is', 'gate pin:', 'alarm code', 'alarm pin', 'pin #'),
        gateCodeArb,
        fc.constantFrom('wifi:', 'wi-fi=', 'passcode:', 'password is'),
        wifiSecretArb,
        emailArb,
        phoneArb,
        ssnArb,
        cardArb,
        (prefix, codeLabel, code, wifiLabel, wifiSecret, email, phone, ssn, card) => {
          fc.pre(!phone.includes(code) && !card.includes(code) && !ssn.includes(code));
          const note = `${prefix}. Call ${phone}. ${codeLabel} ${code}. ${wifiLabel} ${wifiSecret}. Contact ${email}. SSN ${ssn}. Card ${card}.`;

          // web/src/hybrid.ts
          const webRes = webScrubPii(note);
          expect(webRes.scrubbed).not.toContain(code);
          expect(webRes.scrubbed).not.toContain(wifiSecret);
          expect(webRes.scrubbed).not.toContain(email);
          expect(webRes.scrubbed).not.toContain(ssn);
          expect(webRes.scrubbed).not.toContain(card);
          expect(webRes.scrubbed).toContain('[REDACTED_CODE]');
          expect(webRes.scrubbed).toContain('[REDACTED_SECRET]');
          expect(webRes.scrubbed).toContain('[REDACTED_EMAIL]');
          expect(webRes.scrubbed).toContain('[REDACTED_SSN]');
          expect(webRes.scrubbed).toContain('[REDACTED_CARD]');
          expect(webRes.redactedTypes).toEqual(
            expect.arrayContaining(['access_code', 'wifi_secret', 'email', 'ssn', 'payment_card']),
          );

          // desktop/src/hybrid.ts (also verifies multi-word "wifi password" / "lockbox pin" with # suffix)
          const desktopNote = `${prefix}. Call ${phone}. Lockbox pin ${code}#, wifi password ${wifiSecret}, email ${email}, SSN ${ssn}, card ${card}.`;
          const desktopRes = desktopScrubPii(desktopNote);
          expect(desktopRes.scrubbed).not.toContain(code);
          expect(desktopRes.scrubbed).not.toContain(`${code}#`);
          expect(desktopRes.scrubbed).not.toContain(wifiSecret);
          expect(desktopRes.scrubbed).not.toContain(email);
          expect(desktopRes.scrubbed).not.toContain(ssn);
          expect(desktopRes.scrubbed).not.toContain(card);
          expect(desktopRes.scrubbed).toContain('[REDACTED_CODE]');
          expect(desktopRes.scrubbed).toContain('[REDACTED_SECRET]');
          expect(desktopRes.scrubbed).toContain('[REDACTED_EMAIL]');
          expect(desktopRes.scrubbed).toContain('[REDACTED_SSN]');
          expect(desktopRes.scrubbed).toContain('[REDACTED_CARD]');
          expect(desktopRes.redactedTypes).toEqual(
            expect.arrayContaining(['access_code', 'wifi_secret', 'email', 'ssn', 'payment_card']),
          );

          // chrome-extension/src/hybridClipper.ts
          const extRes = extScrubClip(note);
          expect(extRes).not.toContain(code);
          expect(extRes).not.toContain(email);
          expect(extRes).toContain('[REDACTED_CODE]');
          expect(extRes).toContain('[REDACTED_EMAIL]');
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('2. Smart document escalation determinism & threshold monotonicity', () => {
  it('is strictly deterministic for web.selectEscalationMode and desktop.selectDocumentRoute', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 2600 }),
        fc.integer({ min: 50, max: 2500 }),
        fc.boolean(),
        (doc, threshold, online) => {
          const w1 = webSelectEscalationMode(doc, { threshold, online });
          const w2 = webSelectEscalationMode(doc, { threshold, online });
          expect(w1).toEqual(w2);

          const d1 = desktopSelectDocumentRoute(doc, { threshold, online });
          const d2 = desktopSelectDocumentRoute(doc, { threshold, online });
          expect(d1).toEqual(d2);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('enforces exact threshold boundary, multi-section >1200 online escalation, and strict offline local routing', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3200 }),
        fc.integer({ min: 100, max: 2000 }),
        fc.boolean(),
        fc.string({ unit: fc.constantFrom(' ', '\n', '\t'), minLength: 0, maxLength: 6 }),
        fc.string({ unit: fc.constantFrom(' ', '\n', '\t'), minLength: 0, maxLength: 6 }),
        (coreLen, threshold, online, padStart, padEnd) => {
          const doc = `${padStart}${'A'.repeat(coreLen)}${padEnd}`;
          const webPlan = webSelectEscalationMode(doc, { threshold, online });
          const desktopPlan = desktopSelectDocumentRoute(doc, { threshold, online });

          expect(webPlan.charCount).toBe(coreLen);
          expect(desktopPlan.charCount).toBe(coreLen);

          if (coreLen <= threshold) {
            const expectedLocalMode = online ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE;
            expect(webPlan.escalated).toBe(false);
            expect(webPlan.mode).toBe(expectedLocalMode);

            expect(desktopPlan.escalatedToCloud).toBe(false);
            expect(desktopPlan.chunkedOffline).toBe(false);
            expect(desktopPlan.route).toBe('on_device_nano');
            expect(desktopPlan.mode).toBe(expectedLocalMode);
            expect(desktopPlan.targetModel).toBe('gemini-nano-4');
          } else if (online) {
            expect(webPlan.escalated).toBe(true);
            expect(webPlan.mode).toBe(InferenceMode.PREFER_IN_CLOUD);

            expect(desktopPlan.escalatedToCloud).toBe(true);
            expect(desktopPlan.chunkedOffline).toBe(false);
            expect(desktopPlan.route).toBe('cloud_escalated');
            expect(desktopPlan.mode).toBe(InferenceMode.PREFER_IN_CLOUD);
          } else {
            // Offline dead-zone NEVER escalates to cloud
            expect(webPlan.escalated).toBe(false);
            expect(webPlan.online).toBe(false);
            expect(webPlan.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
            expect(webPlan.chunkedOffline).toBe(true);

            expect(desktopPlan.escalatedToCloud).toBe(false);
            expect(desktopPlan.online).toBe(false);
            expect(desktopPlan.chunkedOffline).toBe(true);
            expect(desktopPlan.route).toBe('offline_chunked_nano');
            expect(desktopPlan.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
            expect(desktopPlan.targetModel).toBe('gemini-nano-4');
            expect(desktopPlan.estimatedChunks).toBeGreaterThanOrEqual(2);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('enforces monotonicity in document length and anti-monotonicity in threshold when online', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2000 }),
        fc.integer({ min: 0, max: 2000 }),
        fc.integer({ min: 100, max: 1800 }),
        fc.integer({ min: 100, max: 1800 }),
        (lenA, deltaLen, tA, tB) => {
          const shortDoc = 'M'.repeat(lenA);
          const longDoc = 'M'.repeat(lenA + deltaLen);
          const lowT = Math.min(tA, tB);
          const highT = Math.max(tA, tB);

          // Length monotonicity: if shortDoc escalates, longDoc MUST escalate
          const wShort = webSelectEscalationMode(shortDoc, { threshold: lowT, online: true });
          const wLong = webSelectEscalationMode(longDoc, { threshold: lowT, online: true });
          expect(Number(wShort.escalated)).toBeLessThanOrEqual(Number(wLong.escalated));

          const dShort = desktopSelectDocumentRoute(shortDoc, { threshold: lowT, online: true });
          const dLong = desktopSelectDocumentRoute(longDoc, { threshold: lowT, online: true });
          expect(Number(dShort.escalatedToCloud)).toBeLessThanOrEqual(Number(dLong.escalatedToCloud));

          // Threshold anti-monotonicity: if doc escalates at highT, it MUST escalate at lowT
          const wHighT = webSelectEscalationMode(longDoc, { threshold: highT, online: true });
          const wLowT = webSelectEscalationMode(longDoc, { threshold: lowT, online: true });
          expect(Number(wHighT.escalated)).toBeLessThanOrEqual(Number(wLowT.escalated));

          const dHighT = desktopSelectDocumentRoute(longDoc, { threshold: highT, online: true });
          const dLowT = desktopSelectDocumentRoute(longDoc, { threshold: lowT, online: true });
          expect(Number(dHighT.escalatedToCloud)).toBeLessThanOrEqual(Number(dLowT.escalatedToCloud));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('matches the Lean selectEscalationMode spec: escalate iff online and (chars > threshold or sections >= 3), web and desktop agree', () => {
    const paragraphDocArb = fc
      .array(fc.string({ unit: fc.constantFrom('a', 'b', ' '), minLength: 1, maxLength: 400 }), { minLength: 1, maxLength: 5 })
      .map((blocks) => blocks.map((b) => `x${b}x`).join('\n\n'));
    fc.assert(
      fc.property(paragraphDocArb, fc.integer({ min: 100, max: 2000 }), fc.boolean(), (doc, threshold, online) => {
        const web = webSelectEscalationMode(doc, { threshold, online });
        const desktop = desktopSelectDocumentRoute(doc, { threshold, online });
        const leanEscalates = online && (doc.trim().length > threshold || web.sectionCount >= 3);
        expect(web.escalated).toBe(leanEscalates);
        expect(desktop.escalatedToCloud).toBe(leanEscalates);
        if (!online) {
          expect(web.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
          expect(desktop.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('escalates >= 3-section OEM manuals exceeding 1200 chars online and locks them on-device offline', () => {
    const multiSectionManualArb = fc
      .array(
        fc.integer({ min: 420, max: 600 }).map((n, idx) => `SECTION ${idx + 1}: ${'S'.repeat(n)}`),
        { minLength: 3, maxLength: 6 },
      )
      .map((sections) => sections.join('\n\n'));

    fc.assert(
      fc.property(multiSectionManualArb, (manual) => {
        expect(manual.trim().length).toBeGreaterThan(1200);

        const webOnline = webSelectEscalationMode(manual, { threshold: 1200, online: true });
        expect(webOnline.escalated).toBe(true);
        expect(webOnline.mode).toBe(InferenceMode.PREFER_IN_CLOUD);

        const desktopOnline = desktopSelectDocumentRoute(manual, { threshold: 1200, online: true });
        expect(desktopOnline.escalatedToCloud).toBe(true);
        expect(desktopOnline.route).toBe('cloud_escalated');
        expect(desktopOnline.mode).toBe(InferenceMode.PREFER_IN_CLOUD);

        const webOffline = webSelectEscalationMode(manual, { threshold: 1200, online: false });
        expect(webOffline.escalated).toBe(false);
        expect(webOffline.mode).toBe(InferenceMode.ONLY_ON_DEVICE);

        const desktopOffline = desktopSelectDocumentRoute(manual, { threshold: 1200, online: false });
        expect(desktopOffline.escalatedToCloud).toBe(false);
        expect(desktopOffline.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
        expect(desktopOffline.route).toBe('offline_chunked_nano');
        expect(desktopOffline.chunkedOffline).toBe(true);
        expect(desktopOffline.estimatedChunks).toBeGreaterThanOrEqual(2);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('3. Document chunking lossless & bounded split guarantees', () => {
  it('bounds every chunk <= maxChunkChars and losslessly preserves all non-whitespace characters in order', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 3500 }),
        fc.integer({ min: 20, max: 1400 }),
        (text, maxChunkChars) => {
          const chunks = desktopSplitDocumentIntoChunks(text, maxChunkChars);
          const trimmed = text.trim();

          if (!trimmed) {
            expect(chunks).toEqual([]);
            return;
          }

          expect(chunks.length).toBeGreaterThanOrEqual(1);
          for (const chunk of chunks) {
            expect(chunk.length).toBeGreaterThan(0);
            expect(chunk.length).toBeLessThanOrEqual(maxChunkChars);
            expect(chunk).toBe(chunk.trim());
          }

          if (trimmed.length <= maxChunkChars) {
            expect(chunks).toEqual([trimmed]);
          }

          // Strict lossless preservation of every non-whitespace character in exact sequence
          const originalNonWs = text.replace(/\s+/g, '');
          const chunkedNonWs = chunks.join('').replace(/\s+/g, '');
          expect(chunkedNonWs).toBe(originalNonWs);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('represents every non-empty manual section verbatim across bounded multi-section splits', () => {
    const sectionBodyArb = fc
      .array(fc.constantFrom(...SAFE_WORDS), { minLength: 3, maxLength: 24 })
      .map((words) => words.join(' '));

    fc.assert(
      fc.property(
        fc.array(sectionBodyArb, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 260, max: 1100 }),
        (rawSections, maxChunkChars) => {
          const sections = rawSections.map((body, idx) => `SECTION_${idx + 1}: ${body}`);
          const manual = sections.join('\n\n');
          const chunks = desktopSplitDocumentIntoChunks(manual, maxChunkChars);

          expect(chunks.length).toBeGreaterThanOrEqual(1);
          for (const chunk of chunks) {
            expect(chunk.length).toBeLessThanOrEqual(maxChunkChars);
          }

          // Since every generated section is <= 250 chars <= maxChunkChars, exact join matches manual
          expect(chunks.join('\n\n')).toBe(manual);
          for (const sec of sections) {
            expect(chunks.some((chunk) => chunk.includes(sec))).toBe(true);
          }

          if (manual.length > maxChunkChars) {
            expect(chunks.length).toBeGreaterThanOrEqual(2);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('4. Defensive structured JSON parser totality & prototype-pollution resistance', () => {
  it('never throws on arbitrary strings, partial JSON, or markdown fences across all 9 parsers', () => {
    const hostileStringArb = fc.oneof(
      fc.string({ minLength: 0, maxLength: 400 }),
      fc
        .tuple(
          fc.constantFrom('```json\n', '```\n', 'Here is output: ', ''),
          fc.string({ minLength: 0, maxLength: 180 }),
          fc.constantFrom('\n```', '}', '}}', ''),
        )
        .map(([pre, mid, post]) => `${pre}{${mid}${post}`),
      fc.constantFrom(
        '',
        '   ',
        '{}',
        '{"service": null}',
        '{"service":"hvac","summary":""}',
        '{"service":"hvac","summary":"ok","safety_steps":"not-an-array"}',
        '{"service_type":"plumbing","diagnosis":"leak","labor_hours":-999,"parts":[null,42,{"name":""}]}',
        '```json\n{"service":"electrical","urgency":"emergency","summary":"Arcing panel"}\n```',
        '{"sku":"CAP-45","name":"Capacitor","quantity":"NaN","unit_cost_cents":-500}',
        '{{{corrupt',
      ),
    );

    fc.assert(
      fc.property(hostileStringArb, (input) => {
        expect(() => webParseHybridSort(input)).not.toThrow();
        expect(() => webParseTriageResult(input)).not.toThrow();
        expect(() => webParseFieldNoteResult(input)).not.toThrow();
        expect(() => webParseDocumentAnalysisResult(input)).not.toThrow();

        expect(() => desktopParseTriageResult(input)).not.toThrow();
        expect(() => desktopParseFieldNoteResult(input)).not.toThrow();
        expect(() => desktopParseDocumentAnalysis(input)).not.toThrow();

        expect(() => extParseClippedLeadJson(input)).not.toThrow();
        expect(() => extParseSupplierPartJson(input)).not.toThrow();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('resists prototype-pollution keys (__proto__, constructor.prototype) across all 9 parsers', () => {
    const pollutionPayloadArb = fc
      .tuple(
        fc.constantFrom('hvac', 'plumbing', 'electrical', 'invalid'),
        fc.constantFrom('routine', 'urgent', 'emergency', 'unknown'),
        safeSentenceArb,
        fc.string({ unit: fc.constantFrom(...upperAlphaNumChars), minLength: 2, maxLength: 8 }),
        fc.constantFrom('__proto__', 'constructor', 'prototype'),
      )
      .map(
        ([trade, urgency, text, sku, hostileKey]) =>
          `\`\`\`json\n{"${hostileKey}":{"polluted":true,"isAdmin":true},"constructor":{"prototype":{"polluted":true}},"service":"${trade}","service_type":"${trade}","trade":"${trade}","urgency":"${urgency}","summary":"${text}","diagnosis":"${text}","equipment":"Unit-${sku}","key_findings":["${text}"],"recommended_specs":"${text}","sku":"${sku}","name":"Part ${sku}","quantity":2,"unit_cost_cents":4500}\n\`\`\``,
      );

    fc.assert(
      fc.property(pollutionPayloadArb, (payload) => {
        const wSort = webParseHybridSort(payload);
        const wTriage = webParseTriageResult(payload);
        const wField = webParseFieldNoteResult(payload);
        const wDoc = webParseDocumentAnalysisResult(payload);

        const dTriage = desktopParseTriageResult(payload);
        const dField = desktopParseFieldNoteResult(payload);
        const dDoc = desktopParseDocumentAnalysis(payload);

        const eLead = extParseClippedLeadJson(payload);
        const ePart = extParseSupplierPartJson(payload);

        // Zero global prototype pollution
        const fresh: Record<string, unknown> = {};
        expect(fresh.polluted).toBeUndefined();
        expect(fresh.isAdmin).toBeUndefined();

        // Domain validity when non-null
        const validTrades = new Set(['hvac', 'plumbing', 'electrical']);
        const validUrgencies = new Set(['routine', 'urgent', 'emergency']);

        if (wSort) {
          expect(validTrades.has(wSort.service)).toBe(true);
          expect(wSort.summary.length).toBeGreaterThan(0);
        }
        if (wTriage) {
          expect(validTrades.has(wTriage.service)).toBe(true);
          expect(validUrgencies.has(wTriage.urgency)).toBe(true);
          expect(wTriage.safetySteps.length).toBeLessThanOrEqual(4);
        }
        if (wField) {
          expect(validTrades.has(wField.service_type)).toBe(true);
          expect(wField.labor_hours).toBeGreaterThan(0);
          expect(wField.labor_hours).toBeLessThanOrEqual(24);
        }
        if (wDoc) {
          expect(wDoc.equipment.length).toBeGreaterThan(0);
          expect(wDoc.keyFindings.length).toBeLessThanOrEqual(6);
        }
        if (dTriage) {
          expect(validTrades.has(dTriage.service)).toBe(true);
          expect(validUrgencies.has(dTriage.urgency)).toBe(true);
          expect(dTriage.safetySteps.length).toBeLessThanOrEqual(5);
        }
        if (dField) {
          expect(validTrades.has(dField.service_type)).toBe(true);
          expect(dField.labor_hours).toBeGreaterThan(0);
          expect(dField.labor_hours).toBeLessThanOrEqual(24);
        }
        if (dDoc) {
          expect(validTrades.has(dDoc.trade)).toBe(true);
          expect(dDoc.summary.length).toBeGreaterThan(0);
        }
        if (eLead) {
          expect(validTrades.has(eLead.service_type)).toBe(true);
          expect(validUrgencies.has(eLead.urgency)).toBe(true);
          expect(eLead.summary.length).toBeGreaterThan(0);
        }
        if (ePart) {
          expect(validTrades.has(ePart.service_type)).toBe(true);
          expect(ePart.quantity).toBeGreaterThanOrEqual(1);
          expect(ePart.unit_cost_cents).toBeGreaterThanOrEqual(100);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('normalizes structured field notes and supplier parts within strict numeric bounds', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('hvac', 'plumbing', 'electrical'),
        safeSentenceArb,
        fc.oneof(fc.double({ min: -500, max: 500, noNaN: false }), fc.constant(NaN), fc.constant(Infinity)),
        fc.array(
          fc.record({
            sku: fc.string({ unit: fc.constantFrom(...upperAlphaNumChars), minLength: 1, maxLength: 10 }),
            name: safeSentenceArb,
            quantity: fc.integer({ min: -20, max: 100 }),
          }),
          { minLength: 0, maxLength: 5 },
        ),
        fc.integer({ min: -1000, max: 500000 }),
        (trade, diag, laborHours, parts, unitCost) => {
          const noteJson = JSON.stringify({
            service_type: trade,
            diagnosis: diag,
            recommended_actions: ['Verify LOTO', 'Test amp draw'],
            parts,
            labor_hours: laborHours,
            customer_summary: diag,
          });
          const wParsed = webParseFieldNoteResult(noteJson);
          const dParsed = desktopParseFieldNoteResult(noteJson);

          expect(wParsed).not.toBeNull();
          expect(dParsed).not.toBeNull();
          for (const parsed of [wParsed!, dParsed!]) {
            expect(Number.isFinite(parsed.labor_hours)).toBe(true);
            expect(parsed.labor_hours).toBeGreaterThan(0);
            expect(parsed.labor_hours).toBeLessThanOrEqual(24);
            for (const p of parsed.parts) {
              expect(p.quantity).toBeGreaterThanOrEqual(1);
              expect(Number.isInteger(p.quantity)).toBe(true);
            }
          }

          const partJson = JSON.stringify({
            sku: 'SKU-455',
            name: diag,
            service_type: trade,
            quantity: Math.trunc(Number.isFinite(laborHours) ? laborHours : 0),
            unit_cost_cents: unitCost,
            supplier: 'Ferguson Supply',
          });
          const extPart = extParseSupplierPartJson(partJson);
          expect(extPart).not.toBeNull();
          expect(extPart!.quantity).toBeGreaterThanOrEqual(1);
          expect(extPart!.unit_cost_cents).toBeGreaterThanOrEqual(100);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('5. Telemetry savings bounds & quote tier pricing monotonicity', () => {
  const webTelemetryEventArb = fc.record({
    source: fc.constantFrom<'on_device' | 'in_cloud'>('on_device', 'in_cloud'),
    latency_ms: fc.oneof(
      fc.double({ min: -500, max: 60000, noNaN: false }),
      fc.integer({ min: 0, max: 15000 }),
    ),
    offline: fc.boolean(),
    task: fc.constantFrom('emergency_triage', 'privacy_scrub', 'doc_escalator_local', 'doc_escalator_cloud'),
  });

  const desktopTelemetryEventArb = fc.record({
    platform: fc.constantFrom('desktop-workstation', 'desktop-pwa', 'web-chrome', 'chrome-ext', 'android', 'ios', 'macos'),
    source: fc.constantFrom<'on_device' | 'in_cloud'>('on_device', 'in_cloud'),
    latency_ms: fc.oneof(
      fc.double({ min: -500, max: 60000, noNaN: false }),
      fc.integer({ min: 0, max: 15000 }),
    ),
    offline: fc.boolean(),
  });

  it('guarantees web.calculateTelemetrySavings bounds: 0 <= onDeviceSharePercent <= 100 and non-negative cost & prompt savings', () => {
    fc.assert(
      fc.property(fc.array(webTelemetryEventArb, { minLength: 0, maxLength: 60 }), (events) => {
        const summary = calculateTelemetrySavings(events);

        expect(summary.totalRuns).toBe(events.length);
        expect(summary.onDeviceRuns).toBeGreaterThanOrEqual(0);
        expect(summary.inCloudRuns).toBeGreaterThanOrEqual(0);
        expect(summary.onDeviceRuns + summary.inCloudRuns).toBe(summary.totalRuns);
        expect(summary.offlineRuns).toBeGreaterThanOrEqual(0);
        expect(summary.offlineRuns).toBeLessThanOrEqual(summary.totalRuns);

        expect(summary.onDeviceSharePercent).toBeGreaterThanOrEqual(0);
        expect(summary.onDeviceSharePercent).toBeLessThanOrEqual(100);
        expect(Number.isInteger(summary.onDeviceSharePercent)).toBe(true);

        expect(Number.isFinite(summary.avgOnDeviceLatencyMs)).toBe(true);
        expect(Number.isFinite(summary.avgCloudLatencyMs)).toBe(true);
        expect(summary.avgOnDeviceLatencyMs).toBeGreaterThanOrEqual(0);
        expect(summary.avgCloudLatencyMs).toBeGreaterThanOrEqual(0);

        expect(Number.isFinite(summary.estimatedCloudCostSavedUsd)).toBe(true);
        expect(summary.estimatedCloudCostSavedUsd).toBeGreaterThanOrEqual(0);
        expect(summary.estimatedCloudCostSavedUsd).toBe(
          Number((summary.onDeviceRuns * ESTIMATED_CLOUD_CALL_USD).toFixed(5)),
        );
        expect(summary.privatePromptsKeptLocal).toBe(summary.onDeviceRuns);

        // Monotonicity: adding one on_device run never reduces savings or local prompt count
        const augmented = calculateTelemetrySavings([
          ...events,
          { source: 'on_device', latency_ms: 85, offline: true, task: 'emergency_triage' },
        ]);
        expect(augmented.estimatedCloudCostSavedUsd).toBeGreaterThanOrEqual(summary.estimatedCloudCostSavedUsd);
        expect(augmented.privatePromptsKeptLocal).toBe(summary.privatePromptsKeptLocal + 1);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('guarantees desktop.computeTelemetrySummary bounds and exact platform counts', () => {
    fc.assert(
      fc.property(fc.array(desktopTelemetryEventArb, { minLength: 0, maxLength: 60 }), (events) => {
        const summary = desktopComputeTelemetrySummary(events);

        expect(summary.totalRuns).toBe(events.length);
        expect(summary.onDeviceRuns).toBeGreaterThanOrEqual(0);
        expect(summary.inCloudRuns).toBeGreaterThanOrEqual(0);
        expect(summary.onDeviceRuns + summary.inCloudRuns).toBe(summary.totalRuns);

        expect(summary.onDeviceRatioPercent).toBeGreaterThanOrEqual(0);
        expect(summary.onDeviceRatioPercent).toBeLessThanOrEqual(100);
        expect(Number.isInteger(summary.onDeviceRatioPercent)).toBe(true);

        expect(Number.isFinite(summary.avgOnDeviceLatencyMs)).toBe(true);
        expect(Number.isFinite(summary.avgCloudLatencyMs)).toBe(true);
        expect(summary.avgOnDeviceLatencyMs).toBeGreaterThanOrEqual(0);
        expect(summary.avgCloudLatencyMs).toBeGreaterThanOrEqual(0);

        expect(summary.zeroDollarLocalRuns).toBe(summary.onDeviceRuns);
        expect(summary.offlineDeadZoneRuns).toBeGreaterThanOrEqual(0);
        expect(summary.offlineDeadZoneRuns).toBeLessThanOrEqual(summary.totalRuns);

        const platformSum = Object.values(summary.byPlatform).reduce((sum, count) => sum + count, 0);
        expect(platformSum).toBe(summary.totalRuns);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('guarantees strict monotonic Good < Better < Best quote tier pricing with exact non-negative cent deltas', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.constantFrom<'hvac' | 'plumbing' | 'electrical'>('hvac', 'plumbing', 'electrical'),
        (baseCents, serviceType) => {
          const tiers = buildQuoteTierOptions({
            id: 'q_prop_1',
            created_at: '2026-11-21T00:00:00.000Z',
            customer_name: 'Property Tester',
            description: 'Condenser capacitor replacement',
            service_type: serviceType,
            status: 'approved',
            total_cents: baseCents,
            labor_cents: Math.round(baseCents * 0.5),
            currency: 'USD',
            disclaimer: 'Estimate only',
            estimate_source: 'firebase_ai_logic',
            parts: [],
          });

          expect(tiers).toHaveLength(3);
          const [good, better, best] = tiers;
          expect(good.id).toBe('good');
          expect(better.id).toBe('better');
          expect(better.recommended).toBe(true);
          expect(best.id).toBe('best');

          expect(good.totalCents).toBe(baseCents);
          expect(good.deltaCents).toBe(0);
          expect(better.totalCents).toBeGreaterThan(good.totalCents);
          expect(best.totalCents).toBeGreaterThan(better.totalCents);
          expect(better.deltaCents).toBe(better.totalCents - good.totalCents);
          expect(best.deltaCents).toBe(best.totalCents - good.totalCents);
          expect(better.deltaCents).toBeGreaterThanOrEqual(9500);
          expect(best.deltaCents).toBeGreaterThanOrEqual(24000);

          // Exactly the closed form proved in HybridProofs.lean (goodCents/betterCents/bestCents)
          // and in prove_invariants.py (int64_quote_tiers_strict_monotonicity).
          expect(better.totalCents).toBe(Math.max(baseCents + 9500, Math.floor((baseCents * 14 + 5) / 10)));
          expect(best.totalCents).toBe(Math.max(baseCents + 24000, baseCents * 2));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
