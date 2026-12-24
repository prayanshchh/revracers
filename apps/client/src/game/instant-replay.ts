import type { CameraPose } from "./buildup-shots.ts";
import { bodyShine } from "./carpaint.ts";
import { ChequeredFlag } from "./chequered-flag.ts";
import type { CarTiming, Engine } from "./engine.ts";
import { dustStride, frameIndex, gravelStride } from "./frame-layout.ts";
import { HeapHistory } from "./flashback.ts";
import {
  Highlights,
  type Moment,
  type MomentKind,
  type Pass,
  type StoryClip,
} from "./highlights.ts";
import { Duels } from "./duels.ts";
import { type Hud, lapTime } from "./hud.ts";
import type { LapTrace, LapTraceState } from "./laptrace.ts";
import type { PitLayout } from "./pitstop.ts";
import { captionOf } from "./reel-captions.ts";
import { ReelDirector } from "./reel-director.ts";
import { openRoad, type Room } from "./open-road.ts";
import {
  type GroundFeed,
  type PitWork,
  ReplayTape,
  type Spot,
} from "./replay.ts";
import type { Marker, MarkerKind } from "./replay-markers.ts";
import { ReplayView } from "./replay-view.ts";
import type { Scene } from "./scene.ts";
import { TvCoverage, type TvPlan } from "./tv-cameras.ts";
import { type ReelScene, type ReelTitle, VictoryReel } from "./victory-reel.ts";

const finishSeconds = 6;
const leadSeconds = 1.6;
const leadStep = 1 / 30;
const pastTheFlag = 1.4;
const closingSeconds = 3.5;
const bestSeconds = 45;
const flagTurn = 0.6;
const flagHeight = 2.4;
const heavyHit = 60;
const dampRoad = 0.1;
const reelShine = 0.3;
const markerLimit = 200;
const spans: Record<MomentKind, [before: number, after: number]> = {
  start: [1.38, 18],
  pass: [6, 4],
  slip: [6, 4],
  incident: [4.5, 4],
  defence: [6, 4],
  pit: [4, 6],
  best: [0, 1.5],
  winner: [finishSeconds, pastTheFlag],
  finish: [finishSeconds, pastTheFlag],
};

interface Rewind {
  trace: LapTraceState;
  laps: number;
  lap: number;
}

export interface InstantReplayContext {
  engine: Engine;
  scene: Scene;
  hud: Hud;
  trace: LapTrace;
  root: HTMLElement;
  reelRoot: HTMLElement;
  hidden: HTMLElement[];
  names: string[];
  totalLaps: number | null;
  tv: TvPlan;
  pit: PitLayout;
  onTrack: () => boolean;
  rewound: () => void;
  mute: (muted: boolean) => void;
  photo: (frame: Float64Array, cars: Float64Array, target: number) => void;
}

export class InstantReplay {
  readonly tape: ReplayTape;
  readonly coverage: TvCoverage;
  private readonly history: HeapHistory<Rewind>;
  private readonly view: ReplayView;
  private readonly highlights: Highlights;
  private readonly reel: VictoryReel;
  private simTime = -Infinity;
  private markers: Marker[] = [];
  private lap = -1;
  private damage = 0;
  private crossings: number[] = [];
  private started = false;
  private flagAt: number | null = null;
  private flagSeen: (() => void) | null = null;
  private readonly feed: GroundFeed;
  private readonly duels = new Duels();
  private flag: ChequeredFlag | null = null;
  private pitShown: PitWork | null = null;
  private shownAt: { time: number; tape: ReplayTape } | null = null;

  constructor(private readonly ctx: InstantReplayContext) {
    const { engine } = ctx;
    engine.cars();
    engine.carsDamage();
    engine.carsTyres();
    engine.passes(0);
    engine.fieldSectors();
    this.tape = new ReplayTape(engine.carCount);
    this.feed = {
      dust: new Float64Array(engine.carCount * dustStride),
      gravel: new Float64Array(engine.carCount * gravelStride),
    };
    this.history = new HeapHistory(() => engine.heap());
    this.highlights = new Highlights(0, (from, to) => this.tape.copy(from, to));
    this.coverage = new TvCoverage(ctx.tv, engine.trackLength());
    this.reel = new VictoryReel(ctx.reelRoot, engine.carCount);
    this.view = new ReplayView(ctx.root, this.tape, this.coverage, ctx.names, {
      flashbackRange: () => this.range(),
      flashback: (time) => this.flashback(time),
      resume: () => {
        this.leave();
      },
      lapAt: (lap) => this.lapLabel(lap),
      markers: () => this.markers,
      photo: () => {
        this.view.setHidden(true);
        ctx.photo(this.view.frame, this.view.cars, this.view.target);
      },
    });
  }

