import type { CalendarBooking } from './contractorCalendar';
import { firstName, tradeLabel } from './clientFlow';

export const GOOGLE_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '614691790841-r59pq76geog97v5aon80kcbilc8gk4v7.apps.googleusercontent.com';
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const BOOKING_MARKER = 'sitesight_booking:';
export const SYNC_PAST_DAYS = 7;
export const SYNC_FUTURE_DAYS = 60;

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string; error_description?: string };
type TokenClient = { requestAccessToken: (options?: { prompt?: string }) => void };
type GoogleOauth2 = {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => TokenClient;
  revoke: (token: string, done?: () => void) => void;
};

function gisOauth2(): GoogleOauth2 | undefined {
  return (window as unknown as { google?: { accounts?: { oauth2?: GoogleOauth2 } } }).google?.accounts?.oauth2;
}

export type GoogleCalendarEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  html_link: string;
};

export type CalendarConnection = { status: 'disconnected' | 'connecting' | 'connected' | 'expired'; error: string };

let token: { value: string; expiresAt: number } | null = null;
let connection: CalendarConnection = { status: 'disconnected', error: '' };
const listeners = new Set<(c: CalendarConnection) => void>();
let gisLoading: Promise<void> | null = null;

function setConnection(next: CalendarConnection): void {
  connection = next;
  for (const fn of listeners) fn(connection);
}

export function getCalendarConnection(): CalendarConnection {
  if (connection.status === 'connected' && (!token || Date.now() >= token.expiresAt)) {
    token = null;
    connection = { status: 'expired', error: '' };
  }
  return connection;
}

export function onCalendarConnection(fn: (c: CalendarConnection) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function loadGoogleIdentity(): Promise<void> {
  if (gisOauth2()) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('Could not load Google sign-in. Check your connection.'));
    };
    document.head.appendChild(script);
  });
  return gisLoading;
}

export function connectGoogleCalendar(): void {
  const oauth2 = gisOauth2();
  if (!oauth2) {
    setConnection({ status: 'disconnected', error: 'Google sign-in is still loading. Tap again in a second.' });
    void loadGoogleIdentity().catch(() => undefined);
    return;
  }
  setConnection({ status: 'connecting', error: '' });
  const client = oauth2.initTokenClient({
    client_id: GOOGLE_WEB_CLIENT_ID,
    scope: CALENDAR_SCOPE,
    callback: (response) => {
      if (!response.access_token) {
        setConnection({ status: 'disconnected', error: response.error_description || response.error || 'Google did not allow access.' });
        return;
      }
      const seconds = Number(response.expires_in) || 3600;
      token = { value: response.access_token, expiresAt: Date.now() + (seconds - 60) * 1000 };
      setConnection({ status: 'connected', error: '' });
    },
    error_callback: (error) => {
      const closed = error.type === 'popup_closed';
      setConnection({ status: 'disconnected', error: closed ? 'Google window closed before finishing.' : error.message || 'Could not open Google sign-in.' });
    },
  });
  client.requestAccessToken({ prompt: connection.status === 'expired' ? '' : 'consent' });
}

export function disconnectGoogleCalendar(): void {
  const value = token?.value;
  token = null;
  setConnection({ status: 'disconnected', error: '' });
  if (value) gisOauth2()?.revoke(value);
}

async function calendarFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (getCalendarConnection().status !== 'connected' || !token) throw new Error('Google Calendar is not connected.');
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (response.status === 401) {
    token = null;
    setConnection({ status: 'expired', error: '' });
    throw new Error('Google Calendar access expired. Tap Reconnect.');
  }
  return response;
}

export function googleEventIdForBooking(bookingId: string): string {
  const hex = Array.from(new TextEncoder().encode(bookingId), (b) => b.toString(16).padStart(2, '0')).join('');
  return `ss${hex}`.slice(0, 1024);
}

export function isSiteSightEvent(description: string | undefined): boolean {
  return Boolean(description && description.includes(BOOKING_MARKER));
}

