import {
  getAI,
  getLiveGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  ResponseModality,
  Schema,
  startAudioConversation,
  type AudioConversationController,
  type FunctionCall,
  type FunctionDeclaration,
  type FunctionResponse,
  type LiveServerContent,
  type LiveSession,
} from 'firebase/ai';
import {
  ensureAppCheck,
  ensureSignedInForWrites,
  firebaseApp,
  getHybridRemoteSettings,
  loadHybridRemoteConfig,
} from './firebase';
import {
  analyzeEquipmentPhoto,
  structureFieldNotes,
  triageServiceRequest,
} from './hybrid';
import {
  createBookingInFirestore,
  createServiceRequestInFirestore,
  listRecordsFromFirestore,
  recordTelemetryToFirestore,
  saveFieldTechLogInFirestore,
} from './firestoreStore';

export type VoiceMode = 'gemini_live' | 'offline_on_device';

export type VoiceTranscriptItem = {
  id: string;
  speaker: 'caller' | 'agent' | 'tool';
  text: string;
  where: 'on_device' | 'in_cloud';
  timestamp: string;
};

export const siteSightVoiceTools: FunctionDeclaration[] = [
  {
    name: 'create_service_request',
    description: 'Create a residential HVAC, plumbing, or electrical service request in Cloud Firestore.',
    parameters: Schema.object({
      properties: {
        customer_name: Schema.string({ description: 'Caller full name' }),
        phone: Schema.string({ description: 'Callback phone number' }),
        service_type: Schema.enumString({ enum: ['hvac', 'plumbing', 'electrical'] }),
        description: Schema.string({ description: 'Problem summary' }),
        address: Schema.string({ description: 'Service street address if provided' }),
      },
      optionalProperties: ['address'],
    }),
  },
  {
    name: 'book_service_visit',
    description: 'Reserve a diagnostic visit slot with a matching Bay Area contractor in Cloud Firestore.',
    parameters: Schema.object({
      properties: {
        customer_name: Schema.string(),
        phone: Schema.string(),
        email: Schema.string(),
        address: Schema.string(),
        service_type: Schema.enumString({ enum: ['hvac', 'plumbing', 'electrical'] }),
        description: Schema.string(),
      },
      optionalProperties: ['phone', 'email'],
    }),
  },
  {
    name: 'check_truck_inventory',
    description: 'Check current truck inventory stock levels in Cloud Firestore for a trade or keyword.',
    parameters: Schema.object({
      properties: {
        query: Schema.string({ description: 'Part name, SKU, or trade keyword' }),
      },
    }),
  },
  {
    name: 'log_field_tech_note',
    description: 'Log a field technician job diagnosis and parts list into Cloud Firestore.',
    parameters: Schema.object({
      properties: {
        customer_name: Schema.string(),
        notes: Schema.string(),
      },
    }),
  },
];

