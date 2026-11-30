import {
  normalizeContractorId,
  type AreaContractorProfile,
} from './firestoreStore';
import type { ServiceType } from './hybrid';

export type ContractorPreferenceMode =
  | 'all'
  | 'previous'
  | 'cheapest'
  | 'highest_rated'
  | 'alphabet'
  | 'specific';

export type ConciergeResolution = {
  mode: ContractorPreferenceMode;
  tradeFilter: ServiceType | 'all';
  letter: string | null;
  matchedContractors: AreaContractorProfile[];
  highlightedContractor: AreaContractorProfile | null;
  spokenReply: string;
};

export const CONCIERGE_WELCOME_PROMPT =
  'Hi! Would you like to reconnect with your previous contractor, choose a specific contractor, get the cheapest contractor out there, get the highest-rated contractor in the market, browse by starting letter (A–Z), or list all San Francisco contractors?';

export const ALPHABET_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const formatDollars = (cents: number): string => `$${Math.round(cents / 100)}`;

export function availableContractorInitials(contractors: AreaContractorProfile[]): string[] {
  const seen = new Set<string>();
  for (const pro of contractors) {
    const first = pro.name.trim().charAt(0).toUpperCase();
    if (/^[A-Z]$/.test(first)) seen.add(first);
  }
  return Array.from(seen).sort();
}

