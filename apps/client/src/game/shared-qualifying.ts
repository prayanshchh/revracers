import type { InputEntry } from "../../../api/src/race-inputs.ts";
import {
  type Driving,
  knockedMask,
  type RunSetup,
} from "../../../api/src/race-replay.ts";
import type {
  RaceCommand,
  RaceMessage,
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
import { playerRun, segmentNames, type WeekendPlan } from "./weekend.ts";
import {
  classificationNote,
  dangerLine,
  GarageScreen,
  garageRow,
  hideClassification,
  rankedTiming,
  segmentSubtitle,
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
  finished: (grid: number[]) => void;
}

interface LiveRun {
  id: number;
  setup: RunSetup | null;
  flying: boolean;
  sectors: number;
  claim: RaceCommand | null;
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

function countdownNote(view: RaceView, now: number): string {
  const name = segmentNames[view.session] ?? "Q1";
  return `${name} starts in ${clockText((view.until ?? 0) - now)}. Everyone drives at the same time, each alone on their own track.`;
}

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

  constructor(private readonly ctx: SharedContext) {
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
    hud.updateField(
      cars,
      timing,
      { ...engine.session(), segment },
      [],
      dangerLine(timing, segment),
    );
    if (this.garage.open) this.paintGarage(timing);
    if (this.view?.phase === "results") this.resultsNote(this.view);
  }

  private roomNow(): number {
    return Date.now() + this.offset;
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
    if (view.phase === "session" && view.session !== this.prepared)
      this.prepare(view.session, view.eliminated);
    if (view.phase === "results" && this.shownResults !== view.session)
      this.results(view);
    if (view.phase === "grid" && !this.gridShown) this.grid(view);
    if (this.garage.open) this.paintGarage();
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
      sectors: 0,
      claim: null,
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
    if (!run?.setup || run.claim) return;
    const state = this.ctx.engine.session().playerRun;
    const onTrack = state === playerRun.outLap || state === playerRun.flying;
    if (this.garage.open && onTrack) this.leaveGarage();
    if (state === playerRun.flying && !run.flying) {
      run.flying = true;
      document.body.dataset["sharedRun"] = "flying";
      this.ctx.line.send({ type: "flying", run: run.id });
    }
    if (state === playerRun.done) this.claim(run, run.setup);
  }

  private sectors(): void {
    const run = this.run;
    if (!run?.flying || run.claim) return;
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

  private claim(run: LiveRun, setup: RunSetup): void {
    const { engine, seat } = this.ctx;
    const lap = engine.timing()[0]?.segments[setup.session] ?? 0;
    const sectors = lap > 0 ? (engine.fieldSectors().cars[0]?.last ?? []) : [];
    this.batch();
    run.claim = {
      type: "lap",
      run: run.id,
      lap,
      sectors,
      tick: seat.log.tick,
      count: seat.log.entries.length,
      hash: seat.log.hash,
    };
    this.ctx.line.send(run.claim);
    document.body.dataset["sharedRun"] = "claimed";
    this.enterGarage();
  }

  private batch(): void {
    const run = this.run;
    if (!run?.setup) return;
    const { entries } = this.ctx.seat.log;
    if (run.claim || entries.length <= run.sent) return;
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

  private shownLap(row: TowerRow, closed: boolean): number | null {
    if (row.lap === null) return null;
    if (row.human) return row.status === "deleted" ? null : row.lap;
    return closed || (row.revealAt ?? 0) <= this.roomNow() ? row.lap : null;
  }

  private timing(): CarTiming[] {
    const view = this.view;
    if (!view) return this.shown.timing;
    const { seat } = this.ctx;
    const closed = view.order !== null;
    const laps = view.rows.map((row) => ({
      index: row.index,
      lap: this.shownLap(row, closed),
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
        status: row ? this.statusOf(row, lap) : statusGarage,
        best: lap,
        segmentBest: lap,
        eliminated: view.eliminated.includes(index),
        finished: lap > 0,
      };
    });
    this.shown = { rows: view.rows, timing };
    return timing;
  }

  private statusOf(row: TowerRow, lap: number): number {
    if (!row.human) return lap > 0 ? statusDone : statusGarage;
    return statusCodes[row.status];
  }

  private extras(index: number, lap: number) {
    const row = this.shown.rows.find((each) => each.index === index);
    if (!row)
      return {
        state: this.view?.eliminated.includes(index) ? "Knocked Out" : "Garage",
        sectors: [],
      };
    if (!row.human)
      return lap > 0
        ? { state: "Finished", sectors: row.sectors }
        : { state: "Garage", sectors: [] };
    return { state: stateLabels[row.status], sectors: row.sectors };
  }

  private note(view: RaceView | null): string {
    if (this.refusal) return this.refusal;
    if (!view || view.phase === "loading")
      return "Waiting for every driver to load the circuit.";
    if (view.phase === "countdown") return countdownNote(view, this.roomNow());
    if (this.knockedOut())
      return "You are knocked out. Follow the rest of qualifying on the timing screen.";
    if (this.run && !this.run.setup) return "Heading out…";
    if (this.notice)
      return `The race room did not start your run: ${this.notice}.`;
    return this.lapNote();
  }

  private lapNote(): string {
    const mine = this.mine;
    const position =
      this.shown.timing.find((row) => row.index === 0)?.position ?? 0;
    if (mine?.outcome === "claimed")
      return "Lap done. The race room is checking it.";
    if (mine?.outcome === "verified")
      return `Your lap is official, P${String(position)}. Wait here for the others.`;
    if (mine?.outcome === "deleted")
      return `Your lap was deleted: ${mine.reason ?? "it could not be checked"}.`;
    return "Leave the pits, do an out lap to bring the tyres and battery up, then your next lap is timed. Every driver is out at the same time, each alone on their own track.";
  }

  private paintGarage(timing = this.shown.timing): void {
    const view = this.view;
    const segment = view?.session ?? 0;
    const danger = dangerLine(timing, segment);
    const leader = rankedTiming(timing)[0]?.segmentBest ?? 0;
    this.garage.paint({
      title: segmentNames[segment] ?? "Q",
      subtitle: segmentSubtitle(segment),
      clock: sessionClock(view, this.roomNow()),
      note: this.note(view),
      ready: this.canGo(),
      goLabel: this.knockedOut() ? "Knocked Out" : "Start Your Lap",
      rows: rankedTiming(timing).map((row) =>
        garageRow(
          row,
          this.ctx.field.entrants[row.index],
          danger,
          leader,
          this.extras(this.ctx.seat.local(row.index), row.segmentBest),
        ),
      ),
    });
  }

  private results(view: RaceView): void {
    this.shownResults = view.session;
    this.setGarageOpen(false);
    this.ctx.music.play("menu");
    const name = segmentNames[view.session] ?? "Q";
    showClassification(
      `${this.ctx.trackLabel} - Qualifying`,
      `${name} Results`,
      this.ctx.field.entrants,
      this.timing(),
      "qualifying",
      view.session,
      [],
      [],
    );
    this.resultsNote(view);
  }

  private resultsNote(view: RaceView): void {
    const next = segmentNames[view.session + 1] ?? "The next session";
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
