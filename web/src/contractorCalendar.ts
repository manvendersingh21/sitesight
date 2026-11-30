import type { ServiceType } from './hybrid';

export type CalendarBookingSource = 'in_app_booking' | 'live_call_accept' | 'voice_booking' | 'ai_call' | 'personal';

export const BOOKING_STATUSES = ['requested', 'confirmed', 'rescheduled', 'done', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number] | 'booked';

export type CalendarBooking = {
  id: string;
  contractor_id: string;
  contractor_name: string;
  business_name: string;
  trade: ServiceType;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  description: string;
  address: string;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  source: CalendarBookingSource;
  created_at: string;
  call_id?: string | null;
  thread_id?: string;
  updated_at?: string;
};

export type BookableSlot = {
  dayKey: string;
  dayLabel: string;
  startHour: number;
  timeLabel: string;
  startsAt: Date;
  endsAt: Date;
};

export type MonthGridCell = { dayKey: string; dayOfMonth: number } | null;

export const SLOT_START_HOURS = [8, 10, 12, 14, 16] as const;
export const SLOT_DURATION_HOURS = 2;
export const BOOKABLE_DAY_COUNT = 7;

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function localDayKey(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function dayKeyToDate(dayKey: string): Date {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function formatHourLabel(hour24: number, minutes = 0): string {
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${pad2(minutes)} ${suffix}`;
}

export function formatTimeRange(startsAt: string, endsAt: string): string {
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  return `${formatHourLabel(s.getHours(), s.getMinutes())} – ${formatHourLabel(e.getHours(), e.getMinutes())}`;
}

export function formatDayHeading(dayKey: string): string {
  const d = dayKeyToDate(dayKey);
  return `${WEEKDAY_SHORT[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export function formatMonthHeading(year: number, monthIndex: number): string {
  const long = new Date(year, monthIndex, 1).toLocaleString('en-US', { month: 'long' });
  return `${long} ${year}`;
}

export function relativeDayLabel(dayKey: string, now: Date): string {
  const todayKey = localDayKey(now);
  if (dayKey === todayKey) return 'Today';
  if (dayKey === localDayKey(addDays(now, 1))) return 'Tomorrow';
  return formatDayHeading(dayKey);
}

export function isValidIso(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

export function sortByStart(bookings: CalendarBooking[]): CalendarBooking[] {
  return bookings.slice().sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}

export function groupBookingsByLocalDay(bookings: CalendarBooking[]): Map<string, CalendarBooking[]> {
  const grouped = new Map<string, CalendarBooking[]>();
  for (const booking of sortByStart(bookings)) {
    const key = localDayKey(booking.starts_at);
    const bucket = grouped.get(key);
    if (bucket) bucket.push(booking);
    else grouped.set(key, [booking]);
  }
  return grouped;
}

export function countBookingsInRange(
  grouped: Map<string, CalendarBooking[]>,
  fromDay: Date,
  dayCount: number,
): number {
  let total = 0;
  for (let i = 0; i < dayCount; i += 1) {
    total += grouped.get(localDayKey(addDays(fromDay, i)))?.length ?? 0;
  }
  return total;
}

export function startOfWeek(date: Date): Date {
  return addDays(date, -date.getDay());
}

export function buildMonthGrid(year: number, monthIndex: number): MonthGridCell[][] {
  const first = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: MonthGridCell[] = Array.from({ length: first.getDay() }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ dayKey: localDayKey(new Date(year, monthIndex, day)), dayOfMonth: day });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: MonthGridCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(year: number, monthIndex: number, delta: number): { year: number; monthIndex: number } {
  const d = new Date(year, monthIndex + delta, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

export function listBookableSlots(now: Date): BookableSlot[] {
  const slots: BookableSlot[] = [];
  for (let offset = 0; offset < BOOKABLE_DAY_COUNT; offset += 1) {
    const day = addDays(now, offset);
    const dayKey = localDayKey(day);
    for (const hour of SLOT_START_HOURS) {
      const startsAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour);
      if (startsAt.getTime() <= now.getTime()) continue;
      slots.push({
        dayKey,
        dayLabel: relativeDayLabel(dayKey, now),
        startHour: hour,
        timeLabel: formatHourLabel(hour),
        startsAt,
        endsAt: new Date(startsAt.getTime() + SLOT_DURATION_HOURS * 60 * 60 * 1000),
      });
    }
  }
  return slots;
}

export function bookableDayKeys(slots: BookableSlot[]): string[] {
  return Array.from(new Set(slots.map((s) => s.dayKey)));
}

export function liveCallVisitWindow(now: Date, etaMinutes: number): { startsAt: Date; endsAt: Date } {
  const quarter = 15 * 60 * 1000;
  const rounded = Math.ceil(now.getTime() / quarter) * quarter;
  const startsAt = new Date(rounded + Math.max(0, etaMinutes || 30) * 60 * 1000);
  return { startsAt, endsAt: new Date(startsAt.getTime() + SLOT_DURATION_HOURS * 60 * 60 * 1000) };
}

export function isActiveBooking(booking: Pick<CalendarBooking, 'status'>): boolean {
  return booking.status !== 'cancelled' && booking.status !== 'done';
}

export function freeSlots(
  slots: BookableSlot[],
  bookings: Array<Pick<CalendarBooking, 'starts_at' | 'ends_at' | 'status' | 'id'>>,
  ignoreBookingId = '',
): BookableSlot[] {
  const busy = bookings
    .filter((b) => b.id !== ignoreBookingId && isActiveBooking(b) && isValidIso(b.starts_at))
    .map((b) => {
      const start = Date.parse(b.starts_at);
      const end = isValidIso(b.ends_at) ? Date.parse(b.ends_at) : start + SLOT_DURATION_HOURS * 3_600_000;
      return { start, end };
    });
  return slots.filter((slot) => {
    const start = slot.startsAt.getTime();
    const end = slot.endsAt.getTime();
    return !busy.some((b) => start < b.end && b.start < end);
  });
}

export function nextFreeSlot(
  slots: BookableSlot[],
  bookings: Array<Pick<CalendarBooking, 'starts_at' | 'ends_at' | 'status' | 'id'>>,
): BookableSlot | null {
  return freeSlots(slots, bookings)[0] ?? null;
}

export function formatVisitTime(startsAt: string, now: Date = new Date()): string {
  const d = new Date(startsAt);
  return `${relativeDayLabel(localDayKey(d), now)} ${formatHourLabel(d.getHours(), d.getMinutes())}`;
}

export function bookingStatusLabel(status: BookingStatus): string {
  if (status === 'requested') return 'Requested';
  if (status === 'confirmed' || status === 'booked') return 'Confirmed';
  if (status === 'rescheduled') return 'New time';
  if (status === 'done') return 'Done';
  return 'Cancelled';
}

export function sourceLabel(source: CalendarBookingSource): string {
  if (source === 'ai_call') return 'AI call request';
  if (source === 'live_call_accept') return 'Accepted live call';
  if (source === 'voice_booking') return 'Voice booking';
  if (source === 'personal') return 'Personal';
  return 'In-app booking';
}

export const EDIT_DURATION_MINUTES = [30, 60, 90, 120, 180, 240] as const;

export function timeInputValue(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function durationMinutes(startsAt: string, endsAt: string): number {
  return Math.max(5, Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60000));
}

export function buildEditedWindow(dayKey: string, time: string, minutes: number): { startsAt: Date; endsAt: Date } | null {
  const [hh, mm] = time.split(':').map(Number);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !Number.isFinite(hh) || !Number.isFinite(mm) || minutes <= 0) return null;
  const startsAt = dayKeyToDate(dayKey);
  startsAt.setHours(hh, mm, 0, 0);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60000) };
}

export function personalEventId(contractorId: string, epochMs: number): string {
  return `bk_personal_${contractorId.trim().replaceAll('-', '_')}_${epochMs}`;
}
