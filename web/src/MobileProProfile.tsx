import { useState } from 'react';
import {
  Award,
  BadgeCheck,
  Bot,
  Cloud,
  Cpu,
  Camera,
  ChevronLeft,
  Clock,
  Droplets,
  Flame,
  ImagePlus,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plug,
  Star,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { addProPhoto, deleteProPhoto, type AreaContractorProfile, type ProPhoto } from './api';
import { encodeWorkPhoto } from './browserCapabilities';
import {
  firstName,
  formatRateItem,
  formatUsd,
  initials,
  PRO_PHOTO_CAPTION_MAX,
  PRO_PHOTO_EXAMPLES,
  PRO_PHOTO_MAX_CHARS,
  PRO_PHOTO_MAX_EDGE_PX,
  savedTokensNote,
  tradeLabel,
  type DailyTokenUsage,
} from './clientFlow';
import { useProPhotos, useTokenUsage } from './hooks/useSiteSightEffects';
import { RatesEditorSheet } from './MobileContractorProfileForms';
import type { ServiceType } from './hybrid';

const EXAMPLE_ICONS: Record<ServiceType, Array<typeof Zap>> = {
  electrical: [Zap, Plug, BadgeCheck],
  plumbing: [Droplets, Flame, Wrench],
  hvac: [Wrench, Flame, Clock],
};

function Stars({ rating }: { rating: number }) {
  const full = Math.round(rating);
  return (
    <span className="ss-stars" aria-label={`${rating.toFixed(1)} out of 5`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} size={14} className={i < full ? 'on' : ''} />
      ))}
    </span>
  );
}

const tokenFormat = new Intl.NumberFormat('en-US');

function UsageDay({ label, usage }: { label: string; usage: DailyTokenUsage }) {
  const runs = usage.cloud_runs + usage.on_device_runs;
  return (
    <article className="ss-usage-day" aria-label={`${label} AI usage`}>
      <h3>{label}</h3>
      <div className="ss-usage-row cloud">
        <Cloud size={15} />
        <span>Cloud tokens used</span>
        <strong>{tokenFormat.format(usage.cloud_tokens)}</strong>
      </div>
      <div className="ss-usage-row saved">
        <Cpu size={15} />
        <span>Saved on-device</span>
        <strong>{tokenFormat.format(usage.on_device_tokens)}</strong>
      </div>
      <p className="ss-usage-runs">
        {runs === 0
          ? 'No AI used.'
          : `${runs} AI ${runs === 1 ? 'task' : 'tasks'}: ${usage.cloud_runs} cloud · ${usage.on_device_runs} on-device`}
      </p>
      {runs > 0 && <p className="ss-usage-note">{savedTokensNote(usage)}</p>}
    </article>
  );
}

export function AiUsageCard({ contractorId }: { contractorId: string }) {
  const { today, yesterday } = useTokenUsage(contractorId);
  return (
    <section className="ss-profile-section" aria-label="AI usage">
      <h2>AI usage</h2>
      <div className="ss-usage-grid">
        <UsageDay label="Today" usage={today} />
        <UsageDay label="Yesterday" usage={yesterday} />
      </div>
      <p className="ss-muted small">
        Hybrid AI tries Gemini Nano on your device first; tokens it handles there are saved from the cloud. Voice calls are
        not included. Days are Pacific time.
      </p>
    </section>
  );
}