export function matchContractorsByPreference(
  contractors: AreaContractorProfile[],
  opts: {
    mode: ContractorPreferenceMode;
    trade?: ServiceType | 'all';
    letter?: string | null;
    specificContractorId?: string | null;
    previousContractorId?: string | null;
  },
): AreaContractorProfile[] {
  const tradeScoped =
    opts.trade && opts.trade !== 'all'
      ? contractors.filter((pro) => pro.trade === opts.trade)
      : contractors.slice();

  if (opts.mode === 'previous') {
    if (!opts.previousContractorId) return [];
    const target = normalizeContractorId(opts.previousContractorId);
    const match = tradeScoped.find((pro) => normalizeContractorId(pro.id) === target);
    return match ? [match] : [];
  }

  if (opts.mode === 'specific') {
    const raw = (opts.specificContractorId || '').trim().toLowerCase();
    if (!raw) return [];
    const normRaw = normalizeContractorId(raw);
    const match = tradeScoped.find(
      (pro) =>
        normalizeContractorId(pro.id) === normRaw ||
        pro.name.trim().toLowerCase() === raw ||
        pro.business_name.trim().toLowerCase() === raw,
    );
    return match ? [match] : [];
  }

  if (opts.mode === 'cheapest') {
    return tradeScoped.sort(
      (a, b) =>
        a.callout_cents - b.callout_cents ||
        a.hourly_cents - b.hourly_cents ||
        a.eta_minutes - b.eta_minutes,
    );
  }

  if (opts.mode === 'highest_rated') {
    return tradeScoped.sort(
      (a, b) =>
        b.rating - a.rating ||
        b.review_count - a.review_count ||
        a.callout_cents - b.callout_cents,
    );
  }

  if (opts.mode === 'alphabet') {
    const initial = (opts.letter || '').trim().charAt(0).toUpperCase();
    if (!initial) return tradeScoped.sort((a, b) => a.name.localeCompare(b.name));
    return tradeScoped
      .filter(
        (pro) =>
          pro.name.trim().toUpperCase().startsWith(initial) ||
          pro.business_name.trim().toUpperCase().startsWith(initial),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return tradeScoped.sort((a, b) => a.eta_minutes - b.eta_minutes);
}

function detectTradeMention(utterance: string): ServiceType | 'all' {
  const lower = utterance.toLowerCase();
  if (/\b(plumb|plumber|plumbing|pipe|leak|drain|water heater|rooter|faucet)\b/.test(lower)) {
    return 'plumbing';
  }
  if (/\b(hvac|heat|heating|ac|a\/c|air conditioning|furnace|condenser|heat pump|cooling)\b/.test(lower)) {
    return 'hvac';
  }
  if (/\b(electric|electrician|electrical|panel|breaker|ev|outlet|gfci|wiring|light)\b/.test(lower)) {
    return 'electrical';
  }
  return 'all';
}

export function resolveConciergeTurn(
  utterance: string,
  contractors: AreaContractorProfile[],
  previousContractorId?: string | null,
): ConciergeResolution {
  const trimmed = utterance.trim();
  const tradeFilter = detectTradeMention(trimmed);
  const tradeLabel = tradeFilter === 'all' ? 'San Francisco' : `${tradeFilter.toUpperCase()} San Francisco`;

  if (/\b(old|previous|last|same|usual|before|again|reconnect)\b/i.test(trimmed)) {
    const matched = matchContractorsByPreference(contractors, {
      mode: 'previous',
      trade: tradeFilter,
      previousContractorId,
    });
    const found = matched[0] ?? null;
    if (found) {
      return {
        mode: 'previous',
        tradeFilter,
        letter: null,
        matchedContractors: [found],
        highlightedContractor: found,
        spokenReply: `Reconnecting you with your previous contractor, ${found.name} at ${found.business_name} (${formatDollars(found.callout_cents)} callout, ${found.rating.toFixed(1)} stars). Tap Book, Message, or Call.`,
      };
    }
    const cheapest = matchContractorsByPreference(contractors, { mode: 'cheapest', trade: tradeFilter });
    return {
      mode: 'cheapest',
      tradeFilter,
      letter: null,
      matchedContractors: cheapest,
      highlightedContractor: cheapest[0] ?? null,
      spokenReply: cheapest[0]
        ? `No previous contractor is saved on this account yet. Our cheapest option is ${cheapest[0].name} at ${cheapest[0].business_name} (${formatDollars(cheapest[0].callout_cents)} callout).`
        : 'No previous contractor found yet.',
    };
  }

  const lower = trimmed.toLowerCase();
  const specificMatch = contractors.find((pro) => {
    const first = pro.name.split(' ')[0]?.toLowerCase() ?? '';
    return (
      (first.length >= 3 && new RegExp(`\\b${first}\\b`, 'i').test(lower)) ||
      lower.includes(pro.name.toLowerCase()) ||
      lower.includes(pro.business_name.toLowerCase())
    );
  });
  if (specificMatch) {
    return {
      mode: 'specific',
      tradeFilter: specificMatch.trade,
      letter: null,
      matchedContractors: [specificMatch],
      highlightedContractor: specificMatch,
      spokenReply: `Selected ${specificMatch.name} at ${specificMatch.business_name} (${specificMatch.street_address}) — ${formatDollars(specificMatch.callout_cents)} callout, ${formatDollars(specificMatch.hourly_cents)}/hr, ${specificMatch.rating.toFixed(1)} stars. Ready to Book, Message, or Call in-app.`,
    };
  }

  if (/\b(cheap|cheapest|lowest|budget|least expensive|best price|affordable)\b/i.test(trimmed)) {
    const matched = matchContractorsByPreference(contractors, { mode: 'cheapest', trade: tradeFilter });
    const top = matched[0] ?? null;
    return {
      mode: 'cheapest',
      tradeFilter,
      letter: null,
      matchedContractors: matched,
      highlightedContractor: top,
      spokenReply: top
        ? `The cheapest ${tradeLabel} contractor right now is ${top.name} at ${top.business_name} (${top.street_address}) — ${formatDollars(top.callout_cents)} callout and ${formatDollars(top.hourly_cents)}/hr.`
        : 'No matching contractors found.',
    };
  }

  if (/\b(highest|top rated|best rated|highest rating|highest rated|stars|most reviews|best contractor)\b/i.test(trimmed)) {
    const matched = matchContractorsByPreference(contractors, { mode: 'highest_rated', trade: tradeFilter });
    const top = matched[0] ?? null;
    return {
      mode: 'highest_rated',
      tradeFilter,
      letter: null,
      matchedContractors: matched,
      highlightedContractor: top,
      spokenReply: top
        ? `Highest-rated ${tradeLabel} contractor: ${top.name} at ${top.business_name} with ${top.rating.toFixed(1)} stars (${top.review_count} reviews) and ${formatDollars(top.callout_cents)} callout.`
        : 'No matching contractors found.',
    };
  }

  const letterMatch =
    trimmed.match(/\b(?:letter|starting with|starts with|begin with|alphabet)\s+([a-z])\b/i) ??
    trimmed.match(/^\s*([a-z])\s*$/i);
  if (letterMatch) {
    const letter = letterMatch[1].toUpperCase();
    const matched = matchContractorsByPreference(contractors, {
      mode: 'alphabet',
      trade: tradeFilter,
      letter,
    });
    const names = matched.map((c) => `${c.name} (${c.business_name}, ${formatDollars(c.callout_cents)})`).join('; ');
    const avail = availableContractorInitials(contractors).join(', ');
    return {
      mode: 'alphabet',
      tradeFilter,
      letter,
      matchedContractors: matched,
      highlightedContractor: matched[0] ?? null,
      spokenReply:
        matched.length > 0
          ? `Contractors starting with "${letter}": ${names}.`
          : `No San Francisco contractors start with "${letter}". Available starting letters: ${avail}.`,
    };
  }

  if (/\b(list all|all contractors|everyone|show all|full list|san francisco list|list)\b/i.test(trimmed)) {
    const matched = matchContractorsByPreference(contractors, { mode: 'all', trade: tradeFilter });
    return {
      mode: 'all',
      tradeFilter,
      letter: null,
      matchedContractors: matched,
      highlightedContractor: matched[0] ?? null,
      spokenReply: `Showing all ${matched.length} ${tradeLabel} contractors with upfront prices and neighborhood locations. Tap anyone to Book, Message, or Call.`,
    };
  }

  const defaults = matchContractorsByPreference(contractors, { mode: 'all', trade: tradeFilter });
  return {
    mode: 'all',
    tradeFilter,
    letter: null,
    matchedContractors: defaults,
    highlightedContractor: defaults[0] ?? null,
    spokenReply: CONCIERGE_WELCOME_PROMPT,
  };
}
