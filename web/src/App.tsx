import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  Droplets,
  House,
  Leaf,
  Menu,
  MoveUpRight,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { RequestForm } from './RequestForm';
import { ContactLinks } from './ContactLinks';
import type { ServiceType } from './api';
import { PaymentPage } from './PaymentPage';
import { DesktopShell } from './DesktopShell';
import { HybridLabDrawer } from './HybridLabDrawer';
import { AuroraBackdrop } from './AuroraBackdrop';
import { HouseArt } from './HouseArt';
import { MobileAppExperience } from './MobileAppExperience';
import { VoiceAgentDock } from './VoiceAgentDock';
import { useAppShellEffects, useIsMobileAppShell } from './hooks/useSiteSightEffects';

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="SiteSight home">
      <span className="brand-mark">
        <House size={23} strokeWidth={1.8} />
        <Check className="brand-check" size={12} strokeWidth={3} />
      </span>
      SiteSight<span className="brand-period">.</span>
    </a>
  );
}

function HomeIllustration() {
  return (
    <div className="home-scene" aria-label="Illustration of a comfortable home with heating, plumbing, and electrical systems" role="img">
      <div className="scene-grid" />
      <span className="scene-caption">
        <span /> GEMINI NANO 4 + FIREBASE AI LOGIC
      </span>
      <HouseArt className="house-art" />
      <div className="scene-tag cooling">
        <span className="icon-tile">
          <Wind size={20} />
        </span>
        <div>
          <strong>On-device & in-cloud.</strong>
          <span>Firebase AI Logic</span>
        </div>
      </div>
      <div className="scene-tag home-tag">
        <span className="live-dot" /> Offline-capable home dispatch.
      </div>
      <div className="scene-leaf">
        <Leaf size={23} />
      </div>
    </div>
  );
}

const services = [
  {
    id: 'hvac' as const,
    icon: Wind,
    number: '01',
    title: 'The right kind of cool.',
    label: 'Heating & cooling',
    description: 'From an AC that won’t cool to a heater that needs attention. Instant on-device triage & shutoff steps.',
    tags: 'AC & heating · Maintenance · Air quality',
  },
  {
    id: 'plumbing' as const,
    icon: Droplets,
    number: '02',
    title: 'Keep life flowing.',
    label: 'Plumbing',
    description: 'Leaky faucets, burst lines, and water heater troubles. Snap a photo for Gemini Multimodal inspection.',
    tags: 'Leaks & drains · Fixtures · Water heaters',
  },
  {
    id: 'electrical' as const,
    icon: Zap,
    number: '03',
    title: 'A brighter everyday.',
    label: 'Electrical',
    description: 'Troublesome breakers, flickering lights, and GFCI faults triaged safely even without cell signal.',
    tags: 'Lighting · Outlets · Troubleshooting',
  },
];

const contractorDirectory = [
  {
    city: 'San Jose',
    name: 'South Bay Air & Heat',
    source: 'https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx',
    services: 'Heat pumps, condensers, airflow diagnostics',
    cost: 'Reference callout: $95 diagnostic + hourly repair estimate.',
  },
  {
    city: 'San Mateo',
    name: 'Peninsula Flow Plumbing',
    source: 'https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx',
    services: 'Water heaters, drains, emergency shutoffs',
    cost: 'Reference callout: $95 diagnostic + parts confirmed onsite.',
  },
  {
    city: 'Oakland',
    name: 'Bay Spark Electrical',
    source: 'https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx',
    services: 'Panels, GFCI/AFCI circuits, EV chargers',
    cost: 'Reference callout: $99 diagnostic + clear upfront quote.',
  },
];

