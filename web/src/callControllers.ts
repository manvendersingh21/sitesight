import { playRingback, unlockCallAudio, type ToneHandle } from './callAudio';
import {
  AI_ANSWER_AFTER_MS,
  appendTranscript,
  buildCallerLocation,
  CALL_SUMMARY_TIMEOUT_MS,
  callerTurnsText,
  DIRECT_CALL_TIMEOUT_MS,
  fallbackCallSummary,
  firstName,
  geolocationErrorMessage,
  type CallerLocationValue,
  type TranscriptEntry,
} from './clientFlow';
import { createRemoteAudioElement, DirectCallPeer } from './directCall';
import { getCurrentPosition } from './browserCapabilities';
import { isFirebaseConfigured } from './firebase';
import {
  createRequestFromAiCallInFirestore,
  endDirectCallInFirestore,
  isFinishedCallStatus,
  markDirectCallMissedInFirestore,
  startContractorCallInFirestore,
  startDirectCallInFirestore,
  subscribeSingleCallInFirestore,
  updateContractorCallInFirestore,
  type AreaContractorProfile,
  type LiveCallSession,
} from './firestoreStore';
import { buildReceptionistInstruction, ReceptionistLiveSession } from './geminiLiveVoice';
import { summarizeCallTranscript, triageServiceRequest } from './hybrid';

type Listener = () => void;

class Observable<S> {
  private listeners = new Set<Listener>();
  constructor(protected state: S) {}
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = (): S => this.state;
  protected set(patch: Partial<S>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

export function speakText(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    return;
  }
}

function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

export type AiCallSnapshot = {
  phase: 'ringing' | 'live' | 'ending' | 'ended';
  transcript: TranscriptEntry[];
  muted: boolean;
  location: CallerLocationValue | null;
  note: string;
  voice: 'gemini_live' | 'text';
  summary: string;
  urgency: 'routine' | 'urgent' | 'emergency';
};

export class AiCallController extends Observable<AiCallSnapshot> {
  private callReady: Promise<LiveCallSession>;
  private ringback: ToneHandle | null = null;
  private live: ReceptionistLiveSession | null = null;
  private answerTimer = 0;
  private triageSeq = 0;

  constructor(
    readonly pro: AreaContractorProfile,
    private readonly customer: { name: string; email: string },
  ) {
    super({
      phase: 'ringing',
      transcript: [],
      muted: false,
      location: null,
      note: '',
      voice: 'text',
      summary: '',
      urgency: 'routine',
    });
    const ctx = unlockCallAudio();
    this.ringback = playRingback(ctx);
    this.callReady = startContractorCallInFirestore({
      contractor: pro,
      caller_name: customer.name,
      caller_email: customer.email,
    });
    if (ctx && isFirebaseConfigured() && typeof navigator !== 'undefined' && navigator.mediaDevices) {
      const live = new ReceptionistLiveSession(
        ctx,
        buildReceptionistInstruction({
          contractorName: pro.name,
          businessName: pro.business_name,
          trade: pro.trade,
          customerName: customer.name,
        }),
      );
      this.live = live;
      void live
        .connect({ onTurn: (turn) => this.onLiveTurn(turn.role, turn.text) })
        .then(() => {
          if (this.state.phase === 'live') {
            live.openMic();
            if (!this.state.transcript.some((t) => t.role === 'ai')) void live.greet(firstName(this.customer.name));
          }
          this.set({ voice: live.isConnected ? 'gemini_live' : 'text' });
        })
        .catch(() => {
          this.live = null;
          this.set({ voice: 'text' });
        });
    }
    this.answerTimer = window.setTimeout(() => this.answer(), AI_ANSWER_AFTER_MS);
  }

  private answer(): void {
    if (this.state.phase !== 'ringing') return;
    this.ringback?.stop();
    this.ringback = null;
    this.set({ phase: 'live' });
    if (this.live?.isConnected) {
      this.live.openMic();
      void this.live.greet(firstName(this.customer.name));
    } else {
      const greeting = `Hi ${firstName(this.customer.name)}, this is ${firstName(this.pro.name)}'s AI receptionist at ${this.pro.business_name}. What's going on?`;
      this.addTurn('ai', greeting);
      speakText(greeting);
    }
    void this.callReady.then((call) => updateContractorCallInFirestore(call.id, { status: 'ai_triaging' }, call));
  }

  private addTurn(role: TranscriptEntry['role'], text: string): void {
    this.set({ transcript: appendTranscript(this.state.transcript, { role, text, at: new Date().toISOString() }) });
  }

  private onLiveTurn(role: 'customer' | 'ai', text: string): void {
    if (this.state.phase === 'ended') return;
    this.addTurn(role, text);
    if (role === 'customer') void this.triageAndPersist(false);
    else void this.persist();
  }

