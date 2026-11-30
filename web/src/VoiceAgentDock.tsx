import { useRef, useState } from 'react';
import { Camera, Mic, MicOff, PhoneCall, PhoneOff, Send, Sparkles, WifiOff, X } from 'lucide-react';
import { isFirebaseConfigured } from './firebase';
import { SiteSightLiveVoiceController, type VoiceMode, type VoiceTranscriptItem } from './geminiLiveVoice';
import { useVoiceDockLifecycle } from './hooks/useSiteSightEffects';
import { readPhoto } from './PhotoInput';

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

export function VoiceAgentDock() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(false);
  const [mode, setMode] = useState<VoiceMode>('gemini_live');
  const [status, setStatus] = useState('Google Gemini Live ready');
  const [textTurn, setTextTurn] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [transcript, setTranscript] = useState<VoiceTranscriptItem[]>([]);
  const controllerRef = useRef<SiteSightLiveVoiceController | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  if (!controllerRef.current) {
    controllerRef.current = new SiteSightLiveVoiceController();
  }

  useVoiceDockLifecycle(controllerRef, setOpen);

  function pushLine(speaker: VoiceTranscriptItem['speaker'], text: string, where: 'on_device' | 'in_cloud') {
    setTranscript((prev) => [
      ...prev.slice(-14),
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        speaker,
        text,
        where,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }

  async function toggleCall() {
    const controller = controllerRef.current;
    if (!controller) return;
    setError('');

    if (active) {
      await controller.stop();
      setActive(false);
      setStatus('Call ended');
      return;
    }

    if (!isFirebaseConfigured()) {
      setMode('offline_on_device');
      setStatus('Offline / Local Triage mode (configure Firebase for Gemini Live audio)');
      setActive(true);
      return;
    }

    setBusy(true);
    try {
      const startedMode = await controller.startGeminiLive({
        onTranscript: (item) => setTranscript((prev) => [...prev.slice(-14), item]),
        onStateChange: (next) => setStatus(next),
      });
      setMode(startedMode);
      setActive(true);
      if (startedMode === 'offline_on_device') {
        setStatus('Offline Dead-Zone Voice · Using On-Device Gemini Nano 4');
      } else {
        pushLine('agent', 'Connected to SiteSight Live (Google Gemini). Describe the issue or share a photo.', 'in_cloud');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start Google Gemini Live.');
      setMode('offline_on_device');
      setStatus('Switched to Offline / Text Hybrid Voice fallback');
    } finally {
      setBusy(false);
    }
  }

  function dictateOfflineSpeech() {
    const SpeechCtor = window.SpeechRecognition ?? window.webkitSpeechRecognition;

    if (!SpeechCtor) {
      setError('Browser SpeechRecognition is unavailable here. Type below to run On-Device Gemini Nano 4 voice triage.');
      return;
    }

    const recognition = new SpeechCtor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    setStatus('Listening locally on device…');
    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript?.trim();
      if (!spoken) return;
      void handleVoiceText(spoken, true);
    };
    recognition.onerror = () => setError('Microphone capture was interrupted.');
    recognition.start();
  }

  async function handleVoiceText(message = textTurn.trim(), forceOffline = false) {
    if (!message || !controllerRef.current) return;
    setError('');
    setTextTurn('');

    const useOffline = forceOffline || mode === 'offline_on_device' || (typeof navigator !== 'undefined' && !navigator.onLine);
    pushLine('caller', message, useOffline ? 'on_device' : 'in_cloud');

    if (!useOffline && controllerRef.current.isConnected) {
      try {
        await controllerRef.current.sendTextTurn(message);
        return;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Live session failed; running hybrid fallback.');
      }
    }

    try {
      const result = await controllerRef.current.runOfflineVoiceTurn(message);
      pushLine('agent', result.reply, result.where);
      setStatus(result.where === 'on_device' ? 'Replied on-device (Gemini Nano 4)' : 'Replied via Cloud Gemini');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Voice triage could not process this message.');
    }
  }

  async function handleAttachPhoto(file: File | undefined) {
    if (!file || !controllerRef.current) return;
    setError('');
    setBusy(true);
    try {
      const photo = await readPhoto(file);
      pushLine('caller', `Shared photo: ${file.name}`, 'in_cloud');
      const summary = await controllerRef.current.sendPhotoToCall(photo);
      pushLine('agent', summary, 'in_cloud');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Photo analysis failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="voice-dock">
      {!open ? (
        <button
          type="button"
          className="voice-fab"
          onClick={() => setOpen(true)}
          aria-label="Open SiteSight Live Google Voice Agent"
        >
          <Sparkles size={17} />
          <span>Talk to SiteSight Live</span>
          <span className="voice-chip">Google Gemini</span>
        </button>
      ) : (
        <section className="voice-panel" aria-label="SiteSight Live Google Voice Agent">
          <div className="voice-panel-header">
            <div>
              <p className="eyebrow">GOOGLE GEMINI LIVE · HYBRID VOICE</p>
              <h2>SiteSight Live</h2>
            </div>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => setOpen(false)}
              aria-label="Minimize voice dock"
            >
              <X size={15} />
            </button>
          </div>

          <div className="voice-status-bar">
            <span className={`source-pill ${mode === 'offline_on_device' ? 'on-device' : 'in-cloud'}`}>
              {mode === 'offline_on_device' ? (
                <>
                  <WifiOff size={12} /> ON-DEVICE VOICE
                </>
              ) : (
                <>
                  <Mic size={12} /> GEMINI LIVE AUDIO
                </>
              )}
            </span>
            <span className="small">{status}</span>
          </div>

          <div className="voice-controls">
            <button
              type="button"
              className={`button ${active ? 'secondary' : 'primary'} small-button`}
              disabled={busy}
              onClick={() => {
                void toggleCall();
              }}
            >
              {active ? (
                <>
                  <PhoneOff size={15} /> End live call
                </>
              ) : (
                <>
                  <PhoneCall size={15} /> Start Gemini Live call
                </>
              )}
            </button>
            <button
              type="button"
              className="button secondary small-button"
              onClick={dictateOfflineSpeech}
              title="Run offline on-device voice triage with Gemini Nano 4"
            >
              {mode === 'offline_on_device' ? <MicOff size={15} /> : <Mic size={15} />}
              Offline Nano voice
            </button>
            <button
              type="button"
              className="button secondary small-button"
              disabled={busy}
              onClick={() => photoInputRef.current?.click()}
            >
              <Camera size={15} /> Add photo
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void handleAttachPhoto(file);
              }}
            />
          </div>

          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}

          <div className="voice-transcript" aria-live="polite">
            {transcript.length === 0 ? (
              <p className="small">
                Start a real-time Google Gemini Live voice call with Firestore tool calling, or switch to Offline Nano
                voice when working in basements and dead zones.
              </p>
            ) : (
              transcript.map((item) => (
                <div key={item.id} className={`voice-turn ${item.speaker}`}>
                  <div className="voice-turn-meta">
                    <strong>{item.speaker === 'caller' ? 'You' : item.speaker === 'tool' ? 'Firestore Tool' : 'SiteSight Live'}</strong>
                    <span className={`source-pill ${item.where === 'on_device' ? 'on-device' : 'in-cloud'}`}>
                      {item.where === 'on_device' ? 'ON_DEVICE' : 'IN_CLOUD'}
                    </span>
                  </div>
                  <p>{item.text}</p>
                </div>
              ))
            )}
          </div>

          <form
            className="voice-input-row"
            onSubmit={(event) => {
              event.preventDefault();
              void handleVoiceText();
            }}
          >
            <input
              value={textTurn}
              onChange={(event) => setTextTurn(event.target.value)}
              placeholder="Ask or describe problem (or speak via mic)…"
              aria-label="Message SiteSight Live"
            />
            <button type="submit" className="button primary small-button" aria-label="Send voice message">
              <Send size={15} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
