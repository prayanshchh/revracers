import type { InputEntry } from "../../../api/src/race-inputs.ts";
import {
  type Driving,
  knockedMask,
  type RunSetup,
} from "../../../api/src/race-replay.ts";
import type {
  RaceCommand,
  RaceMessage,
  RacePhase,
  RaceView,
  TowerRow,
  YourRun,
} from "../../../api/src/race-room.ts";
import { classify } from "../../../api/src/race-standings.ts";
import type { CarTiming, Engine } from "./engine.ts";
import type { EngineSeat } from "./engine-seat.ts";
import type { Hud } from "./hud.ts";
import type { PitStop } from "./pitstop.ts";
import type { RaceLine } from "./race-line.ts";
import type { Scene } from "./scene.ts";
import type { GameSound } from "./sound/game-sound.ts";
import type { Music } from "./sound/music.ts";
import {
  cutLine,
  formatLine,
  sessionNames,
  sessionSubtitle,
} from "./qualifying-format.ts";
import { playerRun, type WeekendPlan } from "./weekend.ts";
import {
  classificationNote,
  GarageScreen,
  garageRow,
  hideClassification,
  rankedTiming,
  showClassification,
  showGrid,
} from "./weekend-ui.ts";

const timingPeriod = 0.2;
const batchPeriod = 0.5;
const statusGarage = 5;
const statusOut = 1;
const statusFlying = 2;
const statusDone = 6;
const sectorCount = 3;
const botCompound = 1;

export interface SharedBot {
  speed: number;
  pace: number;
}

export interface SharedContext {
  engine: Engine;
  seat: EngineSeat;
  scene: Scene;
  hud: Hud;
  pit: PitStop;
  sound: GameSound;
  music: Music;
  hudRoot: HTMLElement;
  trackLabel: string;
  field: WeekendPlan;
  line: RaceLine;
  driving: Driving;
  bot: SharedBot | null;
  restarted: string | null;
  finished: (grid: number[]) => void;
}

interface LiveRun {
  id: number;
  setup: RunSetup | null;
  flying: boolean;
  laps: number;
  sectors: number;
  best: number;
  claim: RaceCommand | null;
  ended: boolean;
  batches: { seq: number; entries: InputEntry[] }[];
  sent: number;
  seq: number;
}

const stateLabels: Record<TowerRow["status"], string> = {
  garage: "Garage",
  out: "Out Lap",
  flying: "Flying Lap",
  checking: "Checking",
  official: "Official",
  deleted: "Lap Deleted",
  none: "No Time",
};

const statusCodes: Record<TowerRow["status"], number> = {
  garage: statusGarage,
  out: statusOut,
  flying: statusFlying,
  checking: statusDone,
  official: statusDone,
  deleted: statusDone,
  none: statusGarage,
};

const refusals: Record<string, string> = {
  engine: "Your game is out of date. Reload the page to race.",
  replaced: "This race is open in another window.",
};

function blankTiming(index: number): CarTiming {
  return {
    index,
    position: 0,
    status: statusGarage,
    laps: 0,
    best: 0,
    last: 0,
    gapLeader: 0,
    gapAhead: 0,
    lapsDown: 0,
    compound: botCompound,
    tyreAge: 0,
    pits: 0,
    segmentBest: 0,
    finished: false,
    retired: false,
    disqualified: false,
    finishTime: 0,
    eliminated: false,
    contacts: 0,
    progress: 0,
    overtake: false,
    inPit: false,
    segments: [0, 0, 0],
  };
}

