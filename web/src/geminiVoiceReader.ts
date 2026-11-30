import { getAI, getGenerativeModel, GoogleAIBackend, ResponseModality } from 'firebase/ai';
import { ensureAppCheck, firebaseApp, getHybridRemoteSettings } from './firebase';

export const GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';

export type VoiceReadout = { voice: 'gemini' } | { voice: 'device'; reason: string };

let audioContext: AudioContext | null = null;
let playingNode: AudioBufferSourceNode | null = null;

function base64ToPcmFloat(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) out[i] = pcm[i] / 32768;
  return out;
}

async function synthesize(script: string): Promise<string> {
  if (!firebaseApp) throw new Error('Firebase is not configured in this build');
  ensureAppCheck();
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    model: GEMINI_TTS_MODEL,
    generationConfig: {
      responseModalities: [ResponseModality.AUDIO],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: getHybridRemoteSettings().liveVoiceName } } },
    },
  });
  const result = await model.generateContent(
    `Read these repair steps aloud clearly and calmly, like a senior technician guiding a colleague:\n${script}`,
  );
  for (const part of result.response.candidates?.[0]?.content?.parts ?? []) {
    if ('inlineData' in part && part.inlineData?.mimeType?.toLowerCase().startsWith('audio/')) {
      return part.inlineData.data;
    }
  }
  throw new Error('Gemini returned no audio');
}

function speakOnDevice(script: string, onEnd: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const utterance = new SpeechSynthesisUtterance(script);
  utterance.onend = onEnd;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

/** Stops whichever voice is reading. */
export function stopVoiceReadout(): void {
  try {
    playingNode?.stop();
  } catch {
    playingNode = null;
  }
  playingNode = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

/**
 * Reads repair guidance in a Gemini text-to-speech voice (Firebase AI Logic, audio output);
 * falls back to the browser voice when offline or on error and reports which voice spoke.
 */
export async function readAloudWithGeminiVoice(text: string, onEnd: () => void): Promise<VoiceReadout> {
  stopVoiceReadout();
  const script = text.trim().slice(0, 1500);
  if (!script) return { voice: 'device', reason: 'nothing to read' };
  const online = typeof navigator === 'undefined' || navigator.onLine;
  if (!online) {
    speakOnDevice(script, onEnd);
    return { voice: 'device', reason: 'offline' };
  }
  try {
    const samples = base64ToPcmFloat(await synthesize(script));
    audioContext = audioContext ?? new AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
    const buffer = audioContext.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);
    const node = audioContext.createBufferSource();
    node.buffer = buffer;
    node.connect(audioContext.destination);
    node.onended = () => {
      if (playingNode === node) playingNode = null;
      onEnd();
    };
    playingNode = node;
    node.start();
    return { voice: 'gemini' };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : 'Gemini voice unavailable';
    if (!speakOnDevice(script, onEnd)) onEnd();
    return { voice: 'device', reason };
  }
}
