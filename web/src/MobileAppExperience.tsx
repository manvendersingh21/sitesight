import { useState, type FormEvent } from 'react';
import { ArrowLeft, Briefcase, Search } from 'lucide-react';
import {
  createContractorProfile,
  errorMessage,
  findOwnContractorProfile,
  resolveAccountBinding,
  SAMPLE_AREA_CONTRACTORS,
  type AreaContractorProfile,
  type NewContractorInput,
} from './api';
import { Brand } from './App';
import { AuroraBackdrop } from './AuroraBackdrop';
import { isInstalledApp } from './browserCapabilities';
import { ContractorSignupForm } from './MobileContractorProfileForms';
import { unlockCallAudio } from './callAudio';
import {
  isFirebaseConfigured,
  signInDemoRole,
  signInDevContractor,
  signInWithGoogle,
  signOutGoogle,
  type GoogleSession,
} from './firebase';
import {
  customerSignInMethods,
  DEV_CONTRACTOR_ACCOUNTS,
  DEV_PIN,
  devEmail,
  LOCAL_TEST_CUSTOMERS,
} from './devAccounts';
import { GoogleButton } from './GoogleButton';
import { useAreaContractorsEffect, useGoogleRedirectResult, useScrollToTopOnChange } from './hooks/useSiteSightEffects';
import { ContractorMobileApp } from './MobileContractorApp';
import { CustomerMobileApp } from './MobileCustomerApp';
import './mobile.css';

type AppRole = 'customer' | 'contractor';

type MobileAppProps = {
  onSwitchToDesktopWebsite?: () => void;
  initialRole?: AppRole;
  onExitToWebsite?: () => void;
};

