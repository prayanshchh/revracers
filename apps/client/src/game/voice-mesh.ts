import type {
  VoiceCommand,
  VoiceMessage,
  VoiceSignal,
} from "../../../api/src/voice-relay.ts";

export interface VoiceLink {
  readonly connected: boolean;
  offer(): Promise<string>;
  answer(sdp: string): Promise<string>;
  accept(sdp: string): Promise<void>;
  close(): void;
}

export interface MeshDeps {
  link(peer: string): VoiceLink;
  now(): number;
}

export type VoiceSend = (command: VoiceCommand) => boolean;

interface Entry {
  epoch: string;
  link: VoiceLink;
  made: number;
  offered: boolean;
}

const staleAfter = 8000;
const firstGreet = 10_000;
const lastGreet = 60_000;

export class VoiceMesh {
  private readonly links = new Map<string, Entry>();
  private allowed = new Set<string>();
  private you = "";
  private send: VoiceSend | null = null;
  private greetGap = firstGreet;
  private nextGreet = 0;

  constructor(
    readonly epoch: string,
    private readonly deps: MeshDeps,
  ) {}

  attach(you: string, send: VoiceSend): void {
    this.you = you;
    this.send = send;
  }

  roster(ids: Iterable<string>): void {
    this.allowed = new Set([...ids].filter((id) => id !== this.you));
    for (const id of [...this.links.keys()])
      if (!this.allowed.has(id)) this.drop(id);
  }

  greet(): void {
    this.greetGap = firstGreet;
    this.nextGreet = this.deps.now() + this.greetGap;
    this.say(null, "hello");
  }

  heard(message: VoiceMessage): void {
    const { from, signal } = message;
    if (from === this.you || !this.allowed.has(from)) return;
    if (signal.kind === "hello" || signal.kind === "here")
      this.met(from, signal);
    else if (signal.target === this.epoch) void this.negotiate(from, signal);
  }

  tick(): void {
    const now = this.deps.now();
    const missing = [...this.allowed].some(
      (id) => this.links.get(id)?.link.connected !== true,
    );
    if (!missing) {
      this.greetGap = firstGreet;
      return;
    }
    if (now < this.nextGreet) return;
    this.say(null, "hello");
    this.greetGap = Math.min(this.greetGap * 2, lastGreet);
    this.nextGreet = now + this.greetGap;
  }

  linked(id: string): VoiceLink | null {
    return this.links.get(id)?.link ?? null;
  }

  each(visit: (id: string, link: VoiceLink) => void): void {
    for (const [id, entry] of this.links) visit(id, entry.link);
  }

  close(): void {
    for (const id of [...this.links.keys()]) this.drop(id);
    this.send = null;
  }

  private offerer(peer: string): boolean {
    return this.you < peer;
  }

  private stale(entry: Entry): boolean {
    return !entry.link.connected && this.deps.now() - entry.made > staleAfter;
  }

  private met(from: string, signal: VoiceSignal): void {
    const known = this.links.get(from);
    if (!known || known.epoch !== signal.epoch || this.stale(known))
      this.open(from, signal.epoch);
    if (signal.kind === "hello") this.say(from, "here");
  }

  private open(peer: string, epoch: string): Entry {
    this.drop(peer);
    const entry: Entry = {
      epoch,
      link: this.deps.link(peer),
      made: this.deps.now(),
      offered: false,
    };
    this.links.set(peer, entry);
    if (this.offerer(peer)) void this.offer(peer, entry);
    return entry;
  }

  private async offer(peer: string, entry: Entry): Promise<void> {
    entry.offered = true;
    const sdp = await entry.link.offer().catch(() => null);
    if (sdp && this.links.get(peer) === entry)
      this.say(peer, "offer", entry.epoch, sdp);
  }

  private async negotiate(from: string, signal: VoiceSignal): Promise<void> {
    if (signal.sdp === null) return;
    if (signal.kind === "answer") await this.accepted(from, signal, signal.sdp);
    else if (!this.offerer(from)) await this.answer(from, signal, signal.sdp);
  }

  private async accepted(
    from: string,
    signal: VoiceSignal,
    sdp: string,
  ): Promise<void> {
    const entry = this.links.get(from);
    if (entry?.epoch === signal.epoch && this.offerer(from))
      await entry.link.accept(sdp).catch(() => undefined);
  }

  private async answer(
    from: string,
    signal: VoiceSignal,
    offer: string,
  ): Promise<void> {
    const known = this.links.get(from);
    const entry =
      known && known.epoch === signal.epoch && !known.offered
        ? known
        : this.open(from, signal.epoch);
    entry.offered = true;
    const sdp = await entry.link.answer(offer).catch(() => null);
    if (sdp && this.links.get(from) === entry)
      this.say(from, "answer", entry.epoch, sdp);
  }

  private say(
    to: string | null,
    kind: VoiceSignal["kind"],
    target: string | null = null,
    sdp: string | null = null,
  ): void {
    this.send?.({
      type: "voice",
      to,
      signal: { kind, epoch: this.epoch, target, sdp },
    });
  }

  private drop(peer: string): void {
    this.links.get(peer)?.link.close();
    this.links.delete(peer);
  }
}
