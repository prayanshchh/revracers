import type { Service, Standing } from "../../../api/src/race-drive.ts";
import { snapshotTicks } from "../../../api/src/race-drive.ts";
import type { InputEntry } from "../../../api/src/race-inputs.ts";
import type { RacePlan } from "../../../api/src/race-plan.ts";
import type { Driving } from "../../../api/src/race-replay.ts";
import type {
  RaceMessage,
  RacePhase,
  RaceView,
} from "../../../api/src/race-room.ts";
import { carStride, type CarTiming, type Engine } from "./engine.ts";
import type { EngineSeat } from "./engine-seat.ts";
import type { Hud } from "./hud.ts";
import type { RaceLine } from "./race-line.ts";
import {
  type NetModule,
  OwnCar,
  RaceClock,
  RaceControlFollower,
  readSnapshot,
  RemoteCars,
  type Verdict,
} from "./race-net.ts";
import type { Scene } from "./scene.ts";
import type { GameSound } from "./sound/game-sound.ts";
import type { Music } from "./sound/music.ts";
import { penaltyBadge } from "./stewards.ts";
import type { WeekendPlan } from "./weekend.ts";
import { hideClassification, showClassification } from "./weekend-ui.ts";

const timingPeriod = 0.2;
const sendEvery = 30;
const quickPings = 250;
const slowPings = 500;
const quickFor = 3000;
const samplesNeeded = 3;
const stepsPerFrame = 40;
const catchUpSteps = 160;
const catchUpFrom = 200;
const closeFor = 1000;
const syncGap = 75;
const syncWait = 2000;
const noticeEvery = 2.5;

export interface RaceFlowContext {
  module: NetModule;
  engine: Engine;
  seat: EngineSeat;
  scene: Scene;
  hud: Hud;
  sound: GameSound;
  music: Music;
  hudRoot: HTMLElement;
  trackLabel: string;
  field: WeekendPlan;
  plan: RacePlan;
  line: RaceLine;
  driving: Driving;
  view: RaceView;
  backToLobby: () => void;
}

function resultRows(
  timing: CarTiming[],
  standings: Standing[],
  local: (index: number) => number,
): CarTiming[] {
  const leader = standings.find((row) => row.position === 1);
  return timing.map((row) => {
    const standing = standings.find((each) => local(each.index) === row.index);
    if (!standing) return row;
    const gap =
      leader && standing.finished && leader.finished
        ? standing.finishTime - leader.finishTime
        : 0;
    return {
      ...row,
      position: standing.position,
      laps: standing.laps,
      best: standing.best,
      finishTime: standing.finishTime,
      finished: standing.finished,
      retired: standing.retired,
      disqualified: standing.disqualified,
      compound: standing.compound,
      pits: standing.pits,
      gapLeader: gap,
      lapsDown: leader ? Math.max(0, leader.laps - standing.laps) : 0,
    };
  });
}

function resultBadges(
  timing: CarTiming[],
  standings: Standing[],
  local: (index: number) => number,
): string[] {
  return timing.map(
    (row) =>
      standings.find((each) => local(each.index) === row.index)?.penalty ?? "",
  );
}

export class SharedRaceFlow {
  finished = false;
  private view: RaceView;
  private readonly clock = new RaceClock();
  private readonly remote: RemoteCars;
  private readonly own: OwnCar;
  private readonly control: RaceControlFollower;
  private readonly slot: number;
  private started = false;
  private sentAt = 0;
  private pingAt = 0;
  private firstPing = 0;
  private timingClock = 0;
  private noticeClock = 0;
  private closeSince = -1;
  private syncAsked = Number.NEGATIVE_INFINITY;
  private syncTick = Number.NEGATIVE_INFINITY;
  private lastEntry: InputEntry | null = null;
  private readonly services: Service[] = [];
  private finishShown = false;

  constructor(private readonly ctx: RaceFlowContext) {
    this.view = ctx.view;
    const count = ctx.field.entrants.length;
    this.remote = new RemoteCars(ctx.module, ctx.seat.index, count);
    this.own = new OwnCar(ctx.module, ctx.seat.index, count);
    this.control = new RaceControlFollower(ctx.module);
    this.slot = ctx.plan.humans.findIndex(
      (human) => human.index === ctx.seat.index,
    );
    this.clock.startAt = ctx.view.startAt;
    ctx.seat.serve = (fuel, wing, compound) => {
      this.serve(fuel, wing, compound);
    };
    ctx.engine.stepWith(() => {
      this.advance();
    });
  }

  get flashbackAllowed(): boolean {
    return false;
  }

  get phase(): RacePhase {
    return this.view.phase;
  }

  get racing(): boolean {
    return this.started && !this.finished;
  }

  get tick(): number {
    return this.ctx.seat.log.tick;
  }

  start(): void {
    this.started = true;
    this.ready();
    this.react();
  }

  heard(message: RaceMessage): void {
    if (message.type === "welcome") this.rejoined();
    else if (message.type === "state") {
      this.view = message.race;
      this.react();
    } else if (message.type === "pong") {
      this.clock.sample(message.at, message.now, performance.now());
      this.clock.startAt = message.start;
      this.clock.late(message.late);
    } else if (message.type === "car") {
      this.own.adopt(message.sync, this.tick);
      this.syncAsked = Number.NEGATIVE_INFINITY;
      this.closeSince = -1;
      document.body.dataset["raceSyncs"] = String(this.own.syncs);
    }
  }

  bytes(data: ArrayBuffer): void {
    const snapshot = readSnapshot(data);
    this.remote.heard(snapshot);
    this.control.heard(snapshot);
    const verdict = this.own.verdict(snapshot, this.slot);
    if (verdict) this.judge(verdict, snapshot.tick);
  }

