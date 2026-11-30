import type { ServiceType } from './hybrid';

export const DEV_PIN = '0000';
export const DEV_FIREBASE_PASSWORD = 'SiteSight2026!';
export const DEV_EMAIL_DOMAIN = 'sitesight.app';

export type DevContractorAccount = {
  handle: string;
  contractorId: string;
  name: string;
  trade: ServiceType;
};

export type DevCustomerAccount = { handle: string; name: string };

export const DEV_CONTRACTOR_ACCOUNTS: DevContractorAccount[] = [
  { handle: 'marcus', contractorId: 'crew_marcus', name: 'Marcus Chen', trade: 'plumbing' },
  { handle: 'carlos', contractorId: 'crew_carlos', name: 'Carlos Ramirez', trade: 'plumbing' },
  { handle: 'leo', contractorId: 'crew_leo', name: 'Leo Gallagher', trade: 'plumbing' },
  { handle: 'elena', contractorId: 'crew_elena', name: 'Elena Morales', trade: 'hvac' },
  { handle: 'priya', contractorId: 'crew_priya', name: 'Priya Nair', trade: 'hvac' },
  { handle: 'samir', contractorId: 'crew_samir', name: 'Samir Haddad', trade: 'hvac' },
  { handle: 'devon', contractorId: 'crew_devon', name: 'Devon Brooks', trade: 'electrical' },
  { handle: 'hannah', contractorId: 'crew_hannah', name: 'Hannah Kim', trade: 'electrical' },
  { handle: 'andre', contractorId: 'crew_andre', name: 'Andre Washington', trade: 'electrical' },
];

export const LOCAL_TEST_CUSTOMERS: DevCustomerAccount[] = [
  { handle: 'alex', name: 'Alex Mercer' },
  { handle: 'maya', name: 'Maya Patel' },
];

export function devEmail(handle: string): string {
  return `${handle}@${DEV_EMAIL_DOMAIN}`;
}

export type DevLoginResult =
  | { ok: true; account: DevContractorAccount; email: string }
  | { ok: false; error: string };

export function resolveDevContractorLogin(handleOrEmail: string, pin: string): DevLoginResult {
  const raw = handleOrEmail.trim().toLowerCase();
  const handle = raw.endsWith(`@${DEV_EMAIL_DOMAIN}`) ? raw.slice(0, -(DEV_EMAIL_DOMAIN.length + 1)) : raw;
  const account = DEV_CONTRACTOR_ACCOUNTS.find((a) => a.handle === handle);
  if (!account) return { ok: false, error: `No test contractor called "${handleOrEmail.trim()}".` };
  if (pin.trim() !== DEV_PIN) return { ok: false, error: 'Wrong PIN.' };
  return { ok: true, account, email: devEmail(account.handle) };
}

export type CustomerSignInMethod = 'google' | 'local_test';

export function customerSignInMethods(firebaseConfigured: boolean): CustomerSignInMethod[] {
  return firebaseConfigured ? ['google'] : ['google', 'local_test'];
}
