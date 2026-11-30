import { fitWithin } from './clientFlow';
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function canDictate(): boolean {
  return speechCtor() !== null;
}

export function dictateOnce(onText: (text: string) => void, onDone?: (error?: string) => void): boolean {
  const Ctor = speechCtor();
  if (!Ctor) return false;
  try {
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const spoken = ev.results[0]?.[0]?.transcript?.trim();
      if (spoken) onText(spoken);
    };
    rec.onerror = (ev) => onDone?.(ev.error === 'not-allowed' ? 'Microphone is blocked.' : 'Could not hear that.');
    rec.onend = () => onDone?.();
    rec.start();
    return true;
  } catch {
    return false;
  }
}

export type AlertPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function alertPermission(): AlertPermission {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestAlertPermission(): Promise<AlertPermission> {
  if (alertPermission() === 'unsupported') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return alertPermission();
  }
}

export async function showLocalAlert(title: string, body: string, tag: string): Promise<void> {
  if (alertPermission() !== 'granted') return;
  const options = { body, tag, icon: '/favicon.svg', badge: '/favicon.svg' };
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.showNotification(title, options);
        return;
      }
    }
    new Notification(title, options);
  } catch {
    return;
  }
}

export function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(Object.assign(new Error('unavailable'), { code: 2 }));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 60_000,
    });
  });
}

export async function encodeWorkPhoto(
  file: Blob,
  maxEdge: number,
  maxChars: number,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    let edge = maxEdge;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const size = fitWithin(bitmap.width, bitmap.height, edge);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser cannot process photos.');
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      const quality = Math.max(0.45, 0.72 - attempt * 0.08);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= maxChars) return { dataUrl, ...size };
      edge = Math.round(edge * 0.8);
    }
    throw new Error('That photo is too large. Try another one.');
  } finally {
    bitmap.close();
  }
}

export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return standalone || Boolean((navigator as unknown as { standalone?: boolean }).standalone);
}
