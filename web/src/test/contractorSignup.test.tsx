import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import contract from '../../../tools/client-flow-contract.json';
import {
  cityFromAddress,
  formatRateItem,
  parseRateItems,
  SERVICE_SUGGESTIONS,
  SPECIALTY_SUGGESTIONS,
  TRADE_DEFAULT_RATES,
  typicalRangeFor,
  validateRateItems,
} from '../clientFlow';
import { buildNewContractorProfile } from '../firestoreStore';
import { ContractorSignupForm } from '../MobileContractorProfileForms';

describe('contractor rates', () => {
  it('matches the shared contract', () => {
    const spec = contract.contractor_profile;
    expect(SERVICE_SUGGESTIONS).toEqual(spec.service_suggestions);
    expect(SPECIALTY_SUGGESTIONS).toEqual(spec.specialty_suggestions);
    expect(
      Object.fromEntries(Object.entries(TRADE_DEFAULT_RATES).map(([k, v]) => [k, { callout: v.callout, hourly: v.hourly }])),
    ).toEqual(spec.signup.trade_default_rates_cents);
    expect(spec.rate_items.max).toBe(12);
  });

  it('formats prices the way customers read them', () => {
    expect(formatRateItem({ price_cents: 12000, unit: 'flat' })).toBe('$120');
    expect(formatRateItem({ price_cents: 9500, unit: 'per_hour' })).toBe('$95/hr');
    expect(formatRateItem({ price_cents: 65000, unit: 'starting_at' })).toBe('from $650');
    expect(formatRateItem({ price_cents: 180000, unit: 'starting_at' })).toBe('from $1,800');
    expect(formatRateItem({ price_cents: 12950, unit: 'flat' })).toBe('$129.50');
    expect(typicalRangeFor(9900, 15500)).toBe('$254–$409');
  });

  it('drops bad rate items and caps the list', () => {
    const raw = [
      { id: 'a', label: 'Good', price_cents: 100, unit: 'flat' },
      { label: '', price_cents: 100, unit: 'flat' },
      { label: 'Negative', price_cents: -5, unit: 'flat' },
      { label: 'Odd unit', price_cents: 200, unit: 'weird' },
      ...Array.from({ length: 20 }, (_, i) => ({ label: `S${i}`, price_cents: 1, unit: 'per_hour' })),
    ];
    const items = parseRateItems(raw);
    expect(items).toHaveLength(12);
    expect(items[0]).toEqual({ id: 'a', label: 'Good', price_cents: 100, unit: 'flat' });
    expect(items[1].unit).toBe('flat');
    expect(validateRateItems([{ id: 'x', label: ' ', price_cents: 1, unit: 'flat' }])).toContain('name');
  });

  it('builds a complete new profile from the sign-up answers', () => {
    const p = buildNewContractorProfile({
      uid: 'abcDEF123456789xyz',
      email: 'Pat@Example.com',
      name: 'Pat Lee',
      business_name: 'Pat Plumbing',
      trade: 'plumbing',
      phone: '',
      neighborhood: 'Sunset',
      years_experience: 12,
      license_number: 'CA-1',
      bio: '',
      specialties: ['Leak repair'],
      callout_cents: 8000,
      hourly_cents: 12000,
      typical_range: '',
      rate_items: [{ id: 'r1', label: 'Drain clearing', price_cents: 15000, unit: 'flat' }],
    });
    expect(p.id).toBe('pro_abcDEF123456');
    expect(p.city).toBe('Sunset, San Francisco');
    expect(p.bio).toBe('Plumbing pro serving Sunset, San Francisco.');
    expect(p.typical_range).toBe('$200–$320');
    expect(p.years_experience).toBe(12);
    expect(p.rate_items).toHaveLength(1);
    expect(p.phone).toBe('');
  });
});

describe('business address', () => {
  it('shows customers only the city', () => {
    for (const { address, city } of contract.contractor_profile.city_from_address_examples) {
      expect(cityFromAddress(address)).toBe(city);
    }
    const p = buildNewContractorProfile({
      uid: 'u123456789012345',
      email: 'a@b.co',
      name: 'A',
      business_name: 'B',
      trade: 'hvac',
      phone: '',
      neighborhood: '',
      address: '2415 Valencia St, San Francisco, CA 94110',
    });
    expect(p.city).toBe('San Francisco, CA');
    expect(p.street_address).toBe('2415 Valencia St, San Francisco, CA 94110');
  });
});

describe('ContractorSignupForm', () => {
  it('asks about the contractor, then their rates, and submits both', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ContractorSignupForm email="pat@example.com" initialName="Pat Lee" busy={false} error="" onSubmit={onSubmit} />);

    await user.click(screen.getByRole('button', { name: 'Next: your rates' }));
    expect(screen.getByRole('status')).toHaveTextContent('business name');

    await user.type(screen.getByLabelText('Business name'), 'Bay Spark Electrical');
    await user.click(screen.getByRole('button', { name: 'Next: your rates' }));
    expect(screen.getByRole('status')).toHaveTextContent('business address');
    await user.type(screen.getByLabelText(/Business address/), '2415 Valencia St, San Francisco, CA 94110');
    await user.click(screen.getByRole('button', { name: 'Electrical' }));
    await user.type(screen.getByLabelText('Years in the trade'), '9');
    await user.click(screen.getByRole('button', { name: /EV chargers/ }));
    await user.click(screen.getByRole('button', { name: 'Next: your rates' }));

    expect(screen.getByLabelText('Visit fee ($)')).toHaveValue('99');
    expect(screen.getByLabelText('Hourly rate ($)')).toHaveValue('155');
    await user.click(screen.getByRole('button', { name: /EV charger install · from \$650/ }));
    await user.clear(screen.getByLabelText('Visit fee ($)'));
    await user.type(screen.getByLabelText('Visit fee ($)'), '89');
    await user.click(screen.getByRole('button', { name: 'Create profile' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const input = onSubmit.mock.calls[0][0];
    expect(input).toMatchObject({
      name: 'Pat Lee',
      business_name: 'Bay Spark Electrical',
      trade: 'electrical',
      years_experience: 9,
      address: '2415 Valencia St, San Francisco, CA 94110',
      specialties: ['EV chargers'],
      callout_cents: 8900,
      hourly_cents: 15500,
    });
    expect(input.rate_items).toEqual([expect.objectContaining({ label: 'EV charger install', price_cents: 65000, unit: 'starting_at' })]);
  });
});
