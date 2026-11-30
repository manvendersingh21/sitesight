import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, ExternalLink, MapPin, Pencil, Plus, User } from 'lucide-react';
import {
  buildMonthGrid,
  countBookingsInRange,
  formatDayHeading,
  formatMonthHeading,
  formatTimeRange,
  groupBookingsByLocalDay,
  localDayKey,
  shiftMonth,
  sourceLabel,
  startOfWeek,
  type CalendarBooking,
} from './contractorCalendar';
import type { GoogleCalendarEvent } from './googleCalendar';

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function ContractorCalendarView({
  contractorName,
  bookings,
  now = new Date(),
  googleEvents = [],
  onSelectBooking,
  onAddEvent,
  onMonthChange,
}: {
  contractorName: string;
  bookings: CalendarBooking[];
  now?: Date;
  googleEvents?: GoogleCalendarEvent[];
  onSelectBooking?: (booking: CalendarBooking) => void;
  onAddEvent?: (dayKey: string) => void;
  onMonthChange?: (year: number, monthIndex: number) => void;
}) {
  const todayKey = localDayKey(now);
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [visibleMonth, setVisibleMonthState] = useState({ year: now.getFullYear(), monthIndex: now.getMonth() });
  const setVisibleMonth = (
    next: { year: number; monthIndex: number } | ((prev: { year: number; monthIndex: number }) => { year: number; monthIndex: number }),
  ) => {
    const value = typeof next === 'function' ? next(visibleMonth) : next;
    setVisibleMonthState(value);
    onMonthChange?.(value.year, value.monthIndex);
  };

  const grouped = groupBookingsByLocalDay(bookings);
  const googleByDay = new Map<string, GoogleCalendarEvent[]>();
  for (const event of googleEvents) {
    const key = localDayKey(event.starts_at);
    googleByDay.set(key, [...(googleByDay.get(key) ?? []), event]);
  }
  const selectedGoogle = googleByDay.get(selectedDayKey) ?? [];
  const todayCount = grouped.get(todayKey)?.length ?? 0;
  const weekCount = countBookingsInRange(grouped, startOfWeek(now), 7);
  const weeks = buildMonthGrid(visibleMonth.year, visibleMonth.monthIndex);
  const selectedBookings = grouped.get(selectedDayKey) ?? [];

  const moveMonth = (delta: number) =>
    setVisibleMonth((prev) => shiftMonth(prev.year, prev.monthIndex, delta));

  const jumpToToday = () => {
    setSelectedDayKey(todayKey);
    setVisibleMonth({ year: now.getFullYear(), monthIndex: now.getMonth() });
  };

  return (
    <section className="mapp-stack" aria-label="Contractor calendar">
      <div className="mapp-cal-summary">
        <div>
          <span>Today</span>
          <strong data-testid="cal-today-count">
            {todayCount} {todayCount === 1 ? 'client' : 'clients'}
          </strong>
        </div>
        <div>
          <span>This week</span>
          <strong>
            {weekCount} {weekCount === 1 ? 'client' : 'clients'}
          </strong>
        </div>
        <div>
          <span>Total booked</span>
          <strong>{bookings.length}</strong>
        </div>
      </div>

      <div className="mapp-card mapp-cal-card">
        <div className="mapp-cal-header">
          <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}>
            <ChevronLeft size={18} />
          </button>
          <h2>{formatMonthHeading(visibleMonth.year, visibleMonth.monthIndex)}</h2>
          <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="mapp-cal-grid" role="grid" aria-label={`${contractorName} booking calendar`}>
          {WEEKDAY_INITIALS.map((d, i) => (
            <span key={`wd-${i}`} className="mapp-cal-weekday" role="columnheader">
              {d}
            </span>
          ))}
          {weeks.flat().map((cell, i) => {
            if (!cell) return <span key={`blank-${i}`} className="mapp-cal-blank" />;
            const count = grouped.get(cell.dayKey)?.length ?? 0;
            const googleCount = googleByDay.get(cell.dayKey)?.length ?? 0;
            const classes = ['mapp-cal-day'];
            if (googleCount > 0) classes.push('has-google');
            if (cell.dayKey === todayKey) classes.push('today');
            if (cell.dayKey === selectedDayKey) classes.push('selected');
            if (count > 0) classes.push('booked');
            return (
              <button
                key={cell.dayKey}
                type="button"
                role="gridcell"
                className={classes.join(' ')}
                aria-selected={cell.dayKey === selectedDayKey}
                aria-label={`${formatDayHeading(cell.dayKey)}: ${count} ${count === 1 ? 'client' : 'clients'}`}
                onClick={() => setSelectedDayKey(cell.dayKey)}
              >
                <span>{cell.dayOfMonth}</span>
                {count > 0 && <em className="mapp-cal-count">{count}</em>}
                {googleCount > 0 && <i className="mapp-cal-google-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {(selectedDayKey !== todayKey ||
          visibleMonth.year !== now.getFullYear() ||
          visibleMonth.monthIndex !== now.getMonth()) && (
          <button type="button" className="mapp-chip mapp-cal-today-btn" onClick={jumpToToday}>
            Jump to today
          </button>
        )}
      </div>

      <div className="mapp-cal-agenda-head">
        <h3 className="mapp-cal-agenda-title">
          <CalendarDays size={16} /> {selectedBookings.length}{' '}
          {selectedBookings.length === 1 ? 'visit' : 'visits'} on {formatDayHeading(selectedDayKey)}
        </h3>
        {onAddEvent && (
          <button type="button" className="ss-btn emerald small" onClick={() => onAddEvent(selectedDayKey)}>
            <Plus size={15} /> Add
          </button>
        )}
      </div>
      {selectedBookings.length === 0 && selectedGoogle.length === 0 ? (
        <div className="mapp-card mapp-cal-empty">
          <p className="small">Nothing on this day. New bookings and accepted calls appear here instantly.</p>
        </div>
      ) : (
        <>
          {selectedBookings.map((bk) => {
            const personal = bk.source === 'personal' || !bk.customer_email;
            const body = (
              <>
                <div className="mapp-pro-name-row">
                  <strong>
                    <Clock size={14} /> {formatTimeRange(bk.starts_at, bk.ends_at)}
                  </strong>
                  <span className={`badge ${personal ? 'personal' : ''}`}>{sourceLabel(bk.source)}</span>
                </div>
                {!personal && (
                  <p className="mapp-cal-line">
                    <User size={14} /> {bk.customer_name}
                  </p>
                )}
                {bk.address && (
                  <p className="mapp-cal-line">
                    <MapPin size={14} /> {bk.address}
                  </p>
                )}
                <p className="small">
                  {!personal && <span className="mapp-cal-trade">{bk.trade.toUpperCase()}</span>} {bk.description}
                </p>
                {onSelectBooking && (
                  <span className="mapp-cal-edit-hint">
                    <Pencil size={13} /> Tap to change
                  </span>
                )}
              </>
            );
            return onSelectBooking ? (
              <button
                key={bk.id}
                type="button"
                className={`mapp-card mapp-cal-visit tappable ${personal ? 'personal' : ''}`}
                aria-label={`Edit ${personal ? bk.description : bk.customer_name} at ${formatTimeRange(bk.starts_at, bk.ends_at)}`}
                onClick={() => onSelectBooking(bk)}
              >
                {body}
              </button>
            ) : (
              <article key={bk.id} className="mapp-card mapp-cal-visit">
                {body}
              </article>
            );
          })}
          {selectedGoogle.map((event) => (
            <a
              key={event.id}
              className="mapp-card mapp-cal-visit google"
              href={event.html_link || undefined}
              target="_blank"
              rel="noreferrer"
            >
              <div className="mapp-pro-name-row">
                <strong>
                  <Clock size={14} /> {event.all_day ? 'All day' : formatTimeRange(event.starts_at, event.ends_at)}
                </strong>
                <span className="badge google">Google Calendar</span>
              </div>
              <p className="small">
                {event.title} <ExternalLink size={12} />
              </p>
            </a>
          ))}
        </>
      )}
    </section>
  );
}
