import { useState } from 'react';
import { InferenceMode } from 'firebase/ai';
import {
  CheckCircle2,
  ClipboardPaste,
  CloudUpload,
  Cpu,
  FileText,
  Inbox,
  Lock,
  Package,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { extConfigured } from './firebaseExt';
import { useExtensionClipSync } from './hooks/useExtensionClipSync';
import {
  batchSyncClipQueue,
  clearSyncedClips,
  draftQuickCustomerReply,
  enqueueClip,
  extractLeadFromClip,
  extractSupplierPartFromClip,
  pushLeadToFirestore,
  pushPartToFirestore,
  removeQueuedClip,
  scrubClipLocally,
  type ClippedLead,
  type ClippedSupplierPart,
  type QueuedClipItem,
} from './hybridClipper';

export const SAMPLE_CUSTOMER_EMAIL_PRESET: { text: string; sourceUrl: string } = {
  text: 'Subject: Urgent AC outage at 742 Evergreen Way\nHi SiteSight Dispatch, our Carrier rooftop heat pump stopped cooling and the thermostat flashes fault E4. Gate code is 9314#, email carlos.mendez@example.com or call Carlos Mendez at +1 408 555 0198, 742 Evergreen Way, San Jose, CA.',
  sourceUrl: 'https://mail.google.com/mail/u/0/#inbox/hvac-lead',
};

export const SAMPLE_SUPPLIER_SKU_PRESET: { text: string; sourceUrl: string } = {
  text: 'Ferguson Pro HVAC Supply — SKU: HVAC-CAP-455 | Titan Pro 45/5 MFD 440V Oval Dual Run Capacitor | Trade: HVAC | Qty: 4 | Contractor Unit Cost: $21.50 (2150 cents) | Supplier: Ferguson HVAC',
  sourceUrl: 'https://www.ferguson.com/product/hvac-cap-455',
};

export type SidePanelExtractors = {
  lead: typeof extractLeadFromClip;
  part: typeof extractSupplierPartFromClip;
  reply: typeof draftQuickCustomerReply;
};

const firebaseAiExtractors: SidePanelExtractors = {
  lead: extractLeadFromClip,
  part: extractSupplierPartFromClip,
  reply: draftQuickCustomerReply,
};

export type SidePanelAppProps = {
  syncHandlers?: {
    pushLead?: (lead: ClippedLead) => Promise<string>;
    pushPart?: (part: ClippedSupplierPart) => Promise<string>;
  };
  extractors?: Partial<SidePanelExtractors>;
};

export function SidePanelApp({ syncHandlers, extractors }: SidePanelAppProps) {
  const run: SidePanelExtractors = { ...firebaseAiExtractors, ...extractors };
  const [tab, setTab] = useState<'lead' | 'part' | 'reply'>('lead');
  const [mode, setMode] = useState<InferenceMode>(InferenceMode.PREFER_ON_DEVICE);
  const { clipText, setClipText, sourceUrl, setSourceUrl, queue, setQueue, refreshQueue, isOnline } =
    useExtensionClipSync({
      initialClipText:
        'Hi SiteSight, our kitchen GFCI keeps tripping when running the microwave. Gate code 4821. Call Maya at +1 408 555 0142, 418 Willow Glen Way, San Jose.',
      initialSourceUrl: 'https://mail.google.com',
    });
  const [scrubPii, setScrubPii] = useState(true);
  const [lead, setLead] = useState<ClippedLead | null>(null);
  const [part, setPart] = useState<ClippedSupplierPart | null>(null);
  const [reply, setReply] = useState<{ reply: string; where: string; latencyMs: number } | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  function applySampleCustomerEmailPreset() {
    setTab('lead');
    setClipText(SAMPLE_CUSTOMER_EMAIL_PRESET.text);
    setSourceUrl(SAMPLE_CUSTOMER_EMAIL_PRESET.sourceUrl);
    setLead(null);
    void runExtraction('lead', SAMPLE_CUSTOMER_EMAIL_PRESET.text, SAMPLE_CUSTOMER_EMAIL_PRESET.sourceUrl);
  }

  function applySampleSupplierSkuPreset() {
    setTab('part');
    setClipText(SAMPLE_SUPPLIER_SKU_PRESET.text);
    setSourceUrl(SAMPLE_SUPPLIER_SKU_PRESET.sourceUrl);
    setPart(null);
    void runExtraction('part', SAMPLE_SUPPLIER_SKU_PRESET.text, SAMPLE_SUPPLIER_SKU_PRESET.sourceUrl);
  }

  async function runExtraction(
    targetTab: 'lead' | 'part' | 'reply' = tab,
    text: string = clipText,
    url: string = sourceUrl,
  ) {
    setBusy(true);
    setStatus('Running Firebase AI Logic…');
    const input = scrubPii ? scrubClipLocally(text) : text;
    try {
      if (targetTab === 'lead') {
        setLead(await run.lead(input, url, mode));
      } else if (targetTab === 'part') {
        setPart(await run.part(input, url, mode));
      } else {
        setReply(await run.reply(input, mode));
      }
      setStatus('');
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : 'Extraction failed.');
    } finally {
      setBusy(false);
    }
  }

  async function queueActiveClipOffline() {
    setBusy(true);
    setStatus('');
    try {
      if (tab === 'lead' && lead) {
        await enqueueClip({ kind: 'lead', payload: lead, sourceUrl });
        await refreshQueue();
        setStatus(`Queued lead for ${lead.customer_name} in local offline history.`);
      } else if (tab === 'part' && part) {
        await enqueueClip({ kind: 'part', payload: part, sourceUrl });
        await refreshQueue();
        setStatus(`Queued SKU ${part.sku} in local offline history.`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveToFirestore() {
    setBusy(true);
    setStatus('');
    const pushLeadFn = syncHandlers?.pushLead ?? pushLeadToFirestore;
    const pushPartFn = syncHandlers?.pushPart ?? pushPartToFirestore;
    try {
      if (!isOnline) {
        throw new Error('Browser is offline');
      }
      if (tab === 'lead' && lead) {
        const id = await pushLeadFn(lead);
        await enqueueClip({ kind: 'lead', payload: lead, sourceUrl, status: 'synced', firestoreId: id });
        await refreshQueue();
        setStatus(`Saved lead ${id} to Cloud Firestore!`);
      } else if (tab === 'part' && part) {
        const id = await pushPartFn(part);
        await enqueueClip({ kind: 'part', payload: part, sourceUrl, status: 'synced', firestoreId: id });
        await refreshQueue();
        setStatus(`Saved inventory SKU ${id} to Cloud Firestore!`);
      }
    } catch (cause) {
      if (tab === 'lead' && lead) {
        await enqueueClip({ kind: 'lead', payload: lead, sourceUrl });
        await refreshQueue();
        setStatus(
          `Firestore unavailable (${cause instanceof Error ? cause.message : 'offline'}) — queued lead locally for batch sync.`,
        );
      } else if (tab === 'part' && part) {
        await enqueueClip({ kind: 'part', payload: part, sourceUrl });
        await refreshQueue();
        setStatus(
          `Firestore unavailable (${cause instanceof Error ? cause.message : 'offline'}) — queued SKU locally for batch sync.`,
        );
      } else {
        setStatus(cause instanceof Error ? cause.message : 'Could not save to Firestore.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleBatchSync() {
    setBusy(true);
    setStatus('');
    try {
      const result = await batchSyncClipQueue(syncHandlers);
      setQueue(result.items);
      if (result.failedCount === 0) {
        setStatus(`Batch synced ${result.syncedCount} queued clip(s) to Cloud Firestore.`);
      } else {
        setStatus(
          `Batch sync finished: ${result.syncedCount} synced, ${result.failedCount} failed (retained in queue).`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleClearSynced() {
    const remaining = await clearSyncedClips();
    setQueue(remaining);
    setStatus('Cleared synced clips from local history.');
  }

  async function handleRemoveQueued(id: string) {
    const remaining = await removeQueuedClip(id);
    setQueue(remaining);
  }

  function inspectQueuedClip(item: QueuedClipItem) {
    setSourceUrl(item.sourceUrl || '');
    if (item.kind === 'lead') {
      setTab('lead');
      setLead(item.payload);
      setClipText(
        `${item.payload.customer_name} (${item.payload.phone})${item.payload.address ? ` · ${item.payload.address}` : ''}\n[${item.payload.service_type.toUpperCase()} · ${item.payload.urgency}] ${item.payload.summary}`,
      );
      setStatus(`Inspecting queued lead: ${item.payload.customer_name}`);
    } else {
      setTab('part');
      setPart(item.payload);
      setClipText(
        `SKU: ${item.payload.sku} | ${item.payload.name} | Trade: ${item.payload.service_type.toUpperCase()} | Qty: ${item.payload.quantity} | Unit Cost: $${(item.payload.unit_cost_cents / 100).toFixed(2)} | Supplier: ${item.payload.supplier}`,
      );
      setStatus(`Inspecting queued SKU: ${item.payload.sku}`);
    }
  }

  const unsyncedCount = queue.filter((item) => item.status !== 'synced').length;
  const syncedCount = queue.length - unsyncedCount;

  return (
    <main className="panel">
      <header className="panel-header">
        <div className="row">
          <p className="eyebrow">CHROME SIDE PANEL · GEMINI NANO 4</p>
          <span className={`pill ${isOnline ? 'online' : 'offline'}`}>
            {isOnline ? <Wifi size={10} /> : <WifiOff size={10} />}{' '}
            {isOnline ? 'ONLINE' : 'OFFLINE'}
          </span>
        </div>
        <h1>SiteSight Hybrid Clipper</h1>
        <p className="muted">
          Firebase configured: <strong>{extConfigured ? 'yes' : 'no'}</strong> · Mode:{' '}
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as InferenceMode)}
            aria-label="Chrome Extension InferenceMode"
          >
            <option value={InferenceMode.PREFER_ON_DEVICE}>PREFER_ON_DEVICE</option>
            <option value={InferenceMode.ONLY_ON_DEVICE}>ONLY_ON_DEVICE</option>
            <option value={InferenceMode.PREFER_IN_CLOUD}>PREFER_IN_CLOUD</option>
            <option value={InferenceMode.ONLY_IN_CLOUD}>ONLY_IN_CLOUD</option>
          </select>
        </p>
      </header>

      <div className="tabs">
        <button type="button" className={tab === 'lead' ? 'active' : ''} onClick={() => setTab('lead')}>
          <ClipboardPaste size={14} /> Lead
        </button>
        <button type="button" className={tab === 'part' ? 'active' : ''} onClick={() => setTab('part')}>
          <Wrench size={14} /> Supplier SKU
        </button>
        <button type="button" className={tab === 'reply' ? 'active' : ''} onClick={() => setTab('reply')}>
          <Send size={14} /> Reply
        </button>
      </div>

      <div className="preset-row" role="group" aria-label="1-Click Sample Presets">
        <button type="button" className="btn ghost sm" onClick={applySampleCustomerEmailPreset}>
          <FileText size={13} /> Sample Customer Email
        </button>
        <button type="button" className="btn ghost sm" onClick={applySampleSupplierSkuPreset}>
          <Package size={13} /> Sample Supplier SKU
        </button>
      </div>

      <textarea
        rows={5}
        value={clipText}
        onChange={(e) => setClipText(e.target.value)}
        aria-label="Clipped webpage or email text"
      />

      <label className="check-row">
        <input type="checkbox" checked={scrubPii} onChange={(e) => setScrubPii(e.target.checked)} />
        <Lock size={13} /> Scrub gate codes & emails locally before AI
      </label>

      <button type="button" className="btn primary" disabled={busy} onClick={() => void runExtraction()}>
        <Cpu size={15} /> {busy ? 'Processing…' : 'Analyze with Firebase AI Logic'}
      </button>

      {tab === 'lead' && lead && (
        <section className="card">
          <div className="row">
            <strong>{lead.customer_name}</strong>
            <span className={`pill ${lead.where}`}>
              {lead.where.toUpperCase()} · {lead.latencyMs}ms
            </span>
          </div>
          <p className="card-meta">
            {lead.service_type.toUpperCase()} · {lead.urgency} · {lead.phone}
          </p>
          <p className="card-body">{lead.summary}</p>
          <div className="action-row">
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => void saveToFirestore()}
            >
              <CheckCircle2 size={14} /> Push Request to Cloud Firestore
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => void queueActiveClipOffline()}
            >
              <Inbox size={14} /> Queue Offline
            </button>
          </div>
        </section>
      )}

      {tab === 'part' && part && (
        <section className="card">
          <div className="row">
            <strong>{part.sku}</strong>
            <span className={`pill ${part.where}`}>
              {part.where.toUpperCase()} · {part.latencyMs}ms
            </span>
          </div>
          <p className="card-meta">
            {part.name} · Qty {part.quantity} · ${(part.unit_cost_cents / 100).toFixed(2)} ({part.supplier})
          </p>
          <div className="action-row">
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => void saveToFirestore()}
            >
              <CheckCircle2 size={14} /> Push SKU to Truck Inventory
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => void queueActiveClipOffline()}
            >
              <Inbox size={14} /> Queue Offline
            </button>
          </div>
        </section>
      )}

      {tab === 'reply' && reply && (
        <section className="card">
          <div className="row">
            <strong>Draft Reply</strong>
            <span className={`pill ${reply.where}`}>
              {reply.where.toUpperCase()} · {reply.latencyMs}ms
            </span>
          </div>
          <p className="card-body">{reply.reply}</p>
        </section>
      )}

      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}

      <section className="card queue-section" aria-label="Offline Clip History Queue">
        <div className="row">
          <strong>Offline Clip History Queue</strong>
          <span className="pill pending">
            {unsyncedCount} pending · {queue.length} total
          </span>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn secondary sm"
            disabled={busy || unsyncedCount === 0}
            onClick={() => void handleBatchSync()}
          >
            <CloudUpload size={13} /> Batch Sync ({unsyncedCount})
          </button>
          {syncedCount > 0 && (
            <button
              type="button"
              className="btn ghost sm"
              disabled={busy}
              onClick={() => void handleClearSynced()}
            >
              <RefreshCw size={12} /> Clear Synced
            </button>
          )}
        </div>

        {queue.length === 0 ? (
          <p className="muted">
            No queued clips yet. Queue leads or SKUs offline to inspect and batch-sync to Cloud Firestore later.
          </p>
        ) : (
          <ul className="queue-list">
            {queue.map((item) => (
              <li key={item.id} className="queue-item">
                <div className="row">
                  <span className="queue-title">
                    <span className="kind-tag">{item.kind === 'lead' ? 'LEAD' : 'SKU'}</span>{' '}
                    {item.kind === 'lead'
                      ? item.payload.customer_name
                      : `${item.payload.sku} · ${item.payload.name}`}
                  </span>
                  <span className={`pill ${item.status}`}>{item.status.toUpperCase()}</span>
                </div>
                <p className="queue-detail">
                  {item.kind === 'lead'
                    ? `${item.payload.service_type.toUpperCase()} · ${item.payload.urgency} — ${item.payload.summary}`
                    : `${item.payload.service_type.toUpperCase()} · Qty ${item.payload.quantity} · $${(item.payload.unit_cost_cents / 100).toFixed(2)} · ${item.payload.supplier}`}
                </p>
                {item.firestoreId && (
                  <p className="queue-meta">Synced doc: {item.firestoreId}</p>
                )}
                {item.lastError && <p className="queue-error">{item.lastError}</p>}
                <div className="action-row">
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => inspectQueuedClip(item)}
                  >
                    Inspect
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    aria-label={`Remove queued clip ${item.id}`}
                    onClick={() => void handleRemoveQueued(item.id)}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