export async function executeVoiceToolCall(call: FunctionCall): Promise<FunctionResponse> {
  const args = (call.args || {}) as Record<string, unknown>;
  await ensureSignedInForWrites();

  try {
    if (call.name === 'create_service_request') {
      const tradeRaw = String(args.service_type || 'hvac').toLowerCase();
      const service_type =
        tradeRaw === 'plumbing' || tradeRaw === 'electrical' || tradeRaw === 'hvac' ? tradeRaw : 'hvac';
      const receipt = await createServiceRequestInFirestore({
        customer_name: String(args.customer_name || 'Voice Caller').trim(),
        phone: String(args.phone || '0000000').trim(),
        service_type,
        description: String(args.description || 'Reported over SiteSight Live voice call.').trim(),
        address: args.address ? String(args.address).trim() : undefined,
      });
      return {
        id: call.id,
        name: call.name,
        response: { status: 'created', request_id: receipt.id },
      };
    }

    if (call.name === 'book_service_visit') {
      const tradeRaw = String(args.service_type || 'hvac').toLowerCase();
      const service_type =
        tradeRaw === 'plumbing' || tradeRaw === 'electrical' || tradeRaw === 'hvac' ? tradeRaw : 'hvac';
      const booking = await createBookingInFirestore({
        customer_name: String(args.customer_name || 'Voice Caller').trim(),
        phone: args.phone ? String(args.phone).trim() : undefined,
        email: args.email ? String(args.email).trim() : undefined,
        address: args.address ? String(args.address).trim() : undefined,
        service_type,
        description: String(args.description || 'Booked via SiteSight Live.').trim(),
      });
      return {
        id: call.id,
        name: call.name,
        response: {
          status: 'booked',
          booking_id: booking.id,
          contractor_name: booking.contractor_name,
          summary: booking.summary,
        },
      };
    }

    if (call.name === 'check_truck_inventory') {
      const keyword = String(args.query || '').toLowerCase();
      const inventory = await listRecordsFromFirestore('inventory');
      const matches = inventory
        .filter(
          (item) =>
            !keyword ||
            item.name.toLowerCase().includes(keyword) ||
            item.sku.toLowerCase().includes(keyword) ||
            (item.service_type || '').toLowerCase().includes(keyword),
        )
        .slice(0, 6);
      return {
        id: call.id,
        name: call.name,
        response: { items: matches },
      };
    }

    if (call.name === 'log_field_tech_note') {
      const structured = await structureFieldNotes(
        String(args.notes || 'Field inspection completed.'),
        InferenceMode.PREFER_ON_DEVICE,
      );
      const quoteId = await saveFieldTechLogInFirestore({
        customer_name: String(args.customer_name || 'Field Tech Voice Log'),
        ...structured,
      });
      return {
        id: call.id,
        name: call.name,
        response: { status: 'logged', quote_id: quoteId, summary: structured.customer_summary },
      };
    }

    return {
      id: call.id,
      name: call.name,
      response: { error: `Unknown tool: ${call.name}` },
    };
  } catch (cause) {
    return {
      id: call.id,
      name: call.name,
      response: {
        error: cause instanceof Error ? cause.message : 'Tool execution failed.',
      },
    };
  }
}

/**
 * Lets callers observe Live server content (input/output transcriptions) while
 * `startAudioConversation` keeps sole ownership of the session's receive loop.
 */
export function tapLiveServerContent(session: LiveSession, onContent: (message: LiveServerContent) => void): void {
  const originalReceive = session.receive.bind(session);
  session.receive = async function* tappedReceive() {
    for await (const message of originalReceive()) {
      if (message.type === 'serverContent') {
        try {
          onContent(message);
        } catch {
          // A transcript UI error must never break the audio receive loop.
        }
      }
      yield message;
    }
  };
}

/**
 * Executes every function call Gemini Live returned in one tool-call message.
 * `startAudioConversation` sends only the single response its handler returns,
 * so responses for the remaining calls go out through `sendExtra` first.
 */
export async function executeAllLiveToolCalls(
  calls: FunctionCall[],
  execute: (call: FunctionCall) => Promise<FunctionResponse>,
  sendExtra: (responses: FunctionResponse[]) => Promise<void>,
): Promise<FunctionResponse> {
  if (calls.length === 0) {
    return { name: 'noop', response: {} };
  }
  const responses = await Promise.all(calls.map((call) => execute(call)));
  const [first, ...rest] = responses;
  if (rest.length > 0) {
    await sendExtra(rest);
  }
  return first;
}

export class SiteSightLiveVoiceController {
  private liveSession: LiveSession | null = null;
  private audioController: AudioConversationController | null = null;

  get isConnected(): boolean {
    return Boolean(this.liveSession && !this.liveSession.isClosed);
  }

