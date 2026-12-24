import { roadVersion } from "../../../road-version.ts";
import type { LapResult } from "./laptrace.ts";

export interface PendingCall {
  method: "PUT" | "POST";
  path: string;
  body: unknown;
}

export type DeliveryResult = "done" | "retry" | "drop";

export type Deliver = (call: PendingCall) => Promise<DeliveryResult>;

type Combine = (
  queue: readonly PendingCall[],
) => { call: PendingCall; count: number } | null;

type Store = Pick<Storage, "getItem" | "setItem">;

function readQueue(store: Store, key: string): PendingCall[] {
  try {
    const stored = JSON.parse(store.getItem(key) ?? "[]") as unknown;
    return Array.isArray(stored) ? (stored as PendingCall[]) : [];
  } catch {
    return [];
  }
}

export class Outbox {
  private queue: PendingCall[];
  private active: Promise<void> | null = null;

  constructor(
    private readonly key: string,
    private readonly store: Store,
    private readonly deliver: Deliver,
    private combine?: Combine,
  ) {
    this.queue = readQueue(store, key);
  }

  get pending(): number {
    return this.queue.length;
  }

  add(call: PendingCall): void {
    const same = this.queue.findIndex(
      (queued) => queued.method === call.method && queued.path === call.path,
    );
    if (same >= 0) this.queue[same] = call;
    else this.queue.push(call);
    this.persist();
    void this.flush();
  }

  flush(): Promise<void> {
    this.active ??= Promise.resolve()
      .then(() => this.drain())
      .finally(() => {
        this.active = null;
      });
    return this.active;
  }

  private async drain(): Promise<void> {
    for (;;) {
      const next = this.queue[0];
      if (!next) return;
      const { call, count } = this.combine?.(this.queue) ?? {
        call: next,
        count: 1,
      };
      const sent = this.queue.slice(0, count);
      let result = await this.send(call);
      if (count > 1 && result === "drop") {
        this.combine = undefined;
        sent.length = 1;
        result = await this.send(next);
      }
      if (result === "retry") return;
      this.queue = this.queue.filter((item) => !sent.includes(item));
      this.persist();
    }
  }

  private send(call: PendingCall): Promise<DeliveryResult> {
    return this.deliver(call).catch((): DeliveryResult => "retry");
  }

  private persist(): void {
    try {
      this.store.setItem(this.key, JSON.stringify(this.queue));
    } catch {
      return;
    }
  }
}

export function toMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

function sectorMs(seconds: number): number | null {
  const ms = toMs(seconds);
  return ms > 0 ? ms : null;
}

const base64Chunk = 0x8000;

export function encodeTrace(trace: ArrayLike<number>): string {
  const bytes = new Uint8Array(Float32Array.from(trace).buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += base64Chunk)
    binary += String.fromCharCode(...bytes.subarray(i, i + base64Chunk));
  return btoa(binary);
}

export function decodeTrace(encoded: string): number[] {
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return Array.from(new Float32Array(bytes.buffer));
}

export function lapReference(reference: {
  trace: number[];
  sectors: number[];
}) {
  const sectorsMs = reference.sectors.map(toMs);
  return {
    timeMs: sectorsMs.reduce((a, b) => a + b, 0),
    sectorsMs,
    trace: encodeTrace(reference.trace),
  };
}

export type LapReference = ReturnType<typeof lapReference>;

export interface RaceInfo {
  id: string;
  track: string;
  car: string;
  team: string;
  kind: "practice" | "race";
  plannedLaps: number | null;
  conditions: Record<string, unknown>;
  startedAt: string;
}

export class RaceLog {
  private opened = false;
  private flashback = false;

  constructor(
    private readonly outbox: Outbox,
    private readonly race: RaceInfo,
  ) {}

  private open(): void {
    if (this.opened) return;
    this.opened = true;
    const { id, ...session } = this.race;
    this.outbox.add({
      method: "PUT",
      path: `/api/sessions/${id}`,
      body: { ...session, road: roadVersion(session.track) },
    });
  }

  lap(result: LapResult, compound: string): void {
    this.open();
    this.outbox.add({
      method: "PUT",
      path: `/api/sessions/${this.race.id}/laps/${String(result.lap)}`,
      body: {
        timeMs: toMs(result.time),
        sectorsMs: result.sectors.map(sectorMs),
        compound,
        valid: result.valid,
        flashback: this.flashback,
      },
    });
    this.flashback = false;
  }

  rewound(): void {
    this.flashback = true;
  }

  personalBest(reference: LapReference): void {
    this.outbox.add({
      method: "PUT",
      path: `/api/references/${this.race.track}/${this.race.car}`,
      body: { ...reference, road: roadVersion(this.race.track) },
    });
  }

  finish(): void {
    if (!this.opened) return;
    this.outbox.add({
      method: "POST",
      path: `/api/sessions/${this.race.id}/finish`,
      body: {},
    });
  }
}
