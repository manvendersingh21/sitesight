import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Mic, MicOff, Sparkles, Square, Video, VideoOff, Volume2, X } from 'lucide-react';
import { canDictate, dictateOnce } from './browserCapabilities';
import { getTechHelp, readFileAsBase64, type ServiceType, type TechHelpAnswer } from './hybrid';
import { readAloudWithGeminiVoice, stopVoiceReadout } from './geminiVoiceReader';
import { useLiveCoach, usePhotoPreviewUrls } from './hooks/useSiteSightEffects';

export function TechHelpPanel({
  trade,
  jobContext,
  onClearContext,
}: {
  trade: ServiceType;
  jobContext: string;
  onClearContext: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [answerMeta, setAnswerMeta] = useState<Omit<TechHelpAnswer, 'text'> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const previews = usePhotoPreviewUrls(files);
  const [coachOpen, setCoachOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');

  function toggleListen() {
    if (speaking) {
      stopVoiceReadout();
      setSpeaking(false);
      setVoiceNote('');
      return;
    }
    setSpeaking(true);
    setVoiceNote('Getting Gemini voice…');
    void readAloudWithGeminiVoice(answer, () => {
      setSpeaking(false);
      setVoiceNote('');
    }).then((result) =>
      setVoiceNote(
        result.voice === 'gemini' ? 'Speaking · Gemini voice (cloud)' : `Speaking · device voice (${result.reason})`,
      ),
    );
  }

  async function ask() {
    setBusy(true);
    setError('');
    setAnswer('');
    setAnswerMeta(null);
    try {
      const photos = await Promise.all(files.slice(0, 4).map((file) => readFileAsBase64(file)));
      const result = await getTechHelp({ photos, question, trade, jobContext });
      setAnswer(result.text);
      setAnswerMeta({ source: result.source, latencyMs: result.latencyMs });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tech Help is not available right now.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ss-stack" aria-label="Tech Help">
      <div className="ss-hero-card violet">
        <Sparkles size={22} />
        <div>
          <h2>Tech Help</h2>
          <p>Snap the problem, ask, get steps.</p>
        </div>
      </div>

      <div className="ss-coach-card">
        <Video size={22} />
        <div>
          <strong>Live coach</strong>
          <p>Point your camera at the equipment and talk. Gemini sees it and coaches you by voice.</p>
        </div>
        <button
          type="button"
          className="ss-btn emerald"
          onClick={() => setCoachOpen(true)}
          disabled={typeof navigator !== 'undefined' && !navigator.onLine}
        >
          <Camera size={16} /> Start live coach · camera + voice
        </button>
        {typeof navigator !== 'undefined' && !navigator.onLine && (
          <p className="ss-note">Live coaching needs a connection.</p>
        )}
      </div>

      {jobContext && (
        <div className="ss-context" aria-label="Job context">
          <span>{jobContext}</span>
          <button type="button" className="ss-icon-btn" aria-label="Remove job context" onClick={onClearContext}>
            <X size={16} />
          </button>
        </div>
      )}

      <label className="ss-photo-drop">
        <Camera size={26} />
        <span>{files.length ? `${files.length} photo${files.length === 1 ? '' : 's'}` : 'Take or pick photos'}</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          aria-label="Photos"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))}
        />
      </label>

      {previews.length > 0 && (
        <div className="ss-photo-strip">
          {previews.map((url, idx) => (
            <img key={url} src={url} alt={`Photo ${idx + 1}`} />
          ))}
        </div>
      )}

      <div className="ss-composer">
        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What are you stuck on?"
          aria-label="Question"
        />
        {canDictate() && (
          <button
            type="button"
            className="ss-icon-btn"
            aria-label="Speak question"
            onClick={() => dictateOnce((text) => setQuestion(text))}
          >
            <Mic size={17} />
          </button>
        )}
      </div>

      <button
        type="button"
        className="ss-btn violet"
        disabled={busy || (!question.trim() && files.length === 0)}
        onClick={() => void ask()}
      >
        {busy ? (files.length ? 'Thinking… (Cloud Gemini)' : 'Thinking… (Gemini Nano first)') : 'Get help'}
      </button>

      {error && (
        <p className="ss-note" role="status">
          {error}
        </p>
      )}
      {answer && (
        <article className="ss-answer" aria-label="Tech Help answer">
          {answerMeta && (
            <p className="small" data-testid="tech-help-source">
              {answerMeta.source === 'on_device'
                ? `ON_DEVICE · Gemini Nano on this device · ${answerMeta.latencyMs} ms`
                : `IN_CLOUD · Gemini via Firebase AI Logic · ${answerMeta.latencyMs} ms`}
            </p>
          )}
          <div className="ss-listen-row">
            <button type="button" className="ss-btn ghost small" onClick={toggleListen}>
              {speaking ? <Square size={14} /> : <Volume2 size={14} />} {speaking ? 'Stop' : 'Listen'}
            </button>
            <span className="small">{voiceNote || 'Reads the steps in a Gemini voice'}</span>
          </div>
          {answer}
        </article>
      )}

      {coachOpen && <LiveCoachOverlay trade={trade} jobContext={[jobContext, question].filter(Boolean).join(' · ')} onClose={() => setCoachOpen(false)} />}
    </section>
  );
}

function LiveCoachOverlay({ trade, jobContext, onClose }: { trade: string; jobContext: string; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const coach = useLiveCoach({ active: true, trade, jobContext, videoRef });
  return createPortal(
    <div className="ss-coach-overlay" role="dialog" aria-label="Live coach">
      <video ref={videoRef} className="ss-coach-video" playsInline muted />
      <div className="ss-coach-top">
        <span className="ss-coach-pill">
          {coach.status === 'live' ? '● LIVE COACH · Gemini sees your camera' : coach.status === 'error' ? 'Coach unavailable' : 'Connecting coach…'}
        </span>
        {coach.notice && <p className="ss-coach-notice">{coach.notice}</p>}
      </div>
      <div className="ss-coach-bottom">
        {coach.lines.slice(-4).map((line, idx) => (
          <p key={`${idx}-${line.text.slice(0, 12)}`} className={`ss-coach-line ${line.speaker === 'Coach' ? 'coach' : 'you'}`}>
            <strong>{line.speaker}:</strong> {line.text}
          </p>
        ))}
        <div className="ss-coach-controls">
          <button type="button" className="ss-coach-btn" onClick={coach.toggleMute} aria-pressed={coach.muted}>
            {coach.muted ? <MicOff size={20} /> : <Mic size={20} />}
            <span>{coach.muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button type="button" className="ss-coach-btn" onClick={coach.toggleCamera} aria-pressed={!coach.cameraOn}>
            {coach.cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            <span>{coach.cameraOn ? 'Camera on' : 'Camera off'}</span>
          </button>
          <button type="button" className="ss-coach-btn end" onClick={onClose}>
            <X size={22} />
            <span>End</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
