import { useState } from 'react';
import {
  Bell,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  Clock,
  LogOut,
  MapPin,
  MessageCircle,
  Plus,
  Receipt,
  Sparkles,
} from 'lucide-react';
import {
  markInboxAlertRead,
  normalizeContractorId,
  rescheduleBooking,
  setBookingStatus,
  type AreaContractorProfile,
  type BillRecord,
  type InAppChatMessage,
  type InboxAlert,
  type LiveCallSession,
} from './api';
import { alertPermission, showLocalAlert, type AlertPermission } from './browserCapabilities';
import { playChime } from './callAudio';
import { declineDirectCall, DirectCallController } from './callControllers';
import { buildThreadSummaries, firstName, initials, tradeLabel, type InventoryEntry } from './clientFlow';
import {
  bookingStatusLabel,
  formatTimeRange,
  formatVisitTime,
  freeSlots,
  listBookableSlots,
  localDayKey,
  relativeDayLabel,
  type CalendarBooking,
} from './contractorCalendar';
import {
  useActiveCallDocEffect,
  useBillsSubscription,
  useChatMessagesEffect,
  useContractorCalendarSubscription,
  useInboxAlertsSubscription,
  useIncomingDirectCalls,
  useIncomingRingLoopEffect,
  useInventorySubscription,
  useMarkAlertsReadEffect,
  useNewItemsEffect,
  useSeedInventoryOnSignIn,
  useTelemetryContractor,
  useUnlockAudioOnFirstTouch,
} from './hooks/useSiteSightEffects';
import { BillEditor, type BillClient } from './MobileBillEditor';
import { DirectCallScreen, IncomingCallSheet } from './MobileCallScreens';
import { BillCard, ChatThreadView, LinkifiedText } from './MobileChatThread';
import { AuroraBackdrop } from './AuroraBackdrop';
import { AlertsButton, type MobileUser } from './MobileCustomerApp';
import { ContractorCalendarPanel, GoogleCalendarSync } from './MobileCalendarPanel';
import { ProProfileScreen } from './MobileProProfile';
import { TechHelpPanel } from './MobileTechHelp';

type ContractorTab = 'alerts' | 'chats' | 'calendar' | 'bills' | 'help';

function AlertDetail({
  alert,
  booking,
  bookings,
  contractor,
  onBack,
  onChat,
  onAskAi,
}: {
  alert: InboxAlert;
  booking: CalendarBooking | null;
  bookings: CalendarBooking[];
  contractor: AreaContractorProfile;
  onBack: () => void;
  onChat: () => void;
  onAskAi: (context: string) => void;
}) {
  const [call, setCall] = useState<LiveCallSession | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  useActiveCallDocEffect(alert.call_id, setCall);
  const summary = call?.ai_summary || booking?.description || alert.body;
  const slots = booking ? freeSlots(listBookableSlots(new Date()), bookings, booking.id).slice(0, 8) : [];

  async function run(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ss-stack" aria-label="Request">
      <header className="ss-thread-head plain">
        <button type="button" className="ss-icon-btn" aria-label="Back to alerts" onClick={onBack}>
          <ChevronLeft size={20} />
        </button>
        <div className="ss-thread-title">
          <strong>{alert.title}</strong>
          <span>{new Date(alert.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
        </div>
        <button type="button" className="ss-icon-btn violet" aria-label="Stuck? Ask AI" onClick={() => onAskAi(summary)}>
          <Camera size={18} />
        </button>
      </header>

      <article className="ss-card">
        <span className={`ss-badge urgency-${call?.urgency || 'routine'}`}>{call?.urgency || 'request'}</span>
        <p className="ss-lead">{summary}</p>
        {call?.caller_location?.maps_url && (
          <a className="ss-link-row" href={call.caller_location.maps_url} target="_blank" rel="noreferrer">
            <MapPin size={15} /> {call.caller_location.label}
          </a>
        )}
      </article>

      {booking && (
        <article className={`ss-card booking status-${booking.status}`} aria-label="Booking">
          <div className="ss-row">
            <strong>
              <Clock size={15} /> {formatVisitTime(booking.starts_at)}
            </strong>
            <span className={`ss-badge status-${booking.status}`}>{bookingStatusLabel(booking.status)}</span>
          </div>
          <p className="ss-muted">{formatTimeRange(booking.starts_at, booking.ends_at)}</p>
          <div className="ss-row wrap">
            <button
              type="button"
              className="ss-btn emerald small"
              disabled={busy || booking.status === 'confirmed' || booking.status === 'done'}
              onClick={() => void run(() => setBookingStatus({ booking, contractor, status: 'confirmed' }))}
            >
              <Check size={15} /> Confirm
            </button>
            <button type="button" className="ss-btn sky small" disabled={busy} onClick={() => setPicking((v) => !v)}>
              <Clock size={15} /> Change time
            </button>
            <button
              type="button"
              className="ss-btn ghost small"
              disabled={busy || booking.status === 'done'}
              onClick={() => void run(() => setBookingStatus({ booking, contractor, status: 'done' }))}
            >
              Done
            </button>
          </div>
          {picking && (
            <div className="ss-chips" role="group" aria-label="New time">
              {slots.map((slot) => (
                <button
                  key={slot.startsAt.toISOString()}
                  type="button"
                  className="ss-chip"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await rescheduleBooking({ booking, contractor, startsAt: slot.startsAt, endsAt: slot.endsAt });
                      setPicking(false);
                    })
                  }
                >
                  {slot.dayLabel} {slot.timeLabel}
                </button>
              ))}
            </div>
          )}
        </article>
      )}

      {call?.transcript && call.transcript.length > 0 && (
        <details className="ss-card" open>
          <summary>Call transcript</summary>
          <div className="ss-call-transcript inline">
            {call.transcript.map((turn, idx) => (
              <p key={`${turn.at}-${idx}`} className={`ss-turn ${turn.role}`}>
                <strong>{turn.role === 'customer' ? firstName(call.caller_name) : 'AI'}</strong>{' '}
                <LinkifiedText text={turn.text} />
              </p>
            ))}
          </div>
        </details>
      )}

      <button type="button" className="ss-btn sky" onClick={onChat}>
        <MessageCircle size={16} /> Chat
      </button>
    </section>
  );
}