  update(now: number): void {
    const { engine, scene, hud } = this.ctx;
    this.ping();
    this.send();
    const cars = engine.cars();
    this.remote.dress(cars, carStride, (index) => this.ctx.seat.local(index));
    scene.updateField(cars, engine.fieldPits());
    hud.updateProximity(cars);
    if (now - this.timingClock < timingPeriod) return;
    this.timingClock = now;
    const timing = engine.timing();
    hud.updateField(cars, timing, engine.session(), this.penalties(timing));
    this.waitingNotice(now);
    this.ownFinish(timing, now);
  }

  private penalties(timing: CarTiming[]): string[] {
    return timing.map((row) =>
      row.index === 0 ? penaltyBadge(this.ctx.engine.stewardCar(0)) : "",
    );
  }

  private ready(): void {
    this.ctx.line.send({ type: "ready", driving: this.ctx.driving });
  }

  private rejoined(): void {
    this.ready();
    this.send(true);
    const last = this.lastEntry;
    if (last && this.racing)
      this.ctx.line.send({
        type: "drive",
        entries: [[this.tick, ...last.slice(1)]],
        services: [],
      });
  }

  private react(): void {
    const view = this.view;
    document.body.dataset["multiplayerRace"] = view.phase;
    if (view.startAt !== null) this.clock.startAt = view.startAt;
    if (view.phase === "finished" && !this.finished) this.results(view);
  }

  private advance(): void {
    if (!this.started || this.finished) return;
    if (this.clock.sampled < samplesNeeded) return;
    const target = this.clock.target(performance.now());
    if (target === null) return;
    const behind = target - this.tick;
    const budget = behind > catchUpFrom ? catchUpSteps : stepsPerFrame;
    for (let k = 0; k < budget && this.tick < target; k++) this.stepOnce();
    document.body.dataset["raceTick"] = String(this.tick);
  }

  private stepOnce(): void {
    const { seat, module } = this.ctx;
    const before = seat.log.entries.length;
    seat.flush();
    const entry = seat.log.entries[before];
    if (entry) {
      this.own.logged(entry);
      this.lastEntry = entry;
    }
    this.remote.pose(this.tick);
    module._sdStep(1);
    seat.advance(1);
    if (this.tick % snapshotTicks === 0) this.own.record(this.tick);
  }

  private serve(fuel: number, wing: boolean, compound: number): void {
    if (!this.racing) return;
    const service: Service = { tick: this.tick, fuel, wing, compound };
    this.ctx.module._sdCarPitService(
      this.ctx.seat.index,
      fuel,
      wing ? 1 : 0,
      compound,
    );
    this.own.serviced(service);
    this.services.push(service);
    this.send(true);
  }

  private send(now = false): void {
    const at = performance.now();
    if (!now && at - this.sentAt < sendEvery) return;
    const { entries } = this.ctx.seat.log;
    if (entries.length === 0 && this.services.length === 0) return;
    const sent = this.ctx.line.send({
      type: "drive",
      entries: entries.slice(),
      services: this.services.slice(),
    });
    if (!sent) return;
    this.sentAt = at;
    entries.length = 0;
    this.services.length = 0;
  }

  private ping(): void {
    const at = performance.now();
    if (this.firstPing === 0) this.firstPing = at;
    const every = at - this.firstPing < quickFor ? quickPings : slowPings;
    if (at - this.pingAt < every) return;
    this.pingAt = at;
    this.ctx.line.send({ type: "ping", at, tick: this.tick });
  }

  private judge(verdict: Verdict, tick: number): void {
    if (verdict === "same") {
      this.closeSince = -1;
      return;
    }
    if (this.closeSince < 0) this.closeSince = tick;
    const due = verdict === "off" || tick - this.closeSince > closeFor;
    const waiting = performance.now() - this.syncAsked < syncWait;
    if (!due || waiting || this.tick - this.syncTick < syncGap) return;
    if (!this.ctx.line.send({ type: "sync" })) return;
    this.syncAsked = performance.now();
    this.syncTick = this.tick;
  }

  private waitingNotice(now: number): void {
    const view = this.view;
    if (view.phase !== "grid" || now - this.noticeClock < noticeEvery) return;
    this.noticeClock = now;
    const humans = this.ctx.plan.humans.length;
    const missing = humans - view.connected.length;
    this.ctx.hud.notify(
      "Starting Grid",
      missing > 0
        ? `Waiting for ${String(missing)} more ${missing === 1 ? "driver" : "drivers"} to reach the grid`
        : "Every driver is here. The lights come on in a moment.",
      now,
    );
  }

  private ownFinish(timing: CarTiming[], now: number): void {
    const mine = timing.find((row) => row.index === 0);
    if (this.finishShown || !mine?.finished) return;
    this.finishShown = true;
    this.ctx.hud.notify(
      `Finished P${String(mine.position)}`,
      "Waiting for the rest of the field to take the flag",
      now,
    );
  }

  private results(view: RaceView): void {
    this.finished = true;
    const { engine, music, sound, field, trackLabel, seat } = this.ctx;
    this.send(true);
    sound.mute(true);
    const local = (index: number) => seat.local(index);
    const standings = view.results ?? [];
    const timing = resultRows(engine.timing(), standings, local);
    const mine = timing.find((row) => row.index === 0);
    music.play(
      mine?.finished && mine.position <= 3 && view.results ? "victory" : "menu",
    );
    hideClassification();
    showClassification(
      `${trackLabel} - Race`,
      view.ended ? `Race stopped: ${view.ended}` : "Race Result",
      field.entrants,
      timing,
      "race",
      Infinity,
      resultBadges(timing, standings, local),
      [
        {
          label: "Back To Lobby",
          run: () => {
            this.ctx.backToLobby();
          },
        },
      ],
    );
  }
}