function clockText(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

const lapRules =
  "Leave the pits for an out lap. Every lap after it is timed until the chequered flag, and your best lap counts. Everyone is out at once, each alone on their own track.";

function sessionClock(view: RaceView | null, now: number): string {
  const until =
    view?.phase === "session" ? view.closesAt : (view?.until ?? null);
  return until === null ? "--:--" : clockText(until - now);
}

export class SharedQualifying {
  readonly finished = false;
  private view: RaceView | null = null;
  private mine: YourRun | null = null;
  private offset = 0;
  private prepared = -1;
  private run: LiveRun | null = null;
  private refusal: string | null = null;
  private notice: string | null = null;
  private readonly garage: GarageScreen;
  private timingClock = 0;
  private batchClock = 0;
  private shownResults = -1;
  private gridShown = false;
  private runs = Date.now() % 1_000_000_000;
  private shown: { rows: TowerRow[]; timing: CarTiming[] } = {
    rows: [],
    timing: [],
  };

  private readonly names: string[];

  constructor(private readonly ctx: SharedContext) {
    this.names = sessionNames(ctx.field.entrants.length);
    this.garage = new GarageScreen(ctx.field.entrants, {
      go: (compound) => {
        this.go(compound);
      },
      fast: null,
      skip: null,
      race: null,
    });
  }

  get flashbackAllowed(): boolean {
    return false;
  }

  get phase(): RacePhase | null {
    return this.view?.phase ?? null;
  }

  get runId(): number | null {
    return this.run?.setup ? this.run.id : null;
  }

  start(): void {
    this.ctx.seat.waiting(0, 0);
    this.ctx.engine.resume(performance.now() / 1000);
    this.enterGarage();
    this.ctx.line.send({ type: "ready" });
  }

  heard(message: RaceMessage): void {
    if (message.type === "welcome") this.rejoined();
    else if (message.type === "state") {
      this.view = message.race;
      this.mine = message.mine;
      this.offset = message.race.now - Date.now();
      this.react();
    } else if (message.type === "go") this.started(message);
    else if (message.type === "ack") this.acked(message.run, message.seq);
    else if (message.type === "refused") {
      this.refusal = refusals[message.reason] ?? "This race has ended.";
      this.paintGarage();
    }
  }

  update(now: number): void {
    const { engine, scene, hud } = this.ctx;
    this.follow();
    const cars = engine.cars();
    scene.updateField(cars, engine.fieldPits());
    hud.updateProximity(cars);
    if (now - this.batchClock >= batchPeriod) {
      this.batchClock = now;
      this.batch();
    }
    if (now - this.timingClock < timingPeriod) return;
    this.timingClock = now;
    this.sectors();
    this.autoGo();
    const timing = this.timing();
    const segment = this.view?.session ?? 0;
    hud.nameSession(
      `${this.nameOf(segment)} ${sessionClock(this.view, this.roomNow())}`,
    );
    hud.updateField(
      cars,
      timing,
      { ...engine.session(), segment },
      [],
      this.cut(segment),
    );
    if (this.garage.open) this.paintGarage(timing);
    if (this.view?.phase === "results") this.resultsNote(this.view);
  }

  private roomNow(): number {
    return Date.now() + this.offset;
  }

  private nameOf(session: number): string {
    return this.names[session] ?? "Qualifying";
  }

  private cut(session: number): number {
    return cutLine(this.ctx.field.entrants.length, session);
  }

  private rejoined(): void {
    this.ctx.line.send({ type: "ready" });
    const run = this.run;
    if (!run?.setup) return;
    for (const batch of run.batches)
      this.ctx.line.send({
        type: "inputs",
        run: run.id,
        seq: batch.seq,
        entries: batch.entries,
      });
    if (run.claim) this.ctx.line.send(run.claim);
  }

  private react(): void {
    const view = this.view;
    if (!view) return;
    document.body.dataset["multiplayerRace"] = view.phase;
    document.body.dataset["multiplayerSession"] = String(view.session);
    this.showPhase(view);
    if (this.mine?.outcome === "deleted") this.dropRun(view);
    if (this.garage.open) this.paintGarage();
  }

  private showPhase(view: RaceView): void {
    if (view.phase === "session" && view.session !== this.prepared)
      this.prepare(view.session, view.eliminated);
    if (view.phase === "results" && this.shownResults !== view.session)
      this.results(view);
    if (view.phase === "grid" && !this.gridShown) this.grid(view);
  }

  private dropRun(view: RaceView): void {
    const run = this.run;
    if (!run?.setup || run.ended || this.mine?.run !== run.id) return;
    run.ended = true;
    this.ctx.seat.waiting(view.session, knockedMask(view.eliminated));
    this.ctx.engine.resume(performance.now() / 1000);
    this.enterGarage();
  }

  private prepare(session: number, eliminated: number[]): void {
    this.prepared = session;
    hideClassification();
    this.ctx.music.stop();
    this.run = null;
    this.ctx.seat.waiting(session, knockedMask(eliminated));
    this.ctx.engine.resume(performance.now() / 1000);
    this.enterGarage();
  }

  private knockedOut(): boolean {
    return this.view?.eliminated.includes(this.ctx.seat.index) ?? false;
  }

  private canGo(): boolean {
    const view = this.view;
    if (!view || view.phase !== "session" || this.refusal) return false;
    if (this.knockedOut() || this.run) return false;
    if (this.roomNow() >= (view.closesAt ?? 0)) return false;
    return !this.mine || this.mine.outcome === "running";
  }

  private go(compound: number): void {
    if (!this.canGo()) return;
    this.runs += 1;
    this.run = {
      id: this.runs,
      setup: null,
      flying: false,
      laps: 0,
      sectors: 0,
      best: 0,
      claim: null,
      ended: false,
      batches: [],
      sent: 0,
      seq: 0,
    };
    this.ctx.line.send({
      type: "go",
      run: this.run.id,
      compound,
      driving: this.ctx.driving,
    });
    this.paintGarage();
  }

  private autoGo(): void {
    if (this.ctx.bot && this.garage.open && this.canGo()) this.go(botCompound);
  }

  private started(answer: Extract<RaceMessage, { type: "go" }>): void {
    const run = this.run;
    if (!run || answer.run !== run.id || run.setup) return;
    if (!answer.ok || !answer.setup) {
      this.run = null;
      this.notice = answer.reason;
      this.paintGarage();
      return;
    }
    this.notice = null;
    run.setup = answer.setup;
    this.ctx.seat.begin(answer.setup);
    if (this.ctx.bot) this.ctx.seat.pace(this.ctx.bot.speed);
    this.ctx.engine.resume(performance.now() / 1000);
    document.body.dataset["sharedRun"] = "out";
  }

  private follow(): void {
    const run = this.run;
    if (!run?.setup || run.ended) return;
    const state = this.ctx.engine.session().playerRun;
    const onTrack = state === playerRun.outLap || state === playerRun.flying;
    if (this.garage.open && onTrack) this.leaveGarage();
    if (state === playerRun.flying) this.timeLaps(run);
    if (state === playerRun.done) this.finishRun(run);
  }

  private timeLaps(run: LiveRun): void {
    const laps = this.ctx.engine.timing()[0]?.laps ?? 0;
    if (run.flying && laps <= run.laps) return;
    if (run.flying) this.claim(run, false);
    run.flying = true;
    run.laps = laps;
    run.sectors = 0;
    document.body.dataset["sharedRun"] = "flying";
    this.ctx.line.send({ type: "flying", run: run.id });
  }

  private finishRun(run: LiveRun): void {
    this.claim(run, true);
    run.ended = true;
    document.body.dataset["sharedRun"] = "claimed";
    this.enterGarage();
  }

  private sectors(): void {
    const run = this.run;
    if (!run?.flying || run.ended) return;
    const now = this.ctx.engine.fieldSectors().cars[0]?.now ?? [];
    while (run.sectors < sectorCount && (now[run.sectors] ?? 0) > 0) {
      this.ctx.line.send({
        type: "sector",
        run: run.id,
        sector: run.sectors,
        time: now[run.sectors] ?? 0,
      });
      run.sectors += 1;
    }
  }

  private claim(run: LiveRun, done: boolean): void {
    const { seat } = this.ctx;
    const best = seat.best();
    if (!done && (best.lap <= 0 || best.lap === run.best)) return;
    run.best = best.lap;
    this.batch();
    run.claim = {
      type: "lap",
      run: run.id,
      lap: best.lap,
      sectors: best.sectors,
      tick: seat.log.tick,
      count: seat.log.entries.length,
      hash: seat.log.hash,
      done,
    };
    this.ctx.line.send(run.claim);
  }

  private batch(): void {
    const run = this.run;
    if (!run?.setup) return;
    const { entries } = this.ctx.seat.log;
    if (run.ended || entries.length <= run.sent) return;
    const chunk = entries.slice(run.sent);
    run.sent = entries.length;
    run.batches.push({ seq: run.seq, entries: chunk });
    this.ctx.line.send({
      type: "inputs",
      run: run.id,
      seq: run.seq,
      entries: chunk,
    });
    run.seq += 1;
  }

  private acked(id: number, seq: number): void {
    const run = this.run;
    if (run?.id === id)
      run.batches = run.batches.filter((batch) => batch.seq >= seq);
  }

  private timing(): CarTiming[] {
    const view = this.view;
    if (!view) return this.shown.timing;
    const { seat } = this.ctx;
    const closed = view.order !== null;
    const laps = view.rows.map((row) => ({
      index: row.index,
      lap: row.status === "deleted" ? null : row.lap,
    }));
    const order = closed ? (view.order ?? []) : classify(laps);
    const count = this.ctx.field.entrants.length;
    const ranking = [
      ...order,
      ...Array.from({ length: count }, (_, k) => k).filter(
        (index) => !order.includes(index),
      ),
    ];
    const rows = new Map(view.rows.map((row) => [row.index, row]));
    const timing = Array.from({ length: count }, (_, local) => {
      const index = seat.local(local);
      const row = rows.get(index);
      const lap = laps.find((each) => each.index === index)?.lap ?? 0;
      return {
        ...blankTiming(local),
        position: ranking.indexOf(index) + 1,
        status: row ? statusCodes[row.status] : statusGarage,
        best: lap,
        segmentBest: lap,
        eliminated: view.eliminated.includes(index),
        finished: lap > 0,
      };
    });
    this.shown = { rows: view.rows, timing };
    return timing;
  }

  private extras(index: number) {
    const row = this.shown.rows.find((each) => each.index === index);
    if (!row)
      return {
        state: this.view?.eliminated.includes(index) ? "Knocked Out" : "Garage",
        sectors: [],
      };
    return { state: stateLabels[row.status], sectors: row.sectors };
  }

  private note(view: RaceView | null): string {
    if (this.refusal) return this.refusal;
    const waiting = this.waitingNote(view);
    if (waiting !== null) return waiting;
    if (this.knockedOut()) return this.outNote();
    if (this.run && !this.run.setup) return "Heading out…";
    if (this.notice)
      return `The race room did not start your run: ${this.notice}.`;
    return this.lapNote();
  }

  private waitingNote(view: RaceView | null): string | null {
    if (view && view.phase !== "loading" && view.phase !== "countdown")
      return null;
    const note =
      view?.phase === "countdown"
        ? this.countdownNote(view)
        : "Waiting for every driver to load the circuit.";
    const restarted = this.ctx.restarted;
    return restarted ? `${restarted}. ${note}` : note;
  }

  private outNote(): string {
    const own = this.shown.timing.find((row) => row.index === 0);
    const place = own ? ` in P${String(own.position)}` : "";
    return `You are knocked out${place}. Your grid slot is set. Follow the rest of qualifying on the timing screen.`;
  }

  private countdownNote(view: RaceView): string {
    const starts = `${this.nameOf(view.session)} starts in ${clockText((view.until ?? 0) - this.roomNow())}.`;
    const format =
      view.session === 0 ? formatLine(this.ctx.field.entrants.length) : "";
    return [starts, format, lapRules].filter(Boolean).join(" ");
  }

  private lapNote(): string {
    const mine = this.mine;
    const own = this.shown.timing.find((row) => row.index === 0);
    if (mine?.outcome === "deleted")
      return `Your laps were deleted: ${mine.reason ?? "they could not be checked"}.`;
    if (!mine || mine.outcome === "running") return lapRules;
    if (mine.outcome === "claimed")
      return "Chequered flag. The race room is checking your best lap.";
    return own && own.best > 0
      ? `Your best lap is official, P${String(own.position)}. Wait here for the others.`
      : "No timed lap this session. Wait here for the others.";
  }

  private paintGarage(timing = this.shown.timing): void {
    const view = this.view;
    const segment = view?.session ?? 0;
    const danger = this.cut(segment);
    const leader = rankedTiming(timing)[0]?.segmentBest ?? 0;
    this.garage.paint({
      title: this.nameOf(segment),
      subtitle: sessionSubtitle(this.ctx.field.entrants.length, segment),
      clock: sessionClock(view, this.roomNow()),
      note: this.note(view),
      ready: this.canGo(),
      goLabel: "Start Your Lap",
      out: this.knockedOut(),
      rows: rankedTiming(timing).map((row) =>
        garageRow(
          row,
          this.ctx.field.entrants[row.index],
          danger,
          leader,
          this.extras(this.ctx.seat.local(row.index)),
        ),
      ),
    });
  }

  private results(view: RaceView): void {
    this.shownResults = view.session;
    this.setGarageOpen(false);
    this.ctx.music.play("menu");
    showClassification(
      `${this.ctx.trackLabel} - Qualifying`,
      `${this.nameOf(view.session)} Results`,
      this.ctx.field.entrants,
      this.timing(),
      "qualifying",
      this.cut(view.session),
      [],
      [],
    );
    this.resultsNote(view);
  }

  private resultsNote(view: RaceView): void {
    const next = this.names[view.session + 1] ?? "The next session";
    classificationNote(
      `${next} starts in ${clockText((view.until ?? 0) - this.roomNow())}`,
    );
  }

  private grid(view: RaceView): void {
    this.gridShown = true;
    this.setGarageOpen(false);
    hideClassification();
    const grid = view.grid ?? [];
    const entrants = this.ctx.field.entrants;
    const codeOf = (index: number) =>
      entrants[this.ctx.seat.local(index)]?.code ?? "";
    const times = new Map(
      Object.entries(view.laps).map(([index, lap]) => [
        codeOf(Number(index)),
        lap,
      ]),
    );
    void showGrid(
      `${this.ctx.trackLabel} - Qualifying Result`,
      entrants,
      grid.map(codeOf),
      times,
    ).then(() => {
      this.ctx.finished(grid);
    });
  }

  private setGarageOpen(open: boolean): void {
    if (open) this.garage.show();
    else this.garage.hide();
    this.ctx.hudRoot.hidden = open;
  }

  private enterGarage(): void {
    this.ctx.pit.startInGarage();
    this.ctx.sound.mute(true);
    this.setGarageOpen(true);
    this.paintGarage();
  }

  private leaveGarage(): void {
    this.setGarageOpen(false);
    this.ctx.pit.goToTrack();
    this.ctx.sound.mute(false);
  }
}
