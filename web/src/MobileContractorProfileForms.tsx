import { useState } from 'react';
import { Check, ChevronLeft, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { saveContractorProfile, type AreaContractorProfile, type NewContractorInput } from './api';
import {
  ADDRESS_MAX,
  ADDRESS_MIN,
  BIO_MAX,
  dollarsToCents,
  formatRateItem,
  LICENSE_MAX,
  MAX_RATE_ITEMS,
  MAX_SPECIALTIES,
  newRateItemId,
  RANGE_MAX,
  RATE_LABEL_MAX,
  SERVICE_SUGGESTIONS,
  SPECIALTY_SUGGESTIONS,
  TRADE_DEFAULT_RATES,
  tradeLabel,
  typicalRangeFor,
  validateRateItems,
  type RateItem,
  type RateUnit,
} from './clientFlow';
import type { ServiceType } from './hybrid';

const UNIT_LABELS: Array<[RateUnit, string]> = [
  ['flat', 'Flat'],
  ['per_hour', 'Per hour'],
  ['starting_at', 'From'],
];

function centsToInput(cents: number): string {
  return Number.isFinite(cents) ? String(Math.round(cents) / 100) : '';
}

type RatesDraft = { callout: string; hourly: string; range: string; items: RateItem[] };

function ratesDraftFor(trade: ServiceType): RatesDraft {
  const d = TRADE_DEFAULT_RATES[trade];
  return { callout: centsToInput(d.callout), hourly: centsToInput(d.hourly), range: typicalRangeFor(d.callout, d.hourly), items: [] };
}

function ratesProblem(draft: RatesDraft): string {
  const callout = dollarsToCents(draft.callout);
  const hourly = dollarsToCents(draft.hourly);
  if (!Number.isFinite(callout) || callout > 10_000_000) return 'Enter your visit fee in dollars.';
  if (!Number.isFinite(hourly) || hourly > 10_000_000) return 'Enter your hourly rate in dollars.';
  if (draft.range.trim().length > RANGE_MAX) return 'Keep the typical job range short.';
  return validateRateItems(draft.items);
}

export function RatesFields({
  trade,
  draft,
  onChange,
}: {
  trade: ServiceType;
  draft: RatesDraft;
  onChange: (next: RatesDraft) => void;
}) {
  const [customLabel, setCustomLabel] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customUnit, setCustomUnit] = useState<RateUnit>('flat');
  const have = new Set(draft.items.map((i) => i.label.toLowerCase()));
  const suggestions = SERVICE_SUGGESTIONS[trade].filter((s) => !have.has(s.label.toLowerCase()));
  const full = draft.items.length >= MAX_RATE_ITEMS;

  function setItem(index: number, patch: Partial<RateItem>) {
    onChange({ ...draft, items: draft.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  }

  function addItem(item: Omit<RateItem, 'id'>) {
    if (full) return;
    onChange({ ...draft, items: [...draft.items, { ...item, id: newRateItemId(Date.now(), draft.items.length) }] });
  }

  function autoRange() {
    const callout = dollarsToCents(draft.callout);
    const hourly = dollarsToCents(draft.hourly);
    if (Number.isFinite(callout) && Number.isFinite(hourly)) onChange({ ...draft, range: typicalRangeFor(callout, hourly) });
  }

  return (
    <div className="ss-form-stack">
      <div className="ss-field-row">
        <label className="ss-field">
          Visit fee ($)
          <input inputMode="decimal" value={draft.callout} onChange={(e) => onChange({ ...draft, callout: e.target.value })} />
        </label>
        <label className="ss-field">
          Hourly rate ($)
          <input inputMode="decimal" value={draft.hourly} onChange={(e) => onChange({ ...draft, hourly: e.target.value })} />
        </label>
      </div>
      <label className="ss-field">
        Typical job
        <span className="ss-inline-input">
          <input value={draft.range} maxLength={RANGE_MAX} onChange={(e) => onChange({ ...draft, range: e.target.value })} />
          <button type="button" className="ss-chip soft" onClick={autoRange}>
            <Sparkles size={13} /> Auto
          </button>
        </span>
      </label>

      <div className="ss-field">
        Services &amp; prices <span className="ss-muted small">({draft.items.length}/{MAX_RATE_ITEMS}, optional)</span>
        {draft.items.length > 0 && (
          <ul className="ss-rate-edit-list">
            {draft.items.map((item, index) => (
              <li key={item.id}>
                <input
                  aria-label={`Service ${index + 1} name`}
                  value={item.label}
                  maxLength={RATE_LABEL_MAX}
                  onChange={(e) => setItem(index, { label: e.target.value })}
                />
                <input
                  aria-label={`Service ${index + 1} price`}
                  inputMode="decimal"
                  value={centsToInput(item.price_cents)}
                  onChange={(e) => setItem(index, { price_cents: dollarsToCents(e.target.value) })}
                />
                <select
                  aria-label={`Service ${index + 1} unit`}
                  value={item.unit}
                  onChange={(e) => setItem(index, { unit: e.target.value as RateUnit })}
                >
                  {UNIT_LABELS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ss-icon-btn"
                  aria-label={`Remove ${item.label || 'service'}`}
                  onClick={() => onChange({ ...draft, items: draft.items.filter((_, i) => i !== index) })}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {suggestions.length > 0 && !full && (
          <div className="ss-chips wrap" role="group" aria-label="Suggested services">
            {suggestions.map((s) => (
              <button key={s.label} type="button" className="ss-chip soft" onClick={() => addItem(s)}>
                <Plus size={13} /> {s.label} · {formatRateItem(s)}
              </button>
            ))}
          </div>
        )}
        {!full && (
          <div className="ss-rate-custom">
            <input
              aria-label="New service name"
              placeholder="Add your own service"
              value={customLabel}
              maxLength={RATE_LABEL_MAX}
              onChange={(e) => setCustomLabel(e.target.value)}
            />
            <input
              aria-label="New service price"
              inputMode="decimal"
              placeholder="$"
              value={customPrice}
              onChange={(e) => setCustomPrice(e.target.value)}
            />
            <select aria-label="New service unit" value={customUnit} onChange={(e) => setCustomUnit(e.target.value as RateUnit)}>
              {UNIT_LABELS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ss-icon-btn sky"
              aria-label="Add service"
              disabled={!customLabel.trim() || !Number.isFinite(dollarsToCents(customPrice))}
              onClick={() => {
                addItem({ label: customLabel.trim(), price_cents: dollarsToCents(customPrice), unit: customUnit });
                setCustomLabel('');
                setCustomPrice('');
              }}
            >
              <Plus size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SpecialtyChips({
  trade,
  selected,
  onChange,
}: {
  trade: ServiceType;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const options = Array.from(new Set([...SPECIALTY_SUGGESTIONS[trade], ...selected]));
  return (
    <div className="ss-chips wrap" role="group" aria-label="Specialties">
      {options.map((s) => {
        const on = selected.includes(s);
        return (
          <button
            key={s}
            type="button"
            className={on ? 'ss-chip soft active' : 'ss-chip soft'}
            aria-pressed={on}
            disabled={!on && selected.length >= MAX_SPECIALTIES}
            onClick={() => onChange(on ? selected.filter((x) => x !== s) : [...selected, s])}
          >
            {on && <Check size={13} />} {s}
          </button>
        );
      })}
    </div>
  );
}

export function ContractorSignupForm({
  email,
  initialName,
  busy,
  error,
  onSubmit,
}: {
  email: string;
  initialName: string;
  busy: boolean;
  error: string;
  onSubmit: (input: Omit<NewContractorInput, 'uid' | 'email'>) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(initialName);
  const [business, setBusiness] = useState('');
  const [trade, setTrade] = useState<ServiceType>('plumbing');
  const [address, setAddress] = useState('');
  const [years, setYears] = useState('');
  const [license, setLicense] = useState('');
  const [bio, setBio] = useState('');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [rates, setRates] = useState<RatesDraft>(() => ratesDraftFor('plumbing'));
  const [problem, setProblem] = useState('');

  function pickTrade(next: ServiceType) {
    setTrade(next);
    setSpecialties([]);
    setRates(ratesDraftFor(next));
  }

  function next() {
    if (!name.trim()) return setProblem('Enter your name.');
    if (!business.trim()) return setProblem('Enter your business name.');
    if (address.trim().length < ADDRESS_MIN) return setProblem('Enter your business address.');
    const y = years.trim() ? Number(years) : 0;
    if (!Number.isFinite(y) || y < 0 || y > 60) return setProblem('Years in the trade should be 0 to 60.');
    setProblem('');
    setStep(2);
  }

  function submit() {
    const issue = ratesProblem(rates);
    if (issue) return setProblem(issue);
    setProblem('');
    onSubmit({
      name: name.trim(),
      business_name: business.trim(),
      trade,
      phone: '',
      neighborhood: '',
      address: address.trim(),
      ...(years.trim() ? { years_experience: Number(years) } : {}),
      license_number: license,
      bio,
      specialties,
      callout_cents: dollarsToCents(rates.callout),
      hourly_cents: dollarsToCents(rates.hourly),
      typical_range: rates.range,
      rate_items: rates.items,
    });
  }

  return (
    <form
      className="mapp-chooser-box ss-signup"
      aria-label="Set up your contractor profile"
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 1) next();
        else submit();
      }}
    >
      <div className="ss-steps" aria-label={`Step ${step} of 2`}>
        <span className={step === 1 ? 'on' : 'done'}>1 · About you</span>
        <span className={step === 2 ? 'on' : ''}>2 · Your rates</span>
      </div>
      <h1>{step === 1 ? 'Tell customers about you' : 'Set your rates'}</h1>
      <p className="small">Signed in as {email}. You can change all of this later in My profile.</p>

      {step === 1 ? (
        <div className="ss-form-stack">
          <label className="ss-field">
            Your name
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="ss-field">
            Business name
            <input value={business} maxLength={120} onChange={(e) => setBusiness(e.target.value)} placeholder="Bay Spark Electrical" />
          </label>
          <div className="ss-field">
            Your trade
            <div className="ss-chips wrap" role="group" aria-label="Trade">
              {(['plumbing', 'hvac', 'electrical'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={trade === t ? 'ss-chip soft active' : 'ss-chip soft'}
                  aria-pressed={trade === t}
                  onClick={() => pickTrade(t)}
                >
                  {tradeLabel(t)}
                </button>
              ))}
            </div>
          </div>
          <label className="ss-field">
            Business address
            <input
              autoComplete="street-address"
              value={address}
              maxLength={ADDRESS_MAX}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="2415 Valencia St, San Francisco, CA"
            />
            <span className="ss-muted small">Customers only see your city.</span>
          </label>
          <label className="ss-field">
            Years in the trade
            <input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} placeholder="8" />
          </label>
          <label className="ss-field">
            License number (optional)
            <input value={license} maxLength={LICENSE_MAX} onChange={(e) => setLicense(e.target.value)} placeholder="CA-123456" />
          </label>
          <label className="ss-field">
            About you (optional)
            <textarea
              className="ss-input"
              rows={3}
              maxLength={BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Licensed and insured. Same-day service, clean work, fair prices."
            />
          </label>
          <div className="ss-field">
            What you do best (pick up to {MAX_SPECIALTIES})
            <SpecialtyChips trade={trade} selected={specialties} onChange={setSpecialties} />
          </div>
        </div>
      ) : (
        <RatesFields trade={trade} draft={rates} onChange={setRates} />
      )}

      {(problem || error) && (
        <p className="ss-note" role="status">
          {problem || error}
        </p>
      )}
      <div className="ss-signup-actions">
        {step === 2 && (
          <button type="button" className="ss-btn ghost" onClick={() => setStep(1)}>
            <ChevronLeft size={16} /> Back
          </button>
        )}
        <button type="submit" className="ss-btn emerald" disabled={busy}>
          {step === 1 ? 'Next: your rates' : busy ? 'Creating…' : 'Create profile'}
        </button>
      </div>
    </form>
  );
}

export function RatesEditorSheet({ pro, onClose }: { pro: AreaContractorProfile; onClose: () => void }) {
  const [rates, setRates] = useState<RatesDraft>({
    callout: centsToInput(pro.callout_cents),
    hourly: centsToInput(pro.hourly_cents),
    range: pro.typical_range,
    items: pro.rate_items ?? [],
  });
  const [bio, setBio] = useState(pro.bio);
  const [specialties, setSpecialties] = useState<string[]>(pro.specialties);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save() {
    const issue = ratesProblem(rates);
    if (issue) return setProblem(issue);
    setBusy(true);
    setProblem('');
    try {
      await saveContractorProfile({
        ...pro,
        callout_cents: dollarsToCents(rates.callout),
        hourly_cents: dollarsToCents(rates.hourly),
        typical_range: rates.range.trim() || typicalRangeFor(dollarsToCents(rates.callout), dollarsToCents(rates.hourly)),
        rate_items: rates.items.map((i) => ({ ...i, label: i.label.trim() })),
        bio: bio.trim().slice(0, BIO_MAX),
        specialties: specialties.slice(0, MAX_SPECIALTIES),
      });
      onClose();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ss-overlay" role="dialog" aria-modal="true" aria-label="Edit rates and services">
      <div className="ss-sheet">
        <div className="ss-row">
          <h2 className="ss-sheet-title">Rates &amp; services</h2>
          <button type="button" className="ss-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <RatesFields trade={pro.trade} draft={rates} onChange={setRates} />
        <label className="ss-field">
          About you
          <textarea className="ss-input" rows={3} maxLength={BIO_MAX} value={bio} onChange={(e) => setBio(e.target.value)} />
        </label>
        <div className="ss-field">
          Specialties
          <SpecialtyChips trade={pro.trade} selected={specialties} onChange={setSpecialties} />
        </div>
        {problem && (
          <p className="ss-note" role="status">
            {problem}
          </p>
        )}
        <button type="button" className="ss-btn emerald" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save and publish'}
        </button>
      </div>
    </div>
  );
}
