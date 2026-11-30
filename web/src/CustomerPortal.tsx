import { useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle } from 'lucide-react';
import {
  errorMessage,
  loadAccount,
  saveAccount,
  submitRequest,
  type CustomerAccount,
  type CustomerProfile,
  type Receipt,
  type RequestInput,
  type ServiceType,
} from './api';
import { Brand } from './App';
import { GoogleButton } from './GoogleButton';
import { PhotoInput } from './PhotoInput';
import {
  isFirebaseConfigured,
  signInDemoRole,
  signInWithGoogle,
  signOutGoogle,
  type GoogleSession,
} from './firebase';
import { useDocumentTitle } from './hooks/useSiteSightEffects';

export function CustomerPortal() {
  const [session, setSession] = useState<GoogleSession | null>(null);
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [service, setService] = useState<ServiceType>('hvac');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<RequestInput['photo']>();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [errorScope, setErrorScope] = useState<'save' | 'request' | ''>('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);

  async function openAccount(next: GoogleSession) {
    setSession(next);
    setError('');
    const loaded = await loadAccount();
    setAccount(loaded);
    const profile = loaded.profile;
    setName(profile?.customer_name || loaded.display_name || '');
    setPhone(profile?.phone || '');
    setAddress(profile?.address || '');
    if (
      profile?.preferred_trade === 'hvac' ||
      profile?.preferred_trade === 'plumbing' ||
      profile?.preferred_trade === 'electrical'
    ) {
      setService(profile.preferred_trade);
    }
  }

  async function signIn() {
    setError('');
    setErrorScope('');
    try {
      await openAccount(await signInWithGoogle('customer'));
    } catch (cause) {
      setErrorScope('save');
      setError(cause instanceof Error ? cause.message : 'Google sign-in failed.');
    }
  }

  async function signInDemo() {
    setError('');
    setErrorScope('');
    try {
      await openAccount(await signInDemoRole('customer'));
    } catch (cause) {
      setErrorScope('save');
      setError(errorMessage(cause));
    }
  }

  async function saveHome(event: FormEvent) {
    event.preventDefault();
    if (!session || lock.current) return;
    lock.current = true;
    setPending('save');
    setError('');
    setErrorScope('');
    setSaved(false);
    try {
      const profile = await saveAccount({
        customer_name: name.trim(),
        phone: phone.trim(),
        ...(address.trim() ? { address: address.trim() } : {}),
      });
      setAccount((current) => (current ? { ...current, profile } : current));
      setSaved(true);
    } catch (cause) {
      setErrorScope('save');
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending('');
    }
  }

  async function requestService(event: FormEvent) {
    event.preventDefault();
    if (!session || !account?.profile || lock.current || photoBusy) return;
    if (!description.trim()) {
      setErrorScope('request');
      setError('Tell us what is happening. Your name, phone, and address are already saved.');
      return;
    }
    lock.current = true;
    setPending('request');
    setError('');
    setErrorScope('');
    try {
      const profile = account.profile;
      setReceipt(
        await submitRequest({
          customer_name: profile.customer_name,
          phone: profile.phone,
          service_type: service,
          description: description.trim(),
          ...(profile.address ? { address: profile.address } : {}),
          ...(photo ? { photo } : {}),
        }),
      );
      const loaded = await loadAccount();
      setAccount(loaded);
      setDescription('');
      setPhoto(undefined);
    } catch (cause) {
      setErrorScope('request');
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending('');
    }
  }

  useDocumentTitle('Your account — SiteSight');

  const profile: CustomerProfile | null = account?.profile ?? null;

  return (
    <div className="workspace">
      <header className="workspace-header">
        <Brand />
        <a className="back-link" href="/">
          <ArrowLeft size={16} /> Customer website
        </a>
      </header>
      <main className="login-layout">
        <div className="login-story">
          <p className="eyebrow">YOUR HOME, SAVED IN CLOUD FIRESTORE</p>
          <h1>
            Request the next visit
            <br />
            <em>without starting over.</em>
          </h1>
          <p>
            Your name, phone, address, and contractor stay synced in Cloud Firestore across Desktop, Android, and Apple.
          </p>
        </div>

        {!session ? (
          <section className="login-card">
            <h2>Your portal.</h2>
            <p>Sign in with Google to continue.</p>
            <GoogleButton
              className="submit"
              onClick={() => {
                void signIn();
              }}
              disabled={!isFirebaseConfigured()}
            >
              Continue with Google
            </GoogleButton>
            {!isFirebaseConfigured() && (
              <button
                type="button"
                className="button secondary submit"
                onClick={() => {
                  void signInDemo();
                }}
              >
                Local test customer
              </button>
            )}
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
          </section>
        ) : (
          <div className="portal-stack">
            <section className="login-card">
              <p className="small" role="status">
                Signed in as {account?.email || session.user.email || session.user.displayName}
              </p>
              <button
                type="button"
                className="button secondary small-button"
                onClick={() => {
                  void signOutGoogle();
                  setSession(null);
                  setAccount(null);
                }}
              >
                Sign out
              </button>
              <h2>Home details</h2>
              <form
                onSubmit={(event) => {
                  void saveHome(event);
                }}
              >
                <label htmlFor="portal-name">Full name</label>
                <input id="portal-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
                <label htmlFor="portal-phone">Phone number</label>
                <input id="portal-phone" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={32} />
                <label htmlFor="portal-address">Service address</label>
                <input
                  id="portal-address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  maxLength={500}
                  placeholder="Street address, city, ZIP code"
                />
                {profile?.preferred_contractor_name && (
                  <p className="small">Your contractor is {profile.preferred_contractor_name}.</p>
                )}
                {error && errorScope === 'save' && (
                  <p className="notice error" role="alert">
                    {error}
                  </p>
                )}
                {saved && (
                  <p className="small" role="status">
                    Saved in Cloud Firestore.
                  </p>
                )}
                <button className="button primary submit" disabled={pending === 'save'}>
                  {pending === 'save' ? (
                    <>
                      <LoaderCircle className="spin" size={16} /> Saving…
                    </>
                  ) : (
                    'Save home details'
                  )}
                </button>
              </form>
            </section>

            <section className="login-card">
              <h2>Request service</h2>
              {profile ? (
                <form
                  onSubmit={(event) => {
                    void requestService(event);
                  }}
                >
                  <p className="small">
                    Using {profile.customer_name}, {profile.phone}
                    {profile.address ? `, ${profile.address}` : ''}.
                  </p>
                  <label htmlFor="portal-service">Service type</label>
                  <select id="portal-service" value={service} onChange={(event) => setService(event.target.value as ServiceType)}>
                    <option value="hvac">HVAC · Heating & cooling</option>
                    <option value="plumbing">Plumbing</option>
                    <option value="electrical">Electrical</option>
                  </select>
                  <label htmlFor="portal-problem">What’s going on?</label>
                  <textarea
                    id="portal-problem"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={4}
                    maxLength={4000}
                    required
                    placeholder="Only the new problem. We already have your home details."
                  />
                  <PhotoInput onChange={setPhoto} onBusy={setPhotoBusy} />
                  {receipt && (
                    <p className="notice" role="status">
                      <CheckCircle2 size={16} /> Request {receipt.id} received in Cloud Firestore.
                    </p>
                  )}
                  {error && errorScope === 'request' && (
                    <p className="notice error" role="alert">
                      {error}
                    </p>
                  )}
                  <button className="button primary submit" disabled={pending === 'request' || photoBusy}>
                    {pending === 'request' ? (
                      <>
                        <LoaderCircle className="spin" size={16} /> Sending…
                      </>
                    ) : (
                      <>
                        Send request <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <p>Save your name and phone first. Then you can request service without filling them in again.</p>
              )}
              {profile && profile.interactions.length > 0 && (
                <>
                  <h3>Earlier visits</h3>
                  <ul>
                    {profile.interactions.map((visit) => (
                      <li key={visit.at}>
                        {new Date(visit.at).toLocaleString()} · {visit.service_type}
                        {visit.contractor_name ? ` · ${visit.contractor_name}` : ''}: {visit.summary}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
