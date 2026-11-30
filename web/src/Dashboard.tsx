import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Contact,
  Cpu,
  Database,
  FileText,
  Inbox,
  KeyRound,
  LoaderCircle,
  LogOut,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  approveRecord,
  errorMessage,
  generateQuoteFromRequest,
  markRequestSold,
  resolveAccountBinding,
  saveFieldTechLog,
  seedDemoWorkspace,
  isAiLiveCallStatus,
  type Booking,
  type ContractorProfile,
  type CustomerProfile,
  type InboxItem,
  type InventoryItem,
  type LiveCallSession,
  type Order,
  type Quote,
  type Records,
  type Section,
  type ServiceRequest,
  type SyncStatus,
  type VisionAnalysis,
} from './api';
import { Brand } from './App';
import { CustomerPhoto } from './CustomerPhoto';
import { GoogleButton } from './GoogleButton';
import { DEV_PIN } from './devAccounts';
import { isFirebaseConfigured, signInDevContractor, signInWithGoogle, signOutGoogle } from './firebase';
import {
  useContractorPushEffect,
  useLiveCallsSubscription,
  useWorkspaceRecordsEffect,
} from './hooks/useSiteSightEffects';
import { structureFieldNotes, type StructuredFieldNote } from './hybrid';

const tabs = [
  { key: 'requests', label: 'Requests', icon: ClipboardList },
  { key: 'customers', label: 'Customers', icon: Contact },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'crew', label: 'Crew', icon: Users },
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'quotes', label: 'Quotes', icon: FileText },
  { key: 'inventory', label: 'Inventory', icon: Package },
  { key: 'orders', label: 'Orders', icon: ShoppingBag },
] as const;

const descriptions: Record<Section, string> = {
  requests: 'Live Cloud Firestore intake, Gemini Multimodal photo diagnosis, and Dead-Zone field notes.',
  customers: 'Homeowner recall profiles with saved trade preferences and visit history.',
  calendar: 'Booked visits dispatched by contractors and SiteSight Live (Google Gemini).',
  crew: 'Bay Area HVAC, plumbing, and electrical specialists.',
  inbox: 'Gemini Live voice dispatches and offline field tech notes synced via Firestore.',
  quotes: 'Draft estimates assembled by Firebase AI Logic with 1-tap approval & Google Pay checkout.',
  inventory: 'Live truck stock recorded in Cloud Firestore.',
  orders: 'Draft supply-house purchase orders generated for out-of-stock parts.',
};

const money = (cents: number | null) =>
  cents === null
    ? 'Cost not confirmed'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

const date = (value: string) => new Date(value).toLocaleString();

function Status({ value }: { value: string }) {
  return <span className={`badge ${value === 'draft' ? 'draft' : ''}`}>{value.replaceAll('_', ' ')}</span>;
}

