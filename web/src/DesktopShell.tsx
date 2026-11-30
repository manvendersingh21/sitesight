import { useState } from 'react';
import { Cpu, Download, Mic, ShieldCheck, WifiOff, X } from 'lucide-react';
import { describeAppCheckStatus, getAppCheckStatus, isFirebaseConfigured } from './firebase';
import { useDesktopShellEffects, type BeforeInstallPromptEvent } from './hooks/useSiteSightEffects';
import { isDesktopStandalone, type OnDeviceStatus } from './hybrid';

export function DesktopShell({
  onOpenLab,
  onNavigate,
}: {
  onOpenLab: () => void;
  onNavigate: (target: 'home' | 'contractor' | 'account' | 'app') => void;
}) {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [nanoStatus, setNanoStatus] = useState<OnDeviceStatus>('unavailable');
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [installed, setInstalled] = useState(isDesktopStandalone());

  useDesktopShellEffects({
    setOnline,
    setNanoStatus,
    setInstallEvent,
    setPaletteOpen,
  });

  async function installDesktopApp() {
    if (!installEvent) return;
    await installEvent.prompt();
    const result = await installEvent.userChoice;
    if (result.outcome === 'accepted') {
      setInstalled(true);
      setInstallEvent(null);
    }
  }

  const appCheck = getAppCheckStatus();
  const nanoLabel = nanoStatus === 'available' ? 'Ready' : nanoStatus;

  return (
    <>
      <div className="desktop-bar" role="region" aria-label="SiteSight Hybrid AI Desktop Status">
        <div className="container desktop-bar-inner">
          <div className="desktop-bar-left">
            <span className={`status-chip ${online ? 'online' : 'offline'}`}>
              {online ? (
                <span className="status-dot" aria-hidden="true" />
              ) : (
                <WifiOff size={11} aria-hidden="true" />
              )}
              {online ? 'Firestore Synced' : 'Offline Dead-Zone Queue'}
            </span>
            <span className="desktop-bar-sep" aria-hidden="true">
              ·
            </span>
            <span className="status-chip nano">
              <Cpu size={11} aria-hidden="true" />
              Nano 4 {nanoLabel}
            </span>
            {appCheck === 'active' && (
              <>
                <span className="desktop-bar-sep" aria-hidden="true">
                  ·
                </span>
                <span className="status-chip mode" title={describeAppCheckStatus(appCheck)}>
                  <ShieldCheck size={11} aria-hidden="true" />
                  App Check: active
                </span>
              </>
            )}
          </div>

          <div className="desktop-bar-actions">
            {installEvent && !installed && (
              <button type="button" className="chip-button" onClick={() => void installDesktopApp()}>
                <Download size={12} /> Install
              </button>
            )}
            <button
              type="button"
              className="chip-button"
              onClick={() => document.dispatchEvent(new CustomEvent('sitesight-open-voice'))}
            >
              <Mic size={12} /> Live Voice
            </button>
            <button type="button" className="chip-button primary" onClick={onOpenLab}>
              <Cpu size={12} /> Hybrid AI Lab
            </button>
            <button
              type="button"
              className="chip-button kbd-button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
            >
              ⌘K
            </button>
          </div>
        </div>
      </div>

      {paletteOpen && (
        <div className="palette-backdrop" role="dialog" aria-modal="true" aria-label="Desktop Command Palette">
          <div className="palette-card">
            <div className="palette-header">
              <strong>SiteSight Desktop Quick Actions</strong>
              <button
                type="button"
                className="button secondary small-button"
                onClick={() => setPaletteOpen(false)}
                aria-label="Close command palette"
              >
                <X size={14} />
              </button>
            </div>
            <div className="palette-list">
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  onNavigate('home');
                }}
              >
                Open Homeowner Emergency Request & Triage
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  onNavigate('contractor');
                }}
              >
                Open Contractor Dispatch & Dead-Zone Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  onNavigate('account');
                }}
              >
                Open Customer Home Portal
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  onOpenLab();
                }}
              >
                Open Hybrid AI Lab & Cross-Platform Telemetry
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  document.dispatchEvent(new CustomEvent('sitesight-open-voice'));
                }}
              >
                Launch SiteSight Live (Google Gemini Voice)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaletteOpen(false);
                  onNavigate('app');
                }}
              >
                Open Mobile App Experience (/app)
              </button>
            </div>
            {!isFirebaseConfigured() && (
              <p className="small">
                Configure <code>VITE_FIREBASE_*</code> in <code>web/.env.local</code> to enable live Cloud Firestore and
                Firebase AI Logic cloud fallback.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