  get active(): boolean {
    return this.view.active || this.reel.active;
  }

  get viewing(): boolean {
    return this.view.active;
  }

  photoClosed(): void {
    this.view.setHidden(false);
  }

  private mark(time: number, kind: MarkerKind, label: string): void {
    this.markers.push({ time, kind, label });
    if (this.markers.length > markerLimit) this.markers.shift();
  }

  record(
    frame: Float64Array,
    cars: Float64Array | null,
    pit: PitWork | null = null,
  ): void {
    const time = frame[frameIndex.time] ?? 0;
    if (this.flagAt !== null && time > this.flagAt + pastTheFlag) {
      this.flagSeen?.();
      this.flagSeen = null;
      return;
    }
    const dt = Number.isFinite(this.simTime)
      ? Math.max(0, time - this.simTime)
      : 0;
    this.simTime = time;
    const { engine, trace, hud } = this.ctx;
    const ground = () => ({
      dust: engine.carsDust(),
      gravel: engine.carsGravel(engine.carCount),
    });
    this.tape.record(frame, cars ?? engine.cars(), ground, pit);
    const { total, list } = engine.passes(this.highlights.from);
    this.markPasses(list);
    this.highlights.update(time, total, list);
    this.watchDamage(frame, time);
    this.watchDuels(time, cars ?? engine.cars(), list);
    this.watchLaps(frame, time);
    this.history.tick(
      time,
      dt,
      () => ({ trace: trace.save(), laps: hud.laps.length, lap: this.lap }),
      this.ctx.onTrack(),
    );
  }

  private watchDuels(time: number, cars: Float64Array, fresh: Pass[]): void {
    for (const held of this.duels.update(time, cars, fresh)) {
      const rows = this.ctx.engine.timing();
      const mine = rows.find((row) => row.index === 0);
      const theirs = rows.find((row) => row.index === held.rival);
      if (!mine || theirs?.position !== mine.position + 1) continue;
      this.highlights.moment({
        ...this.spanned("defence", held.time, `P${String(mine.position)}`),
        rival: held.rival,
      });
    }
  }

  private watchDamage(frame: Float64Array, time: number): void {
    const damage = frame[frameIndex.dammage] ?? 0;
    if (damage - this.damage > heavyHit) this.highlights.hit(time);
    this.damage = damage;
  }

  flagged(): Promise<void> {
    const crossed = this.playerRow()?.finished
      ? this.crossings.at(-1)
      : undefined;
    this.flagAt ??= crossed ?? this.simTime;
    return new Promise((seen) => {
      this.flagSeen = seen;
    });
  }

  private watchLaps(frame: Float64Array, time: number): void {
    if (!this.started && time > 0 && this.ctx.totalLaps !== null) {
      this.started = true;
      this.moment("start", 0, "");
    }
    const lap = frame[frameIndex.laps] ?? 0;
    if (lap > this.lap && this.lap >= 0) this.crossed(frame, lap, time);
    this.lap = lap;
  }

  private crossed(frame: Float64Array, lap: number, time: number): void {
    const began = this.crossings.at(-1);
    this.crossings.push(time);
    if (lap > 1) this.mark(time, "lap", this.lapLabel(lap));
    const last = frame[frameIndex.lastLapTime] ?? 0;
    const best = frame[frameIndex.bestLapTime] ?? 0;
    if (began === undefined || last <= 0 || last > best) return;
    this.highlights.moment({
      ...this.spanned("best", time, lapTime(last)),
      from: Math.max(began, time - bestSeconds),
    });
  }

  private markPasses(list: Pass[]): void {
    for (const pass of list) {
      if (pass.passer === 0)
        this.mark(
          pass.time,
          "gain",
          `P${String(pass.position)} - passed ${this.ctx.names[pass.passed] ?? ""}`,
        );
      else if (pass.passed === 0)
        this.mark(
          pass.time,
          "loss",
          `P${String(pass.position + 1)} - ${this.ctx.names[pass.passer] ?? ""} got by`,
        );
    }
  }