export function Dashboard() {
  const [sessionLabel, setSessionLabel] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  async function googleLogin() {
    setLoggingIn(true);
    setLoginError('');
    try {
      const session = await signInWithGoogle('contractor');
      setSessionLabel(session.user.email || session.user.displayName || 'Google contractor');
      setAuthToken(session.idToken);
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : errorMessage(cause));
    } finally {
      setLoggingIn(false);
    }
  }

  async function devPinLogin(e: FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      const session = await signInDevContractor(emailInput, passwordInput);
      const binding = await resolveAccountBinding({
        email: session.user.email || '',
        displayName: session.user.displayName || '',
        role: 'contractor',
      });
      setSessionLabel(`${binding.contractor_name || binding.display_name} (${binding.business_name || binding.email})`);
      setAuthToken(session.idToken);
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : errorMessage(cause));
    } finally {
      setLoggingIn(false);
    }
  }

  async function signOut() {
    await signOutGoogle();
    setSessionLabel('');
    setAuthToken('');
    setLoginError('');
  }

  return (
    <div className="workspace">
      <a href="#workspace-main" className="skip-link">
        Skip to content
      </a>
      <header className="workspace-header">
        <Brand />
        <span className="workspace-label">CONTRACTOR WORKSPACE · CLOUD FIRESTORE</span>
        {authToken ? (
          <button type="button" className="button secondary small-button" onClick={() => void signOut()}>
            <LogOut size={16} /> Sign out
          </button>
        ) : (
          <a href="/" className="back-link">
            <ArrowLeft size={16} /> Back to website
          </a>
        )}
      </header>

      {!authToken ? (
        <main id="workspace-main" className="login-layout">
          <div className="login-story">
            <h1>
              A clear view.
              <br />
              <em>Online or off-grid.</em>
            </h1>
            <p>Your jobs, quotes, and calls in one place.</p>
          </div>
          <div className="login-card" aria-busy={loggingIn}>
            <div className="icon-tile">
              <KeyRound size={24} />
            </div>
            <h2>Welcome back.</h2>
              <GoogleButton
                className="submit"
                onClick={() => {
                  void googleLogin();
                }}
                disabled={!isFirebaseConfigured() || loggingIn}
              >
                Sign in with Google
              </GoogleButton>
              <form className="mapp-chooser-box" aria-label="Developer login" onSubmit={(e) => void devPinLogin(e)}>
                <strong>Developer login</strong>
                <label className="mapp-field">
                  <span>Username</span>
                  <input
                    autoCapitalize="none"
                    placeholder="marcus"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    required
                  />
                </label>
                <label className="mapp-field">
                  <span>PIN</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    placeholder={DEV_PIN}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" className="button primary small-button" disabled={loggingIn}>
                  {loggingIn ? (
                    <>
                      <LoaderCircle className="spin" size={18} /> Opening workspace…
                    </>
                  ) : (
                    <>Sign in</>
                  )}
                </button>
              </form>
            {!isFirebaseConfigured() && (
              <p className="notice error" role="alert">
                Firebase environment variables (<code>VITE_FIREBASE_*</code>) are not configured in{' '}
                <code>web/.env.local</code>.
              </p>
            )}
            {loginError && (
              <div className="notice error" role="alert">
                {loginError}
              </div>
            )}
          </div>
        </main>
      ) : (
        <Workspace contractor={sessionLabel} />
      )}
    </div>
  );
}

