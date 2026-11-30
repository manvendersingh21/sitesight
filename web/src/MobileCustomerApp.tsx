import { useState } from 'react';
import { Bell, Bot, CalendarDays, LogOut, MapPin, MessageCircle, Phone, Search, Star, Users } from 'lucide-react';
import {
  markInboxAlertRead,
  normalizeContractorId,
  type AreaContractorProfile,
  type BillRecord,
  type InAppChatMessage,
  type InboxAlert,
  type LiveCallSession,
  type ServiceType,
} from './api';
import { Brand } from './App';
import { AuroraBackdrop } from './AuroraBackdrop';
import { alertPermission, requestAlertPermission, showLocalAlert, type AlertPermission } from './browserCapabilities';
import { playChime, unlockCallAudio } from './callAudio';
import { AiCallController, declineDirectCall, DirectCallController } from './callControllers';
import { buildThreadSummaries, firstName, formatUsd, initials, tradeLabel } from './clientFlow';
import {
  bookingStatusLabel,
  formatTimeRange,
  localDayKey,
  relativeDayLabel,
  type CalendarBooking,
} from './contractorCalendar';
import {
  useBillsSubscription,
  useChatMessagesEffect,
  useCustomerBookingsSubscription,
  useInboxAlertsSubscription,
  useIncomingDirectCalls,
  useIncomingRingLoopEffect,
  useMarkAlertsReadEffect,
  useNewItemsEffect,
  useUnlockAudioOnFirstTouch,
} from './hooks/useSiteSightEffects';
import { AiCallScreen, DirectCallScreen, IncomingCallSheet } from './MobileCallScreens';
import { ProProfileScreen } from './MobileProProfile';
import { BillCard, ChatThreadView } from './MobileChatThread';

type CustomerTab = 'pros' | 'chats' | 'visits';
type SortMode = 'eta' | 'price' | 'rating';

export type MobileUser = { name: string; email: string; contractorId: string };

export function AlertsButton({ permission, onChange }: { permission: AlertPermission; onChange: (p: AlertPermission) => void }) {
  if (permission !== 'default') return null;
  return (
    <button
      type="button"
      className="ss-chip-btn amber"
      onClick={() => {
        unlockCallAudio();
        void requestAlertPermission().then(onChange);
      }}
    >
      <Bell size={15} /> Turn on alerts
    </button>
  );
}

