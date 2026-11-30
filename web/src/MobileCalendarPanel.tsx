import { useState } from 'react';
import { CalendarCheck, CheckCircle2, Link2, RefreshCw, Trash2, Unlink, X, XCircle } from 'lucide-react';
import {
  createPersonalEvent,
  setBookingStatus,
  setCalendarWriter,
  updateBookingDetails,
  type AreaContractorProfile,
} from './api';
import { firstName } from './clientFlow';
import { ContractorCalendarView } from './ContractorCalendarView';
import {
  buildEditedWindow,
  durationMinutes,
  EDIT_DURATION_MINUTES,
  localDayKey,
  timeInputValue,
  type CalendarBooking,
} from './contractorCalendar';
import { connectGoogleCalendar, disconnectGoogleCalendar } from './googleCalendar';
import {
  useCalendarWriter,
  useGoogleCalendarConnection,
  useGoogleCalendarPush,
  useGoogleEvents,
} from './hooks/useSiteSightEffects';

type SheetState = { kind: 'edit'; booking: CalendarBooking } | { kind: 'new'; dayKey: string } | null;

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

export function GoogleCalendarSync({ contractor, bookings }: { contractor: AreaContractorProfile; bookings: CalendarBooking[] }) {
  const connection = useGoogleCalendarConnection();
  const writer = useCalendarWriter(contractor.id);
  useGoogleCalendarPush(connection.status === 'connected' && writer !== 'android', bookings);
  return null;
}

function GoogleCalendarBar({ contractorId, reload }: { contractorId: string; reload: () => void }) {
  const connection = useGoogleCalendarConnection();
  const writer = useCalendarWriter(contractorId);
  const connected = connection.status === 'connected';

  function connect() {
    connectGoogleCalendar();
    void setCalendarWriter(contractorId, 'web').catch(() => undefined);
  }

  return (
    <div className={`ss-gcal-bar ${connected ? 'on' : ''}`} aria-label="Google Calendar">
      <CalendarCheck size={20} />
      <div className="ss-gcal-text">
        <strong>{connected ? 'Google Calendar linked' : 'Google Calendar'}</strong>
        <span>
          {connected
            ? writer === 'android'
              ? 'Showing your Google events. Visits sync to Google from your Android phone.'
              : 'Your Google events show here, and every visit is copied to your Google Calendar.'
            : connection.status === 'expired'
              ? 'Access timed out after an hour. Reconnect to keep syncing.'
              : 'See your Google events here and copy every visit to your Google Calendar.'}
        </span>
        {connection.error && <em role="status">{connection.error}</em>}
      </div>
      {connected ? (
        <div className="ss-gcal-actions">
          <button type="button" className="ss-icon-btn" aria-label="Refresh Google events" onClick={reload}>
            <RefreshCw size={16} />
          </button>
          <button type="button" className="ss-icon-btn" aria-label="Unlink Google Calendar" onClick={disconnectGoogleCalendar}>
            <Unlink size={16} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="ss-btn sky small"
          disabled={connection.status === 'connecting'}
          onClick={connect}
        >
          <Link2 size={15} /> {connection.status === 'expired' ? 'Reconnect' : connection.status === 'connecting' ? 'Opening…' : 'Link'}
        </button>
      )}
    </div>
  );
}

