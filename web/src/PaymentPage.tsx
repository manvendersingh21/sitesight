import { useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, CreditCard, LoaderCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { confirmGooglePayQuote, errorMessage, type Quote, type QuoteSettlementMethod, type QuoteTierId } from './api';
import { usePaymentPageEffects, type GooglePayStatus } from './hooks/useSiteSightEffects';

type Props = { quoteId?: string; state?: 'success' | 'cancel' };

export type QuoteTierOption = {
  id: QuoteTierId;
  badge: 'Good' | 'Better' | 'Best';
  title: 'Repair' | 'Preventative Bundle' | 'Full Upgrade';
  recommended?: boolean;
  totalCents: number;
  deltaCents: number;
  summary: string;
  perks: string[];
};

export function buildQuoteTierOptions(quote: Quote): QuoteTierOption[] {
  const baseCents = Math.max(0, Math.round(quote.total_cents));
  const betterTotal = Math.max(baseCents + 9500, Math.round(baseCents * 1.4));
  const bestTotal = Math.max(baseCents + 24000, baseCents * 2);

  const copyByTrade =
    quote.service_type === 'hvac'
      ? {
          goodSummary: 'Targeted repair for your approved HVAC scope.',
          goodPerks: ['Approved repair scope & amp-draw verification', '90-day parts & labor warranty'],
          betterSummary: 'Approved repair plus condenser coil clean, contactor check & tune-up.',
          betterPerks: ['Everything in Repair + seasonal tune-up bundle', '1-year priority seasonal warranty'],
          bestSummary: 'Complete high-efficiency component upgrade with HVAC surge protection.',
          bestPerks: ['Full high-efficiency upgrade + surge guard', '3-year parts, labor & priority dispatch'],
        }
      : quote.service_type === 'plumbing'
        ? {
            goodSummary: 'Targeted repair for your approved plumbing scope.',
            goodPerks: ['Approved leak/valve repair & pressure test', '90-day parts & labor warranty'],
            betterSummary: 'Approved repair plus braided shutoff valves, T&P/anode flush & pressure check.',
            betterPerks: ['Everything in Repair + preventative valve & flush bundle', '1-year priority leak-free warranty'],
            bestSummary: 'Full fixture/unit upgrade with smart automatic leak shutoff protection.',
            bestPerks: ['Full high-efficiency upgrade + smart leak sensor', '3-year parts, labor & emergency dispatch'],
          }
        : {
            goodSummary: 'Targeted repair for your contractor-approved scope.',
            goodPerks: ['Approved repair scope & safety load verification', '90-day parts & labor warranty'],
            betterSummary: 'Approved repair plus preventative wear-part tune-up & safety bundle.',
            betterPerks: ['Everything in Repair + preventative safety bundle', '1-year priority workmanship warranty'],
            bestSummary: 'Complete high-efficiency upgrade with whole-system surge & safety protection.',
            bestPerks: ['Full equipment/circuit upgrade + surge protection', '3-year parts, labor & priority dispatch'],
          };

  return [
    {
      id: 'good',
      badge: 'Good',
      title: 'Repair',
      totalCents: baseCents,
      deltaCents: 0,
      summary: copyByTrade.goodSummary,
      perks: copyByTrade.goodPerks,
    },
    {
      id: 'better',
      badge: 'Better',
      title: 'Preventative Bundle',
      recommended: true,
      totalCents: betterTotal,
      deltaCents: betterTotal - baseCents,
      summary: copyByTrade.betterSummary,
      perks: copyByTrade.betterPerks,
    },
    {
      id: 'best',
      badge: 'Best',
      title: 'Full Upgrade',
      totalCents: bestTotal,
      deltaCents: bestTotal - baseCents,
      summary: copyByTrade.bestSummary,
      perks: copyByTrade.bestPerks,
    },
  ];
}

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export function PaymentPage({ quoteId, state }: Props) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [selectedTier, setSelectedTier] = useState<QuoteTierId>('good');
  const [pending, setPending] = useState(false);
  const [paidQuote, setPaidQuote] = useState<Quote | null>(null);
  const [error, setError] = useState('');
  const [gpayStatus, setGpayStatus] = useState<GooglePayStatus>('loading');
  const [settledBy, setSettledBy] = useState<QuoteSettlementMethod>('google_pay_test');
  const locked = useRef(false);

  const isApproved = quote?.status === 'approved';
  const tierOptions = quote && isApproved ? buildQuoteTierOptions(quote) : [];
  const activeTier = tierOptions.find((option) => option.id === selectedTier) ?? tierOptions[0] ?? null;
  const effectiveTotalCents = activeTier ? activeTier.totalCents : (quote?.total_cents ?? 18500);

  usePaymentPageEffects({
    quoteId,
    state,
    setSelectedTier,
    setQuote,
    setGpayStatus,
  });

  async function settleQuote(method: QuoteSettlementMethod) {
    if (!quoteId || locked.current) return;
    locked.current = true;
    setPending(true);
    setError('');
    try {
      let cardNetwork = 'NONE';
      if (method === 'google_pay_test') {
        const Client = window.google?.payments?.api?.PaymentsClient;
        if (!Client || gpayStatus !== 'ready') {
          throw new Error('Google Pay is not available in this browser right now.');
        }
        const client = new Client({ environment: 'TEST' });
        const totalDollars = (effectiveTotalCents / 100).toFixed(2);
        const paymentData = await client.loadPaymentData({
          apiVersion: 2,
          apiVersionMinor: 0,
          allowedPaymentMethods: [
            {
              type: 'CARD',
              parameters: {
                allowedAuthMethods: ['PAN_ONLY', 'CRYPTOGRAM_3DS'],
                allowedCardNetworks: ['MASTERCARD', 'VISA', 'AMEX'],
              },
              tokenizationSpecification: {
                type: 'PAYMENT_GATEWAY',
                parameters: {
                  gateway: 'example',
                  gatewayMerchantId: 'exampleGatewayMerchantId',
                },
              },
            },
          ],
          merchantInfo: {
            merchantName: String(import.meta.env.VITE_GOOGLE_PAY_MERCHANT_NAME || 'SiteSight Home Services'),
          },
          transactionInfo: {
            totalPriceStatus: 'FINAL',
            totalPrice: totalDollars,
            currencyCode: 'USD',
            countryCode: 'US',
          },
        });
        cardNetwork = paymentData.paymentMethodData?.info?.cardNetwork || 'CARD';
      }

      const selection =
        activeTier && activeTier.id !== 'good'
          ? {
              tier: activeTier.id,
              tier_label: `${activeTier.badge}: ${activeTier.title}`,
              total_cents: activeTier.totalCents,
            }
          : undefined;
      const updated = await confirmGooglePayQuote(quoteId, cardNetwork, selection, method);
      setSettledBy(method);
      setPaidQuote(updated);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  if (state === 'success' || paidQuote) {
    return (
      <main className="login-layout">
        <section className="login-card request-success" aria-labelledby="payment-title">
          <div className="success-icon">
            <CheckCircle2 size={36} />
          </div>
          <p className="eyebrow">
            {settledBy === 'google_pay_test' ? 'GOOGLE PAY TEST CONFIRMED' : 'DEMO OFFLINE SETTLEMENT RECORDED'}
          </p>
          <h1 id="payment-title">Thank you.</h1>
          <p>
            {settledBy === 'google_pay_test'
              ? 'Your Google Pay TEST authorization was recorded in Cloud Firestore for quote '
              : 'Google Pay was not used and nothing was charged. A demo offline settlement was recorded in Cloud Firestore for quote '}
            <strong>{paidQuote?.id || quoteId}</strong>.
          </p>
          {paidQuote?.selected_tier_label && (
            <p className="small" style={{ marginTop: 10 }}>
              Authorized option: <strong>{paidQuote.selected_tier_label}</strong> ({money(paidQuote.total_cents)})
            </p>
          )}
          <a className="button secondary submit" href="/">
            Return to SiteSight <ArrowRight size={17} />
          </a>
        </section>
      </main>
    );
  }

  if (state === 'cancel') {
    return (
      <main className="login-layout">
        <section className="login-card" aria-labelledby="payment-title">
          <p className="eyebrow">PAYMENT NOT COMPLETED</p>
          <h1 id="payment-title">No problem.</h1>
          <p>Your quote is still available in Cloud Firestore whenever you’re ready.</p>
          <a className="button secondary submit" href="/">
            Return to SiteSight <ArrowRight size={17} />
          </a>
        </section>
      </main>
    );
  }

  return (
    <main className="login-layout">
      <section className="login-card payment-card" aria-labelledby="payment-title" aria-busy={pending}>
        <p className="eyebrow">GOOGLE PAY · TEST ENVIRONMENT</p>
        <h1 id="payment-title">Your quote is ready.</h1>
        <p>
          Review your contractor-approved Cloud Firestore quote total and authorize with Google Pay (TEST mode).
        </p>
        {quote && isApproved && tierOptions.length > 0 && (
          <fieldset className="tier-selector" aria-label="Good Better Best service tier options" disabled={pending}>
            <legend className="tier-legend">
              <Sparkles size={13} /> GOOD / BETTER / BEST · CHOOSE YOUR SERVICE TIER
            </legend>
            <div className="tier-grid">
              {tierOptions.map((option) => {
                const checked = selectedTier === option.id;
                const priceLabel =
                  option.deltaCents === 0
                    ? `${money(option.totalCents)} · Base quote`
                    : `${money(option.totalCents)} (+${money(option.deltaCents)})`;
                return (
                  <label key={option.id} className={`tier-card ${checked ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="quote_tier"
                      value={option.id}
                      checked={checked}
                      onChange={() => setSelectedTier(option.id)}
                    />
                    <div className="tier-card-top">
                      <span className={`tier-pill ${option.recommended ? 'recommended' : ''}`}>
                        {option.badge}
                        {option.recommended ? ' · Popular' : ''}
                      </span>
                      <span className="tier-price">{priceLabel}</span>
                    </div>
                    <strong className="tier-title">{option.title}</strong>
                    <span className="tier-summary">{option.summary}</span>
                    <ul className="tier-perks">
                      {option.perks.map((perk) => (
                        <li key={perk}>
                          <Check size={12} /> {perk}
                        </li>
                      ))}
                    </ul>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {quote && (
          <dl className="receipt">
            <div>
              <dt>Customer</dt>
              <dd>{quote.customer_name}</dd>
            </div>
            {activeTier && (
              <div>
                <dt>Selected tier</dt>
                <dd>{`${activeTier.badge}: ${activeTier.title}`}</dd>
              </div>
            )}
            <div>
              <dt>Quote total</dt>
              <dd>{money(effectiveTotalCents)}</dd>
            </div>
          </dl>
        )}
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        <button
          type="button"
          className="button primary submit"
          data-testid="google-pay-button"
          onClick={() => void settleQuote('google_pay_test')}
          disabled={pending || !quoteId || gpayStatus !== 'ready'}
        >
          {pending ? (
            <>
              <LoaderCircle className="spin" size={18} /> Authorizing Google Pay TEST…
            </>
          ) : gpayStatus === 'loading' ? (
            <>
              <LoaderCircle className="spin" size={18} /> Loading Google Pay…
            </>
          ) : (
            <>
              <CreditCard size={18} /> Pay with Google Pay (TEST) <ArrowRight size={18} />
            </>
          )}
        </button>
        {gpayStatus === 'unavailable' && (
          <div className="notice" role="status" data-testid="google-pay-unavailable">
            <p className="small">
              Google Pay could not load here (pay.js blocked, offline, or this browser has no Google Pay support).
              Nothing will be charged.
            </p>
            <button
              type="button"
              className="button secondary small-button"
              data-testid="demo-offline-settlement"
              disabled={pending || !quoteId}
              onClick={() => void settleQuote('demo_offline_settlement')}
            >
              Demo Offline Settlement (Google Pay script unavailable)
            </button>
          </div>
        )}
        <p className="form-note">
          <ShieldCheck size={15} /> Uses Google Pay TEST tokenization and Cloud Firestore status updates.
        </p>
      </section>
    </main>
  );
}