  sendTyped(text: string): void {
    const clean = text.trim();
    if (!clean || this.state.phase === 'ended' || this.state.phase === 'ending') return;
    if (this.state.phase === 'ringing') this.answer();
    this.addTurn('customer', clean);
    if (this.live?.isConnected) void this.live.sendText(clean);
    void this.triageAndPersist(!this.live?.isConnected);
  }

  private async triageAndPersist(replyAloud: boolean): Promise<void> {
    const seq = ++this.triageSeq;
    const heard = callerTurnsText(this.state.transcript);
    try {
      const triage = await triageServiceRequest(heard, undefined, {
        calledTrade: this.pro.trade,
        contractorName: this.pro.name,
        contractorId: this.pro.id,
      });
      if (seq !== this.triageSeq || this.state.phase === 'ended') return;
      this.set({ summary: triage.summary, urgency: triage.urgency });
      if (replyAloud) {
        const safety = triage.safetySteps[0] ? ` First: ${triage.safetySteps[0]}` : '';
        const reply = `Got it, ${triage.summary}${safety} I'll send this to ${firstName(this.pro.name)} with the next free time when you hang up.`;
        this.addTurn('ai', reply);
        speakText(reply);
      }
    } catch {
      if (seq !== this.triageSeq || this.state.phase === 'ended') return;

      if (replyAloud) {
        const reply = `Thanks. I noted that for ${firstName(this.pro.name)}. Anything else? Hang up when you're done and I'll book the next free time.`;
        this.addTurn('ai', reply);
        speakText(reply);
      }
    }
    await this.persist();
  }

  private async persist(): Promise<void> {
    const call = await this.callReady;
    const last = this.state.transcript[this.state.transcript.length - 1];
    await updateContractorCallInFirestore(
      call.id,
      {
        status: 'ai_triaging',
        transcript: this.state.transcript,
        transcript_preview: last ? last.text.slice(0, 280) : '',
        ...(this.state.summary ? { ai_summary: this.state.summary, urgency: this.state.urgency } : {}),
      },
      call,
    ).catch(() => undefined);
  }

  async shareLocation(): Promise<void> {
    this.set({ note: 'Getting your location…' });
    try {
      const pos = await getCurrentPosition();
      const location = buildCallerLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      this.set({ location, note: 'Location shared.' });
      this.addTurn('customer', `My location: ${location.label} ${location.maps_url}`);
      if (this.live?.isConnected) void this.live.sendText(`The caller shared their location: ${location.label}.`);
      const call = await this.callReady;
      await updateContractorCallInFirestore(
        call.id,
        { caller_location: location, transcript: this.state.transcript },
        call,
      ).catch(() => undefined);
    } catch (cause) {
      const code = typeof cause === 'object' && cause && 'code' in cause ? Number((cause as { code: unknown }).code) : 2;
      this.set({ note: geolocationErrorMessage(code) });
    }
  }

  setMuted(muted: boolean): void {
    this.live?.setMuted(muted);
    this.set({ muted });
  }

  private async summarizeWholeCall(): Promise<{ summary: string; urgency: AiCallSnapshot['urgency'] }> {
    const callerText = callerTurnsText(
      this.state.transcript.filter((t) => !t.text.startsWith('My location:')),
    );
    let timer = 0;
    const timeout = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), CALL_SUMMARY_TIMEOUT_MS);
    });
    const ai = await Promise.race([
      summarizeCallTranscript({
        callerText,
        trade: this.pro.trade,
        contractorName: this.pro.name,
        contractorId: this.pro.id,
      }).catch(() => null),
      timeout,
    ]);
    window.clearTimeout(timer);
    if (ai) return ai;
    return {
      summary: this.state.summary || fallbackCallSummary(this.pro.trade),
      urgency: this.state.urgency,
    };
  }

  async end(): Promise<{ threadId: string } | null> {
    if (this.state.phase === 'ending' || this.state.phase === 'ended') return null;
    window.clearTimeout(this.answerTimer);
    this.ringback?.stop();
    this.ringback = null;
    stopSpeaking();
    this.set({ phase: 'ending' });
    const flushed = (await this.live?.stop()) ?? [];
    this.live = null;
    for (const turn of flushed) this.addTurn(turn.role, turn.text);
    const call = await this.callReady;
    const said = this.state.transcript.some((t) => t.role === 'customer');
    if (!said) {
      await updateContractorCallInFirestore(call.id, { status: 'ended', ended_at: new Date().toISOString() }, call).catch(
        () => undefined,
      );
      this.set({ phase: 'ended' });
      return null;
    }
    const final = await this.summarizeWholeCall();
    const result = await createRequestFromAiCallInFirestore({
      call,
      contractor: this.pro,
      transcript: this.state.transcript,
      location: this.state.location,
      summary: final.summary,
      urgency: final.urgency,
    });
    this.set({ phase: 'ended' });
    return { threadId: result.threadId };
  }
}