  async startGeminiLive(callbacks: {
    onTranscript: (item: VoiceTranscriptItem) => void;
    onStateChange: (status: string) => void;
  }): Promise<VoiceMode> {
    if (!firebaseApp) {
      throw new Error('Firebase is not configured yet.');
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline_on_device';
    }

    ensureAppCheck();
    await ensureSignedInForWrites();
    const settings = await loadHybridRemoteConfig().catch(() => getHybridRemoteSettings());

    const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    const liveModel = getLiveGenerativeModel(ai, {
      model: settings.liveVoiceModel,
      generationConfig: {
        responseModalities: [ResponseModality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: settings.liveVoiceName,
            },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      tools: [{ functionDeclarations: siteSightVoiceTools }],
      systemInstruction:
        'You are SiteSight Live, Google Gemini voice dispatcher for residential HVAC, plumbing, and electrical issues. Be concise, check safety hazards first (gas leaks, sparking breakers, active leaks), gather name/phone/address/problem, and use your Firestore tools to create requests, check truck stock, or book visits.',
    });

    callbacks.onStateChange('Connecting to Google Gemini Live…');
    const connectStartedAt = performance.now();
    const session = await liveModel.connect();
    const connectLatencyMs = Math.max(1, Math.round(performance.now() - connectStartedAt));
    this.liveSession = session;

    const accumulator = new LiveTranscriptAccumulator();
    let transcriptSeq = 0;
    tapLiveServerContent(session, (message) => {
      for (const turn of accumulator.push(message)) {
        transcriptSeq += 1;
        callbacks.onTranscript({
          id: `live_${turn.role}_${Date.now()}_${transcriptSeq}`,
          speaker: turn.role === 'customer' ? 'caller' : 'agent',
          text: turn.text,
          where: 'in_cloud',
          timestamp: new Date().toLocaleTimeString(),
        });
      }
    });

    const controller = await startAudioConversation(session, {
      functionCallingHandler: (calls) =>
        executeAllLiveToolCalls(
          calls,
          (call) => {
            callbacks.onTranscript({
              id: `tool_${call.id ?? call.name}_${Date.now()}`,
              speaker: 'tool',
              text: `Running Firestore tool: ${call.name}`,
              where: 'in_cloud',
              timestamp: new Date().toLocaleTimeString(),
            });
            return executeVoiceToolCall(call);
          },
          (extra) => session.sendFunctionResponses(extra),
        ),
    });
    this.audioController = controller;

    void recordTelemetryToFirestore({
      platform: 'desktop-pwa',
      task: 'gemini_live_voice_session',
      mode: 'live_bidirectional_audio',
      source: 'in_cloud',
      latency_ms: connectLatencyMs,
      model: settings.liveVoiceModel,
      offline: false,
    });

    callbacks.onStateChange(`Live with Google Gemini (${settings.liveVoiceName})`);
    return 'gemini_live';
  }

  async sendTextTurn(text: string): Promise<void> {
    if (!this.liveSession || this.liveSession.isClosed) {
      throw new Error('Start SiteSight Live first.');
    }
    await this.liveSession.send(text, true);
  }

  async sendPhotoToCall(photo: { media_type: string; image_base64: string }, note = ''): Promise<string> {
    const analysis = await analyzeEquipmentPhoto(photo, note);
    const summary = `Photo inspection: ${analysis.equipment} — ${analysis.issue}. Recommended: ${analysis.recommended_actions[0] || 'Inspect onsite'}`;
    if (this.liveSession && !this.liveSession.isClosed) {
      await this.liveSession.sendVideoRealtime({
        mimeType: photo.media_type,
        data: photo.image_base64,
      });
      await this.liveSession.send(
        `Customer uploaded an equipment photo. Findings: ${summary}. Explain this briefly and ask if they want to confirm their service address.`,
        true,
      );
    }
    return summary;
  }

  async runOfflineVoiceTurn(spokenText: string): Promise<{ reply: string; where: 'on_device' | 'in_cloud' }> {
    const triage = await triageServiceRequest(spokenText, InferenceMode.PREFER_ON_DEVICE);
    const reply = `Offline triage routed to ${triage.service.toUpperCase()} (${triage.urgency}). ${triage.summary}${triage.safetySteps[0] ? ` Safety first: ${triage.safetySteps[0]}` : ''}`;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const utterance = new SpeechSynthesisUtterance(reply);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS unavailability in headless environments.
      }
    }

    return { reply, where: triage.where };
  }

  async stop(): Promise<void> {
    try {
      await this.audioController?.stop();
    } catch {
      // Ignore cleanup failures.
    }
    try {
      await this.liveSession?.close();
    } catch {
      // Ignore close failures.
    }
    this.audioController = null;
    this.liveSession = null;
  }
}

export type LiveTranscriptFlush = { role: 'customer' | 'ai'; text: string };

type LiveContentLike = {
  inputTranscription?: { text?: string };
  outputTranscription?: { text?: string };
  turnComplete?: boolean;
  interrupted?: boolean;
};

export class LiveTranscriptAccumulator {
  private callerBuffer = '';
  private agentBuffer = '';

