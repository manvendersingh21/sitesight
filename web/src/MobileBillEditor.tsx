import { useState } from 'react';
import { Check, Mic, Package, Pencil, Plus, Save, Sparkles, Trash2, X } from 'lucide-react';
import {
  saveInventoryItem,
  sendBill,
  type AreaContractorProfile,
  type BillRecord,
} from './api';
import { canDictate, dictateOnce } from './browserCapabilities';
import {
  billTotalCents,
  filterInventory,
  formatUsd,
  inventoryLine,
  LABOR_RATES_CENTS_PER_HOUR,
  skuForCustomItem,
  type BillLineItem,
  type InventoryEntry,
} from './clientFlow';
import { parseSpokenBillItems } from './hybrid';

export type BillClient = { name: string; email: string; callId: string | null; bookingId: string | null };

type EditableLine = BillLineItem & { uid: string; priceText: string; qtyText: string };

let lineSeq = 0;
const editable = (line: BillLineItem): EditableLine => {
  lineSeq += 1;
  return { ...line, uid: `line_${lineSeq}`, priceText: (line.unit_cents / 100).toFixed(2), qtyText: String(line.qty) };
};

const centsFromDollars = (value: string) => Math.max(0, Math.round((Number.parseFloat(value) || 0) * 100));
const dollars = (cents: number) => (cents / 100).toFixed(2);

