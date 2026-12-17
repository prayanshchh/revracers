import type {
  VoiceCommand,
  VoiceMessage,
} from "../../../api/src/voice-relay.ts";
import { gathered } from "../pad-signal.ts";
import { type VoiceLink, VoiceMesh } from "./voice-mesh.ts";

type MicState = "off" | "asking" | "live" | "denied";

export interface VoiceState {
  you: string;
  mic: MicState;
  muted: boolean;
  speaking: ReadonlySet<string>;
  linked: ReadonlySet<string>;
}

export interface VoiceLine {
  you: string;
  send(command: VoiceCommand): boolean;
}

const iceServers: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
const mutedKey = "revracers-voice-muted";
const pollMs = 100;
const holdMs = 400;
const talkLevel = 0.02;
const meterSize = 4096;
const micAudio: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function newEpoch(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function play(audio: HTMLAudioElement): void {
  if (audio.srcObject && audio.paused) void audio.play().catch(() => undefined);
}

class PeerLink implements VoiceLink {
  private readonly pc = new RTCPeerConnection({ iceServers });
  private readonly audio = document.createElement("audio");
  private transceiver: RTCRtpTransceiver | null = null;

  constructor(
    private readonly mic: () => MediaStreamTrack | null,
    sink: HTMLElement,
  ) {
    this.audio.autoplay = true;
    sink.append(this.audio);
    this.pc.addEventListener("track", (event) => {
      this.audio.srcObject = new MediaStream([event.track]);
      play(this.audio);
    });
  }

  get connected(): boolean {
    return this.pc.connectionState === "connected";
  }

  level = 0;
  private energy = 0;
  private duration = 0;

  sample(): void {
    const receiver = this.transceiver?.receiver;
    if (!receiver || !this.connected) {
      this.level = 0;
      return;
    }
    void receiver.getStats().then((report) => {
      report.forEach((entry: Partial<RTCInboundRtpStreamStats>) => {
        if (entry.type === "inbound-rtp") this.heard(entry);
      });
    });
  }

  private heard(entry: Partial<RTCInboundRtpStreamStats>): void {
    const energy = entry.totalAudioEnergy ?? 0;
    const duration = entry.totalSamplesDuration ?? 0;
    const spent = duration - this.duration;
    this.level =
      spent > 0 ? Math.sqrt(Math.max(0, energy - this.energy) / spent) : 0;
    this.energy = energy;
    this.duration = duration;
  }

  resume(): void {
    play(this.audio);
  }

  useMic(track: MediaStreamTrack | null): void {
    void this.transceiver?.sender.replaceTrack(track).catch(() => undefined);
  }

  async offer(): Promise<string> {
    this.transceiver = this.pc.addTransceiver("audio", {
      direction: "sendrecv",
    });
    await this.transceiver.sender.replaceTrack(this.mic());
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return gathered(this.pc);
  }

  async answer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp });
    const transceiver = this.pc.getTransceivers()[0];
    if (!transceiver) throw new Error("the voice offer has no audio");
    this.transceiver = transceiver;
    transceiver.direction = "sendrecv";
    await transceiver.sender.replaceTrack(this.mic());
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return gathered(this.pc);
  }

  async accept(sdp: string): Promise<void> {
    if (this.pc.signalingState !== "have-local-offer") return;
    await this.pc.setRemoteDescription({ type: "answer", sdp });
  }

  close(): void {
    this.pc.close();
    this.audio.srcObject = null;
    this.audio.remove();
  }
}

class VoiceChat {
  private readonly mesh: VoiceMesh;
  private readonly sink = document.createElement("div");
  private readonly listeners = new Set<(state: VoiceState) => void>();
  private readonly until = new Map<string, number>();
  private stream: MediaStream | null = null;
  private meter: AnalyserNode | null = null;
  private context: AudioContext | null = null;
  private timer = 0;
  private you = "";
  private mic: MicState = "off";
  private muted = localStorage.getItem(mutedKey) === "1";
  private shown = "";
  private talking = new Set<string>();

