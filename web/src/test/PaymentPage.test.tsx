import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api';
import { buildQuoteTierOptions, PaymentPage } from '../PaymentPage';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    getQuote: vi.fn(),
    confirmGooglePayQuote: vi.fn(),
  };
});

type PaymentsClientCtor = NonNullable<NonNullable<NonNullable<Window['google']>['payments']>['api']>['PaymentsClient'];

function installMockGooglePay(cardNetwork = 'VISA') {
  const loadPaymentData = vi.fn().mockResolvedValue({ paymentMethodData: { info: { cardNetwork } } });
  const isReadyToPay = vi.fn().mockResolvedValue({ result: true });
  class MockPaymentsClient {
    isReadyToPay = isReadyToPay;
    loadPaymentData = loadPaymentData;
  }
  window.google = { payments: { api: { PaymentsClient: MockPaymentsClient as unknown as PaymentsClientCtor } } };
  return { loadPaymentData, isReadyToPay };
}

beforeEach(() => {
  document.getElementById('google-pay-js')?.remove();
  delete window.google;
  vi.mocked(api.confirmGooglePayQuote).mockClear();
  vi.mocked(api.getQuote).mockResolvedValue({
    id: 'quote_123',
    created_at: '2026-11-20T00:00:00Z',
    customer_name: 'Maya Patel',
    description: 'Capacitor replacement',
    status: 'approved',
    total_cents: 33500,
    labor_cents: 29000,
    currency: 'USD',
    disclaimer: 'Approved quote',
    estimate_source: 'firebase_ai_logic_hybrid',
    parts: [],
  });
  vi.mocked(api.confirmGooglePayQuote).mockResolvedValue({
    id: 'quote_123',
    created_at: '2026-11-20T00:00:00Z',
    customer_name: 'Maya Patel',
    description: 'Capacitor replacement',
    status: 'paid',
    total_cents: 33500,
    labor_cents: 29000,
    currency: 'USD',
    disclaimer: 'Approved quote',
    estimate_source: 'firebase_ai_logic_hybrid',
    parts: [],
  });
});