export function ProProfileScreen({
  pro,
  mode,
  onClose,
  onCall,
  onCallAi,
  onMessage,
}: {
  pro: AreaContractorProfile;
  mode: 'customer' | 'owner';
  onClose: () => void;
  onCall?: () => void;
  onCallAi?: () => void;
  onMessage?: () => void;
}) {
  const [reloadKey, setReloadKey] = useState(0);
  const { photos, loading } = useProPhotos(pro.id, reloadKey);
  const [viewing, setViewing] = useState<ProPhoto | null>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [editingRates, setEditingRates] = useState(false);
  const owner = mode === 'owner';
  const first = firstName(pro.name);

  async function upload() {
    if (!pending) return;
    setBusy(true);
    setNote('');
    try {
      const image = await encodeWorkPhoto(pending, PRO_PHOTO_MAX_EDGE_PX, PRO_PHOTO_MAX_CHARS);
      await addProPhoto({ contractor: pro, caption, image });
      setPending(null);
      setCaption('');
      setNote('Photo added. Customers can see it now.');
      setReloadKey((k) => k + 1);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : 'Could not add that photo.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(photo: ProPhoto) {
    setBusy(true);
    try {
      await deleteProPhoto(photo.id);
      setViewing(null);
      setReloadKey((k) => k + 1);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : 'Could not delete that photo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ss-profile" role="dialog" aria-modal="true" aria-label={`${pro.name} profile`}>
      <header className="ss-profile-bar">
        <button type="button" className="ss-icon-btn" aria-label="Back" onClick={onClose}>
          <ChevronLeft size={20} />
        </button>
        <strong>{owner ? 'My profile' : 'Profile'}</strong>
      </header>

      <div className="ss-profile-body">
        <section className={`ss-profile-hero trade-${pro.trade}`}>
          <div className={`ss-avatar xl trade-${pro.trade}`}>{initials(pro.name)}</div>
          <h1>{pro.name}</h1>
          <p className="ss-profile-biz">{pro.business_name}</p>
          <div className="ss-profile-tags">
            <span className={`ss-trade-chip trade-${pro.trade}`}>{tradeLabel(pro.trade)}</span>
            <span className="ss-profile-rating">
              <Stars rating={pro.rating} /> {pro.rating.toFixed(1)} · {pro.review_count} reviews
            </span>
          </div>
          <ul className="ss-profile-facts">
            <li>
              <MapPin size={14} /> {pro.city} · {pro.distance_miles.toFixed(1)} mi
            </li>
            <li>
              <Clock size={14} /> Usually there in {pro.eta_minutes} min
            </li>
            {pro.years_experience ? (
              <li>
                <Award size={14} /> {pro.years_experience} {pro.years_experience === 1 ? 'year' : 'years'} in the trade
              </li>
            ) : null}
            {pro.license_number && (
              <li>
                <BadgeCheck size={14} /> License {pro.license_number}
              </li>
            )}
          </ul>
        </section>

        {!owner && (
          <div className="ss-profile-actions">
            <button type="button" className="ss-btn emerald" onClick={onCall}>
              <Phone size={16} /> Call {first}
            </button>
            <button type="button" className="ss-btn violet" onClick={onCallAi}>
              <Bot size={16} /> Call their AI
            </button>
            <button type="button" className="ss-icon-btn sky" aria-label={`Message ${first}`} onClick={onMessage}>
              <MessageCircle size={18} />
            </button>
          </div>
        )}

        {owner && <AiUsageCard contractorId={pro.id} />}

        <section className="ss-profile-section" aria-label="Work photos">
          <h2>Work photos</h2>
          {owner && (
            <div className="ss-photo-add">
              <label className="ss-photo-drop compact">
                <Camera size={22} />
                <span>{pending ? pending.name || 'Photo ready' : 'Take or pick a work photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  aria-label="Work photo"
                  onChange={(e) => {
                    setPending(e.target.files?.[0] ?? null);
                    setNote('');
                  }}
                />
              </label>
              {pending && (
                <>
                  <input
                    className="ss-input"
                    value={caption}
                    maxLength={PRO_PHOTO_CAPTION_MAX}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Caption, e.g. 200A panel upgrade"
                    aria-label="Caption"
                  />
                  <button type="button" className="ss-btn emerald" disabled={busy} onClick={() => void upload()}>
                    <ImagePlus size={16} /> {busy ? 'Adding…' : 'Add work photo'}
                  </button>
                </>
              )}
            </div>
          )}
          {note && (
            <p className="ss-note" role="status">
              {note}
            </p>
          )}
          {photos.length > 0 ? (
            <div className="ss-gallery">
              {photos.map((photo, idx) => (
                <button
                  key={photo.id}
                  type="button"
                  className="ss-gallery-tile"
                  style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                  onClick={() => setViewing(photo)}
                >
                  <img src={photo.image_data} alt={photo.caption || `Work photo by ${first}`} loading="lazy" />
                  {photo.caption && <span>{photo.caption}</span>}
                </button>
              ))}
            </div>
          ) : (
            <>
              {loading && <p className="ss-muted">Loading photos…</p>}
              {!loading && owner && <p className="ss-muted">Add photos of your work so customers can see what you do.</p>}
              <div className="ss-gallery">
                {PRO_PHOTO_EXAMPLES[pro.trade].map((label, idx) => {
                  const Icon = EXAMPLE_ICONS[pro.trade][idx] ?? Wrench;
                  return (
                    <div
                      key={label}
                      className={`ss-gallery-tile example trade-${pro.trade}`}
                      style={{ animationDelay: `${idx * 60}ms` }}
                    >
                      <em>Example</em>
                      <Icon size={30} />
                      <span>{label}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {pro.bio && (
          <section className="ss-profile-section" aria-label="About">
            <h2>About</h2>
            <p>{pro.bio}</p>
          </section>
        )}

        {pro.specialties.length > 0 && (
          <section className="ss-profile-section" aria-label="Specialties">
            <h2>Specialties</h2>
            <div className="ss-chips wrap">
              {pro.specialties.map((s) => (
                <span key={s} className="ss-chip soft">
                  {s}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="ss-profile-section" aria-label="Rates">
          <div className="ss-row">
            <h2>{owner ? 'Rates & services' : 'Rates'}</h2>
            {owner && (
              <button type="button" className="ss-btn sky small" onClick={() => setEditingRates(true)}>
                <Pencil size={14} /> Edit
              </button>
            )}
          </div>
          <dl className="ss-rates">
            <div>
              <dt>Visit</dt>
              <dd>{formatUsd(pro.callout_cents)}</dd>
            </div>
            <div>
              <dt>Hourly</dt>
              <dd>{formatUsd(pro.hourly_cents)}</dd>
            </div>
            {pro.typical_range && (
              <div>
                <dt>Typical job</dt>
                <dd>{pro.typical_range}</dd>
              </div>
            )}
          </dl>
          {(pro.rate_items ?? []).length > 0 && (
            <ul className="ss-service-prices" aria-label="Services and prices">
              {(pro.rate_items ?? []).map((item) => (
                <li key={item.id}>
                  <span>{item.label}</span>
                  <strong>{formatRateItem(item)}</strong>
                </li>
              ))}
            </ul>
          )}
          {owner && (pro.rate_items ?? []).length === 0 && (
            <p className="ss-muted small">Add the services you offer with their prices so customers know what to expect.</p>
          )}
        </section>
      </div>
      {editingRates && <RatesEditorSheet pro={pro} onClose={() => setEditingRates(false)} />}

      {viewing && (
        <div className="ss-viewer" role="dialog" aria-modal="true" aria-label="Work photo">
          <button type="button" className="ss-icon-btn ss-viewer-close" aria-label="Close photo" onClick={() => setViewing(null)}>
            <X size={20} />
          </button>
          <img src={viewing.image_data} alt={viewing.caption || `Work photo by ${first}`} />
          {viewing.caption && <p>{viewing.caption}</p>}
          {owner && (
            <button type="button" className="ss-btn coral" disabled={busy} onClick={() => void remove(viewing)}>
              <Trash2 size={16} /> Delete photo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