export function ContractorMobileApp({
  user,
  contractors,
  onSignOut,
}: {
  user: MobileUser;
  contractors: AreaContractorProfile[];
  onSignOut: () => void;
}) {
  const myProfile =
    contractors.find((c) => normalizeContractorId(c.id) === normalizeContractorId(user.contractorId)) ?? contractors[0];
  const myId = normalizeContractorId(myProfile.id);
  const [showProfile, setShowProfile] = useState(false);
  useTelemetryContractor(myId);
  const [tab, setTab] = useState<ContractorTab>('alerts');
  const [messages, setMessages] = useState<InAppChatMessage[]>([]);
  const [bookings, setBookings] = useState<CalendarBooking[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [inbox, setInbox] = useState<InboxAlert[]>([]);
  const [inventory, setInventory] = useState<InventoryEntry[]>([]);
  const [alertId, setAlertId] = useState<string | null>(null);
  const [threadEmail, setThreadEmail] = useState<string | null>(null);
  const [billFor, setBillFor] = useState<{ email: string } | null>(null);
  const [techContext, setTechContext] = useState('');
  const [directCall, setDirectCall] = useState<DirectCallController | null>(null);
  const [ringing, setRinging] = useState<LiveCallSession[]>([]);
  const [permission, setPermission] = useState<AlertPermission>(alertPermission);

  useChatMessagesEffect(true, setMessages, { contractorId: myProfile.id });
  useContractorCalendarSubscription(myProfile.id, setBookings);
  useBillsSubscription({ contractorId: myProfile.id }, setBills);
  useInboxAlertsSubscription({ role: 'contractor', contractorId: myProfile.id }, setInbox);
  useInventorySubscription(true, setInventory);
  useSeedInventoryOnSignIn(myProfile.id);
  useIncomingDirectCalls({ role: 'contractor', contractorId: myProfile.id }, (list) => setRinging(list));

  const myMessages = messages.filter((m) => normalizeContractorId(m.contractor_id) === myId);
  const incoming = !directCall ? (ringing[0] ?? null) : null;
  const unread = inbox.filter((a) => !a.read).length;

  useIncomingRingLoopEffect(Boolean(incoming));
  useUnlockAudioOnFirstTouch();
  useMarkAlertsReadEffect(
    threadEmail && tab === 'chats'
      ? inbox.filter((a) => a.kind === 'message' && a.customer_email === threadEmail)
      : [],
  );
  useNewItemsEffect(inbox, true, (alert) => {
    playChime();
    void showLocalAlert(alert.title, alert.body, alert.id);
  });
  useNewItemsEffect(ringing, true, (call) => void showLocalAlert('Incoming call', `${call.caller_name} is calling`, call.id));

  const threads = buildThreadSummaries(myMessages, bookings, 'contractor');
  const pendingThreads = threads.filter((t) => t.pending).length;
  const clientsByEmail = new Map<string, BillClient>();
  for (const t of threads) {
    clientsByEmail.set(t.customer_email, { name: t.customer_name, email: t.customer_email, callId: null, bookingId: null });
  }
  for (const b of bookings.slice().sort((a, z) => Date.parse(a.created_at) - Date.parse(z.created_at))) {
    const email = b.customer_email.trim().toLowerCase();
    if (!email) continue;
    clientsByEmail.set(email, { name: b.customer_name, email, callId: b.call_id ?? null, bookingId: b.id });
  }
  const clients = Array.from(clientsByEmail.values());

  const threadClient = threadEmail ? (clientsByEmail.get(threadEmail) ?? null) : null;
  const threadMessages = threadEmail
    ? myMessages.filter((m) => m.customer_email.trim().toLowerCase() === threadEmail)
    : [];
  const activeAlert = alertId ? (inbox.find((a) => a.id === alertId) ?? null) : null;

  function openAlert(alert: InboxAlert) {
    void markInboxAlertRead(alert);
    if (alert.kind === 'message' || alert.kind === 'missed_call') {
      openThread(alert.customer_email);
      return;
    }
    setAlertId(alert.id);
  }

  function openThread(email: string) {
    setThreadEmail(email.trim().toLowerCase());
    setAlertId(null);
    setTab('chats');
  }

  function askAi(context: string) {
    setTechContext(context);
    setTab('help');
  }

  function latestJobSummary(email: string): string {
    const job = bookings
      .filter((b) => b.customer_email.trim().toLowerCase() === email)
      .sort((a, z) => Date.parse(z.created_at) - Date.parse(a.created_at))[0];
    return job ? `${job.customer_name}: ${job.description}` : '';
  }

  const now = new Date();

  return (
    <div className="ss-app contractor">
      <AuroraBackdrop intensity="calm" />
      <header className="ss-topbar">
        <button
          type="button"
          className="ss-topbar-who tappable"
          aria-label="Open my profile"
          onClick={() => setShowProfile(true)}
        >
          <div className={`ss-avatar small trade-${myProfile.trade}`}>{initials(myProfile.name)}</div>
          <div>
            <strong>{myProfile.business_name}</strong>
            <span>
              {myProfile.name} · {tradeLabel(myProfile.trade)}
            </span>
          </div>
        </button>
        <div className="ss-topbar-actions">
          <AlertsButton permission={permission} onChange={setPermission} />
          <button type="button" className="ss-icon-btn" aria-label="Sign out" onClick={onSignOut}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="ss-main" key={`${tab}-${alertId ?? ''}-${threadEmail ?? ''}`}>
        {tab === 'alerts' && activeAlert && (
          <AlertDetail
            alert={activeAlert}
            booking={bookings.find((b) => b.id === activeAlert.booking_id) ?? null}
            bookings={bookings}
            contractor={myProfile}
            onBack={() => setAlertId(null)}
            onChat={() => openThread(activeAlert.customer_email)}
            onAskAi={askAi}
          />
        )}

        {tab === 'alerts' && !activeAlert && (
          <section className="ss-stack" aria-label="Alerts">
            <h1 className="ss-title">Alerts</h1>
            {inbox.length === 0 && <p className="ss-empty">No alerts yet. New requests from your AI receptionist land here.</p>}
            <ul className="ss-list">
              {inbox.map((alert) => (
                <li key={alert.id}>
                  <button
                    type="button"
                    className={alert.read ? 'ss-list-item' : 'ss-list-item unread'}
                    onClick={() => openAlert(alert)}
                  >
                    <span className={`ss-kind kind-${alert.kind}`}>
                      <Bell size={16} />
                    </span>
                    <div>
                      <strong>{alert.title}</strong>
                      <span>{alert.body}</span>
                    </div>
                    <time>{new Date(alert.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'chats' && threadEmail && (
          <ChatThreadView
            perspective="contractor"
            contractor={myProfile}
            customer={{ name: threadClient?.name ?? threadMessages[0]?.customer_name ?? threadEmail, email: threadEmail }}
            messages={threadMessages}
            bills={bills}
            onBack={() => setThreadEmail(null)}
            onCall={() =>
              setDirectCall(
                DirectCallController.placeCall({
                  contractor: myProfile,
                  customer: { name: threadClient?.name ?? threadEmail, email: threadEmail },
                  myRole: 'contractor',
                }),
              )
            }
            onBill={() => setBillFor({ email: threadEmail })}
            onAskAi={() => askAi(latestJobSummary(threadEmail))}
          />
        )}

        {tab === 'chats' && !threadEmail && (
          <section className="ss-stack" aria-label="Chats">
            <h1 className="ss-title">Chats</h1>
            {threads.length === 0 && <p className="ss-empty">Your clients show up here after their first call or message.</p>}
            <ul className="ss-list">
              {threads.map((t) => (
                <li key={t.thread_id}>
                  <button type="button" className="ss-list-item" onClick={() => openThread(t.customer_email)}>
                    <div className="ss-avatar small">{initials(t.customer_name)}</div>
                    <div>
                      <strong>{t.customer_name}</strong>
                      <span>{t.last_body.split('\n')[0]}</span>
                    </div>
                    {t.pending ? <span className="ss-badge status-requested">New</span> : <time>{relativeDayLabel(localDayKey(t.last_at), now)}</time>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'calendar' && <ContractorCalendarPanel contractor={myProfile} bookings={bookings} />}

        {tab === 'bills' && (
          <section className="ss-stack" aria-label="Bills">
            <div className="ss-row">
              <h1 className="ss-title">Bills</h1>
              <button type="button" className="ss-btn emerald small" onClick={() => setBillFor({ email: '' })}>
                <Plus size={16} /> New bill
              </button>
            </div>
            {bills.length === 0 && <p className="ss-empty">No bills sent yet.</p>}
            {bills.map((bill) => (
              <BillCard key={bill.id} bill={bill} title={bill.customer_name || bill.customer_email} />
            ))}
          </section>
        )}

        {tab === 'help' && (
          <TechHelpPanel trade={myProfile.trade} jobContext={techContext} onClearContext={() => setTechContext('')} />
        )}
      </main>

      <nav className="ss-tabbar five" aria-label="Contractor tabs">
        <button type="button" className={tab === 'alerts' ? 'active' : ''} onClick={() => { setTab('alerts'); setAlertId(null); }}>
          <Bell size={21} />
          <span>Alerts</span>
          {unread > 0 && <em className="ss-dot-badge">{unread}</em>}
        </button>
        <button type="button" className={tab === 'chats' ? 'active' : ''} onClick={() => { setTab('chats'); setThreadEmail(null); }}>
          <MessageCircle size={21} />
          <span>Chats</span>
          {pendingThreads > 0 && <em className="ss-dot-badge">{pendingThreads}</em>}
        </button>
        <button type="button" className={tab === 'calendar' ? 'active' : ''} onClick={() => setTab('calendar')}>
          <CalendarDays size={21} />
          <span>Calendar</span>
        </button>
        <button type="button" className={tab === 'bills' ? 'active' : ''} onClick={() => setTab('bills')}>
          <Receipt size={21} />
          <span>Bills</span>
        </button>
        <button type="button" className={tab === 'help' ? 'active' : ''} onClick={() => setTab('help')}>
          <Sparkles size={21} />
          <span>Tech Help</span>
        </button>
      </nav>

      {billFor && (
        <div className="ss-overlay">
          <BillEditor
            contractor={myProfile}
            clients={clients}
            initialClientEmail={billFor.email || undefined}
            inventory={inventory}
            onCancel={() => setBillFor(null)}
            onSent={() => {
              setBillFor(null);
              setTab('bills');
            }}
          />
        </div>
      )}
      <GoogleCalendarSync contractor={myProfile} bookings={bookings} />
      {showProfile && <ProProfileScreen pro={myProfile} mode="owner" onClose={() => setShowProfile(false)} />}
      {directCall && <DirectCallScreen controller={directCall} onClose={() => setDirectCall(null)} />}
      {incoming && (
        <IncomingCallSheet
          call={incoming}
          fromName={incoming.caller_name}
          onAnswer={(call) => setDirectCall(DirectCallController.answerCall({ call, contractor: myProfile, myRole: 'contractor' }))}
          onDecline={(call) => {
            setRinging((prev) => prev.filter((c) => c.id !== call.id));
            void declineDirectCall(call);
          }}
        />
      )}
    </div>
  );
}
