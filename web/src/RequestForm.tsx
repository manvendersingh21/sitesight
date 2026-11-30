import { useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, CheckCircle2, Cpu, LoaderCircle, Lock, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { errorMessage, SAMPLE_AREA_CONTRACTORS, submitRequest, type Receipt, type RequestInput, type ServiceType } from './api';
import { PhotoInput } from './PhotoInput';
import { CustomerRecall } from './CustomerRecall';
import { GoogleButton } from './GoogleButton';
import { isFirebaseConfigured, signInWithGoogle, signOutGoogle, type GoogleSession } from './firebase';
import { useCustomerSessionPrefill, useRequestResultFocus } from './hooks/useSiteSightEffects';
import { scrubPiiLocallyRegex, triageServiceRequest, type HybridTriage } from './hybrid';

export type RequestSamplePreset = {
  id: string;
  label: string;
  badge: 'EMERGENCY' | 'DEAD-ZONE';
  service_type: ServiceType;
  customer_name: string;
  phone: string;
  address: string;
  description: string;
};

export const REQUEST_SAMPLE_PRESETS: RequestSamplePreset[] = [
  {
    id: 'gas-leak-emergency',
    label: 'Gas Leak Emergency',
    badge: 'EMERGENCY',
    service_type: 'plumbing',
    customer_name: 'Carlos Ramirez',
    phone: '+1 650 555 0188',
    address: '92 Laurel Ave, San Mateo, CA',
    description:
      '50-gallon gas water heater pooling water in garage pan with faint sulfur gas odor near pilot. Gate code is 4821# and alarm pin 9012.',
  },
  {
    id: 'dead-zone-hvac',
    label: 'Dead-Zone Basement HVAC',
    badge: 'DEAD-ZONE',
    service_type: 'hvac',
    customer_name: 'Maya Patel',
    phone: '+1 408 555 0142',
    address: '418 Willow Glen Way, San Jose, CA',
    description:
      'Sub-basement heat pump air handler flashing lockout code E4 in cellular dead zone (0 bars). Outdoor condenser humming without cooling; house is 84F. Lockbox 7390.',
  },
  {
    id: 'panel-arc-emergency',
    label: 'Buzzing Panel Emergency',
    badge: 'EMERGENCY',
    service_type: 'electrical',
    customer_name: 'Hannah Kim',
    phone: '+1 510 555 0119',
    address: '1204 Piedmont Ave, Oakland, CA',
    description:
      '200A main breaker panel buzzing with warm odor near 240V dryer circuit in utility crawlspace dead zone. Wi-Fi password oaklandguest99 for garage keypad.',
  },
];

export function RequestForm({
  service,
  onServiceChange,
}: {
  service: ServiceType;
  onServiceChange: (service: ServiceType) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [photo, setPhoto] = useState<RequestInput['photo']>();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [customerSession, setCustomerSession] = useState<GoogleSession | null>(null);
  const [customerAuthError, setCustomerAuthError] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [triage, setTriage] = useState<HybridTriage | null>(null);
  const [hybridError, setHybridError] = useState('');
  const [sorting, setSorting] = useState(false);
  const [scrubPrivateInfo, setScrubPrivateInfo] = useState(true);
  const [phone, setPhone] = useState('');
  const [selectionMode, setSelectionMode] = useState<'auto' | 'cheapest' | 'highest_rated' | 'previous' | 'specific'>('auto');
  const [specificProId, setSpecificProId] = useState('');
  const [activePresetId, setActivePresetId] = useState('');
  const [presetNote, setPresetNote] = useState('');
  const locked = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useRequestResultFocus(resultRef, error, receipt);
  useCustomerSessionPrefill({
    customerSession,
    onServiceChange,
    setPhone,
    setSavedNote,
  });

  function applySamplePreset(preset: RequestSamplePreset) {
    const form = formRef.current;
    const nameInput =
      (form?.elements.namedItem('customer_name') as HTMLInputElement | null) ??
      (document.getElementById('customer_name') as HTMLInputElement | null);
    const phoneInput =
      (form?.elements.namedItem('phone') as HTMLInputElement | null) ??
      (document.getElementById('phone') as HTMLInputElement | null);
    const descriptionInput =
      (form?.elements.namedItem('description') as HTMLTextAreaElement | null) ??
      (document.getElementById('description') as HTMLTextAreaElement | null);
    const addressInput =
      (form?.elements.namedItem('address') as HTMLInputElement | null) ??
      (document.getElementById('address') as HTMLInputElement | null);

    if (nameInput) nameInput.value = preset.customer_name;
    if (phoneInput) phoneInput.value = preset.phone;
    if (descriptionInput) descriptionInput.value = preset.description;
    if (addressInput) addressInput.value = preset.address;

    setPhone(preset.phone);
    onServiceChange(preset.service_type);
    setActivePresetId(preset.id);
    setTriage(null);
    setError('');
    setUncertain(false);
    setHybridError('');
    setPresetNote(
      `Loaded ${preset.label} (${preset.service_type.toUpperCase()}) — ready for on-device triage, local PII scrubbing, or 1-click submit.`,
    );
  }

  async function runHybridTriage() {
    const descField =
      (formRef.current?.elements.namedItem('description') as HTMLTextAreaElement | null) ??
      (document.getElementById('description') as HTMLTextAreaElement | null);
    const rawDescription = descField?.value.trim() || '';
    if (!rawDescription) {
      setHybridError('Describe the problem first. Then this device can sort and triage it.');
      return;
    }
    setSorting(true);
    setHybridError('');
    try {
      const safeInput = scrubPrivateInfo ? scrubPiiLocallyRegex(rawDescription).scrubbed : rawDescription;
      const result = await triageServiceRequest(safeInput);
      setTriage(result);
      onServiceChange(result.service);
    } catch (cause: unknown) {
      setHybridError(cause instanceof Error ? cause.message : 'Firebase AI Logic could not triage this problem.');
    } finally {
      setSorting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || photoBusy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const customer_name = String(values.get('customer_name') ?? '').trim();
    const enteredPhone = String(values.get('phone') ?? '').trim();
    const rawDescription = String(values.get('description') ?? '').trim();
    const address = String(values.get('address') ?? '').trim();
    const digits = enteredPhone.replace(/\D/g, '').length;
    const phoneCharactersOk = [...enteredPhone].every(
      (character, index) => /\d/.test(character) || ' -().'.includes(character) || (index === 0 && character === '+'),
    );
    if (!customer_name || !rawDescription || digits < 7) {
      setUncertain(false);
      setError('Please enter your name, a phone number with at least 7 digits, and a description.');
      return;
    }
    if (digits > 15 || !phoneCharactersOk) {
      setUncertain(false);
      setError('Use a phone number with 7 to 15 digits. A leading + and spaces, parentheses, dots, or hyphens are fine.');
      return;
    }

    const description = scrubPrivateInfo ? scrubPiiLocallyRegex(rawDescription).scrubbed : rawDescription;

    const chosenPro =
      selectionMode === 'cheapest'
        ? SAMPLE_AREA_CONTRACTORS.slice().sort((a, b) => a.callout_cents - b.callout_cents)[0]
        : selectionMode === 'highest_rated'
          ? SAMPLE_AREA_CONTRACTORS.slice().sort((a, b) => b.rating - a.rating)[0]
          : selectionMode === 'specific' && specificProId
            ? SAMPLE_AREA_CONTRACTORS.find((c) => c.id === specificProId)
            : undefined;

    locked.current = true;
    setPending(true);
    setError('');
    setUncertain(false);
    try {
      setReceipt(
        await submitRequest({
          customer_name,
          phone: enteredPhone,
          service_type: service,
          description,
          ...(address ? { address } : {}),
          ...(photo ? { photo } : {}),
          ...(triage ? { urgency: triage.urgency, summary: triage.summary } : {}),
          ...(selectionMode !== 'auto' ? { selection_mode: selectionMode } : {}),
          ...(chosenPro
            ? {
                preferred_contractor_id: chosenPro.id,
                preferred_contractor_name: `${chosenPro.name} (${chosenPro.business_name})`,
              }
            : {}),
        }),
      );
      setPhoto(undefined);
    } catch (cause) {
      setUncertain(true);
      setError(errorMessage(cause));
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  if (receipt) {
    return (
      <div className="request-success" ref={resultRef} tabIndex={-1} role="status">
        <div className="success-icon">
          <CheckCircle2 size={36} />
        </div>
        <p className="eyebrow">REQUEST SAVED TO CLOUD FIRESTORE</p>
        <h3>One step closer to comfortable.</h3>
        <p>
          Your service request is queued in Cloud Firestore (including offline persistence if your connection dropped).
        </p>
        <dl className="receipt">
          <div>
            <dt>Request number</dt>
            <dd>{receipt.id}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <span className="badge">New</span>
            </dd>
          </div>
          <div>
            <dt>Received</dt>
            <dd>{new Date(receipt.created_at).toLocaleString()}</dd>
          </div>
        </dl>
        <p className="small">This confirms your request was received. An appointment has not been scheduled.</p>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setReceipt(null);
            setError('');
            setActivePresetId('');
            setPresetNote('');
          }}
        >
          Submit another request <ArrowRight size={17} />
        </button>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="request-form" aria-label="Service request" aria-busy={pending}>
      <div className="form-top">
        <span className="form-step">LET’S GET STARTED</span>
        <span className="small">
          <span className="required">*</span> Required fields
        </span>
      </div>
      <h3>What can we help with?</h3>
      <p className="form-intro">
        Triage safely on-device with Gemini Nano 4 (or Cloud Gemini fallback) and sync via Cloud Firestore.
      </p>

      <div className="preset-bar" role="group" aria-label="1-Click Sample Emergency and Dead-Zone Presets">
        <span className="preset-bar-label">
          <Zap size={12} /> 1-CLICK JUDGE PRESETS (EMERGENCY &amp; DEAD-ZONE)
        </span>
        <div className="preset-chip-row">
          {REQUEST_SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip ${activePresetId === preset.id ? 'active' : ''}`}
              disabled={pending}
              aria-pressed={activePresetId === preset.id}
              onClick={() => applySamplePreset(preset)}
            >
              <span className={`preset-chip-tag ${preset.badge === 'EMERGENCY' ? 'emergency' : 'dead-zone'}`}>
                {preset.badge}
              </span>
              {preset.label}
            </button>
          ))}
        </div>
        {presetNote && (
          <p className="small preset-status" role="status">
            {presetNote}
          </p>
        )}
      </div>

      {isFirebaseConfigured() ? (
        customerSession ? (
          <div className="customer-auth">
            <p className="small" role="status">
              Signed in as {customerSession.user.email || customerSession.user.displayName || 'Firebase account'}.{' '}
              <a href="/account">Open your portal</a> to keep these details.
            </p>
            {savedNote && (
              <p className="small" role="status">
                {savedNote}
              </p>
            )}
            <button
              type="button"
              className="button secondary small-button"
              onClick={async () => {
                await signOutGoogle();
                setCustomerSession(null);
                setCustomerAuthError('');
              }}
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="customer-auth button-row">
            <GoogleButton
              className="submit"
              disabled={pending}
              onClick={async () => {
                setCustomerAuthError('');
                try {
                  setCustomerSession(await signInWithGoogle('customer'));
                } catch (cause) {
                  setCustomerAuthError(cause instanceof Error ? cause.message : 'Google sign-in failed.');
                }
              }}
            >
              Continue with Google
            </GoogleButton>
          </div>
        )
      ) : null}

      {customerAuthError && (
        <div className="notice error" role="alert">
          {customerAuthError}
        </div>
      )}

      <fieldset disabled={pending}>
        <legend className="sr-only">Your service request details</legend>
        <label htmlFor="service_type">
          Service type <span className="required">*</span>
        </label>
        <select
          id="service_type"
          name="service_type"
          value={service}
          onChange={(e) => onServiceChange(e.target.value as ServiceType)}
          required
        >
          <option value="hvac">HVAC · Heating & cooling</option>
          <option value="plumbing">Plumbing</option>
          <option value="electrical">Electrical</option>
        </select>

        <div className="form-row">
          <div>
            <label htmlFor="customer_name">
              Full name <span className="required">*</span>
            </label>
            <input id="customer_name" name="customer_name" autoComplete="name" placeholder="Your full name" maxLength={120} required />
          </div>
          <div>
            <label htmlFor="phone">
              Phone number <span className="required">*</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="Your phone number"
              maxLength={32}
              required
              onChange={(event) => setPhone(event.target.value)}
            />
          </div>
        </div>

        <CustomerRecall
          phone={phone}
          onRecall={(profile) => {
            const nameInput = document.getElementById('customer_name');
            if (nameInput instanceof HTMLInputElement && !nameInput.value.trim()) nameInput.value = profile.customer_name;
            const addressInput = document.getElementById('address');
            if (addressInput instanceof HTMLInputElement && !addressInput.value.trim() && profile.address) {
              addressInput.value = profile.address;
            }
            const trade = profile.preferred_trade;
            if (trade === 'hvac' || trade === 'plumbing' || trade === 'electrical') onServiceChange(trade);
          }}
        />

        <label htmlFor="description">
          What’s going on? <span className="required">*</span>
        </label>
        <textarea
          id="description"
          name="description"
          placeholder="For example, strong gas odor near water heater, or AC fan humming without cooling…"
          rows={4}
          maxLength={4000}
          required
        />

        <label className="privacy-toggle">
          <input
            type="checkbox"
            checked={scrubPrivateInfo}
            onChange={(event) => setScrubPrivateInfo(event.target.checked)}
          />
          <Lock size={13} />
          <span>On-device Privacy Shield: redact gate codes, alarm PINs & Wi-Fi secrets locally</span>
        </label>

        <div className="button-row hybrid-sort">
          <button
            type="button"
            className="button secondary small-button"
            disabled={sorting}
            onClick={() => void runHybridTriage()}
          >
            {sorting ? (
              <>
                <LoaderCircle className="spin" size={16} /> Triaging on device…
              </>
            ) : (
              <>
                <Cpu size={15} /> Sort & safety triage on device
              </>
            )}
          </button>
        </div>

        {hybridError && (
          <p className="small" role="status" style={{ marginTop: 8 }}>
            {hybridError}
          </p>
        )}

        {triage && (
          <div className="triage-card" role="status">
            <div className="triage-card-top">
              <span className={`urgency-badge ${triage.urgency}`}>
                <ShieldAlert size={13} /> {triage.urgency.toUpperCase()}
              </span>
              <span className={`source-pill ${triage.where === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                {triage.where === 'on_device' ? 'ON_DEVICE (Gemini Nano 4)' : 'IN_CLOUD (Gemini)'} · {triage.latencyMs}ms
              </span>
            </div>
            <p className="small" style={{ marginTop: 8 }}>
              <strong>{triage.service.toUpperCase()}:</strong> {triage.summary}
            </p>
            {triage.safetySteps.length > 0 && (
              <ul>
                {triage.safetySteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <label htmlFor="address">
          Service address <span className="optional">(optional)</span>
        </label>
        <input id="address" name="address" autoComplete="street-address" placeholder="Street address, city, ZIP code" maxLength={500} />

        <label htmlFor="contractor_preference">
          Choose your contractor <span className="optional">(optional · 100% in-app)</span>
        </label>
        <select
          id="contractor_preference"
          value={selectionMode}
          onChange={(e) =>
            setSelectionMode(e.target.value as 'auto' | 'cheapest' | 'highest_rated' | 'previous' | 'specific')
          }
        >
          <option value="auto">No preference — auto-match best SF pro</option>
          <option value="cheapest">Get the cheapest contractor ($79+ callout)</option>
          <option value="highest_rated">Get the highest-rated contractor (5.0 stars)</option>
          <option value="previous">Reconnect with my previous contractor</option>
          <option value="specific">Choose a specific San Francisco contractor</option>
        </select>

        {selectionMode === 'specific' && (
          <select
            aria-label="Select San Francisco contractor"
            value={specificProId}
            onChange={(e) => setSpecificProId(e.target.value)}
          >
            <option value="">Select contractor…</option>
            {SAMPLE_AREA_CONTRACTORS.map((pro) => (
              <option key={pro.id} value={pro.id}>
                {pro.name} · {pro.business_name} (${Math.round(pro.callout_cents / 100)} callout · {pro.rating.toFixed(1)}★)
              </option>
            ))}
          </select>
        )}

        <p className="small" style={{ marginTop: 6 }}>
          Want to talk to an AI Booking Assistant, browse A–Z, or message in-app?{' '}
          <a href="/app">Open SF App Directory &amp; Chat</a>.
        </p>

        <PhotoInput onChange={setPhoto} onBusy={setPhotoBusy} />
      </fieldset>

      {error && (
        <div className="notice error" role="alert" tabIndex={-1} ref={resultRef}>
          <strong>Request not confirmed</strong>
          <p>{error}</p>
          {uncertain && (
            <p className="small">
              Your details are still here. If you are offline, Firestore will sync when connectivity returns.
            </p>
          )}
        </div>
      )}

      <button type="submit" className="button primary submit" disabled={pending || photoBusy}>
        {pending ? (
          <>
            <LoaderCircle className="spin" size={19} /> Saving to Cloud Firestore…
          </>
        ) : (
          <>
            Send service request <ArrowRight size={19} />
          </>
        )}
      </button>
      <p className="form-note">
        <ShieldCheck size={15} /> Protected by Firebase App Check & on-device privacy scrubbing.
      </p>
      <p className="form-footnote">
        <Check size={14} /> A request starts a conversation. No appointment or price is confirmed yet.
      </p>
    </form>
  );
}
