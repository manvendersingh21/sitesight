import { GOOGLE_STUN_SERVERS } from './clientFlow';
import {
  addIceCandidateInFirestore,
  subscribeIceCandidatesInFirestore,
  subscribeSingleCallInFirestore,
  updateContractorCallInFirestore,
  type LiveCallSession,
  type RtcSessionDescription,
} from './firestoreStore';

export type DirectCallState = 'connecting' | 'connected' | 'failed';

export function createRemoteAudioElement(): HTMLAudioElement | null {
  if (typeof document === 'undefined') return null;
  const el = document.createElement('audio');
  el.autoplay = true;
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  el.style.display = 'none';
  document.body.appendChild(el);
  void el.play().catch(() => undefined);
  return el;
}

export class DirectCallPeer {
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private cleanups: Array<() => void> = [];
  private pendingRemote: RTCIceCandidateInit[] = [];
  private closed = false;
  private remoteApplied = false;

  constructor(
    private readonly role: 'caller' | 'callee',
    private readonly audioEl: HTMLAudioElement | null,
    private readonly onState: (state: DirectCallState) => void,
  ) {}

  private async preparePeer(callId: string): Promise<RTCPeerConnection> {
    if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('In-app calls need a browser with microphone support.');
    }
    this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const pc = new RTCPeerConnection({ iceServers: [{ urls: GOOGLE_STUN_SERVERS }] });
    this.pc = pc;
    for (const track of this.localStream.getAudioTracks()) pc.addTrack(track, this.localStream);
    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      void addIceCandidateInFirestore(callId, this.role, {
        candidate: event.candidate.candidate,
        sdpMid: event.candidate.sdpMid,
        sdpMLineIndex: event.candidate.sdpMLineIndex,
      });
    };
    pc.ontrack = (event) => {
      if (!this.audioEl) return;
      this.audioEl.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void this.audioEl.play().catch(() => undefined);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') this.onState('connected');
      else if (pc.connectionState === 'failed') this.onState('failed');
    };
    const remoteRole = this.role === 'caller' ? 'callee' : 'caller';
    this.cleanups.push(
      subscribeIceCandidatesInFirestore(callId, remoteRole, (cand) => {
        const init: RTCIceCandidateInit = {
          candidate: cand.candidate,
          sdpMid: cand.sdpMid,
          sdpMLineIndex: cand.sdpMLineIndex,
        };
        if (pc.remoteDescription) void pc.addIceCandidate(init).catch(() => undefined);
        else this.pendingRemote.push(init);
      }),
    );
    this.onState('connecting');
    return pc;
  }

  private async applyRemote(desc: RtcSessionDescription): Promise<void> {
    const pc = this.pc;
    if (!pc || this.remoteApplied) return;
    this.remoteApplied = true;
    await pc.setRemoteDescription({ type: desc.type, sdp: desc.sdp });
    for (const cand of this.pendingRemote.splice(0)) await pc.addIceCandidate(cand).catch(() => undefined);
  }

  async startAsCaller(call: LiveCallSession): Promise<void> {
    const pc = await this.preparePeer(call.id);
    if (this.closed) return;
    const offer = await pc.createOffer({ offerToReceiveAudio: true });
    await pc.setLocalDescription(offer);
    await updateContractorCallInFirestore(call.id, { rtc_offer: { type: 'offer', sdp: offer.sdp ?? '' } }, call);
    this.cleanups.push(
      subscribeSingleCallInFirestore(call.id, (doc) => {
        if (doc?.rtc_answer?.sdp) void this.applyRemote(doc.rtc_answer).catch(() => this.onState('failed'));
      }),
    );
  }

  async answer(call: LiveCallSession): Promise<void> {
    const pc = await this.preparePeer(call.id);
    if (this.closed) return;
    const offer = await new Promise<RtcSessionDescription>((resolve, reject) => {
      if (call.rtc_offer?.sdp) {
        resolve(call.rtc_offer);
        return;
      }
      let settled = false;
      let unsub: () => void = () => undefined;
      const timer = window.setTimeout(() => {
        settled = true;
        unsub();
        reject(new Error('The caller hung up.'));
      }, 20_000);
      unsub = subscribeSingleCallInFirestore(call.id, (doc) => {
        if (settled || !doc?.rtc_offer?.sdp) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(doc.rtc_offer);
      });
      if (settled) unsub();
      this.cleanups.push(() => unsub());
    });
    await this.applyRemote(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateContractorCallInFirestore(
      call.id,
      { rtc_answer: { type: 'answer', sdp: answer.sdp ?? '' }, status: 'connected' },
      call,
    );
  }

  setMuted(muted: boolean): void {
    for (const track of this.localStream?.getAudioTracks() ?? []) track.enabled = !muted;
  }

  hangup(): void {
    this.closed = true;
    for (const fn of this.cleanups.splice(0)) fn();
    for (const track of this.localStream?.getTracks() ?? []) track.stop();
    this.pc?.close();
    this.pc = null;
    this.localStream = null;
    if (this.audioEl) {
      this.audioEl.srcObject = null;
      this.audioEl.remove();
    }
  }
}