  push(message: LiveContentLike): LiveTranscriptFlush[] {
    const out: LiveTranscriptFlush[] = [];
    const heard = message.inputTranscription?.text ?? '';
    const spoken = message.outputTranscription?.text ?? '';
    if (heard) this.callerBuffer += heard;
    if (spoken) {
      if (this.callerBuffer.trim()) out.push(...this.flushCaller());
      this.agentBuffer += spoken;
    }
    if (message.turnComplete || message.interrupted) {
      out.push(...this.flushCaller());
      out.push(...this.flushAgent());
    }
    return out;
  }

  flushAll(): LiveTranscriptFlush[] {
    return [...this.flushCaller(), ...this.flushAgent()];
  }

  private flushCaller(): LiveTranscriptFlush[] {
    const text = this.callerBuffer.replace(/\s+/g, ' ').trim();
    this.callerBuffer = '';
    return text ? [{ role: 'customer', text }] : [];
  }

  private flushAgent(): LiveTranscriptFlush[] {
    const text = this.agentBuffer.replace(/\s+/g, ' ').trim();
    this.agentBuffer = '';
    return text ? [{ role: 'ai', text }] : [];
  }
}

const MIC_WORKLET_NAME = 'sitesight-mic-pcm16';
const MIC_WORKLET_SOURCE = `
class SiteSightMicPcm16 extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length) {
      const ratio = sampleRate / 16000;
      const length = Math.floor(channel.length / ratio);
      const pcm = new Int16Array(length);
      for (let i = 0; i < length; i++) {
        const s = Math.max(-1, Math.min(1, channel[Math.floor(i * ratio)]));
        pcm[i] = s < 0 ? s * 32768 : s * 32767;
      }
      this.port.postMessage(pcm, [pcm.buffer]);
    }
    return true;
  }
}
registerProcessor('${MIC_WORKLET_NAME}', SiteSightMicPcm16);
`;

const micWorkletLoads = new WeakMap<AudioContext, Promise<void>>();

function loadMicWorklet(ctx: AudioContext): Promise<void> {
  const existing = micWorkletLoads.get(ctx);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([MIC_WORKLET_SOURCE], { type: 'application/javascript' }));
  const load = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  micWorkletLoads.set(ctx, load);
  load.catch(() => micWorkletLoads.delete(ctx));
  return load;
}

function pcm16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function buildReceptionistInstruction(context: {
  contractorName: string;
  businessName: string;
  trade: 'hvac' | 'plumbing' | 'electrical';
  customerName: string;
}): string {
  const tradeName = context.trade === 'hvac' ? 'HVAC' : context.trade;
  return [
    `You are the AI receptionist answering the phone for ${context.contractorName} at ${context.businessName}, a licensed ${tradeName} contractor.`,
    `The caller is ${context.customerName}. Speak briefly and warmly, one or two sentences at a time.`,
    'Find out what is wrong, how urgent it is, and where they are. Check safety first (gas smell, sparks, active leaks) and give the shutoff step if needed.',
    `Tell them ${context.contractorName} will get a request with the next free time as soon as they hang up. Never ask for a phone number and never quote prices.`,
  ].join(' ');
}

/** Same coach instruction as the Android and iPhone live coach. */
export function buildCoachInstruction(trade: string, jobContext: string): string {
  const notes = jobContext.trim().slice(0, 600);
  return (
    `You are SiteSight Tech Coach, a senior ${trade.toLowerCase()} technician coaching a contractor live on a job. ` +
    'You can see their camera and hear them. Speak in short, clear steps. Safety first: lockout/tagout, gas, live voltage, water shutoff. ' +
    'Ask them to point the camera at specific parts, labels or meter readings when that helps. Never invent readings or part numbers you cannot see. ' +
    (notes ? `Job notes from the contractor: ${notes}` : '')
  );
}

export class ReceptionistLiveSession {
  private session: LiveSession | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private playing: AudioBufferSourceNode[] = [];
  private nextPlayAt = 0;
  private micOpen = false;
  private muted = false;
  private stopped = false;
  private readonly accumulator = new LiveTranscriptAccumulator();

  constructor(
    private readonly ctx: AudioContext,
    private readonly instruction: string,
  ) {}

  get isConnected(): boolean {
    return Boolean(this.session && !this.session.isClosed && !this.stopped);
  }