export function CustomerMobileApp({
  user,
  contractors,
  onSignOut,
}: {
  user: MobileUser;
  contractors: AreaContractorProfile[];
  onSignOut: () => void;
}) {
  const email = user.email.trim().toLowerCase();
  const me = { name: user.name, email };
  const [tab, setTab] = useState<CustomerTab>('pros');
  const [trade, setTrade] = useState<'all' | ServiceType>('all');
  const [sort, setSort] = useState<SortMode>('eta');
  const [queryText, setQueryText] = useState('');
  const [messages, setMessages] = useState<InAppChatMessage[]>([]);
  const [bookings, setBookings] = useState<CalendarBooking[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [inbox, setInbox] = useState<InboxAlert[]>([]);
  const [threadProId, setThreadProId] = useState<string | null>(null);
  const [profileProId, setProfileProId] = useState<string | null>(null);
  const [aiCall, setAiCall] = useState<AiCallController | null>(null);
  const [directCall, setDirectCall] = useState<DirectCallController | null>(null);
  const [ringing, setRinging] = useState<LiveCallSession[]>([]);
  const [permission, setPermission] = useState<AlertPermission>(alertPermission);

  useChatMessagesEffect(true, setMessages, { customerEmail: email });
  useCustomerBookingsSubscription(email, setBookings);
  useBillsSubscription({ customerEmail: email }, setBills);
  useInboxAlertsSubscription({ role: 'customer', customerEmail: email }, setInbox);
  useIncomingDirectCalls({ role: 'customer', customerEmail: email }, (list) => setRinging(list));

  const myMessages = messages.filter((m) => m.customer_email.trim().toLowerCase() === email);
  const incoming = !directCall && !aiCall ? (ringing[0] ?? null) : null;
  const chatUnread = inbox.filter((a) => !a.read && a.kind === 'message').length;
  const visitsUnread = inbox.filter((a) => !a.read && a.kind !== 'message').length;

  useIncomingRingLoopEffect(Boolean(incoming));
  useUnlockAudioOnFirstTouch();
  useNewItemsEffect(inbox, true, (alert) => {
    playChime();
    void showLocalAlert(alert.title, alert.body, alert.id);
  });
  useNewItemsEffect(ringing, true, (call) => void showLocalAlert('Incoming call', `${call.contractor_name} is calling`, call.id));

  const findPro = (id: string) =>
    contractors.find((c) => normalizeContractorId(c.id) === normalizeContractorId(id)) ?? null;

  function startAi(pro: AreaContractorProfile) {
    setDirectCall(null);
    setAiCall(new AiCallController(pro, me));
  }

  function startDirect(pro: AreaContractorProfile) {
    setDirectCall(DirectCallController.placeCall({ contractor: pro, customer: me, myRole: 'customer' }));
  }

  function answer(call: LiveCallSession) {
    const pro = findPro(call.contractor_id);
    if (!pro) return;
    setDirectCall(DirectCallController.answerCall({ call, contractor: pro, myRole: 'customer' }));
  }

  function openThread(proId: string) {
    setThreadProId(proId);
    setTab('chats');
  }

  function openVisits() {
    setTab('visits');
    for (const alert of inbox.filter((a) => !a.read && a.kind !== 'message')) void markInboxAlertRead(alert);
  }

  const profilePro = profileProId ? findPro(profileProId) : null;
  const q = queryText.trim().toLowerCase();
  const pros = contractors
    .filter((c) => trade === 'all' || c.trade === trade)
    .filter(
      (c) =>
        !q ||
        [c.name, c.business_name, c.city, c.street_address, ...c.specialties].some((v) => v.toLowerCase().includes(q)),
    )
    .sort((a, b) =>
      sort === 'price' ? a.callout_cents - b.callout_cents : sort === 'rating' ? b.rating - a.rating : a.eta_minutes - b.eta_minutes,
    );
  const count = (t: ServiceType) => contractors.filter((c) => c.trade === t).length;

  const threads = buildThreadSummaries(myMessages, [], 'customer');
  const threadPro = threadProId ? findPro(threadProId) : null;
  useMarkAlertsReadEffect(
    threadPro && tab === 'chats'
      ? inbox.filter(
          (a) => a.kind === 'message' && normalizeContractorId(a.contractor_id) === normalizeContractorId(threadPro.id),
        )
      : [],
  );
  const threadMessages = threadPro
    ? myMessages.filter((m) => normalizeContractorId(m.contractor_id) === normalizeContractorId(threadPro.id))
    : [];

  const now = new Date();
  const upcoming = bookings.filter((b) => b.status !== 'cancelled');
  const days = Array.from(new Set(upcoming.map((b) => localDayKey(b.starts_at))));

  return (
    <div className="ss-app">
      <AuroraBackdrop intensity="calm" />
      <header className="ss-topbar">
        <Brand />
        <div className="ss-topbar-actions">
          <AlertsButton permission={permission} onChange={setPermission} />
          <button type="button" className="ss-icon-btn" aria-label="Sign out" onClick={onSignOut}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="ss-main" key={`${tab}-${threadPro ? threadPro.id : ''}`}>
        {tab === 'pros' && (
          <section className="ss-stack" aria-label="Pros">
            <h1 className="ss-title">Pros near you ({pros.length})</h1>
            <label className="ss-search">
              <Search size={17} />
              <input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search name, street, or problem"
                aria-label="Search pros"
              />
            </label>
            <div className="ss-chips" role="group" aria-label="Trade">
              {(
                [
                  ['all', `All (${contractors.length})`],
                  ['plumbing', `Plumbers (${count('plumbing')})`],
                  ['hvac', `HVAC (${count('hvac')})`],
                  ['electrical', `Electricians (${count('electrical')})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={trade === key ? 'ss-chip active' : 'ss-chip'}
                  aria-pressed={trade === key}
                  onClick={() => setTrade(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ss-chips" role="group" aria-label="Sort">
              {(
                [
                  ['eta', 'Fastest'],
                  ['price', 'Cheapest'],
                  ['rating', 'Top rated'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={sort === key ? 'ss-chip soft active' : 'ss-chip soft'}
                  aria-pressed={sort === key}
                  onClick={() => setSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ss-cards">
              {pros.map((pro, idx) => (
                <article
                  key={pro.id}
                  className="ss-pro-card tappable"
                  style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                  role="button"
                  tabIndex={0}
                  aria-label={`View ${pro.name} profile`}
                  onClick={() => setProfileProId(pro.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setProfileProId(pro.id);
                    }
                  }}
                >
                  <div className="ss-row top">
                    <div className={`ss-avatar trade-${pro.trade}`}>{initials(pro.name)}</div>
                    <div className="ss-pro-meta">
                      <strong>{pro.business_name}</strong>
                      <span>
                        {pro.name} · {tradeLabel(pro.trade)}
                      </span>
                      <span className="ss-pro-stats">
                        <Star size={13} /> {pro.rating.toFixed(1)} · {pro.eta_minutes} min · {formatUsd(pro.callout_cents)} visit
                      </span>
                    </div>
                  </div>
                  <p className="ss-pro-where">
                    <MapPin size={13} /> {pro.city} · {pro.distance_miles.toFixed(1)} mi
                  </p>
                  <div className="ss-pro-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <button type="button" className="ss-btn emerald" onClick={() => startDirect(pro)}>
                      <Phone size={16} /> Call {firstName(pro.name)}
                    </button>
                    <button type="button" className="ss-btn violet" onClick={() => startAi(pro)}>
                      <Bot size={16} /> AI receptionist
                    </button>
                    <button
                      type="button"
                      className="ss-icon-btn sky"
                      aria-label={`Chat with ${firstName(pro.name)}`}
                      onClick={() => openThread(pro.id)}
                    >
                      <MessageCircle size={18} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === 'chats' && threadPro && (
          <ChatThreadView
            perspective="customer"
            contractor={threadPro}
            customer={me}
            messages={threadMessages}
            bills={bills}
            onBack={() => setThreadProId(null)}
            onCall={() => startDirect(threadPro)}
          />
        )}

        {tab === 'chats' && !threadPro && (
          <section className="ss-stack" aria-label="Chats">
            <h1 className="ss-title">Chats</h1>
            {threads.length === 0 && <p className="ss-empty">No chats yet. Call or message a pro to start.</p>}
            <ul className="ss-list">
              {threads.map((t) => (
                <li key={t.thread_id}>
                  <button type="button" className="ss-list-item" onClick={() => setThreadProId(t.contractor_id)}>
                    <div className="ss-avatar small">{initials(t.contractor_name)}</div>
                    <div>
                      <strong>{t.contractor_name}</strong>
                      <span>{t.last_body.split('\n')[0]}</span>
                    </div>
                    <time>{new Date(t.last_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'visits' && (
          <section className="ss-stack" aria-label="Visits">
            <h1 className="ss-title">Visits</h1>
            {upcoming.length === 0 && <p className="ss-empty">No visits yet. Call a pro's AI receptionist to book one.</p>}
            {days.map((dayKey) => (
              <div key={dayKey} className="ss-day">
                <h3>{relativeDayLabel(dayKey, now)}</h3>
                {upcoming
                  .filter((b) => localDayKey(b.starts_at) === dayKey)
                  .map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={`ss-visit status-${b.status}`}
                      onClick={() => openThread(b.contractor_id)}
                    >
                      <span className="ss-visit-time">{formatTimeRange(b.starts_at, b.ends_at)}</span>
                      <span className="ss-visit-body">
                        <strong>{b.contractor_name}</strong>
                        <span>{b.description}</span>
                      </span>
                      <span className={`ss-badge status-${b.status}`}>{bookingStatusLabel(b.status)}</span>
                    </button>
                  ))}
              </div>
            ))}
            {bills.length > 0 && <h2 className="ss-subtitle">Bills</h2>}
            {bills.map((bill) => (
              <BillCard key={bill.id} bill={bill} />
            ))}
          </section>
        )}
      </main>

      <nav className="ss-tabbar" aria-label="Customer tabs">
        <button type="button" className={tab === 'pros' ? 'active' : ''} onClick={() => setTab('pros')}>
          <Users size={21} />
          <span>Pros</span>
        </button>
        <button
          type="button"
          className={tab === 'chats' ? 'active' : ''}
          onClick={() => {
            setTab('chats');
            setThreadProId(null);
          }}
        >
          <MessageCircle size={21} />
          <span>Chats</span>
          {chatUnread > 0 && <em className="ss-dot-badge">{chatUnread}</em>}
        </button>
        <button type="button" className={tab === 'visits' ? 'active' : ''} onClick={openVisits}>
          <CalendarDays size={21} />
          <span>Visits</span>
          {visitsUnread > 0 && <em className="ss-dot-badge">{visitsUnread}</em>}
        </button>
      </nav>

      {profilePro && (
        <ProProfileScreen
          pro={profilePro}
          mode="customer"
          onClose={() => setProfileProId(null)}
          onCall={() => startDirect(profilePro)}
          onCallAi={() => startAi(profilePro)}
          onMessage={() => {
            setProfileProId(null);
            openThread(profilePro.id);
          }}
        />
      )}
      {aiCall && (
        <AiCallScreen
          controller={aiCall}
          onEnded={(result) => {
            const pro = aiCall.pro;
            setAiCall(null);
            if (result) {
              setProfileProId(null);
              openThread(pro.id);
            }
          }}
        />
      )}
      {directCall && (
        <DirectCallScreen
          controller={directCall}
          onClose={() => setDirectCall(null)}
          onTryAi={() => startAi(directCall.contractor)}
        />
      )}
      {incoming && (
        <IncomingCallSheet
          call={incoming}
          fromName={incoming.contractor_name}
          onAnswer={answer}
          onDecline={(call) => {
            setRinging((prev) => prev.filter((c) => c.id !== call.id));
            void declineDirectCall(call);
          }}
        />
      )}
    </div>
  );
}