  constructor() {
    this.sink.hidden = true;
    this.sink.dataset["voiceSink"] = "";
    this.mesh = new VoiceMesh(newEpoch(), {
      link: () => new PeerLink(() => this.track(), this.sink),
      now: () => performance.now(),
    });
  }

  get state(): VoiceState {
    return {
      you: this.you,
      mic: this.mic,
      muted: this.muted,
      speaking: this.talking,
      linked: this.linkedPeers(),
    };
  }

  join(line: VoiceLine, roster: Iterable<string>): void {
    const fresh = this.you !== line.you;
    this.you = line.you;
    this.mesh.attach(line.you, (command) => line.send(command));
    this.mesh.roster(roster);
    if (fresh) this.start();
    this.mesh.greet();
  }

  roster(ids: Iterable<string>): void {
    this.mesh.roster(ids);
  }

  heard(message: VoiceMessage): void {
    this.mesh.heard(message);
  }

  toggleMute(): void {
    this.muted = !this.muted;
    localStorage.setItem(mutedKey, this.muted ? "1" : "0");
    this.applyMute();
    this.emit(true);
  }

  subscribe(listener: (state: VoiceState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private start(): void {
    if (!this.sink.isConnected) document.body.append(this.sink);
    window.addEventListener("pointerdown", this.resume, true);
    window.addEventListener("keydown", this.resume, true);
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      this.mesh.tick();
      this.talking = this.speaking();
      this.emit(false);
    }, pollMs);
    if (this.mic === "off") void this.openMic();
  }

  private async openMic(): Promise<void> {
    this.mic = "asking";
    this.emit(true);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: micAudio,
      });
    } catch {
      this.mic = "denied";
      this.emit(true);
      return;
    }
    this.mic = "live";
    this.applyMute();
    this.listen(this.stream);
    this.mesh.each((_, link) => {
      if (link instanceof PeerLink) link.useMic(this.track());
    });
    this.emit(true);
  }

  private listen(stream: MediaStream): void {
    this.context = new AudioContext();
    this.meter = this.context.createAnalyser();
    this.meter.fftSize = meterSize;
    this.context.createMediaStreamSource(stream).connect(this.meter);
  }

  private track(): MediaStreamTrack | null {
    return this.stream?.getAudioTracks()[0] ?? null;
  }

  private applyMute(): void {
    const track = this.track();
    if (track) track.enabled = !this.muted;
  }

  private readonly resume = (): void => {
    if (this.context?.state === "suspended") void this.context.resume();
    this.mesh.each((_, link) => {
      if (link instanceof PeerLink) link.resume();
    });
  };

  private ownLevel(): number {
    if (!this.meter || this.muted) return 0;
    const samples = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    return Math.sqrt(sum / samples.length);
  }

  private speaking(): Set<string> {
    const now = performance.now();
    const levels = new Map<string, number>([[this.you, this.ownLevel()]]);
    this.mesh.each((id, link) => {
      if (!(link instanceof PeerLink)) return;
      levels.set(id, link.level);
      link.sample();
    });
    for (const [id, level] of levels)
      if (level > talkLevel) this.until.set(id, now + holdMs);
    return new Set(
      [...this.until]
        .filter(([id, until]) => until > now && levels.has(id))
        .map(([id]) => id),
    );
  }

  private linkedPeers(): Set<string> {
    const linked = new Set<string>();
    this.mesh.each((id, link) => {
      if (link.connected) linked.add(id);
    });
    return linked;
  }

  private emit(always: boolean): void {
    const state = this.state;
    const key = [
      state.mic,
      String(state.muted),
      [...state.speaking].sort().join(","),
      [...state.linked].sort().join(","),
    ].join("|");
    if (!always && key === this.shown) return;
    this.shown = key;
    for (const listener of this.listeners) listener(state);
  }
}

let chat: VoiceChat | null = null;

export function voiceChat(): VoiceChat {
  chat ??= new VoiceChat();
  return chat;
}