function Workspace({ contractor }: { contractor: string }) {
  const [section, setSection] = useState<Section>('requests');
  const [loadedSection, setLoadedSection] = useState<Section>('requests');
  const [records, setRecords] = useState<Records[Section]>([]);
  const [sync, setSync] = useState<SyncStatus>({ fromCache: false, hasPendingWrites: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [updated, setUpdated] = useState('');
  const [seeding, setSeeding] = useState(false);

  const [fieldNotes, setFieldNotes] = useState(
    'Basement condenser relay burnt, swapped 45/5 capacitor (HVAC-CAP-455 qty 1), 1.5 hrs labor, unit cooling normally.',
  );
  const [fieldCustomer, setFieldCustomer] = useState('Maya Patel');
  const [structuring, setStructuring] = useState(false);
  const [structuredNote, setStructuredNote] = useState<StructuredFieldNote | null>(null);
  const [fieldStatus, setFieldStatus] = useState('');
  const [incomingPing, setIncomingPing] = useState<LiveCallSession | null>(null);

  useLiveCallsSubscription(
    true,
    (calls) => {
      const pending = calls.find((c) => c.mode !== 'direct' && isAiLiveCallStatus(c.status));
      setIncomingPing(pending ?? null);
    },
    (newRing) => setIncomingPing(newRing),
  );

  useWorkspaceRecordsEffect({
    section,
    revision,
    setRecords,
    setLoadedSection,
    setSync,
    setUpdated,
    setLoading,
    setError,
  });

  const pushStatus = useContractorPushEffect(contractor, () => {
    setRevision((value) => value + 1);
  });

  async function handleSeedDemo() {
    setSeeding(true);
    setError('');
    try {
      await seedDemoWorkspace();
      setRevision((v) => v + 1);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSeeding(false);
    }
  }

  async function handleStructureFieldNote(event: FormEvent) {
    event.preventDefault();
    if (!fieldNotes.trim() || structuring) return;
    setStructuring(true);
    setFieldStatus('');
    try {
      const parsed = await structureFieldNotes(fieldNotes);
      setStructuredNote(parsed);
      const quoteId = await saveFieldTechLog({
        customer_name: fieldCustomer.trim() || 'Field Tech Log',
        ...parsed,
      });
      setFieldStatus(
        `Structured ${parsed.where === 'on_device' ? 'on-device (Gemini Nano 4)' : 'in-cloud'} in ${parsed.latencyMs}ms and queued draft quote ${quoteId} in Firestore.`,
      );
    } catch (cause) {
      setFieldStatus(errorMessage(cause));
    } finally {
      setStructuring(false);
    }
  }

  const refresh = () => setRevision((value) => value + 1);

  return (
    <div className="workspace-layout">
      <aside className="sidebar">
        <p className="eyebrow">YOUR WORKDAY</p>
        <nav aria-label="Workspace sections">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              type="button"
              key={key}
              aria-current={section === key ? 'page' : undefined}
              onClick={() => setSection(key)}
            >
              <Icon size={19} />
              {label}
              {section === key && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="live-dot" />
          <span>
            Cloud Firestore
            <br />
            <small>{sync.hasPendingWrites ? 'Offline writes queued' : sync.fromCache ? 'Local cache active' : 'Live snapshot synced'}</small>
          </span>
        </div>
        <a href="/" className="back-link">
          <ArrowLeft size={15} /> Customer website
        </a>
      </aside>

      <main id="workspace-main" className="workspace-main">
        <p className="eyebrow">{contractor ? `YOUR DASHBOARD · ${contractor}` : 'SITESIGHT / WORKSPACE'}</p>
        <div className="workspace-title">
          <div>
            <h1>{tabs.find((tab) => tab.key === section)?.label}</h1>
            <p>{descriptions[section]}</p>
            {sync.hasPendingWrites && (
              <p className="small" role="status">
                <WifiOff size={13} /> Saved offline in IndexedDB — waiting to sync with Cloud Firestore.
              </p>
            )}
            {pushStatus === 'enabled' && (
              <p className="small" role="status">
                Firebase Cloud Messaging notifications are on.
              </p>
            )}
          </div>
          <div className="button-row">
            <button type="button" className="button secondary" onClick={() => void handleSeedDemo()} disabled={seeding}>
              <Database size={16} /> {seeding ? 'Seeding…' : 'Seed Demo Data'}
            </button>
            <button type="button" className="button secondary" onClick={refresh} disabled={loading}>
              <RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {incomingPing && (
          <div className="mapp-ring-banner" role="status" style={{ marginBottom: '16px' }}>
            <div className="mapp-ring-head">
              <strong>AI CALL IN PROGRESS · {incomingPing.caller_name} → {incomingPing.contractor_name}</strong>
            </div>
            <p className="mapp-ring-summary">{incomingPing.ai_summary}</p>
            <p className="small">The AI receptionist is answering. The request lands in your alerts when the call ends.</p>
          </div>
        )}

        {section === 'requests' && (
          <section className="field-note-card" aria-label="Dead-Zone Field Tech Note Structurer">
            <div className="field-note-header">
              <div>
                <p className="eyebrow">FIELD TECH DEAD-ZONE CAPTURE · GEMINI NANO 4</p>
                <h2>Convert shorthand field notes offline</h2>
              </div>
              <span className="source-pill on-device">
                <Cpu size={12} /> PREFER_ON_DEVICE
              </span>
            </div>
            <form onSubmit={(event) => void handleStructureFieldNote(event)} className="field-note-form">
              <div className="form-row">
                <input
                  value={fieldCustomer}
                  onChange={(event) => setFieldCustomer(event.target.value)}
                  placeholder="Customer name"
                  aria-label="Field note customer name"
                />
                <button type="submit" className="button primary small-button" disabled={structuring}>
                  {structuring ? (
                    <>
                      <LoaderCircle className="spin" size={15} /> Structuring…
                    </>
                  ) : (
                    <>
                      <Cpu size={15} /> Structure & Queue Quote
                    </>
                  )}
                </button>
              </div>
              <textarea
                rows={2}
                value={fieldNotes}
                onChange={(event) => setFieldNotes(event.target.value)}
                aria-label="Technician dead-zone shorthand notes"
              />
            </form>
            {fieldStatus && (
              <p className="small" role="status" style={{ marginTop: 8 }}>
                {fieldStatus}
              </p>
            )}
            {structuredNote && (
              <div className="photo-analysis" role="status">
                <strong>
                  {structuredNote.service_type.toUpperCase()} · {structuredNote.labor_hours}h labor ·{' '}
                  {structuredNote.where.toUpperCase()}
                </strong>
                <p className="small">{structuredNote.diagnosis}</p>
                {structuredNote.parts.length > 0 && (
                  <ul>
                    {structuredNote.parts.map((part) => (
                      <li key={part.sku}>
                        {part.sku} — {part.name} (qty {part.quantity})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        )}

        <div className="records-panel" aria-busy={loading}>
          <div className="records-heading">
            <strong>
              {loading
                ? 'Loading records'
                : error
                  ? 'Connection needs attention'
                  : `${records.length} ${records.length === 1 ? 'record' : 'records'}`}
            </strong>
            {updated && <span className="small">Updated {updated}</span>}
          </div>

          {loading || loadedSection !== section ? (
            <div className="empty-state" role="status">
              <LoaderCircle size={29} className="spin" />
              <h2>Getting your {section}…</h2>
              <p>Streaming real-time records from Cloud Firestore.</p>
            </div>
          ) : error ? (
            <div className="empty-state">
              <Inbox size={32} />
              <h2>We couldn’t load this view.</h2>
              <p role="alert">{error}</p>
              <button type="button" className="button secondary" onClick={refresh}>
                Try again <RefreshCw size={16} />
              </button>
            </div>
          ) : !records.length ? (
            <div className="empty-state">
              <Inbox size={34} />
              <h2>No {section} yet.</h2>
              <p>Click “Seed Demo Data” above or submit a new customer request to populate Cloud Firestore.</p>
            </div>
          ) : (
            <div key={`${section}-${revision}`} className="record-list">
              {section === 'requests' &&
                (records as ServiceRequest[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.customer_name}</h2>
                      <div className="button-row">
                        {item.urgency && <span className={`urgency-badge ${item.urgency}`}>{item.urgency}</span>}
                        <Status value={item.status} />
                      </div>
                    </div>
                    <span className="record-category">{item.service_type === 'hvac' ? 'HVAC' : item.service_type}</span>
                    <p className="preserve-lines">{item.description}</p>
                    <dl className="record-details">
                      <div>
                        <dt>Phone</dt>
                        <dd>{item.phone}</dd>
                      </div>
                      <div>
                        <dt>Email</dt>
                        <dd>{item.customer_email || 'Not provided'}</dd>
                      </div>
                      <div>
                        <dt>Address</dt>
                        <dd>{item.address || 'Not provided'}</dd>
                      </div>
                    </dl>
                    {item.photo_available && <CustomerPhoto id={item.id} />}
                    {item.photo_analysis && <PhotoReview analysis={item.photo_analysis} />}
                    {typeof item.estimate_cents === 'number' && (
                      <p className="small">Draft estimate {money(item.estimate_cents)}</p>
                    )}
                    <RecordMeta id={item.id} created={item.created_at} />
                    <div className="button-row" style={{ marginTop: 14 }}>
                      <BuildQuoteButton request={item} onCreated={() => setSection('quotes')} />
                      {item.status !== 'sold' && <MarkSold id={item.id} onSold={refresh} />}
                    </div>
                  </article>
                ))}

              {section === 'customers' &&
                (records as CustomerProfile[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.customer_name}</h2>
                      <Status value={item.preferred_trade || 'new'} />
                    </div>
                    <dl className="record-details">
                      <div>
                        <dt>Phone</dt>
                        <dd>{item.phone}</dd>
                      </div>
                      <div>
                        <dt>Email</dt>
                        <dd>{item.email || 'Not provided'}</dd>
                      </div>
                      <div>
                        <dt>Address</dt>
                        <dd>{item.address || 'Not provided'}</dd>
                      </div>
                      <div>
                        <dt>Contractor</dt>
                        <dd>{item.preferred_contractor_name || 'Not chosen yet'}</dd>
                      </div>
                    </dl>
                    {item.interactions.length ? (
                      <ul>
                        {item.interactions.map((visit) => (
                          <li key={visit.at}>
                            {date(visit.at)} · {visit.service_type}
                            {visit.contractor_name ? ` · ${visit.contractor_name}` : ''}: {visit.summary}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="small">No earlier visits yet.</p>
                    )}
                    <RecordMeta id={item.id} created={item.created_at} />
                  </article>
                ))}

              {section === 'calendar' &&
                (records as Booking[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.contractor_name}</h2>
                      <Status value={item.status} />
                    </div>
                    <p>{item.summary}</p>
                    <dl className="record-details">
                      <div>
                        <dt>When</dt>
                        <dd>
                          {date(item.starts_at)} – {date(item.ends_at)}
                        </dd>
                      </div>
                      <div>
                        <dt>Customer</dt>
                        <dd>{item.customer_name}</dd>
                      </div>
                      <div>
                        <dt>Phone</dt>
                        <dd>{item.phone}</dd>
                      </div>
                      <div>
                        <dt>Address</dt>
                        <dd>{item.address || 'Not provided'}</dd>
                      </div>
                      <div>
                        <dt>Rough estimate</dt>
                        <dd>{money(item.estimate_cents)}</dd>
                      </div>
                    </dl>
                    <p className="small">{item.disclaimer}</p>
                    <RecordMeta id={item.id} created={item.created_at} />
                  </article>
                ))}

              {section === 'crew' &&
                (records as ContractorProfile[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.name}</h2>
                      <Status value={item.status} />
                    </div>
                    <span className="record-category">
                      {item.business_name || (item.trade === 'hvac' ? 'HVAC' : item.trade)}
                    </span>
                    <p>{item.bio}</p>
                    <dl className="record-details">
                      <div>
                        <dt>City</dt>
                        <dd>{item.city}</dd>
                      </div>
                      <div>
                        <dt>Email</dt>
                        <dd>{item.email || 'No contractor signed in'}</dd>
                      </div>
                      <div>
                        <dt>Phone</dt>
                        <dd>{item.phone}</dd>
                      </div>
                      <div>
                        <dt>Usual visit</dt>
                        <dd>
                          {money(item.callout_cents)} to come out, then {money(item.hourly_cents)}/hr ({item.visit_hours}{' '}
                          hrs typical).
                        </dd>
                      </div>
                    </dl>
                    <RecordMeta id={item.id} created={item.created_at} />
                  </article>
                ))}

              {section === 'inbox' &&
                (records as InboxItem[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.from}</h2>
                      <Status value={item.kind} />
                    </div>
                    <p className="preserve-lines">{item.body || item.transcript || 'No message text available.'}</p>
                    <p className="small">
                      To: {item.to} · Source: {item.provider}
                    </p>
                    <RecordMeta id={item.id} created={item.created_at} />
                  </article>
                ))}

              {section === 'inventory' &&
                (records as InventoryItem[]).map((item) => (
                  <article className="record inventory-record" key={item.id}>
                    <div>
                      <h2>{item.name}</h2>
                      {item.service_type && (
                        <span className="record-category">{item.service_type === 'hvac' ? 'HVAC' : item.service_type}</span>
                      )}
                      <p className="small">SKU: {item.sku}</p>
                      <RecordMeta id={item.id} created={item.created_at} />
                    </div>
                    <div className="stock-count">
                      <strong>{item.quantity}</strong>
                      <span>in stock</span>
                    </div>
                  </article>
                ))}

              {section === 'quotes' &&
                (records as Quote[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.customer_name}</h2>
                      <Status value={item.status} />
                    </div>
                    {item.service_type && (
                      <span className="record-category">{item.service_type === 'hvac' ? 'HVAC' : item.service_type}</span>
                    )}
                    <p className="preserve-lines">{item.description}</p>
                    <Items items={item.parts} kind="quote" />
                    <div className="price-row">
                      <span>Labor {money(item.labor_cents)}</span>
                      <strong>Total {money(item.total_cents)}</strong>
                    </div>
                    <p className="small">
                      Source: {item.estimate_source} · {item.disclaimer}
                    </p>
                    <RecordMeta id={item.id} created={item.created_at} />
                    <div className="button-row" style={{ marginTop: 12 }}>
                      {item.status === 'draft' && <Approval section="quotes" id={item.id} onApproved={refresh} />}
                      {item.status === 'approved' && (
                        <a className="button primary small-button" href={`/pay/${encodeURIComponent(item.id)}`}>
                          Open Google Pay TEST Link
                        </a>
                      )}
                    </div>
                  </article>
                ))}

              {section === 'orders' &&
                (records as Order[]).map((item) => (
                  <article className="record" key={item.id}>
                    <div className="record-title">
                      <h2>{item.supplier}</h2>
                      <Status value={item.status} />
                    </div>
                    <p className="small">Quote: {item.quote_id}</p>
                    <Items items={item.items} kind="order" />
                    <div className="price-row">
                      <span>Order total</span>
                      <strong>{money(item.total_cents)}</strong>
                    </div>
                    <RecordMeta id={item.id} created={item.created_at} />
                    {item.status === 'draft' && <Approval section="orders" id={item.id} onApproved={refresh} />}
                  </article>
                ))}
            </div>
          )}
        </div>
        <p className="workspace-footnote">
          Real-time Cloud Firestore streams with IndexedDB offline persistence. Up to 500 recent records per collection.
        </p>
      </main>
    </div>
  );
}

function BuildQuoteButton({ request, onCreated }: { request: ServiceRequest; onCreated: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await generateQuoteFromRequest(request);
      onCreated();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="button secondary small-button" onClick={() => void run()} disabled={busy}>
        {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
        {busy ? 'Assembling quote…' : 'Assemble Gemini Quote'}
      </button>
    </div>
  );
}

function PhotoReview({ analysis }: { analysis: VisionAnalysis }) {
  return (
    <div className="photo-analysis" role="status">
      <strong>Gemini Multimodal Suggestion for Review</strong>
      <p className="small">A technician needs to confirm this. It is not a diagnosis or a quote.</p>
      <dl className="record-details">
        <div>
          <dt>Equipment</dt>
          <dd>{analysis.equipment}</dd>
        </div>
        <div>
          <dt>Possible issue</dt>
          <dd>{analysis.issue}</dd>
        </div>
        <div>
          <dt>Uncertainty</dt>
          <dd>{analysis.uncertainty}</dd>
        </div>
      </dl>
      {analysis.recommended_actions.length > 0 && (
        <ul>
          {analysis.recommended_actions.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecordMeta({ id, created }: { id: string; created: string }) {
  return (
    <div className="record-meta">
      <span>{date(created)}</span>
      <span>ID: {id}</span>
    </div>
  );
}

function Items({ items, kind }: { items: Quote['parts']; kind: 'quote' | 'order' }) {
  return (
    <div className="table-scroll">
      <table>
        <caption className="sr-only">{kind === 'quote' ? 'Quote parts' : 'Order items'}</caption>
        <thead>
          <tr>
            <th scope="col">Item / SKU</th>
            <th scope="col">Qty</th>
            <th scope="col">Unit {kind === 'quote' ? 'price' : 'cost'}</th>
          </tr>
        </thead>
        <tbody>
          {(items ?? []).map((part) => (
            <tr key={`${part.inventory_id}-${part.sku}`}>
              <td>
                {part.name}
                <small>{part.sku}</small>
              </td>
              <td>{part.quantity}</td>
              <td>{money((kind === 'quote' ? part.unit_price_cents : part.unit_cost_cents) ?? null)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarkSold({ id, onSold }: { id: string; onSold: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);

  async function markSold() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      await markRequestSold(id);
      onSold();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <div className="approval">
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="button secondary small-button" onClick={() => void markSold()} disabled={pending}>
        {pending ? <LoaderCircle className="spin" size={16} /> : <CheckCircle2 size={16} />}{' '}
        {pending ? 'Marking…' : 'Mark sold'}
      </button>
    </div>
  );
}

function Approval({
  section,
  id,
  onApproved,
}: {
  section: 'quotes' | 'orders';
  id: string;
  onApproved: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);

  async function approve() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      await approveRecord(section, id);
      onApproved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <div className="approval">
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!confirm ? (
        <button type="button" className="button primary small-button" onClick={() => setConfirm(true)}>
          Approve {section === 'quotes' ? 'quote' : 'order'}
        </button>
      ) : (
        <>
          <p className="small">
            Approving updates status in Cloud Firestore. It does not send it automatically without your review.
          </p>
          <div className="button-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="button primary small-button"
              disabled={pending}
              onClick={() => void approve()}
            >
              {pending ? 'Approving…' : 'Confirm approval'}
            </button>
            <button type="button" className="button secondary small-button" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
