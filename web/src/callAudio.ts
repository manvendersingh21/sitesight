import { RINGBACK_OFF_MS, RINGBACK_ON_MS, RINGBACK_RINGS } from './clientFlow';

type AudioContextCtor = new () => AudioContext;

let sharedContext: AudioContext | null = null;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const legacy = (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return window.AudioContext || legacy || null;
}

export function unlockCallAudio(): AudioContext | null {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  try {
    if (!sharedContext || sharedContext.state === 'closed') sharedContext = new Ctor();
    const ctx = sharedContext;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const silent = ctx.createBuffer(1, 1, 22050);
    const node = ctx.createBufferSource();
    node.buffer = silent;
    node.connect(ctx.destination);
    node.start(0);
    return ctx;
  } catch {
    return null;
  }
}

export function getCallAudioContext(): AudioContext | null {
  return sharedContext && sharedContext.state !== 'closed' ? sharedContext : null;
}

export type ToneHandle = { stop: () => void };

const NOOP_HANDLE: ToneHandle = { stop: () => undefined };

function scheduleDualTone(
  ctx: AudioContext,
  output: AudioNode,
  freqs: [number, number],
  startAt: number,
  seconds: number,
  level: number,
): OscillatorNode[] {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(level, startAt + 0.03);
  gain.gain.setValueAtTime(level, startAt + seconds - 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + seconds);
  gain.connect(output);
  return freqs.map((freq) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(gain);
    osc.start(startAt);
    osc.stop(startAt + seconds + 0.02);
    return osc;
  });
}

export function playRingback(ctx: AudioContext | null, rings = RINGBACK_RINGS): ToneHandle {
  if (!ctx) return NOOP_HANDLE;
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.05;
    const cycle = (RINGBACK_ON_MS + RINGBACK_OFF_MS) / 1000;
    const oscillators: OscillatorNode[] = [];
    for (let i = 0; i < rings; i += 1) {
      oscillators.push(...scheduleDualTone(ctx, bus, [440, 480], t0 + i * cycle, RINGBACK_ON_MS / 1000, 0.08));
    }
    return {
      stop: () => {
        for (const osc of oscillators) {
          try {
            osc.stop();
          } catch {
            continue;
          }
        }
        bus.disconnect();
      },
    };
  } catch {
    return NOOP_HANDLE;
  }
}

export function startIncomingRing(): ToneHandle {
  const ctx = getCallAudioContext();
  const ringOnce = () => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([400, 200, 400]);
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const t0 = ctx.currentTime + 0.02;
    scheduleDualTone(ctx, ctx.destination, [400, 450], t0, 0.4, 0.1);
    scheduleDualTone(ctx, ctx.destination, [400, 450], t0 + 0.6, 0.4, 0.1);
  };
  ringOnce();
  const timer = window.setInterval(ringOnce, 3000);
  return { stop: () => window.clearInterval(timer) };
}

export function playChime(): void {
  const ctx = getCallAudioContext();
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime + 0.02;
    scheduleDualTone(ctx, ctx.destination, [784, 1046.5], t0, 0.22, 0.06);
  } catch {
    return;
  }
}