export function MobileAppExperience({ onSwitchToDesktopWebsite, initialRole, onExitToWebsite }: MobileAppProps) {
  const [role, setRole] = useState<AppRole | null>(initialRole ?? null);
  const [signedInUser, setSignedInUser] = useState<{
    name: string;
    email: string;
    contractorId: string;
  } | null>(null);
  const [devHandle, setDevHandle] = useState('');
  const [devPin, setDevPin] = useState('');
  const [onboarding, setOnboarding] = useState<{ uid: string; email: string; name: string } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [demoNotice, setDemoNotice] = useState('');

  const [contractors, setContractors] = useState<AreaContractorProfile[]>(SAMPLE_AREA_CONTRACTORS);
  useAreaContractorsEffect(setContractors);
  useScrollToTopOnChange(`${role ?? 'none'}|${signedInUser ? 'in' : 'out'}`);
  useGoogleRedirectResult({
    onSession: (session) => {
      setRole(session.role);
      void runAuth(() => finishGoogleSession(session));
    },
    onError: setAuthError,
  });

  const customerMethods = customerSignInMethods(isFirebaseConfigured());

  function pickRole(nextRole: AppRole) {
    unlockCallAudio();
    setRole(nextRole);
    setAuthError('');
    setDevHandle('');
    setDevPin('');
    setOnboarding(null);
  }

  async function runAuth(task: () => Promise<void>) {
    setAuthBusy(true);
    setAuthError('');
    try {
      await task();
    } catch (cause) {
      setAuthError(errorMessage(cause));
    } finally {
      setAuthBusy(false);
    }
  }

  async function completeBindingSession(
    nextRole: AppRole,
    email: string,
    nameValue = '',
    roster: AreaContractorProfile[] = contractors,
  ) {
    const binding = await resolveAccountBinding({
      email,
      displayName: nameValue,
      role: nextRole,
      contractors: roster,
    });
    setSignedInUser({
      name: nextRole === 'contractor' ? binding.contractor_name || binding.display_name : binding.display_name,
      email: binding.email,
      contractorId: binding.contractor_id || SAMPLE_AREA_CONTRACTORS[0].id,
    });
  }

  function enterOwnContractorProfile(profile: AreaContractorProfile) {
    setContractors((prev) => (prev.some((c) => c.id === profile.id) ? prev : [...prev, profile]));
    setSignedInUser({ name: profile.name, email: profile.email, contractorId: profile.id });
  }

  async function finishGoogleSession(session: GoogleSession) {
    const email = (session.user.email || '').trim().toLowerCase();
    if (!email) throw new Error('Your Google account did not share an email address.');
    const displayName = session.user.displayName || '';
    if (session.role === 'customer') {
      await completeBindingSession('customer', email, displayName);
      return;
    }
    const existing = await findOwnContractorProfile(session.user.uid);
    if (existing) {
      enterOwnContractorProfile(existing);
      return;
    }
    setOnboarding({ uid: session.user.uid, email, name: displayName });
  }

  function continueWithGoogle() {
    unlockCallAudio();
    if (!role) return;
    const currentRole = role;
    void runAuth(async () => finishGoogleSession(await signInWithGoogle(currentRole)));
  }

  function devContractorLogin(handle: string, pin: string) {
    unlockCallAudio();
    void runAuth(async () => {
      const session = await signInDevContractor(handle, pin);
      await completeBindingSession('contractor', session.user.email || '', session.user.displayName || '');
    });
  }

  function judgeDemoLogin(nextRole: AppRole) {
    unlockCallAudio();
    void runAuth(async () => {
      const session = await signInDemoRole(nextRole);
      setDemoNotice(
        session.demoLocalOnly
          ? `Judge demo is running local-only (${session.demoLocalOnly}). Firestore will reject cloud writes until Anonymous sign-in is enabled.`
          : '',
      );
      // Judges share one demo identity per role and only ever bind to the built-in sample pros,
      // never to a real contractor who signed up.
      await completeBindingSession(
        nextRole,
        session.user.email || '',
        session.user.displayName || '',
        SAMPLE_AREA_CONTRACTORS,
      );
    });
  }

  function localTestCustomerLogin(handle: string, name: string) {
    unlockCallAudio();
    void runAuth(() => completeBindingSession('customer', devEmail(handle), name));
  }

  function submitOnboarding(input: Omit<NewContractorInput, 'uid' | 'email'>) {
    if (!onboarding) return;
    const draft = onboarding;
    void runAuth(async () => {
      const profile = await createContractorProfile({
        ...input,
        uid: draft.uid,
        email: draft.email,
        name: input.name || draft.name || draft.email.split('@')[0],
      });
      setOnboarding(null);
      enterOwnContractorProfile(profile);
    });
  }

  async function handleSignOut() {
    await signOutGoogle();
    setSignedInUser(null);
    setRole(null);
    setAuthError('');
    setDemoNotice('');
    setDevHandle('');
    setDevPin('');
    setOnboarding(null);
    onExitToWebsite?.();
  }

  if (!role && !isInstalledApp()) {
    return (
      <div className="mapp-shell ss-auth ss-classic-welcome">
        <AuroraBackdrop intensity="full" icons={false} house />
        <header className="mapp-topbar">
          <Brand />
          <span className="mapp-live-pill">SAN FRANCISCO</span>
        </header>
        <main className="mapp-auth-stage">
          <p className="ss-santa-chip">
            <span aria-hidden="true">🎅</span> Ho ho ho! Merry Christmas from SiteSight
          </p>
          <div className="mapp-hero-card ss-hero">
            <span className="ss-blob one" aria-hidden="true" />
            <span className="ss-blob two" aria-hidden="true" />
            <span className="ss-blob three" aria-hidden="true" />
            <h1>Plumbers, HVAC &amp; electricians near you.</h1>
            <p>Call a pro or their AI receptionist. Chat, book, done.</p>
          </div>

          <section className="mapp-role-grid" aria-label="Choose your account role">
            <button type="button" className="mapp-role-card primary-role" onClick={() => pickRole('customer')}>
              <div className="mapp-role-icon">
                <Search size={22} />
              </div>
              <div className="mapp-role-body">
                <strong>I need a contractor</strong>
                <span>Find a pro and call in the app.</span>
              </div>
            </button>

            <button type="button" className="mapp-role-card" onClick={() => pickRole('contractor')}>
              <div className="mapp-role-icon contractor">
                <Briefcase size={22} />
              </div>
              <div className="mapp-role-body">
                <strong>I am a contractor</strong>
                <span>Your AI answers. You get the jobs.</span>
              </div>
            </button>
          </section>

          <footer className="mapp-footer-links">
            <a href="/downloads/">Get the app</a>
            {onSwitchToDesktopWebsite && (
              <button type="button" className="mapp-link-btn" onClick={onSwitchToDesktopWebsite}>
                Desktop website
              </button>
            )}
          </footer>
        </main>
      </div>
    );
  }

  if (!role) {
    return (
      <div className="mapp-shell ss-auth ss-welcome-shell">
        <AuroraBackdrop intensity="full" house />
        <main className="mapp-auth-stage ss-welcome">
          <div className="ss-welcome-brand">
            <Brand />
            <span className="mapp-live-pill">SAN FRANCISCO</span>
          </div>
          <p className="ss-santa-chip">
            <span aria-hidden="true">🎅</span> Ho ho ho! Merry Christmas from SiteSight
          </p>
          <div className="ss-welcome-hero">
            <h1>
              Plumbers, HVAC &amp; electricians <span className="ss-grad-text">near you.</span>
            </h1>
            <p>Call a pro or their AI receptionist. Chat, book, done.</p>
          </div>

          <section className="mapp-role-grid" aria-label="Choose your account role">
            <button type="button" className="mapp-role-card primary-role" onClick={() => pickRole('customer')}>
              <div className="mapp-role-icon">
                <Search size={22} />
              </div>
              <div className="mapp-role-body">
                <strong>I need a contractor</strong>
                <span>Find a pro and call in the app.</span>
              </div>
            </button>

            <button type="button" className="mapp-role-card" onClick={() => pickRole('contractor')}>
              <div className="mapp-role-icon contractor">
                <Briefcase size={22} />
              </div>
              <div className="mapp-role-body">
                <strong>I am a contractor</strong>
                <span>Your AI answers. You get the jobs.</span>
              </div>
            </button>
          </section>

          <footer className="mapp-footer-links">
            <a href="/downloads/">Get the app</a>
            {onSwitchToDesktopWebsite && (
              <button type="button" className="mapp-link-btn" onClick={onSwitchToDesktopWebsite}>
                Desktop website
              </button>
            )}
          </footer>
        </main>
      </div>
    );
  }

  if (!signedInUser) {
    return (
      <div className="mapp-shell ss-auth ss-signin-shell">
        <AuroraBackdrop intensity="full" />
        <header className="mapp-topbar">
          <button
            type="button"
            className="mapp-icon-btn"
            onClick={() => (onExitToWebsite ? onExitToWebsite() : setRole(null))}
            aria-label={onExitToWebsite ? 'Back to website' : 'Back to roles'}
          >
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>
          <span className="mapp-live-pill">{role === 'contractor' ? 'CONTRACTOR' : 'CUSTOMER'}</span>
        </header>
        <main className="mapp-auth-stage">
          <div className="mapp-login-card">
            {onboarding ? (
              <ContractorSignupForm
                email={onboarding.email}
                initialName={onboarding.name}
                busy={authBusy}
                error={authError}
                onSubmit={submitOnboarding}
              />
            ) : (
              <>
                <h1>{role === 'contractor' ? 'Contractor sign in' : 'Sign in'}</h1>

                {role !== 'contractor' && (
                  <>
                    <button
                      type="button"
                      className="button primary mapp-judge-demo-cta"
                      data-testid="judge-demo-signin-customer"
                      disabled={authBusy}
                      onClick={() => judgeDemoLogin('customer')}
                    >
                      1-Click Judge Demo Sign-In (Customer)
                    </button>
                    <p className="small mapp-judge-demo-note">
                      Signs in with Firebase Anonymous Auth. No personal Google account needed.
                    </p>
                  </>
                )}

                <GoogleButton className="mapp-google-cta" disabled={authBusy} onClick={continueWithGoogle}>
                  {authBusy ? 'Connecting…' : 'Continue with Google'}
                </GoogleButton>

                {role === 'contractor' && (
                  <form
                    className="mapp-chooser-box"
                    aria-label="Developer login"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      devContractorLogin(devHandle, devPin);
                    }}
                  >
                    <strong>Developer login</strong>
                    <label className="mapp-field">
                      <span>Username</span>
                      <input
                        autoCapitalize="none"
                        autoCorrect="off"
                        placeholder="leo"
                        value={devHandle}
                        onChange={(e) => setDevHandle(e.target.value)}
                        required
                      />
                    </label>
                    <label className="mapp-field">
                      <span>PIN</span>
                      <input
                        type="password"
                        inputMode="numeric"
                        placeholder={DEV_PIN}
                        value={devPin}
                        onChange={(e) => setDevPin(e.target.value)}
                        required
                      />
                    </label>
                    <button type="submit" className="button primary small-button" disabled={authBusy}>
                      Sign in
                    </button>
                    <div className="mapp-creds-drawer">
                      {DEV_CONTRACTOR_ACCOUNTS.map((acc) => (
                        <button
                          key={acc.handle}
                          type="button"
                          className="mapp-cred-row"
                          disabled={authBusy}
                          onClick={() => devContractorLogin(acc.handle, DEV_PIN)}
                        >
                          <span className="mapp-cred-row-meta">
                            <strong>{acc.handle}</strong>
                            <span>
                              {acc.name} · {acc.trade}
                            </span>
                          </span>
                          <span className="mapp-eta-pill">PIN {DEV_PIN}</span>
                        </button>
                      ))}
                    </div>
                  </form>
                )}

                {role === 'customer' && customerMethods.includes('local_test') && (
                  <div className="mapp-creds-drawer" aria-label="Local test customers">
                    <strong className="small">Local test build: Google is off, pick a test customer</strong>
                    {LOCAL_TEST_CUSTOMERS.map((cust) => (
                      <button
                        key={cust.handle}
                        type="button"
                        className="mapp-cred-row"
                        disabled={authBusy}
                        onClick={() => localTestCustomerLogin(cust.handle, cust.name)}
                      >
                        <span className="mapp-cred-row-meta">
                          <strong>{cust.handle}</strong>
                          <span>{cust.name}</span>
                        </span>
                        <span className="mapp-eta-pill">Use</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {authError && (
              <p className="mapp-note-info" role="status">
                {authError}
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  const signedInApp =
    role === 'customer' ? (
      <CustomerMobileApp user={signedInUser} contractors={contractors} onSignOut={() => void handleSignOut()} />
    ) : (
      <ContractorMobileApp user={signedInUser} contractors={contractors} onSignOut={() => void handleSignOut()} />
    );
  if (!demoNotice) return signedInApp;
  return (
    <>
      <p className="mapp-demo-local-banner" role="status" data-testid="judge-demo-local-only">
        {demoNotice}
      </p>
      {signedInApp}
    </>
  );
}
