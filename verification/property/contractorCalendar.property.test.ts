import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  buildMonthGrid,
  groupBookingsByLocalDay,
  listBookableSlots,
  localDayKey,
  type CalendarBooking,
} from '../../web/src/contractorCalendar';

const NUM_RUNS = 2000;
const MIN_MS = Date.UTC(2024, 0, 1);
const MAX_MS = Date.UTC(2030, 11, 31);

const bookingArb = fc
  .record({ id: fc.uuid(), startMs: fc.integer({ min: MIN_MS, max: MAX_MS }) })
  .map(
    ({ id, startMs }): CalendarBooking => ({
      id,
      contractor_id: 'crew_leo',
      contractor_name: 'Leo Gallagher',
      business_name: 'North Beach Pipe & Gas',
      trade: 'plumbing',
      customer_name: 'Client',
      customer_email: 'client@sitesight.app',
      customer_phone: '+1 415 555 0100',
      description: 'Clogged drain',
      address: '618 Columbus Ave, San Francisco, CA',
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(startMs + 7_200_000).toISOString(),
      status: 'booked',
      source: 'in_app_booking',
      created_at: new Date(startMs).toISOString(),
    }),
  );

describe('Contractor calendar invariants', () => {
  it('never loses, duplicates, or mis-buckets a booking and keeps each day sorted', () => {
    fc.assert(
      fc.property(fc.array(bookingArb, { maxLength: 60 }), (bookings) => {
        const grouped = groupBookingsByLocalDay(bookings);
        let total = 0;
        for (const [dayKey, list] of grouped) {
          total += list.length;
          for (let i = 0; i < list.length; i += 1) {
            expect(localDayKey(list[i].starts_at)).toBe(dayKey);
            if (i > 0) expect(Date.parse(list[i - 1].starts_at)).toBeLessThanOrEqual(Date.parse(list[i].starts_at));
          }
        }
        expect(total).toBe(bookings.length);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('month grids are whole weeks containing each day of the month exactly once in order', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1990, max: 2100 }), fc.integer({ min: 0, max: 11 }), (year, monthIndex) => {
        const cells = buildMonthGrid(year, monthIndex).flat();
        expect(cells.length % 7).toBe(0);
        const days = cells.filter((c) => c !== null).map((c) => c?.dayOfMonth);
        expect(days).toEqual(Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) => i + 1));
        expect(cells.findIndex((c) => c !== null)).toBe(new Date(year, monthIndex, 1).getDay());
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('bookable slots are strictly in the future, unique, chronological, and within 7 days', () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN_MS, max: MAX_MS }), (nowMs) => {
        const now = new Date(nowMs);
        const slots = listBookableSlots(now);
        const keys = new Set(slots.map((s) => s.startsAt.getTime()));
        expect(keys.size).toBe(slots.length);
        for (let i = 0; i < slots.length; i += 1) {
          expect(slots[i].startsAt.getTime()).toBeGreaterThan(nowMs);
          expect(slots[i].startsAt.getTime() - nowMs).toBeLessThan(8 * 86_400_000);
          if (i > 0) expect(slots[i - 1].startsAt.getTime()).toBeLessThan(slots[i].startsAt.getTime());
        }
        expect(slots.length).toBeGreaterThanOrEqual(30);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
