export const maxVoiceText = 16_000;
const maxSdp = 12_000;
const epochPattern = /^[A-Za-z0-9-]{4,40}$/;

type VoiceKind = "hello" | "here" | "offer" | "answer";

export interface VoiceSignal {
  kind: VoiceKind;
  epoch: string;
  target: string | null;
  sdp: string | null;
}

export interface VoiceCommand {
  type: "voice";
  to: string | null;
  signal: VoiceSignal;
}

export interface VoiceMessage {
  type: "voice";
  from: string;
  signal: VoiceSignal;
}

export interface VoicePeer {
  readonly driverId: string | null;
  send(text: string): void;
}

const kinds: readonly VoiceKind[] = ["hello", "here", "offer", "answer"];

function epochOf(value: unknown): string | null {
  return typeof value === "string" && epochPattern.test(value) ? value : null;
}

function sdpOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= maxSdp
    ? value
    : null;
}

function signalOf(value: unknown): VoiceSignal | null {
  if (typeof value !== "object" || value === null) return null;
  const fields = value as Record<string, unknown>;
  const kind = kinds.find((known) => known === fields["kind"]);
  const epoch = epochOf(fields["epoch"]);
  if (!kind || !epoch) return null;
  if (kind === "hello" || kind === "here")
    return { kind, epoch, target: null, sdp: null };
  const target = epochOf(fields["target"]);
  const sdp = sdpOf(fields["sdp"]);
  return target && sdp ? { kind, epoch, target, sdp } : null;
}

export function voiceCommand(
  value: Record<string, unknown>,
): VoiceCommand | null {
  if (value["type"] !== "voice") return null;
  const signal = signalOf(value["signal"]);
  if (!signal) return null;
  const to = value["to"];
  if (signal.kind === "hello")
    return to === null ? { type: "voice", to, signal } : null;
  return typeof to === "string" && to.length > 0
    ? { type: "voice", to, signal }
    : null;
}

export function relayVoice(
  peers: readonly VoicePeer[],
  from: string,
  asked: VoiceCommand,
): number {
  const text = JSON.stringify({
    type: "voice",
    from,
    signal: asked.signal,
  } satisfies VoiceMessage);
  let sent = 0;
  for (const peer of peers) {
    const id = peer.driverId;
    if (!id || id === from) continue;
    if (asked.to !== null && id !== asked.to) continue;
    peer.send(text);
    sent += 1;
  }
  return sent;
}
