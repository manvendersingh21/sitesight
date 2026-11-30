import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  countBookingsInRange,
  groupBookingsByLocalDay,
  listBookableSlots,
  liveCallVisitWindow,
  localDayKey,
  shiftMonth,
  type CalendarBooking,
} from '../contractorCalendar';

const booking = (id: string, starts_at: string, contractor_id = 'crew_marcus'): CalendarBooking => ({
  id,
  contractor_id,
  contractor_name: 'Marcus Chen',
  business_name: 'Sunset Flow Plumbing',
  trade: 'plumbing',
  customer_name: `Client ${id}`,
  customer_email: `${id}@sitesight.app`,
  customer_phone: '+1 415 555 0100',
  description: 'Leaking water heater',
  address: '1340 Irving St, San Francisco, CA',
  starts_at,
  ends_at: new Date(Date.parse(starts_at) + 2 * 3600_000).toISOString(),
  status: 'booked',
  source: 'in_app_booking',
  created_at: starts_at,
});

describe('contractorCalendar', () => {
  beforeAll(() => {
    process.env.TZ = 'America/Los_Angeles';
  });

  it('buckets an 8 PM Pacific visit on its local day even though UTC is the next day', () => {
    const evening = booking('a', '2026-11-25T04:00:00.000Z');
    expect(evening.starts_at.split('T')[0]).toBe('2026-11-25');
    expect(localDayKey(evening.starts_at)).toBe('2026-11-24');
    const grouped = groupBookingsByLocalDay([evening]);
    expect(grouped.get('2026-11-24')).toHaveLength(1);
    expect(grouped.has('2026-11-25')).toBe(false);
  });

  it('counts how many clients a contractor has each day, sorted by start time', () => {
    const grouped = groupBookingsByLocalDay([
      booking('late', '2026-11-24T22:00:00.000Z'),
      booking('early', '2026-11-24T16:00:00.000Z'),
      booking('mid', '2026-11-24T18:00:00.000Z'),
      booking('next', '2026-11-25T17:00:00.000Z'),
    ]);
    expect(grouped.get('2026-11-24')?.map((b) => b.id)).toEqual(['early', 'mid', 'late']);
    expect(grouped.get('2026-11-25')).toHaveLength(1);
    expect(countBookingsInRange(grouped, new Date(2026, 10, 22), 7)).toBe(4);
    expect(countBookingsInRange(grouped, new Date(2026, 10, 25), 1)).toBe(1);
  });

  it('builds a month grid with leading blanks and every day of the month', () => {
    const weeks = buildMonthGrid(2026, 10);
    const cells = weeks.flat();
    expect(cells.length % 7).toBe(0);
    expect(cells.slice(0, 7).filter((c) => c === null)).toHaveLength(new Date(2026, 10, 1).getDay());
    expect(cells.filter((c) => c !== null)).toHaveLength(30);
    expect(cells.find((c) => c?.dayOfMonth === 24)?.dayKey).toBe('2026-11-24');
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, monthIndex: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, monthIndex: 11 });
  });

  it('only offers future 2-hour arrival windows and rolls to tomorrow late in the day', () => {
    const lateEvening = new Date(2026, 10, 24, 17, 30);
    const slots = listBookableSlots(lateEvening);
    expect(slots.every((s) => s.startsAt.getTime() > lateEvening.getTime())).toBe(true);
    expect(slots[0].dayKey).toBe('2026-11-25');
    expect(slots[0].dayLabel).toBe('Tomorrow');
    expect(slots[0].timeLabel).toBe('8:00 AM');

    const morning = new Date(2026, 10, 24, 9, 15);
    const todaySlots = listBookableSlots(morning).filter((s) => s.dayKey === '2026-11-24');
    expect(todaySlots.map((s) => s.startHour)).toEqual([10, 12, 14, 16]);
    expect(todaySlots[0].dayLabel).toBe('Today');
    expect(todaySlots[0].endsAt.getTime() - todaySlots[0].startsAt.getTime()).toBe(2 * 3600_000);
  });

  it('schedules an accepted live call at the next quarter hour plus ETA', () => {
    const { startsAt, endsAt } = liveCallVisitWindow(new Date(2026, 10, 24, 10, 7), 25);
    expect(startsAt.getHours()).toBe(10);
    expect(startsAt.getMinutes()).toBe(40);
    expect(endsAt.getTime() - startsAt.getTime()).toBe(2 * 3600_000);
  });
});