  private spanned(kind: MomentKind, time: number, detail: string): Moment {
    const [before, after] = spans[kind];
    return {
      kind,
      time,
      from: time - before,
      to: time + after,
      car: 0,
      rival: null,
      passes: [],
      detail,
      lap: this.lap,
    };
  }

  private moment(kind: MomentKind, time: number, detail: string): void {
    this.highlights.moment(this.spanned(kind, time, detail));
  }

  incident(time: number, detail: string): void {
    this.mark(time, "incident", detail);
    this.moment("incident", time, detail);
  }

  pitStop(time: number, detail: string): void {
    this.mark(time, "pit", `Pit stop - ${detail}`);
    this.moment("pit", time, detail);
  }

  fastestLap(time: number, detail: string): void {
    this.mark(time, "fastest", detail);
  }

  open(now: number): void {
    if (this.view.active || !this.view.show(now)) return;
    this.ctx.mute(true);
    for (const node of this.ctx.hidden) node.hidden = true;
  }

  jumpBack(time: number): boolean {
    return !this.view.active && this.flashback(time);
  }

  key(event: KeyboardEvent, down: boolean): void {
    if (this.reel.active) this.reel.key(event, down);
    else this.view.key(event, down);
  }

  frame(now: number): void {
    const source = this.reel.active ? this.reel : this.view;
    const pose = source.update(now);
    if (!pose) return;
    const { scene } = this.ctx;
    const { tape, frame, cars } = source;
    const time = frame[frameIndex.time] ?? 0;
    if (this.jumped(time, tape)) {
      this.leadIn(time, tape, pose);
      this.workPits(null, frame);
    }
    this.shownAt = { time, tape };
    if (this.flag) {
      this.flag.root.visible = this.reel.flagged;
      this.flag.wave(time);
    }
    scene.runAt(this.reel.pace);
    scene.setCinematic(pose);
    scene.update(frame);
    scene.updateField(cars);
    tape.ground(time, this.feed);
    scene.raiseDust(frame, this.feed);
    this.workPits(tape.pit(time), frame);
  }

  private workPits(work: PitWork | null, frame: Float64Array): void {
    const last = this.pitShown;
    this.pitShown = work;
    if (work) this.ctx.scene.updatePit(work.control, frame, work.tyre);
    else if (last)
      this.ctx.scene.updatePit(
        { ...last.control, phase: "track" },
        frame,
        last.tyre,
      );
  }

  private jumped(time: number, tape: ReplayTape): boolean {
    const last = this.shownAt;
    if (last?.tape !== tape) return true;
    return time < last.time || time - last.time > leadStep * 6;
  }

  private leadIn(time: number, tape: ReplayTape, pose: CameraPose): void {
    const { scene } = this.ctx;
    const frame = new Float64Array(frameIndex.size);
    const cars = new Float64Array(this.reel.cars.length);
    scene.clearGround(pose.eye);
    for (let at = time - leadSeconds; at < time; at += leadStep) {
      if (at < tape.start) continue;
      tape.sample(at, frame, cars);
      tape.ground(at, this.feed);
      scene.leadIn(frame, cars, this.feed);
    }
  }

  highlightsReel(title: ReelTitle, done: () => void): boolean {
    const { scene, engine, pit } = this.ctx;
    const room = openRoad(engine, pit);
    const posts = this.flagPosts(room);
    const director = new ReelDirector({
      coverage: this.coverage,
      room,
      pit,
      flags: posts.map(({ at }) => [at[0], at[1], at[2] + flagHeight]),
      light: scene.atmosphere.sunDirection.toArray(),
      air: {
        sight: scene.atmosphere.visibility,
        wet: scene.atmosphere.reflections > dampRoad,
      },
    });
    const scenes = this.highlights
      .story(this.endings())
      .map((clip) => this.staged(clip, director));
    const started = this.reel.play(
      scenes,
      title,
      performance.now() / 1000,
      () => {
        this.flag?.dispose();
        this.flag = null;
        scene.atmosphere.detail = false;
        scene.runAt(1);
        bodyShine.value = 1;
        scene.clearGround();
        this.shownAt = null;
        scene.setCinematic(null);
        for (const node of this.ctx.hidden) node.hidden = false;
        done();
      },
    );
    if (!started) return false;
    const post = posts[director.flagShown];
    if (post) {
      this.flag = new ChequeredFlag(post.at, post.course);
      scene.scene.add(this.flag.root);
    }
    this.ctx.mute(true);
    scene.atmosphere.detail = true;
    bodyShine.value = reelShine;
    for (const node of this.ctx.hidden) node.hidden = true;
    return true;
  }

