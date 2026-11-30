import { describe, expect, it } from 'vitest';
import {
  availableContractorInitials,
  CONCIERGE_WELCOME_PROMPT,
  matchContractorsByPreference,
  resolveConciergeTurn,
} from '../conciergeMatcher';
import { SAMPLE_AREA_CONTRACTORS } from '../firestoreStore';

describe('conciergeMatcher & contractor preference sorting', () => {
  it('picks the cheapest SF contractor overall and per trade', () => {
    const overall = resolveConciergeTurn('Get me the cheapest contractor out there', SAMPLE_AREA_CONTRACTORS);
    expect(overall.mode).toBe('cheapest');
    expect(overall.highlightedContractor?.name).toBe('Leo Gallagher');
    expect(overall.highlightedContractor?.callout_cents).toBe(7900);
    expect(overall.spokenReply).toContain('Leo Gallagher');

    const hvac = resolveConciergeTurn('cheapest hvac contractor please', SAMPLE_AREA_CONTRACTORS);
    expect(hvac.tradeFilter).toBe('hvac');
    expect(hvac.highlightedContractor?.name).toBe('Samir Haddad');
    expect(hvac.highlightedContractor?.callout_cents).toBe(8500);
  });

  it('picks the highest-rated contractor in the market', () => {
    const res = resolveConciergeTurn('Find the highest rated contractor', SAMPLE_AREA_CONTRACTORS);
    expect(res.mode).toBe('highest_rated');
    expect(res.highlightedContractor?.rating).toBe(5);
    expect(res.highlightedContractor?.name).toBe('Devon Brooks');
    expect(res.spokenReply).toContain('5.0 stars');
  });

  it('filters contractors by starting letter (A-Z) and handles letters with zero matches', () => {
    const startsM = resolveConciergeTurn('Starting with M', SAMPLE_AREA_CONTRACTORS);
    expect(startsM.mode).toBe('alphabet');
    expect(startsM.letter).toBe('M');
    expect(startsM.matchedContractors.some((c) => c.name === 'Marcus Chen')).toBe(true);

    const startsZ = resolveConciergeTurn('letter Z', SAMPLE_AREA_CONTRACTORS);
    expect(startsZ.matchedContractors).toHaveLength(0);
    expect(startsZ.spokenReply).toContain('Available starting letters');
    expect(availableContractorInitials(SAMPLE_AREA_CONTRACTORS)).toContain('L');
  });

  it('reconnects with the customer previous contractor when remembered or chosen specifically', () => {
    const prev = resolveConciergeTurn('Call my old contractor again', SAMPLE_AREA_CONTRACTORS, 'crew_leo');
    expect(prev.mode).toBe('previous');
    expect(prev.highlightedContractor?.name).toBe('Leo Gallagher');
    expect(prev.spokenReply).toContain('Reconnecting you with your previous contractor');

    const specific = resolveConciergeTurn('I want to book Priya Nair', SAMPLE_AREA_CONTRACTORS);
    expect(specific.mode).toBe('specific');
    expect(specific.highlightedContractor?.name).toBe('Priya Nair');
  });

  it('lists all San Francisco contractors or defaults to welcome prompt', () => {
    const listed = resolveConciergeTurn('List all contractors in San Francisco', SAMPLE_AREA_CONTRACTORS);
    expect(listed.mode).toBe('all');
    expect(listed.matchedContractors).toHaveLength(9);

    const help = resolveConciergeTurn('hello there', SAMPLE_AREA_CONTRACTORS);
    expect(help.spokenReply).toBe(CONCIERGE_WELCOME_PROMPT);

    const byPrice = matchContractorsByPreference(SAMPLE_AREA_CONTRACTORS, { mode: 'cheapest' });
    expect(byPrice[0].callout_cents).toBeLessThanOrEqual(byPrice[1].callout_cents);
  });
});
