import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { Dashboard } from '../Dashboard';
import { CustomerPhoto } from '../CustomerPhoto';
import { ContactLinks, configuredPhone } from '../ContactLinks';
import * as api from '../api';
import * as firebase from '../firebase';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    subscribeRecords: vi.fn(),
    approveRecord: vi.fn(),
    markRequestSold: vi.fn(),
    fetchPhoto: vi.fn(),
    analyzePhoto: vi.fn(),
    seedDemoWorkspace: vi.fn(),
  };
});

vi.mock('../firebase', async () => {
  const actual = await vi.importActual<typeof import('../firebase')>('../firebase');
  return {
    ...actual,
    signInDevContractor: vi.fn(),
    signOutGoogle: vi.fn().mockResolvedValue(undefined),
    isFirebasePushConfigured: vi.fn(() => false),
  };
});

const created_at = '2026-11-20T00:00:00Z';
const request: api.ServiceRequest = {
  id: 'req_test_1',
  created_at,
  customer_name: 'Isolated test customer',
  phone: '123456789',
  service_type: 'hvac',
  description: 'Condenser fan humming',
  status: 'new',
  photo_available: true,
};
const quote: api.Quote = {
  id: 'quote_test_1',
  created_at,
  customer_name: 'Isolated quote customer',
  description: 'Replace dual run capacitor',
  status: 'draft',
  total_cents: 10000,
  labor_cents: 10000,
  currency: 'USD',
  parts: [],
  disclaimer: 'Draft estimate',
  estimate_source: 'firebase_ai_logic_hybrid',
};
const order: api.Order = {
  id: 'order_test_1',
  created_at,
  quote_id: quote.id,
  supplier: 'Isolated test supplier',
  status: 'draft',
  total_cents: null,
  currency: 'USD',
  items: [],
};

beforeEach(() => {
  vi.mocked(firebase.signInDevContractor).mockResolvedValue({
    user: {
      uid: 'dev_marcus',
      email: 'marcus@sitesight.app',
      displayName: 'Marcus Chen',
      isAnonymous: false,
    },
    idToken: 'dev-marcus-session',
    role: 'contractor',
    isDemo: true,
  });
  vi.mocked(api.subscribeRecords).mockImplementation((section, onData) => {
    const sync = { fromCache: false, hasPendingWrites: false };
    if (section === 'requests') onData([request], sync);
    else if (section === 'quotes') onData([quote], sync);
    else if (section === 'orders') onData([order], sync);
    else onData([], sync);
    return () => {};
  });
  vi.mocked(api.approveRecord).mockImplementation(async (section, id) => ({
    ...(section === 'quotes' ? quote : order),
    id,
    status: 'approved',
  }));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:private-photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

it('signs in with a developer PIN, streams Firestore sections, and approves quotes/orders', async () => {
  render(<Dashboard />);
  const user = userEvent.setup();
  const devForm = screen.getByRole('form', { name: 'Developer login' });
  await user.type(within(devForm).getByLabelText('Username'), 'marcus');
  await user.type(within(devForm).getByLabelText('PIN'), '0000');
  await user.click(within(devForm).getByRole('button', { name: /Sign in/ }));
  expect(firebase.signInDevContractor).toHaveBeenCalledWith('marcus', '0000');

  expect(await screen.findByText('Isolated test customer')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View attached photo' })).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Quotes' }));
  expect(await screen.findByText('Isolated quote customer')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Approve quote' }));
  await user.click(screen.getByRole('button', { name: 'Confirm approval' }));
  await waitFor(() => expect(api.approveRecord).toHaveBeenCalledWith('quotes', 'quote_test_1'));

  await user.click(screen.getByRole('button', { name: 'Orders' }));
  expect(await screen.findByText('Isolated test supplier')).toBeInTheDocument();
  expect(screen.getByText('Cost not confirmed')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Approve order' }));
  await user.click(screen.getByRole('button', { name: 'Confirm approval' }));
  await waitFor(() => expect(api.approveRecord).toHaveBeenCalledWith('orders', 'order_test_1'));

  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(screen.queryByText('Isolated test supplier')).not.toBeInTheDocument();
});

it('fetches photos from Firebase Storage and runs Gemini Multimodal diagnosis', async () => {
  vi.mocked(api.fetchPhoto).mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  vi.mocked(api.analyzePhoto).mockResolvedValue({
    equipment: 'Water heater',
    issue: 'Corroded T&P valve',
    uncertainty: 'Onsite test needed.',
    recommended_actions: ['Inspect relief valve'],
    review_required: true,
  });

  const { unmount } = render(<CustomerPhoto id="req_test_1" />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'View attached photo' }));
  expect(await screen.findByAltText('Customer’s attached service request photo')).toHaveAttribute('src', 'blob:private-photo');

  await user.click(screen.getByRole('button', { name: /Diagnose with Gemini Multimodal/ }));
  expect(await screen.findByText('Corroded T&P valve')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Hide photo' }));
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  unmount();
});

it('renders phone and SMS links only when VITE_BUSINESS_PHONE is valid E.164', () => {
  vi.stubEnv('VITE_BUSINESS_PHONE', '');
  const { container } = render(<ContactLinks />);
  expect(container).toBeEmptyDOMElement();
  expect(configuredPhone('call-me')).toBeNull();
  expect(configuredPhone('+12025550199')).toBe('+12025550199');
});
