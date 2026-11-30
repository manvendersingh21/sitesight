import { useState, type ReactNode } from 'react';
import { Camera, ChevronLeft, Mic, Phone, Receipt, Send, Sparkles } from 'lucide-react';
import { notifyChatRecipient, sendChatMessage, type AreaContractorProfile, type BillRecord, type InAppChatMessage } from './api';
import { canDictate, dictateOnce } from './browserCapabilities';
import { firstName, formatUsd, initials } from './clientFlow';
import { draftAgentMessage } from './hybrid';

const URL_PATTERN = /(https:\/\/maps\.google\.com\/\?q=[-0-9.,]+)/g;

export function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, idx) =>
        part.startsWith('https://maps.google.com/?q=') ? (
          <a key={idx} href={part} target="_blank" rel="noreferrer" className="ss-link">
            Open map
          </a>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  );
}

export function BillCard({ bill, title }: { bill: BillRecord; title?: ReactNode }) {
  return (
    <article className="ss-bill-card" aria-label={`Bill ${formatUsd(bill.total_cents)}`}>
      <div className="ss-row">
        <strong>{title ?? `Bill from ${bill.business_name || bill.contractor_name}`}</strong>
        <span className="ss-amount">{formatUsd(bill.total_cents)}</span>
      </div>
      <ul className="ss-bill-lines">
        {bill.line_items.map((line, idx) => (
          <li key={`${line.label}-${idx}`}>
            <span>
              {line.label}
              {line.qty !== 1 ? ` × ${line.qty}` : ''}
            </span>
            <span>{formatUsd(Math.round(line.qty * line.unit_cents))}</span>
          </li>
        ))}
      </ul>
      {bill.notes && <p className="ss-muted">{bill.notes}</p>}
      <p className="ss-muted small">Sent {new Date(bill.sent_at || bill.created_at).toLocaleDateString()}</p>
    </article>
  );
}