  private flagPosts(room: Room): { at: Spot; course: number }[] {
    const { engine, pit } = this.ctx;
    const side = pit.side ?? 1;
    const [x, y] = engine.trackPoint(0, 0);
    const { left, right } = room(x, y);
    const post = (lateral: number, turn: number) => {
      const at = engine.trackPoint(0, lateral);
      const on = engine.trackPoint(4, lateral);
      const course = Math.atan2(on[1] - at[1], on[0] - at[0]);
      return { at, course: course + turn * flagTurn };
    };
    return [
      post(side * pit.pitWall - pit.shift, side),
      post(side > 0 ? -right : left, -side),
    ];
  }

  private staged(clip: StoryClip, director: ReelDirector): ReelScene {
    const ending = clip.kind === "winner" || clip.kind === "finish";
    return {
      tape: clip.tape,
      shots: director.edit(clip),
      ...captionOf(clip, this.ctx.names),
      lap: ending ? "" : this.lapLabel(clip.lap),
      flag: ending && clip.detail !== "",
    };
  }

  private playerRow(): CarTiming | undefined {
    return this.ctx.engine.timing().find((row) => row.index === 0);
  }

  private endings(): StoryClip[] {
    const rows = this.ctx.engine.timing();
    const winner = rows.find((row) => row.position === 1 && row.finished);
    const mine = this.playerRow();
    const clips: StoryClip[] = [];
    if (winner && winner.index !== 0)
      clips.push(...this.crossing("winner", winner));
    if (mine?.finished) clips.push(...this.crossing("finish", mine));
    else if (mine?.retired && clips.length === 0)
      clips.push(this.closing("finish", this.tape.end - pastTheFlag, 0, ""));
    return clips;
  }

  private crossing(
    kind: "winner" | "finish",
    { index, position, finishTime }: CarTiming,
  ): StoryClip[] {
    const time =
      index === 0 ? (this.crossings.at(-1) ?? finishTime) : finishTime;
    if (time - closingSeconds < this.tape.start || time > this.tape.end)
      return [];
    return [this.closing(kind, time, index, `P${String(position)}`)];
  }

  private closing(
    kind: "winner" | "finish",
    time: number,
    car: number,
    detail: string,
  ): StoryClip {
    const span = this.spanned(kind, time, detail);
    const tape = this.tape.copy(span.from, span.to);
    return { ...span, car, rival: this.tape.nearest(time, car), tape };
  }

  private range(): [number, number] | null {
    if (!this.ctx.onTrack()) return null;
    const usable = this.history.usable();
    const first = usable[0];
    const last = usable[usable.length - 1];
    return first && last ? [first.time, last.time] : null;
  }

  private flashback(time: number): boolean {
    if (!this.ctx.onTrack()) return false;
    const moment = this.history.rewind(time, this.simTime);
    if (!moment) return false;
    const rewound = this.simTime - moment.time;
    const { trace, hud } = this.ctx;
    trace.load(moment.extra.trace);
    hud.rewindLaps(moment.extra.laps);
    this.tape.cut(moment.time);
    this.markers = this.markers.filter((m) => m.time <= moment.time);
    this.crossings = this.crossings.filter((at) => at <= moment.time);
    this.lap = moment.extra.lap;
    this.ctx.scene.cutDebris(moment.time);
    this.simTime = moment.time;
    this.ctx.rewound();
    this.leave();
    hud.notify(
      "Flashback",
      `Rewound ${rewound.toFixed(1)} s`,
      performance.now() / 1000,
    );
    return true;
  }

  private leave(): void {
    const { engine, scene } = this.ctx;
    engine.resync(performance.now() / 1000);
    scene.clearGround();
    this.shownAt = null;
    scene.setCinematic(null);
    for (const node of this.ctx.hidden) node.hidden = false;
    this.ctx.mute(false);
  }

  private lapLabel(lap: number): string {
    const total = this.ctx.totalLaps;
    const shown = Math.max(1, total ? Math.min(lap, total) : lap);
    return total
      ? `Lap ${String(shown)} / ${String(total)}`
      : `Lap ${String(shown)}`;
  }
}
