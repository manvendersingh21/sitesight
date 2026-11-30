import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  customerSignInMethods,
  DEV_CONTRACTOR_ACCOUNTS,
  DEV_FIREBASE_PASSWORD,
  DEV_PIN,
  LOCAL_TEST_CUSTOMERS,
  resolveDevContractorLogin,
} from '../devAccounts';
import { buildNewContractorProfile, ownContractorIdForUid, SAMPLE_AREA_CONTRACTORS } from '../firestoreStore';

describe('developer PIN logins', () => {
  it('maps a handle and PIN 0000 to the seeded email', () => {
    const result = resolveDevContractorLogin('Leo', '0000');
    expect(result).toEqual({ ok: true, account: expect.objectContaining({ contractorId: 'crew_leo' }), email: 'leo@sitesight.app' });
  });

  it('accepts the full seeded email as the username', () => {
    const result = resolveDevContractorLogin(' marcus@SiteSight.app ', DEV_PIN);
    expect(result.ok && result.account.handle).toBe('marcus');
  });

  it('rejects a wrong PIN and an unknown handle', () => {
    expect(resolveDevContractorLogin('leo', '1234')).toEqual({ ok: false, error: 'Wrong PIN.' });
    expect(resolveDevContractorLogin('alex', DEV_PIN).ok).toBe(false);
    expect(resolveDevContractorLogin('someone@gmail.com', DEV_PIN).ok).toBe(false);
  });

  it('matches tools/dev-accounts.json and the seeded roster', () => {
    const contract = JSON.parse(readFileSync(resolve(__dirname, '../../../tools/dev-accounts.json'), 'utf8')) as {
      pin: string;
      firebasePassword: string;
      contractors: Array<{ handle: string; contractorId: string; name: string; trade: string }>;
      localTestCustomers: Array<{ handle: string; name: string }>;
    };
    expect(DEV_PIN).toBe(contract.pin);
    expect(DEV_FIREBASE_PASSWORD).toBe(contract.firebasePassword);
    expect(DEV_CONTRACTOR_ACCOUNTS).toEqual(contract.contractors);
    expect(LOCAL_TEST_CUSTOMERS).toEqual(contract.localTestCustomers);
    for (const acc of DEV_CONTRACTOR_ACCOUNTS) {
      const seeded = SAMPLE_AREA_CONTRACTORS.find((c) => c.id === acc.contractorId);
      expect(seeded?.email).toBe(`${acc.handle}@sitesight.app`);
      expect(seeded?.trade).toBe(acc.trade);
    }
  });

  it('only offers Google to customers when Firebase is configured', () => {
    expect(customerSignInMethods(true)).toEqual(['google']);
    expect(customerSignInMethods(false)).toEqual(['google', 'local_test']);
  });
});

describe('Google contractor profile', () => {
  it('creates an own pro_ profile, never a seeded crew id', () => {
    const profile = buildNewContractorProfile({
      uid: 'AbC123xyz789QQQ',
      email: 'Owner@Gmail.com ',
      name: ' Sam Rivera ',
      business_name: 'Rivera Plumbing',
      trade: 'plumbing',
      phone: '',
      neighborhood: 'Sunset',
    });
    expect(profile.id).toBe('pro_AbC123xyz789');
    expect(profile.id).toBe(ownContractorIdForUid('AbC123xyz789QQQ'));
    expect(SAMPLE_AREA_CONTRACTORS.some((c) => c.id === profile.id)).toBe(false);
    expect(profile).toMatchObject({
      email: 'owner@gmail.com',
      name: 'Sam Rivera',
      city: 'Sunset, San Francisco',
      rating: 0,
      review_count: 0,
      status: 'available',
      trade: 'plumbing',
    });
    expect(profile.callout_cents).toBeGreaterThan(0);
    expect(profile.hourly_cents).toBeGreaterThan(0);
  });
});