  async connect(callbacks: { onTurn: (turn: LiveTranscriptFlush) => void }): Promise<void> {
    if (!firebaseApp) throw new Error('Firebase is not configured yet.');
    ensureAppCheck();
    await ensureSignedInForWrites();
    const settings = await loadHybridRemoteConfig().catch(() => getHybridRemoteSettings());
    const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    const liveModel = getLiveGenerativeModel(ai, {
      model: settings.liveVoiceModel,
      generationConfig: {
        responseModalities: [ResponseModality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.liveVoiceName } } },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      systemInstruction: this.instruction,
    });
    const connectStartedAt = performance.now();
    const session = await liveModel.connect();
    const connectLatencyMs = Math.max(1, Math.round(performance.now() - connectStartedAt));
    if (this.stopped) {
      await session.close().catch(() => undefined);
      return;
    }
    this.session = session;
    this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    await loadMicWorklet(this.ctx);
    if (this.stopped) {
      this.releaseMic();
      return;
    }
    this.sourceNode = this.ctx.createMediaStreamSource(this.mediaStream);
    this.workletNode = new AudioWorkletNode(this.ctx, MIC_WORKLET_NAME);
    this.workletNode.port.onmessage = (event: MessageEvent<Int16Array>) => {
      if (!this.micOpen || this.muted || !this.isConnected) return;
      void this.session?.sendAudioRealtime({ mimeType: 'audio/pcm;rate=16000', data: pcm16ToBase64(event.data) });
    };
    this.sourceNode.connect(this.workletNode);
    void this.receiveLoop(session, callbacks.onTurn);
    void recordTelemetryToFirestore({
      platform: 'web-chrome',
      task: 'gemini_live_receptionist_call',
      mode: 'live_bidirectional_audio',
      source: 'in_cloud',
      latency_ms: connectLatencyMs,
      model: settings.liveVoiceModel,
      offline: false,
    });
  }

  openMic(): void {
    this.micOpen = true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    for (const track of this.mediaStream?.getAudioTracks() ?? []) track.enabled = !muted;
  }

  async greet(customerName: string): Promise<void> {
    if (!this.isConnected) return;
    await this.session?.send(
      `The call just connected. Greet ${customerName} as the receptionist and ask what is going on.`,
      true,
    );
  }

  async sendText(text: string): Promise<void> {
    if (!this.isConnected) return;
    await this.session?.send(text, true);
  }

  /** Sends one camera frame (base64 JPEG) so Gemini can see what the contractor sees. */
  async sendVideoFrame(jpegBase64: string): Promise<void> {
    if (!this.isConnected) return;
    await this.session?.sendVideoRealtime({ mimeType: 'image/jpeg', data: jpegBase64 });
  }

  async stop(): Promise<LiveTranscriptFlush[]> {
    this.stopped = true;
    this.interruptPlayback();
    this.releaseMic();
    try {
      await this.session?.close();
    } catch {
      this.session = null;
    }
    this.session = null;
    return this.accumulator.flushAll();
  }

  private releaseMic(): void {
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
    }
    this.sourceNode?.disconnect();
    for (const track of this.mediaStream?.getTracks() ?? []) track.stop();
    this.workletNode = null;
    this.sourceNode = null;
    this.mediaStream = null;
  }

  private interruptPlayback(): void {
    for (const node of this.playing) {
      try {
        node.stop();
      } catch {
        continue;
      }
    }
    this.playing = [];
    this.nextPlayAt = this.ctx.currentTime;
  }

  private playPcm(base64: string): void {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
    const buffer = this.ctx.createBuffer(1, pcm.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i += 1) channel[i] = pcm[i] / 32768;
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.ctx.destination);
    node.onended = () => {
      this.playing = this.playing.filter((n) => n !== node);
    };
    this.nextPlayAt = Math.max(this.ctx.currentTime, this.nextPlayAt);
    node.start(this.nextPlayAt);
    this.nextPlayAt += buffer.duration;
    this.playing.push(node);
  }

  private async receiveLoop(session: LiveSession, onTurn: (turn: LiveTranscriptFlush) => void): Promise<void> {
    try {
      for await (const message of session.receive()) {
        if (this.stopped) break;
        if (message.type !== 'serverContent') continue;
        if (message.interrupted) this.interruptPlayback();
        for (const part of message.modelTurn?.parts ?? []) {
          if ('inlineData' in part && part.inlineData?.mimeType?.startsWith('audio/')) {
            this.playPcm(part.inlineData.data);
          }
        }
        for (const turn of this.accumulator.push(message)) onTurn(turn);
      }
    } catch {
      this.stopped = true;
    }
  }
}
