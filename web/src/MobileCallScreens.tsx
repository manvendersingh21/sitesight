import { useState, useSyncExternalStore } from 'react';
import { Bot, MapPin, Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Send } from 'lucide-react';
import type { AiCallController, DirectCallController } from './callControllers';
import { canDictate, dictateOnce } from './browserCapabilities';
import { firstName, initials } from './clientFlow';
import { useCallDurationTimer } from './hooks/useSiteSightEffects';
import type { LiveCallSession } from './api';

const formatTimer = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

function CallAvatar({ name, live, tone }: { name: string; live: boolean; tone: 'violet' | 'emerald' | 'sky' }) {
  return (
    <div className={`ss-call-avatar-wrap ${live ? 'is-live' : ''}`}>
      <span className="ss-pulse" />
      <span className="ss-pulse delay" />
      <div className={`ss-call-avatar tone-${tone}`}>{initials(name)}</div>
    </div>
  );
}

export function AiCallScreen({
  controller,
  onEnded,
}: {
  controller: AiCallController;
  onEnded: (result: { threadId: string } | null) => void;
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useCallDurationTimer(snap.phase === 'live', setElapsed);
  const pro = controller.pro;
  const status =
    snap.phase === 'ringing'
      ? 'Ringing…'
      : snap.phase === 'live'
        ? `AI receptionist for ${firstName(pro.name)}`
        : `Sending your request to ${firstName(pro.name)}…`;

  async function hangUp() {
    const result = await controller.end().catch(() => null);
    onEnded(result);
  }

  return (
    <div className="ss-call" role="dialog" aria-label="AI receptionist call">
      <div className="ss-call-top">
        <span className="ss-pill violet">
          <Bot size={14} /> AI receptionist
        </span>
        <span className="ss-call-timer">{snap.phase === 'live' ? formatTimer(elapsed) : ''}</span>
      </div>
      <div className="ss-call-center">
        <CallAvatar name={pro.name} live={snap.phase !== 'ended'} tone="violet" />
        <h2>{pro.business_name}</h2>
        <p className="ss-call-status" role="status">
          {status}
        </p>
      </div>

      <div className="ss-call-transcript" aria-label="Call transcript">
        {snap.transcript.map((turn, idx) => (
          <p key={`${turn.at}-${idx}`} className={`ss-turn ${turn.role}`}>
            <strong>{turn.role === 'customer' ? 'You' : 'AI'}</strong> {turn.text}
          </p>
        ))}
        {snap.note && <p className="ss-call-note">{snap.note}</p>}
      </div>

      <form
        className="ss-call-input"
        onSubmit={(e) => {
          e.preventDefault();
          controller.sendTyped(draft);
          setDraft('');
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type instead of talking"
          aria-label="Message the AI receptionist"
          disabled={snap.phase === 'ending' || snap.phase === 'ended'}
        />
        <button type="submit" className="ss-icon-btn" aria-label="Send" disabled={!draft.trim()}>
          <Send size={18} />
        </button>
      </form>

      <div className="ss-call-controls">
        {snap.voice === 'gemini_live' ? (
          <button
            type="button"
            className={snap.muted ? 'ss-ctrl active' : 'ss-ctrl'}
            aria-pressed={snap.muted}
            onClick={() => controller.setMuted(!snap.muted)}
          >
            <span>{snap.muted ? <MicOff size={22} /> : <Mic size={22} />}</span>
            {snap.muted ? 'Unmute' : 'Mute'}
          </button>
        ) : (
          <button
            type="button"
            className={listening ? 'ss-ctrl active' : 'ss-ctrl'}
            disabled={!canDictate() || snap.phase === 'ending' || snap.phase === 'ended'}
            onClick={() => {
              setListening(true);
              const started = dictateOnce(
                (text) => controller.sendTyped(text),
                () => setListening(false),
              );
              if (!started) setListening(false);
            }}
          >
            <span>
              <Mic size={22} />
            </span>
            {listening ? 'Listening' : 'Speak'}
          </button>
        )}
        <button
          type="button"
          className={snap.location ? 'ss-ctrl active' : 'ss-ctrl'}
          onClick={() => void controller.shareLocation()}
          disabled={snap.phase === 'ending' || snap.phase === 'ended'}
        >
          <span>
            <MapPin size={22} />
          </span>
          Location
        </button>
        <button
          type="button"
          className="ss-ctrl end"
          aria-label="End call"
          onClick={() => void hangUp()}
          disabled={snap.phase === 'ending'}
        >
          <span>
            <PhoneOff size={22} />
          </span>
          End
        </button>
      </div>
    </div>
  );
}

export function DirectCallScreen({
  controller,
  onClose,
  onTryAi,
}: {
  controller: DirectCallController;
  onClose: () => void;
  onTryAi?: () => void;
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [elapsed, setElapsed] = useState(0);
  useCallDurationTimer(snap.phase === 'connected', setElapsed);
  const over = ['ended', 'missed', 'busy', 'failed'].includes(snap.phase);
  const name = controller.otherName;
  const status =
    snap.phase === 'ringing'
      ? 'Calling…'
      : snap.phase === 'connecting'
        ? 'Connecting…'
        : snap.phase === 'connected'
          ? formatTimer(elapsed)
          : snap.phase === 'missed'
            ? 'No answer'
            : snap.phase === 'busy'
              ? `${firstName(name)} can't talk right now`
              : snap.phase === 'failed'
                ? snap.error || 'The call failed.'
                : 'Call ended';

  return (
    <div className="ss-call direct" role="dialog" aria-label="In-app call">
      <div className="ss-call-top">
        <span className="ss-pill emerald">
          <Phone size={14} /> In-app call
        </span>
      </div>
      <div className="ss-call-center">
        <CallAvatar name={name} live={!over} tone="emerald" />
        <h2>{name}</h2>
        <p className="ss-call-status" role="status">
          {status}
        </p>
      </div>
      {over ? (
        <div className="ss-call-after">
          {onTryAi && snap.phase !== 'ended' && (
            <button type="button" className="ss-btn violet" onClick={onTryAi}>
              <Bot size={18} /> Talk to the AI receptionist
            </button>
          )}
          <button type="button" className="ss-btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      ) : (
        <div className="ss-call-controls two">
          <button
            type="button"
            className={snap.muted ? 'ss-ctrl active' : 'ss-ctrl'}
            aria-pressed={snap.muted}
            onClick={() => controller.setMuted(!snap.muted)}
          >
            <span>{snap.muted ? <MicOff size={22} /> : <Mic size={22} />}</span>
            {snap.muted ? 'Unmute' : 'Mute'}
          </button>
          <button type="button" className="ss-ctrl end" aria-label="End call" onClick={() => controller.hangup()}>
            <span>
              <PhoneOff size={22} />
            </span>
            End
          </button>
        </div>
      )}
    </div>
  );
}

export function IncomingCallSheet({
  call,
  fromName,
  onAnswer,
  onDecline,
}: {
  call: LiveCallSession;
  fromName: string;
  onAnswer: (call: LiveCallSession) => void;
  onDecline: (call: LiveCallSession) => void;
}) {
  return (
    <div className="ss-call incoming" role="dialog" aria-label="Incoming call">
      <div className="ss-call-top">
        <span className="ss-pill sky">
          <PhoneIncoming size={14} /> Incoming call
        </span>
      </div>
      <div className="ss-call-center">
        <CallAvatar name={fromName} live tone="sky" />
        <h2>{fromName}</h2>
        <p className="ss-call-status">is calling you in SiteSight</p>
      </div>
      <div className="ss-call-controls two">
        <button type="button" className="ss-ctrl end" aria-label="Decline" onClick={() => onDecline(call)}>
          <span>
            <PhoneOff size={22} />
          </span>
          Decline
        </button>
        <button type="button" className="ss-ctrl answer" aria-label="Answer" onClick={() => onAnswer(call)}>
          <span>
            <Phone size={22} />
          </span>
          Answer
        </button>
      </div>
    </div>
  );
}