function ContractorDirectory() {
  return (
    <section id="contractors" className="container directory-section section-space">
      <div className="section-heading">
        <div>
          <p className="eyebrow">MULTI-PLATFORM HYBRID SUITE</p>
          <h2>Built for Desktop, Chrome, Android & Apple.</h2>
        </div>
        <p>Every client runs on Firebase AI Logic + Cloud Firestore offline persistence.</p>
      </div>
      <div className="directory-grid">
        {contractorDirectory.map((contractor) => (
          <article className="directory-card" key={contractor.name}>
            <span className="directory-city">{contractor.city}</span>
            <h3>{contractor.name}</h3>
            <p>{contractor.services}</p>
            <p className="directory-cost">
              <strong>Reference:</strong> {contractor.cost}
            </p>
            <a href={contractor.source} target="_blank" rel="noreferrer">
              Verify CA license <MoveUpRight size={15} />
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}

export function App() {
  const paymentPath = window.location.pathname.match(/^\/pay\/([^/]+)\/?$/);
  const paymentState = window.location.pathname.replace(/\/$/, '');
  const [contractor, setContractor] = useState(
    window.location.pathname === '/contractor' || window.location.pathname === '/contractor/',
  );
  const [account, setAccount] = useState(
    window.location.pathname === '/account' || window.location.pathname === '/account/',
  );
  const [appRoute, setAppRoute] = useState(window.location.pathname.replace(/\/$/, '') === '/app');
  const [menuOpen, setMenuOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [service, setService] = useState<ServiceType>('hvac');
  const { isMobileShell, setMobileShellOverride } = useIsMobileAppShell();

  useAppShellEffects({
    contractor,
    account,
    setContractor,
    setAccount,
    setMenuOpen,
    setAppRoute,
  });

  function navigateTo(target: 'home' | 'contractor' | 'account' | 'app') {
    const path = target === 'home' ? '/' : `/${target}`;
    window.history.pushState({}, '', path);
    setContractor(target === 'contractor');
    setAccount(target === 'account');
    setAppRoute(target === 'app');
  }

  if (paymentPath) {
    return (
      <>
        <DesktopShell onOpenLab={() => setLabOpen(true)} onNavigate={navigateTo} />
        <PaymentPage quoteId={decodeURIComponent(paymentPath[1])} />
        <HybridLabDrawer open={labOpen} onClose={() => setLabOpen(false)} />
      </>
    );
  }
  if (paymentState === '/payment/success') return <PaymentPage state="success" />;
  if (paymentState === '/payment/cancel') return <PaymentPage state="cancel" />;
  if (isMobileShell && !contractor && !account) {
    return <MobileAppExperience onSwitchToDesktopWebsite={() => setMobileShellOverride(true)} />;
  }
  if (appRoute && !contractor && !account) {
    return <MobileAppExperience onExitToWebsite={() => navigateTo('home')} />;
  }
  if (account || contractor) {
    return (
      <MobileAppExperience
        initialRole={contractor ? 'contractor' : 'customer'}
        onExitToWebsite={() => navigateTo('home')}
      />
    );
  }

  return (
    <>
      <DesktopShell onOpenLab={() => setLabOpen(true)} onNavigate={navigateTo} />
      <AuroraBackdrop intensity="full" icons={false} />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <Brand />
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X /> : <Menu />}
          </button>
          <nav
            id="main-nav"
            aria-label="Main navigation"
            className={menuOpen ? 'nav open' : 'nav'}
            onClick={() => setMenuOpen(false)}
          >
            <a href="#services">Our services</a>
            <a href="#how-it-works">How it works</a>
            <a href="/contractor" className="contractor-link">
              For contractors <MoveUpRight size={14} />
            </a>
            <span className="nav-actions">
              <a className="button primary small-button" href="#request">
                Request service <ArrowRight size={16} />
              </a>
              <a className="button secondary small-button" href="/account">
                Sign in
              </a>
            </span>
          </nav>
        </div>
      </header>
      <main id="main">
        <section className="container hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="tiny-line" /> #BUILDHYBRIDAI 2026 · 100% GOOGLE & FIREBASE
            </p>
            <h1>
              Home, in
              <br />
              <em>good hands.</em>
            </h1>
            <p className="hero-description">
              On-device Gemini Nano 4 emergency triage, gate-code privacy scrubbing, Google Gemini Live voice dispatch,
              and Cloud Firestore offline sync across Desktop, Android & Apple.
            </p>
            <div className="button-row">
              <a className="button primary hero-cta" href="#request">
                Let’s take care of it <ArrowRight size={19} />
              </a>
              <button type="button" className="button secondary hero-cta" onClick={() => setLabOpen(true)}>
                Open Hybrid AI Lab
              </button>
            </div>
            <p className="hero-note">
              <Check size={15} /> Works offline on-device; escalates to Cloud Gemini when needed.
            </p>
          </div>
          <HomeIllustration />
        </section>

        <div className="service-strip">
          <div className="container">
            <span>
              <Wind size={21} /> Heating & cooling
            </span>
            <span>
              <Droplets size={21} /> Plumbing
            </span>
            <span>
              <Zap size={21} /> Electrical
            </span>
            <span className="strip-motto">Gemini Nano 4 + Cloud Gemini.</span>
          </div>
        </div>

        <section id="services" className="container services-section section-space">
          <div className="section-heading">
            <div>
              <p className="eyebrow">THE EVERYDAY ESSENTIALS</p>
              <h2>Small fixes. Big relief.</h2>
            </div>
            <p>
              Private on-device triage first.
              <br />
              Multimodal cloud diagnosis when a photo helps.
            </p>
          </div>
          <div className="service-grid">
            {services.map(({ id, icon: Icon, number, title, label, description, tags }) => (
              <article className="service-card" key={id}>
                <div className="card-top">
                  <span className={`service-icon ${id}`}>
                    <Icon size={25} strokeWidth={1.6} />
                  </span>
                  <span className="card-number">/{number}</span>
                </div>
                <p className="service-label">{label}</p>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className="service-tags">{tags}</span>
                <a href="#request" className="service-link" onClick={() => setService(id)}>
                  Request {id === 'hvac' ? 'HVAC' : id} service <ArrowRight size={18} />
                </a>
              </article>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="how-section">
          <div className="container how-layout">
            <div>
              <p className="eyebrow">HYBRID INFERENCE ARCHITECTURE</p>
              <h2>
                Fast on-device.
                <br />
                Deep in the cloud.
              </h2>
              <a className="text-link" href="#request">
                Your next step starts here <ArrowDown size={17} />
              </a>
            </div>
            <div className="steps">
              {[
                [
                  'Triage & scrub locally (<250ms)',
                  'Gemini Nano 4 (or Apple Foundation Models on iOS/Mac) classifies urgency, gives shutoff steps, and redacts gate codes on-device.',
                ],
                [
                  'Talk to SiteSight Live (Google Gemini)',
                  'Real-time bidirectional Gemini Live voice with live camera snapshots and Cloud Firestore tool calling — with offline Nano fallback.',
                ],
                [
                  'Diagnose & quote across devices',
                  'Gemini Multimodal inspects photos, checks truck stock in Cloud Firestore, drafts supplier POs, and accepts Google Pay TEST checkout.',
                ],
              ].map(([title, description], i) => (
                <div className="step" key={title}>
                  <span>0{i + 1}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <ContractorDirectory />

        <section id="request" className="container request-section section-space">
          <div className="request-copy">
            <p className="eyebrow">A BETTER DAY STARTS HERE</p>
            <h2>
              Let’s make home
              <br />
              feel like home.
            </h2>
            <p>Something not quite right? Describe what happened or talk to SiteSight Live using Google Gemini.</p>
            <div className="request-points">
              <span>
                <Check size={18} /> On-device Gemini Nano 4 triage & privacy shield
              </span>
              <span>
                <Check size={18} /> Offline Cloud Firestore queue for basements & outages
              </span>
              <span>
                <Check size={18} /> Instant Google Gemini Live voice dispatch
              </span>
            </div>
            <div className="request-aside">
              <House size={25} strokeWidth={1.5} />
              <p>
                Built for Desktop Chrome, Chrome Extension, Android & Apple.
                <br />
                <strong>Powered 100% by Firebase.</strong>
              </p>
            </div>
            <ContactLinks />
          </div>
          <div className="form-card">
            <RequestForm service={service} onServiceChange={setService} />
          </div>
        </section>

        <section className="container faq-section">
          <div>
            <p className="eyebrow">GOOD TO KNOW</p>
            <h2>A little clarity.</h2>
          </div>
          <div className="faq-list">
            {[
              [
                'How does SiteSight run AI offline?',
                'SiteSight uses Firebase AI Logic with InferenceMode.PREFER_ON_DEVICE (Gemini Nano 4 in Chrome and Android AICore, and Apple Foundation Models on iOS/macOS) paired with Cloud Firestore offline persistence.',
              ],
              [
                'Does the voice agent work without third-party APIs?',
                'Yes. SiteSight Live is powered 100% by Google Gemini Live via Firebase AI Logic (getLiveGenerativeModel / startAudioConversation) with an automatic on-device voice fallback when signal drops.',
              ],
              [
                'How are gate codes and personal info protected?',
                'Enable the On-Device Privacy Shield to redact gate codes, alarm PINs, and emails locally before any text is synced or escalated.',
              ],
            ].map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <ChevronDown size={18} />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="container footer-main">
          <div>
            <Brand />
            <p>100% Google & Firebase Hybrid AI Home Services Suite.</p>
          </div>
          <a href="/contractor">
            Contractor workspace <MoveUpRight size={16} />
          </a>
        </div>
        <div className="container footer-bottom">
          <span>© {new Date().getFullYear()} SiteSight · Apache-2.0 Open Source</span>
          <span>Desktop Chrome PWA · Chrome Extension · Android · Apple iOS & macOS</span>
        </div>
      </footer>
      <HybridLabDrawer open={labOpen} onClose={() => setLabOpen(false)} />
      <VoiceAgentDock />
    </>
  );
}
