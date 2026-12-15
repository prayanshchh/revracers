import type { Peer } from "./lobby-room.ts";
import {
  type CarSync,
  type RaceDrive,
  type Standing,
  tickMs,
} from "./race-drive.ts";

export type LiveCommand =
  | { type: "drive"; entries: unknown; services: unknown }
  | { type: "ping"; at: number; tick: number }
  | { type: "sync" };

export type LiveMessage =
  | {
      type: "pong";
      at: number;
      now: number;
      start: number;
      tick: number;
      late: number;
    }
  | { type: "car"; sync: CarSync };

export interface LivePort {
  peers(): Peer[];
  log(line: string): void;
}

export interface LiveTimes {
  awayAfter: number;
  checkEvery: number;
  longest: number;
  lagTicks: number;
}

export const liveTimes: LiveTimes = {
  awayAfter: 3000,
  checkEvery: 250,
  longest: 3 * 60 * 60 * 1000,
  lagTicks: 500,
};

const catchUp = 50;
const fallBehind = 250;

export function liveCommand(
  value: Record<string, unknown>,
): LiveCommand | null {
  const type = value["type"];
  if (type === "drive")
    return {
      type,
      entries: value["entries"],
      services: value["services"] ?? [],
    };
  if (type === "ping") {
    const at = value["at"];
    const tick = value["tick"];
    return typeof at === "number" &&
      Number.isFinite(at) &&
      Number.isInteger(tick)
      ? { type, at, tick: tick as number }
      : null;
  }
  return type === "sync" ? { type } : null;
}

interface Racer {
  index: number;
  heardAt: number | null;
  tick: number;
  piloted: boolean;
}

export class LiveRace {
  private readonly racers: Map<string, Racer>;
  private lastCheck = 0;
  private readonly refused = new Set<string>();

  constructor(
    readonly drive: RaceDrive,
    public startAt: number,
    humans: { id: string; index: number; ready: boolean }[],
    private readonly port: LivePort,
    private readonly times: LiveTimes = liveTimes,
  ) {
    this.racers = new Map(
      humans.map((human) => [
        human.id,
        {
          index: human.index,
          heardAt: human.ready ? startAt : null,
          tick: 0,
          piloted: false,
        },
      ]),
    );
    this.steer(startAt);
  }

  get tick(): number {
    return this.drive.tick;
  }

  heard(peer: Peer, driver: string, command: LiveCommand, now: number): void {
    const racer = this.racers.get(driver);
    if (!racer) return;
    if (command.type === "ping") {
      racer.heardAt = now;
      racer.tick = command.tick;
      this.send(peer, {
        type: "pong",
        at: command.at,
        now,
        start: this.startAt,
        tick: this.drive.tick,
        late: this.drive.lateness(racer.index),
      });
      return;
    }
    if (command.type === "sync") {
      this.send(peer, { type: "car", sync: this.drive.carState(racer.index) });
      return;
    }
    const problem = this.drive.take(
      racer.index,
      command.entries,
      command.services,
    );
    if (problem && !this.refused.has(driver)) {
      this.refused.add(driver);
      this.port.log(`race input from ${driver} refused: ${problem}`);
    }
  }

  piloted(driver: string): boolean {
    return this.racers.get(driver)?.piloted ?? false;
  }

  private steer(now: number): void {
    for (const racer of this.racers.values()) {
      const silent =
        racer.heardAt === null || now - racer.heardAt >= this.times.awayAfter;
      const behind = this.drive.tick - racer.tick > this.times.lagTicks;
      const pilot = silent || behind;
      if (pilot === racer.piloted) continue;
      racer.piloted = pilot;
      this.drive.autopilot(racer.index, pilot);
    }
  }

  pump(now: number): void {
    const target = Math.floor((now - this.startAt) / tickMs);
    if (target - this.drive.tick > fallBehind) {
      const behind = target - this.drive.tick - catchUp;
      this.startAt += behind * tickMs;
      this.port.log(`race fell ${String(behind * tickMs)} ms behind`);
    }
    const goal = Math.floor((now - this.startAt) / tickMs);
    for (let k = 0; k < catchUp && this.drive.tick < goal; k++)
      if (this.drive.step()) this.broadcast(this.drive.snapshot());
  }

  check(now: number): Standing[] | null {
    if (now - this.lastCheck < this.times.checkEvery) return null;
    this.lastCheck = now;
    this.steer(now);
    if (this.drive.settled() || now - this.startAt > this.times.longest)
      return this.drive.standings();
    return null;
  }

  private broadcast(snapshot: ArrayBuffer): void {
    for (const peer of this.port.peers())
      if (peer.driverId) peer.sendBytes?.(snapshot);
  }

  private send(peer: Peer, message: LiveMessage): void {
    peer.send(JSON.stringify(message));
  }
}