describe('Google Pay TEST checkout & Firestore confirmation', () => {
  it('never claims a Google Pay authorization when pay.js is unavailable and offers a labeled demo settlement', async () => {
    render(<PaymentPage quoteId="quote_123" />);
    expect(await screen.findByText('$335.00')).toBeInTheDocument();

    const script = document.getElementById('google-pay-js') as HTMLScriptElement | null;
    expect(script?.src).toBe('https://pay.google.com/gp/p/js/pay.js');
    script?.onerror?.(new Event('error'));

    expect(await screen.findByTestId('google-pay-unavailable')).toBeInTheDocument();
    expect(screen.getByTestId('google-pay-button')).toBeDisabled();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Demo Offline Settlement \(Google Pay script unavailable\)/ }));

    await waitFor(() =>
      expect(api.confirmGooglePayQuote).toHaveBeenCalledWith('quote_123', 'NONE', undefined, 'demo_offline_settlement'),
    );
    expect(await screen.findByText('DEMO OFFLINE SETTLEMENT RECORDED')).toBeInTheDocument();
    expect(screen.queryByText('GOOGLE PAY TEST CONFIRMED')).not.toBeInTheDocument();
  });

  it('opens the real Google Pay TEST sheet and records the returned card network', async () => {
    const { loadPaymentData } = installMockGooglePay('MASTERCARD');
    render(<PaymentPage quoteId="quote_123" />);
    expect(await screen.findByText('$335.00')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('google-pay-button')).toBeEnabled());

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Pay with Google Pay \(TEST\)/ }));

    await waitFor(() => expect(loadPaymentData).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(api.confirmGooglePayQuote).toHaveBeenCalledWith('quote_123', 'MASTERCARD', undefined, 'google_pay_test'),
    );
    expect(await screen.findByText('GOOGLE PAY TEST CONFIRMED')).toBeInTheDocument();
  });

  it('renders return state confirmation cleanly', () => {
    render(<PaymentPage state="success" quoteId="quote_123" />);
    expect(screen.getByRole('heading', { name: 'Thank you.' })).toBeInTheDocument();
  });

  it('switches between Good (Repair), Better (Preventative Bundle), and Best (Full Upgrade) tiers before Google Pay TEST', async () => {
    vi.mocked(api.confirmGooglePayQuote).mockResolvedValueOnce({
      id: 'quote_123',
      created_at: '2026-11-20T00:00:00Z',
      customer_name: 'Maya Patel',
      description: 'Capacitor replacement',
      status: 'paid',
      total_cents: 46900,
      labor_cents: 29000,
      currency: 'USD',
      disclaimer: 'Approved quote',
      estimate_source: 'firebase_ai_logic_hybrid',
      parts: [],
      selected_tier: 'better',
      selected_tier_label: 'Better: Preventative Bundle',
    });

    installMockGooglePay('VISA');
    render(<PaymentPage quoteId="quote_123" />);
    expect(await screen.findByText('$335.00')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('google-pay-button')).toBeEnabled());

    const goodRadio = screen.getByRole('radio', { name: /Good.*Repair/i });
    const betterRadio = screen.getByRole('radio', { name: /Better.*Preventative Bundle/i });
    const bestRadio = screen.getByRole('radio', { name: /Best.*Full Upgrade/i });
    expect(goodRadio).toBeChecked();

    const user = userEvent.setup();
    await user.click(bestRadio);
    expect(bestRadio).toBeChecked();
    expect(screen.getByText('Best: Full Upgrade')).toBeInTheDocument();
    expect(screen.getByText('$670.00')).toBeInTheDocument();

    await user.click(betterRadio);
    expect(betterRadio).toBeChecked();
    expect(screen.getByText('Better: Preventative Bundle')).toBeInTheDocument();
    expect(screen.getByText('$469.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Pay with Google Pay \(TEST\)/ }));

    await waitFor(() =>
      expect(api.confirmGooglePayQuote).toHaveBeenCalledWith(
        'quote_123',
        'VISA',
        {
          tier: 'better',
          tier_label: 'Better: Preventative Bundle',
          total_cents: 46900,
        },
        'google_pay_test',
      ),
    );
    expect(await screen.findByText('GOOGLE PAY TEST CONFIRMED')).toBeInTheDocument();
    expect(screen.getByText('Better: Preventative Bundle')).toBeInTheDocument();
  });

  it('passes upgraded Best (Full Upgrade) totalPrice to Google Pay PaymentsClient in TEST mode and hides selector on draft quotes', async () => {
    document.getElementById('google-pay-js')?.remove();
    const loadPaymentData = vi.fn().mockResolvedValue({
      paymentMethodData: { info: { cardNetwork: 'VISA' } },
    });
    const isReadyToPay = vi.fn().mockResolvedValue({ result: true });
    class MockPaymentsClient {
      isReadyToPay = isReadyToPay;
      loadPaymentData = loadPaymentData;
    }
    window.google = {
      payments: {
        api: {
          PaymentsClient: MockPaymentsClient as unknown as NonNullable<
            NonNullable<NonNullable<Window['google']>['payments']>['api']
          >['PaymentsClient'],
        },
      },
    };

    const { unmount } = render(<PaymentPage quoteId="quote_123" />);
    expect(await screen.findByText('$335.00')).toBeInTheDocument();

    const script = document.getElementById('google-pay-js') as HTMLScriptElement | null;
    script?.onload?.(new Event('load'));
    await waitFor(() => expect(isReadyToPay).toHaveBeenCalled());

    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: /Best.*Full Upgrade/i }));
    await user.click(screen.getByRole('button', { name: /Pay with Google Pay \(TEST\)/ }));

    await waitFor(() =>
      expect(loadPaymentData).toHaveBeenCalledWith(
        expect.objectContaining({
          transactionInfo: expect.objectContaining({
            totalPrice: '670.00',
            currencyCode: 'USD',
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(api.confirmGooglePayQuote).toHaveBeenCalledWith(
        'quote_123',
        'VISA',
        {
          tier: 'best',
          tier_label: 'Best: Full Upgrade',
          total_cents: 67000,
        },
        'google_pay_test',
      ),
    );
    unmount();

    // Draft quotes do not display approved Good/Better/Best upgrade tiers
    vi.mocked(api.getQuote).mockResolvedValueOnce({
      id: 'quote_draft',
      created_at: '2026-11-20T00:00:00Z',
      customer_name: 'Draft Customer',
      description: 'Pending review',
      status: 'draft',
      total_cents: 21000,
      labor_cents: 21000,
      currency: 'USD',
      disclaimer: 'Draft quote',
      estimate_source: 'firebase_ai_logic_hybrid',
      parts: [],
    });
    render(<PaymentPage quoteId="quote_draft" />);
    expect(await screen.findByText('$210.00')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /Good Better Best service tier options/i })).not.toBeInTheDocument();

    // Trade-specific tier builder guarantees strictly increasing totals
    const plumbingTiers = buildQuoteTierOptions({
      id: 'q_plm',
      created_at: '2026-11-20T00:00:00Z',
      customer_name: 'Carlos Ramirez',
      description: 'T&P valve',
      service_type: 'plumbing',
      status: 'approved',
      total_cents: 25000,
      labor_cents: 20000,
      currency: 'USD',
      disclaimer: 'Approved',
      estimate_source: 'firebase_ai_logic_hybrid',
      parts: [],
    });
    expect(plumbingTiers.map((t) => t.title)).toEqual(['Repair', 'Preventative Bundle', 'Full Upgrade']);
    expect(plumbingTiers[0]!.totalCents).toBeLessThan(plumbingTiers[1]!.totalCents);
    expect(plumbingTiers[1]!.totalCents).toBeLessThan(plumbingTiers[2]!.totalCents);
  });
});
