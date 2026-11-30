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
  createBookingInFirestore,
  createServiceRequestInFirestore,
  listInventoryFromFirestore,
  recordTelemetryToFirestore,
  saveFieldTechLogInFirestore,
} from './firestoreWorkstation';
import {
  analyzeEquipmentPhoto,
  structureFieldNotes,
  triageServiceRequest,
} from './hybrid';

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
    description:
      'Create a residential HVAC, plumbing, or electrical service request in Cloud Firestore.',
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
    description:
      'Reserve a diagnostic visit slot with a matching Bay Area contractor in Cloud Firestore.',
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
    description:
      'Check current truck inventory stock levels in Cloud Firestore for a trade or keyword.',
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

/** Executes a Gemini Live voice tool call against Cloud Firestore workstation helpers. */
export async function executeVoiceToolCall(call: FunctionCall): Promise<FunctionResponse> {
  const args = (call.args || {}) as Record<string, unknown>;
  await ensureSignedInForWrites();

  try {
    if (call.name === 'create_service_request') {
      const tradeRaw = String(args.service_type || 'hvac').toLowerCase();
      const service_type =
        tradeRaw === 'plumbing' || tradeRaw === 'electrical' || tradeRaw === 'hvac'
          ? tradeRaw
          : 'hvac';
      const receipt = await createServiceRequestInFirestore({
        customer_name: String(args.customer_name || 'Voice Caller').trim(),
        phone: String(args.phone || '0000000').trim(),
        service_type,
        description: String(
          args.description || 'Reported over SiteSight Desktop Live voice console.',
        ).trim(),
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
        tradeRaw === 'plumbing' || tradeRaw === 'electrical' || tradeRaw === 'hvac'
          ? tradeRaw
          : 'hvac';
      const booking = await createBookingInFirestore({
        customer_name: String(args.customer_name || 'Voice Caller').trim(),
        phone: args.phone ? String(args.phone).trim() : undefined,
        email: args.email ? String(args.email).trim() : undefined,
        address: args.address ? String(args.address).trim() : undefined,
        service_type,
        description: String(args.description || 'Booked via SiteSight Live Desk.').trim(),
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
      const inventory = await listInventoryFromFirestore();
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

/** Observes Live server content while `startAudioConversation` owns the receive loop. */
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

/** Executes every returned Live function call; extra responses go out via `sendExtra`. */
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

/** Buffers partial Live transcriptions into whole caller and agent turns. */
export class LiveTurnBuffer {
  private caller = '';
  private agent = '';

  push(message: Pick<LiveServerContent, 'inputTranscription' | 'outputTranscription' | 'turnComplete' | 'interrupted'>): Array<{ speaker: 'caller' | 'agent'; text: string }> {
    const out: Array<{ speaker: 'caller' | 'agent'; text: string }> = [];
    const heard = message.inputTranscription?.text ?? '';
    const spoken = message.outputTranscription?.text ?? '';
    if (heard) this.caller += heard;
    if (spoken) {
      out.push(...this.flush('caller'));
      this.agent += spoken;
    }
    if (message.turnComplete || message.interrupted) {
      out.push(...this.flush('caller'), ...this.flush('agent'));
    }
    return out;
  }

  private flush(speaker: 'caller' | 'agent'): Array<{ speaker: 'caller' | 'agent'; text: string }> {
    const text = (speaker === 'caller' ? this.caller : this.agent).replace(/\s+/g, ' ').trim();
    if (speaker === 'caller') this.caller = '';
    else this.agent = '';
    return text ? [{ speaker, text }] : [];
  }
}

/** Manages bidirectional Gemini Live audio sessions and offline Nano voice fallback. */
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
      callbacks.onStateChange('Offline Dead-Zone — Routed to On-Device Gemini Nano 4 Voice');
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
        'You are SiteSight Live, the Google Gemini voice dispatcher embedded in the SiteSight Desktop Engineering Workstation for HVAC, plumbing, and electrical contractors. Prioritize gas/water/electrical shutoff safety first, collect caller details concisely, and invoke Firestore tools to log requests, check truck SKUs, or schedule crew.',
    });

    callbacks.onStateChange('Connecting bidirectional audio to Google Gemini Live…');
    const connectStartedAt = performance.now();
    const session = await liveModel.connect();
    const connectLatencyMs = Math.max(1, Math.round(performance.now() - connectStartedAt));
    this.liveSession = session;

    const turns = new LiveTurnBuffer();
    let transcriptSeq = 0;
    tapLiveServerContent(session, (message) => {
      for (const turn of turns.push(message)) {
        transcriptSeq += 1;
        callbacks.onTranscript({
          id: `live_${turn.speaker}_${Date.now()}_${transcriptSeq}`,
          speaker: turn.speaker,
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
              text: `Executing Firestore tool: ${call.name}(${JSON.stringify(call.args || {})})`,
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
      platform: 'desktop-workstation',
      task: 'gemini_live_voice_session',
      mode: 'live_bidirectional_audio',
      source: 'in_cloud',
      latency_ms: connectLatencyMs,
      model: settings.liveVoiceModel,
      offline: false,
    });

    callbacks.onStateChange(`Live Audio Active · ${settings.liveVoiceName} (${settings.liveVoiceModel})`);
    return 'gemini_live';
  }

  async sendTextTurn(text: string): Promise<void> {
    if (!this.liveSession || this.liveSession.isClosed) {
      throw new Error('Connect Google Gemini Live first, or use Offline Nano Voice Turn.');
    }
    await this.liveSession.send(text, true);
  }

  async sendPhotoToCall(
    photo: { media_type: string; image_base64: string },
    note = '',
  ): Promise<string> {
    const analysis = await analyzeEquipmentPhoto(photo, note);
    const summary = `${analysis.equipment}: ${analysis.issue} (Next: ${analysis.recommended_actions[0] || 'Inspect onsite'})`;
    if (this.liveSession && !this.liveSession.isClosed) {
      await this.liveSession.sendVideoRealtime({
        mimeType: photo.media_type,
        data: photo.image_base64,
      });
      await this.liveSession.send(
        `Dispatcher attached an equipment photo. Vision diagnosis: ${summary}. Summarize this briefly over audio.`,
        true,
      );
    }
    return summary;
  }

  async runOfflineVoiceTurn(
    spokenText: string,
  ): Promise<{ reply: string; where: 'on_device' | 'in_cloud' }> {
    const triage = await triageServiceRequest(spokenText, InferenceMode.PREFER_ON_DEVICE);
    const reply = `Offline Nano Triage [${triage.service.toUpperCase()} · ${triage.urgency.toUpperCase()}]: ${triage.summary}${triage.safetySteps[0] ? ` Immediate action: ${triage.safetySteps[0]}` : ''}`;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const utterance = new SpeechSynthesisUtterance(reply);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {}
    }

    return { reply, where: triage.where };
  }

  async stop(): Promise<void> {
    try {
      await this.audioController?.stop();
    } catch {}
    try {
      await this.liveSession?.close();
    } catch {}
    this.audioController = null;
    this.liveSession = null;
  }
}