export type DirectCallSnapshot = {
  phase: 'ringing' | 'connecting' | 'connected' | 'ended' | 'missed' | 'busy' | 'failed';
  muted: boolean;
  error: string;
};

export class DirectCallController extends Observable<DirectCallSnapshot> {
  private peer: DirectCallPeer | null = null;
  private call: LiveCallSession | null = null;
  private unsubDoc: (() => void) | null = null;
  private timeout = 0;

  private constructor(
    readonly role: 'caller' | 'callee',
    readonly contractor: AreaContractorProfile,
    readonly customer: { name: string; email: string },
    readonly myRole: 'customer' | 'contractor',
  ) {
    super({ phase: role === 'caller' ? 'ringing' : 'connecting', muted: false, error: '' });
  }

  get otherName(): string {
    return this.myRole === 'customer' ? this.contractor.name : this.customer.name;
  }

  static placeCall(input: {
    contractor: AreaContractorProfile;
    customer: { name: string; email: string };
    myRole: 'customer' | 'contractor';
  }): DirectCallController {
    const controller = new DirectCallController('caller', input.contractor, input.customer, input.myRole);
    unlockCallAudio();
    const audioEl = createRemoteAudioElement();
    controller.peer = new DirectCallPeer('caller', audioEl, (state) => controller.onPeerState(state));
    void controller.startOutgoing();
    return controller;
  }

  static answerCall(input: {
    call: LiveCallSession;
    contractor: AreaContractorProfile;
    myRole: 'customer' | 'contractor';
  }): DirectCallController {
    const customer = { name: input.call.caller_name, email: input.call.caller_email || '' };
    const controller = new DirectCallController('callee', input.contractor, customer, input.myRole);
    unlockCallAudio();
    const audioEl = createRemoteAudioElement();
    controller.call = input.call;
    controller.peer = new DirectCallPeer('callee', audioEl, (state) => controller.onPeerState(state));
    controller.watch(input.call.id);
    void controller.peer.answer(input.call).catch((cause: unknown) => controller.fail(cause));
    return controller;
  }

  private async startOutgoing(): Promise<void> {
    try {
      const call = await startDirectCallInFirestore({
        contractor: this.contractor,
        customerName: this.customer.name,
        customerEmail: this.customer.email,
        callerRole: this.myRole,
      });
      this.call = call;
      this.watch(call.id);
      this.timeout = window.setTimeout(() => void this.noAnswer(), DIRECT_CALL_TIMEOUT_MS);
      await this.peer?.startAsCaller(call);
    } catch (cause) {
      this.fail(cause);
    }
  }

  private watch(callId: string): void {
    this.unsubDoc?.();
    this.unsubDoc = subscribeSingleCallInFirestore(callId, (doc) => {
      if (!doc) return;
      this.call = doc;
      if (doc.status === 'connected' && this.state.phase === 'ringing') this.set({ phase: 'connecting' });
      if (isFinishedCallStatus(doc.status) && !this.isOver()) {
        const declined = this.role === 'caller' && this.state.phase === 'ringing';
        this.cleanup();
        this.set({ phase: doc.status === 'missed' ? 'missed' : declined ? 'busy' : 'ended' });
      }
    });
  }

  private isOver(): boolean {
    return ['ended', 'missed', 'busy', 'failed'].includes(this.state.phase);
  }

  private onPeerState(state: 'connecting' | 'connected' | 'failed'): void {
    if (this.isOver()) return;
    if (state === 'connected') {
      window.clearTimeout(this.timeout);
      this.set({ phase: 'connected' });
    } else if (state === 'failed') {
      this.fail(new Error('The connection dropped.'));
    }
  }

  private fail(cause: unknown): void {
    if (this.isOver()) return;
    const call = this.call;
    this.cleanup();
    if (call) void endDirectCallInFirestore(call).catch(() => undefined);
    this.set({ phase: 'failed', error: cause instanceof Error ? cause.message : 'The call failed.' });
  }

  private async noAnswer(): Promise<void> {
    if (this.state.phase !== 'ringing' || !this.call) return;
    const call = this.call;
    this.cleanup();
    this.set({ phase: 'missed' });
    await markDirectCallMissedInFirestore(call).catch(() => undefined);
  }

  setMuted(muted: boolean): void {
    this.peer?.setMuted(muted);
    this.set({ muted });
  }

  hangup(): void {
    if (this.isOver()) return;
    const call = this.call;
    this.cleanup();
    this.set({ phase: 'ended' });
    if (call) void endDirectCallInFirestore(call).catch(() => undefined);
  }

  private cleanup(): void {
    window.clearTimeout(this.timeout);
    this.unsubDoc?.();
    this.unsubDoc = null;
    this.peer?.hangup();
    this.peer = null;
  }
}

export async function declineDirectCall(call: LiveCallSession): Promise<void> {
  await endDirectCallInFirestore(call);
}