export function BillEditor({
  contractor,
  clients,
  initialClientEmail,
  inventory,
  onSent,
  onCancel,
}: {
  contractor: AreaContractorProfile;
  clients: BillClient[];
  initialClientEmail?: string;
  inventory: InventoryEntry[];
  onSent: (bill: BillRecord) => void;
  onCancel: () => void;
}) {
  const [clientEmail, setClientEmail] = useState(initialClientEmail ?? clients[0]?.email ?? '');
  const [hours, setHours] = useState('1');
  const [rate, setRate] = useState(dollars(LABOR_RATES_CENTS_PER_HOUR[contractor.trade]));
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [showInventory, setShowInventory] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customPrice, setCustomPrice] = useState('');
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [note, setNote] = useState('');
  const [editingSku, setEditingSku] = useState('');
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [sending, setSending] = useState(false);

  const client = clients.find((c) => c.email === clientEmail) ?? null;
  const labor: BillLineItem = {
    label: 'Labor',
    qty: Math.max(0, Number.parseFloat(hours) || 0),
    unit_cents: centsFromDollars(rate),
    kind: 'labor',
    sku: null,
  };
  const allLines: BillLineItem[] = [
    labor,
    ...lines.map(({ label, qty, unit_cents, kind, sku }) => ({ label, qty, unit_cents, kind, sku })),
  ];
  const total = billTotalCents(allLines);
  const matches = filterInventory(inventory, contractor.trade, search);

  const updateLine = (uid: string, patch: Partial<EditableLine>) =>
    setLines((prev) => prev.map((line) => (line.uid === uid ? { ...line, ...patch } : line)));

  function addCustom() {
    const label = customLabel.trim();
    if (!label) return;
    setLines((prev) => [
      ...prev,
      editable({
        label,
        qty: Math.max(0, Number.parseFloat(customQty) || 1),
        unit_cents: centsFromDollars(customPrice),
        kind: 'other',
        sku: null,
      }),
    ]);
    setCustomLabel('');
    setCustomQty('1');
    setCustomPrice('');
  }

  async function addFromText(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setAiBusy(true);
    setNote('');
    try {
      const items = await parseSpokenBillItems(clean, contractor.trade);
      setLines((prev) => [
        ...prev,
        ...items.map((item) => editable({ ...item, kind: 'other', sku: null })),
      ]);
      setAiText('');
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : 'The AI could not read that. Add the item by hand.');
    } finally {
      setAiBusy(false);
    }
  }

  async function saveLineToInventory(uid: string) {
    const line = lines.find((l) => l.uid === uid);
    if (!line) return;
    const sku = skuForCustomItem(line.label, contractor.trade);
    await saveInventoryItem({
      id: sku,
      sku,
      name: line.label,
      service_type: contractor.trade,
      unit_price_cents: line.unit_cents,
      quantity: 0,
      contractor_id: contractor.id,
    });
    updateLine(uid, { sku, kind: 'part' });
    setNote(`Saved "${line.label}" to inventory.`);
  }

  async function saveInventoryEdit(item: InventoryEntry) {
    await saveInventoryItem({ ...item, name: editName.trim() || item.name, unit_price_cents: centsFromDollars(editPrice) });
    setEditingSku('');
  }

  async function submit() {
    if (!client) {
      setNote('Pick a client first.');
      return;
    }
    if (total <= 0) {
      setNote('Add labor or at least one item.');
      return;
    }
    setSending(true);
    try {
      const bill = await sendBill({
        contractor,
        customerName: client.name,
        customerEmail: client.email,
        callId: client.callId,
        bookingId: client.bookingId,
        lineItems: allLines,
        notes,
      });
      onSent(bill);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="ss-sheet" aria-label="Bill editor">
      <header className="ss-sheet-head">
        <h2>New bill</h2>
        <button type="button" className="ss-icon-btn" aria-label="Close bill editor" onClick={onCancel}>
          <X size={20} />
        </button>
      </header>

      <label className="ss-field">
        <span>Client</span>
        <select value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} aria-label="Client">
          {clients.length === 0 && <option value="">No clients yet</option>}
          {clients.map((c) => (
            <option key={c.email} value={c.email}>
              {c.name || 'Customer'}
            </option>
          ))}
        </select>
      </label>

      <div className="ss-labor">
        <label className="ss-field">
          <span>Labor hours</span>
          <input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Labor hours" />
        </label>
        <label className="ss-field">
          <span>Rate $/hr</span>
          <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Hourly rate" />
        </label>
        <strong className="ss-amount">{formatUsd(billTotalCents([labor]))}</strong>
      </div>

      {lines.length > 0 && (
        <ul className="ss-edit-lines" aria-label="Bill items">
          {lines.map((line, idx) => (
            <li key={line.uid}>
              <input
                value={line.label}
                onChange={(e) => updateLine(line.uid, { label: e.target.value })}
                aria-label={`Item ${idx + 1} name`}
              />
              <input
                className="qty"
                inputMode="decimal"
                value={line.qtyText}
                onChange={(e) =>
                  updateLine(line.uid, {
                    qtyText: e.target.value,
                    qty: Math.max(0, Number.parseFloat(e.target.value) || 0),
                  })
                }
                aria-label={`Item ${idx + 1} quantity`}
              />
              <input
                className="price"
                inputMode="decimal"
                value={line.priceText}
                onChange={(e) =>
                  updateLine(line.uid, { priceText: e.target.value, unit_cents: centsFromDollars(e.target.value) })
                }
                aria-label={`Item ${idx + 1} price`}
              />
              {!line.sku && (
                <button
                  type="button"
                  className="ss-icon-btn"
                  aria-label={`Save ${line.label} to inventory`}
                  onClick={() => void saveLineToInventory(line.uid)}
                >
                  <Save size={16} />
                </button>
              )}
              <button
                type="button"
                className="ss-icon-btn coral"
                aria-label={`Delete ${line.label}`}
                onClick={() => setLines((prev) => prev.filter((l) => l.uid !== line.uid))}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="ss-add-row">
        <button type="button" className="ss-chip-btn sky" onClick={() => setShowInventory((v) => !v)}>
          <Package size={15} /> From inventory
        </button>
      </div>

      {showInventory && (
        <div className="ss-inventory" aria-label="Inventory">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search parts"
            aria-label="Search inventory"
          />
          <ul>
            {matches.map((item) =>
              editingSku === item.sku ? (
                <li key={item.sku} className="editing">
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} aria-label="Item name" />
                  <input
                    className="price"
                    inputMode="decimal"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    aria-label="Item price"
                  />
                  <button type="button" className="ss-icon-btn emerald" aria-label="Save item" onClick={() => void saveInventoryEdit(item)}>
                    <Check size={16} />
                  </button>
                </li>
              ) : (
                <li key={item.sku}>
                  <span>
                    {item.name}
                    <small>{formatUsd(item.unit_price_cents)}</small>
                  </span>
                  <button
                    type="button"
                    className="ss-icon-btn"
                    aria-label={`Edit ${item.name}`}
                    onClick={() => {
                      setEditingSku(item.sku);
                      setEditName(item.name);
                      setEditPrice(dollars(item.unit_price_cents));
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="ss-chip-btn emerald"
                    aria-label={`Add ${item.name}`}
                    onClick={() => setLines((prev) => [...prev, editable(inventoryLine(item))])}
                  >
                    <Plus size={14} /> Add
                  </button>
                </li>
              ),
            )}
            {matches.length === 0 && <li className="ss-muted">No parts match.</li>}
          </ul>
        </div>
      )}

      <form
        className="ss-custom-item"
        aria-label="Custom item"
        onSubmit={(e) => {
          e.preventDefault();
          addCustom();
        }}
      >
        <input value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Custom item" aria-label="Custom item name" />
        <input className="qty" inputMode="decimal" value={customQty} onChange={(e) => setCustomQty(e.target.value)} aria-label="Custom item quantity" />
        <input className="price" inputMode="decimal" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} placeholder="$" aria-label="Custom item price" />
        <button type="submit" className="ss-icon-btn emerald" aria-label="Add custom item">
          <Plus size={17} />
        </button>
      </form>

      <form
        className="ss-composer agent"
        onSubmit={(e) => {
          e.preventDefault();
          void addFromText(aiText);
        }}
      >
        <Sparkles size={16} className="ss-agent-icon" />
        <input
          value={aiText}
          onChange={(e) => setAiText(e.target.value)}
          placeholder='Say or type "breaker 1, $50"'
          aria-label="Describe items for AI"
        />
        {canDictate() && (
          <button
            type="button"
            className="ss-icon-btn"
            aria-label="Speak items"
            onClick={() =>
              dictateOnce((text) => {
                setAiText(text);
                void addFromText(text);
              })
            }
          >
            <Mic size={17} />
          </button>
        )}
        <button type="submit" className="ss-btn small violet" disabled={aiBusy || !aiText.trim()}>
          {aiBusy ? '…' : 'Add'}
        </button>
      </form>

      <label className="ss-field">
        <span>Note (optional)</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Bill note" />
      </label>

      {note && (
        <p className="ss-note" role="status">
          {note}
        </p>
      )}

      <footer className="ss-sheet-foot">
        <div>
          <span className="ss-muted">Total</span>
          <strong className="ss-total" data-testid="bill-total">
            {formatUsd(total)}
          </strong>
        </div>
        <button type="button" className="ss-btn emerald" disabled={sending || !client} onClick={() => void submit()}>
          {sending ? 'Sending…' : 'Send bill'}
        </button>
      </footer>
    </section>
  );
}