function BookingSheet({
  sheet,
  contractor,
  onClose,
}: {
  sheet: Exclude<SheetState, null>;
  contractor: AreaContractorProfile;
  onClose: () => void;
}) {
  const booking = sheet.kind === 'edit' ? sheet.booking : null;
  const personal = !booking || booking.source === 'personal' || !booking.customer_email;
  const [dayKey, setDayKey] = useState(booking ? localDayKey(booking.starts_at) : sheet.kind === 'new' ? sheet.dayKey : '');
  const [time, setTime] = useState(booking ? timeInputValue(booking.starts_at) : '09:00');
  const [minutes, setMinutes] = useState(booking ? durationMinutes(booking.starts_at, booking.ends_at) : 60);
  const [title, setTitle] = useState(booking && personal ? booking.description.split(' · ')[0] : '');
  const [details, setDetails] = useState(
    booking ? (personal ? booking.description.split(' · ').slice(1).join(' · ') : booking.description) : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const durations = Array.from(new Set([...EDIT_DURATION_MINUTES, minutes])).sort((a, z) => a - z);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const slot = buildEditedWindow(dayKey, time, minutes);
    if (!slot) {
      setError('Pick a date and a start time.');
      return;
    }
    if (!booking) {
      void run(async () => {
        await createPersonalEvent({ contractor, title, note: details, startsAt: slot.startsAt, endsAt: slot.endsAt });
      });
      return;
    }
    const description = personal ? [title.trim() || 'Busy', details.trim()].filter(Boolean).join(' · ') : details;
    void run(() =>
      updateBookingDetails({ booking, contractor, startsAt: slot.startsAt, endsAt: slot.endsAt, description }),
    );
  }

  const heading = !booking ? 'Add to calendar' : personal ? 'Edit event' : `Visit with ${firstName(booking.customer_name) || 'customer'}`;

  return (
    <div className="ss-overlay" role="dialog" aria-modal="true" aria-label={heading}>
      <div className="ss-sheet">
        <div className="ss-row">
          <h2 className="ss-sheet-title">{heading}</h2>
          <button type="button" className="ss-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {personal && (
          <label className="ss-field">
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Supply run, Lunch, Day off" maxLength={120} />
          </label>
        )}
        <div className="ss-field-row">
          <label className="ss-field">
            Date
            <input type="date" value={dayKey} onChange={(e) => setDayKey(e.target.value)} />
          </label>
          <label className="ss-field">
            Start
            <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <div className="ss-field">
          Length
          <div className="ss-chips wrap" role="group" aria-label="Length">
            {durations.map((m) => (
              <button
                key={m}
                type="button"
                className={m === minutes ? 'ss-chip soft active' : 'ss-chip soft'}
                aria-pressed={m === minutes}
                onClick={() => setMinutes(m)}
              >
                {durationLabel(m)}
              </button>
            ))}
          </div>
        </div>
        <label className="ss-field">
          {personal ? 'Notes' : 'Job details'}
          <textarea className="ss-input" rows={2} value={details} onChange={(e) => setDetails(e.target.value)} />
        </label>
        {booking && !personal && (
          <p className="ss-muted small">If you change the time, {firstName(booking.customer_name) || 'the customer'} gets the new time in chat.</p>
        )}
        {error && (
          <p className="ss-note" role="status">
            {error}
          </p>
        )}
        <button type="button" className="ss-btn emerald" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : booking ? 'Save changes' : 'Add to calendar'}
        </button>
        {booking && (
          <div className="ss-sheet-actions">
            {!personal && booking.status !== 'confirmed' && booking.status !== 'done' && (
              <button
                type="button"
                className="ss-btn ghost"
                disabled={busy}
                onClick={() => void run(() => setBookingStatus({ booking, contractor, status: 'confirmed' }))}
              >
                <CheckCircle2 size={15} /> Confirm
              </button>
            )}
            {!personal && booking.status !== 'done' && (
              <button
                type="button"
                className="ss-btn ghost"
                disabled={busy}
                onClick={() => void run(() => setBookingStatus({ booking, contractor, status: 'done' }))}
              >
                <CheckCircle2 size={15} /> Mark done
              </button>
            )}
            <button
              type="button"
              className="ss-btn ghost danger"
              disabled={busy}
              onClick={() => void run(() => setBookingStatus({ booking, contractor, status: 'cancelled' }))}
            >
              {personal ? <Trash2 size={15} /> : <XCircle size={15} />} {personal ? 'Delete' : 'Cancel visit'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ContractorCalendarPanel({
  contractor,
  bookings,
}: {
  contractor: AreaContractorProfile;
  bookings: CalendarBooking[];
}) {
  const now = new Date();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [month, setMonth] = useState({ year: now.getFullYear(), monthIndex: now.getMonth() });
  const [reloadKey, setReloadKey] = useState(0);
  const connection = useGoogleCalendarConnection();
  const { events, error } = useGoogleEvents(connection.status === 'connected', month.year, month.monthIndex, reloadKey);
  const visible = bookings.filter((b) => b.status !== 'cancelled');

  return (
    <>
      <GoogleCalendarBar contractorId={contractor.id} reload={() => setReloadKey((k) => k + 1)} />
      {error && (
        <p className="ss-note" role="status">
          {error}
        </p>
      )}
      <ContractorCalendarView
        contractorName={contractor.name}
        bookings={visible}
        now={now}
        googleEvents={events}
        onSelectBooking={(booking) => setSheet({ kind: 'edit', booking })}
        onAddEvent={(dayKey) => setSheet({ kind: 'new', dayKey })}
        onMonthChange={(year, monthIndex) => setMonth({ year, monthIndex })}
      />
      {sheet && <BookingSheet sheet={sheet} contractor={contractor} onClose={() => setSheet(null)} />}
    </>
  );
}