export function ChatThreadView({
  perspective,
  contractor,
  customer,
  messages,
  bills,
  onBack,
  onCall,
  onBill,
  onAskAi,
}: {
  perspective: 'customer' | 'contractor';
  contractor: AreaContractorProfile;
  customer: { name: string; email: string };
  messages: InAppChatMessage[];
  bills: BillRecord[];
  onBack: () => void;
  onCall: () => void;
  onBill?: () => void;
  onAskAi?: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [agentInput, setAgentInput] = useState('');
  const [agentPreview, setAgentPreview] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentNote, setAgentNote] = useState('');
  const otherName = perspective === 'customer' ? contractor.name : customer.name;

  async function send(body: string, role: 'customer' | 'contractor' | 'ai_assistant') {
    const clean = body.trim();
    if (!clean) return;
    setSending(true);
    try {
      const sent = await sendChatMessage({
        contractor,
        customer_name: customer.name,
        customer_email: customer.email,
        sender_role: role,
        sender_name:
          role === 'ai_assistant'
            ? `${firstName(contractor.name)}'s AI assistant`
            : role === 'contractor'
              ? contractor.name
              : customer.name,
        on_behalf_of: role === 'ai_assistant' ? contractor.name : null,
        body: clean,
      });
      await notifyChatRecipient(sent, perspective === 'customer' ? 'contractor' : 'customer');
    } finally {
      setSending(false);
    }
  }

  async function draftWithAi(instruction: string) {
    const clean = instruction.trim();
    if (!clean) return;
    setAgentBusy(true);
    setAgentNote('');
    try {
      setAgentPreview(
        await draftAgentMessage({
          instruction: clean,
          contractorName: contractor.name,
          customerName: customer.name,
          trade: contractor.trade,
        }),
      );
    } catch (cause) {
      setAgentNote(cause instanceof Error ? cause.message : 'The AI is not available right now.');
    } finally {
      setAgentBusy(false);
    }
  }

  return (
    <section className="ss-thread" aria-label={`Chat with ${otherName}`}>
      <header className="ss-thread-head">
        <button type="button" className="ss-icon-btn" aria-label="Back to chats" onClick={onBack}>
          <ChevronLeft size={20} />
        </button>
        <div className="ss-avatar small">{initials(otherName)}</div>
        <div className="ss-thread-title">
          <strong>{otherName}</strong>
          <span>{perspective === 'customer' ? contractor.business_name : 'Customer'}</span>
        </div>
        <div className="ss-thread-actions">
          <button type="button" className="ss-chip-btn emerald" onClick={onCall}>
            <Phone size={15} /> Call
          </button>
          {onBill && (
            <button type="button" className="ss-chip-btn amber" onClick={onBill}>
              <Receipt size={15} /> Bill
            </button>
          )}
          {onAskAi && (
            <button type="button" className="ss-icon-btn violet" aria-label="Stuck? Ask AI" onClick={onAskAi}>
              <Camera size={18} />
            </button>
          )}
        </div>
      </header>

      <div className="ss-messages" role="log" aria-label="Messages">
        {messages.length === 0 && <p className="ss-empty">Say hi to {firstName(otherName)}.</p>}
        {messages.map((msg) => {
          const mine = msg.sender_role === perspective;
          const bill = msg.quote_id ? bills.find((b) => b.id === msg.quote_id) : undefined;
          return (
            <div key={msg.id} className={`ss-bubble ${msg.sender_role} ${mine ? 'mine' : ''}`}>
              <span className="ss-bubble-meta">
                {msg.sender_role === 'ai_assistant' ? <Sparkles size={12} /> : null} {msg.sender_name} ·{' '}
                {new Date(msg.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </span>
              <p>
                <LinkifiedText text={msg.body} />
              </p>
              {bill && <BillCard bill={bill} />}
            </div>
          );
        })}
      </div>

      {perspective === 'contractor' && (
        <div className="ss-agent-box">
          <form
            className="ss-composer agent"
            onSubmit={(e) => {
              e.preventDefault();
              void draftWithAi(agentInput);
            }}
          >
            <Sparkles size={16} className="ss-agent-icon" />
            <input
              value={agentInput}
              onChange={(e) => setAgentInput(e.target.value)}
              placeholder="Ask my AI to send…"
              aria-label="Ask my AI to send"
            />
            {canDictate() && (
              <button
                type="button"
                className="ss-icon-btn"
                aria-label="Speak to my AI"
                onClick={() =>
                  dictateOnce((text) => {
                    setAgentInput(text);
                    void draftWithAi(text);
                  })
                }
              >
                <Mic size={17} />
              </button>
            )}
            <button type="submit" className="ss-btn small violet" disabled={agentBusy || !agentInput.trim()}>
              {agentBusy ? '…' : 'Draft'}
            </button>
          </form>
          {agentNote && <p className="ss-note">{agentNote}</p>}
          {agentPreview && (
            <div className="ss-agent-preview" aria-label="AI draft">
              <textarea value={agentPreview} onChange={(e) => setAgentPreview(e.target.value)} rows={2} />
              <div className="ss-row">
                <button type="button" className="ss-btn ghost small" onClick={() => setAgentPreview('')}>
                  Discard
                </button>
                <button
                  type="button"
                  className="ss-btn violet small"
                  disabled={sending}
                  onClick={() => {
                    const text = agentPreview;
                    setAgentPreview('');
                    setAgentInput('');
                    void send(text, 'ai_assistant');
                  }}
                >
                  Send as AI
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <form
        className="ss-composer"
        onSubmit={(e) => {
          e.preventDefault();
          const text = draft;
          setDraft('');
          void send(text, perspective);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message ${firstName(otherName)}`}
          aria-label="Message"
        />
        <button type="submit" className="ss-icon-btn sky" aria-label="Send message" disabled={!draft.trim() || sending}>
          <Send size={18} />
        </button>
      </form>
    </section>
  );
}
