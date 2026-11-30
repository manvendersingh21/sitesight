import { describe, expect, it } from 'vitest';
import contract from '../../../tools/client-flow-contract.json';
import { previousDayKey, savedTokensNote, usageDayKey, usageDocId } from '../clientFlow';
import { buildEditedWindow, durationMinutes, personalEventId, sourceLabel, type CalendarBooking } from '../contractorCalendar';
import {
  BOOKING_MARKER,
  bookingEventBody,
  bookingsToSync,
  googleEventIdForBooking,
  toGoogleCalendarEvent,
} from '../googleCalendar';
import { estimateTokens, tokenUsage } from '../hybrid';

const visit: CalendarBooking = {
  id: 'bk_call_abc-123',
  contractor_id: 'crew_devon',
  contractor_name: 'Devon Brooks',
  business_name: 'SoMa Spark Electrical',
  trade: 'electrical',
  customer_name: 'Alex Mercer',
  customer_email: 'alex@sitesight.app',
  customer_phone: '',
  description: 'Breaker trips when the dryer runs',
  address: '',
  starts_at: '2026-11-27T18:00:00.000Z',
  ends_at: '2026-11-27T20:00:00.000Z',
  status: 'requested',
  source: 'ai_call',
  created_at: '2026-11-26T18:00:00.000Z',
};

describe('calendar editing', () => {
  it('builds an edited window from a date, time and length', () => {
    const slot = buildEditedWindow('2026-11-28', '07:35', 90);
    expect(slot).not.toBeNull();
    expect(slot!.startsAt.getHours()).toBe(7);
    expect(slot!.startsAt.getMinutes()).toBe(35);
    expect((slot!.endsAt.getTime() - slot!.startsAt.getTime()) / 60000).toBe(90);
    expect(buildEditedWindow('', '07:35', 90)).toBeNull();
    expect(durationMinutes(visit.starts_at, visit.ends_at)).toBe(120);
  });

  it('names personal events by the shared id rule', () => {
    expect(personalEventId('crew-devon', 1764100000000)).toBe('bk_personal_crew_devon_1764100000000');
    expect(sourceLabel('personal')).toBe('Personal');
    expect(contract.calendar_edit.personal_event.id_rule).toContain("'bk_personal_'");
  });
});

describe('Google Calendar link', () => {
  it('uses a valid base32hex event id that is stable per booking', () => {
    const id = googleEventIdForBooking(visit.id);
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(googleEventIdForBooking(visit.id)).toBe(id);
    expect(googleEventIdForBooking('bk_other')).not.toBe(id);
  });

  it('writes the shared booking marker and never the customer email', () => {
    const body = bookingEventBody(visit) as { summary: string; description: string };
    expect(body.summary).toBe('SiteSight · Alex · Electrical');
    expect(body.description).toContain(`${BOOKING_MARKER}${visit.id}`);
    expect(JSON.stringify(body)).not.toContain('alex@sitesight.app');
    const personal = bookingEventBody({ ...visit, source: 'personal', customer_email: '', customer_name: '', description: 'Supply run · Home Depot' }) as {
      summary: string;
    };
    expect(personal.summary).toBe('Supply run');
  });

  it('hides SiteSight copies and cancelled events when reading Google', () => {
    expect(toGoogleCalendarEvent({ id: 'a', summary: 'Dentist', start: { dateTime: '2026-11-27T17:00:00Z' }, end: { dateTime: '2026-11-27T18:00:00Z' } })?.title).toBe('Dentist');
    expect(toGoogleCalendarEvent({ id: 'b', description: `x\n${BOOKING_MARKER}bk_1`, start: { dateTime: '2026-11-27T17:00:00Z' } })).toBeNull();
    expect(toGoogleCalendarEvent({ id: 'c', status: 'cancelled', start: { dateTime: '2026-11-27T17:00:00Z' } })).toBeNull();
    expect(toGoogleCalendarEvent({ id: 'd', start: { date: '2026-11-28' }, end: { date: '2026-11-29' } })?.all_day).toBe(true);
  });

  it('only syncs bookings from a week ago to two months ahead', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    const old = { ...visit, id: 'old', starts_at: '2026-11-01T12:00:00Z' };
    const far = { ...visit, id: 'far', starts_at: '2027-03-01T12:00:00Z' };
    expect(bookingsToSync([visit, old, far], now).map((b) => b.id)).toEqual([visit.id]);
  });
});

describe('AI token usage', () => {
  it('buckets days in Pacific time on every device', () => {
    expect(usageDayKey(new Date('2026-11-27T07:30:00Z'))).toBe('2026-11-26');
    expect(usageDayKey(new Date('2026-11-27T08:30:00Z'))).toBe('2026-11-27');
    expect(previousDayKey('2026-12-01')).toBe('2026-11-30');
    expect(previousDayKey('2026-01-01')).toBe('2025-12-31');
    expect(usageDocId('crew-devon', '2026-11-27')).toBe('crew_devon_2026-11-27');
    expect(contract.ai_token_usage.day_key).toContain('America/Los_Angeles');
  });

  it('uses reported tokens and estimates only when none are reported', () => {
    expect(tokenUsage({ usageMetadata: { totalTokenCount: 321 }, text: () => 'x' }, 'prompt')).toEqual({
      total_tokens: 321,
      tokens_estimated: false,
    });
    expect(tokenUsage({ text: () => 'abcdefgh' }, 'abcd')).toEqual({ total_tokens: 3, tokens_estimated: true });
    expect(estimateTokens('', '')).toBe(1);
  });

  it('explains zero savings honestly', () => {
    expect(savedTokensNote({ cloud_tokens: 500, on_device_tokens: 0, cloud_runs: 2, on_device_runs: 0 })).toContain(
      'not available',
    );
    expect(savedTokensNote({ cloud_tokens: 0, on_device_tokens: 90, cloud_runs: 0, on_device_runs: 1 })).toContain('Gemini Nano');
  });
});