export function bookingEventBody(booking: CalendarBooking): Record<string, unknown> {
  const personal = booking.source === 'personal' || !booking.customer_email;
  const who = personal ? booking.description.split(' · ')[0] || 'Busy' : firstName(booking.customer_name) || 'Customer';
  const summary = personal ? who : `SiteSight · ${who} · ${tradeLabel(booking.trade)}`;
  const lines = [booking.description, booking.address ? `Where: ${booking.address}` : '', `${BOOKING_MARKER}${booking.id}`];
  return {
    summary: summary.slice(0, 200),
    description: lines.filter(Boolean).join('\n'),
    start: { dateTime: new Date(booking.starts_at).toISOString() },
    end: { dateTime: new Date(booking.ends_at).toISOString() },
    status: 'confirmed',
  };
}

async function findMarkedEventIds(bookingId: string): Promise<string[]> {
  const marker = `${BOOKING_MARKER}${bookingId}`;
  const params = new URLSearchParams({ q: marker, maxResults: '10', showDeleted: 'false' });
  const response = await calendarFetch(`${API}?${params.toString()}`);
  if (!response.ok) return [];
  const data = (await response.json()) as { items?: Array<{ id?: string; description?: string; status?: string }> };
  return (data.items ?? [])
    .filter((e) => e.id && e.status !== 'cancelled' && (e.description ?? '').split('\n').some((line) => line.trim() === marker))
    .map((e) => e.id as string);
}

export async function upsertBookingEvent(booking: CalendarBooking): Promise<void> {
  const id = googleEventIdForBooking(booking.id);
  const body = bookingEventBody(booking);
  const patched = await calendarFetch(`${API}/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  if (patched.ok) return;
  if (patched.status !== 404) throw new Error(`Google Calendar refused the update (${patched.status}).`);
  const [existing] = await findMarkedEventIds(booking.id);
  if (existing) {
    const updated = await calendarFetch(`${API}/${existing}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (updated.ok) return;
  }
  const created = await calendarFetch(API, { method: 'POST', body: JSON.stringify({ ...body, id }) });
  if (!created.ok && created.status !== 409) throw new Error(`Google Calendar refused the event (${created.status}).`);
}

export async function deleteBookingEvent(bookingId: string): Promise<void> {
  const ids = [googleEventIdForBooking(bookingId), ...(await findMarkedEventIds(bookingId))];
  for (const id of new Set(ids)) {
    const response = await calendarFetch(`${API}/${id}`, { method: 'DELETE' });
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      throw new Error(`Google Calendar refused the delete (${response.status}).`);
    }
  }
}

type RawGoogleEvent = {
  id?: string;
  summary?: string;
  description?: string;
  status?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
};

export function toGoogleCalendarEvent(raw: RawGoogleEvent): GoogleCalendarEvent | null {
  if (!raw.id || raw.status === 'cancelled' || isSiteSightEvent(raw.description)) return null;
  const allDay = Boolean(raw.start?.date && !raw.start?.dateTime);
  const start = raw.start?.dateTime ?? (raw.start?.date ? `${raw.start.date}T00:00:00` : '');
  const end = raw.end?.dateTime ?? (raw.end?.date ? `${raw.end.date}T00:00:00` : start);
  if (!start || Number.isNaN(Date.parse(start))) return null;
  return {
    id: raw.id,
    title: raw.summary?.trim() || 'Busy',
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(Number.isNaN(Date.parse(end)) ? start : end).toISOString(),
    all_day: allDay,
    html_link: raw.htmlLink ?? '',
  };
}

export async function listGoogleEvents(timeMin: Date, timeMax: Date): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
  });
  const response = await calendarFetch(`${API}?${params.toString()}`);
  if (!response.ok) throw new Error(`Could not read Google Calendar (${response.status}).`);
  const data = (await response.json()) as { items?: RawGoogleEvent[] };
  return (data.items ?? []).map(toGoogleCalendarEvent).filter((e): e is GoogleCalendarEvent => e !== null);
}

export function bookingsToSync(bookings: CalendarBooking[], now: Date): CalendarBooking[] {
  const from = now.getTime() - SYNC_PAST_DAYS * 86400000;
  const to = now.getTime() + SYNC_FUTURE_DAYS * 86400000;
  return bookings.filter((b) => {
    const at = Date.parse(b.starts_at);
    return at >= from && at <= to;
  });
}

export function bookingSyncStamp(booking: CalendarBooking): string {
  return `${booking.status}|${booking.starts_at}|${booking.ends_at}|${booking.description}|${booking.updated_at ?? booking.created_at}`;
}
