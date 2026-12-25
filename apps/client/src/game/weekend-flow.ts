import { sessionInterval } from "./session-life.ts";
import { type CarTiming, type Engine, sessionPhase } from "./engine.ts";
import { podiumSettled } from "./field-timing.ts";
import type { Hud } from "./hud.ts";
import type { PitStop } from "./pitstop.ts";
import type { Scene } from "./scene.ts";
import type { Settings } from "./settings.ts";
import type { GameSound } from "./sound/game-sound.ts";
import type { Music } from "./sound/music.ts";
import { penaltyBadge } from "./stewards.ts";
import {
  playerRun,
  saveWeekend,
  segmentNames,
  type Stage,
  type WeekendPlan,
} from "./weekend.ts";
import {
  dangerLine,
  GarageScreen,
  hideClassification,
  hideFinish,
  showClassification,
  showFinish,
  showGrid,
  updateClassificationRows,
} from "./weekend-ui.ts";

const fastForward = 8;
const timingPeriod = 0.2;
const resultsRefresh = 1000;
const patience = 6;
const shortestPage = 2.5;

export interface WeekendContext {
  engine: Engine;
  scene: Scene;
  hud: Hud;
  pit: PitStop;
  sound: GameSound;
  music: Music;
  hudRoot: HTMLElement;
  resultsRoot: HTMLElement;
  settings: Settings;
  trackLabel: string;
  stage: Stage;
  field: WeekendPlan;
  restart: (autostart: boolean) => void;
  flagged: () => void;
  podium: (done: () => void) => Promise<boolean>;
  preparePodium: () => void;
  onTiming: (timing: CarTiming[]) => void;
  highlights: (done: () => void) => boolean;
}

export class WeekendFlow {
  finished = false;
  private timing: CarTiming[];
  private timingClock = 0;
  private scale = 1;
  private readonly garage: GarageScreen;
  private refresh = 0;
  private podiumNext: (() => void) | null = null;
  private flagAt = 0;
  private pageUntil = 0;

  constructor(private readonly ctx: WeekendContext) {
    this.timing = ctx.engine.timing();
    this.garage = new GarageScreen(ctx.field.entrants, {
      go: (compound) => {
        ctx.engine.setPitCompound(compound);
        ctx.engine.queuePlayerRun();
      },
      fast: () => {
        this.setScale(this.scale === 1 ? fastForward : 1);
        return this.scale !== 1;
      },
      skip: () => {
        this.setScale(1);
        ctx.engine.simulateSession();
      },
      race:
        ctx.settings.session === "weekend"
          ? () => {
              this.skipToRace();
            }
          : null,
    });
  }

  get flashbackAllowed(): boolean {
    return (
      !this.finished &&
      !this.garage.open &&
      this.ctx.engine.session().phase === sessionPhase.running
    );
  }

  start(): void {
    if (this.ctx.stage === "qualifying") this.startSegment();
  }

  private startSegment(): void {
    this.enterGarage();
    if (this.ctx.settings.rivalLaps === "simulate")
      this.ctx.engine.simulateSession();
  }

  update(now: number): void {
    const { engine, scene, hud } = this.ctx;
    if (this.ctx.stage === "qualifying") this.followPlayerRun();
    const cars = engine.cars();
    scene.updateField(cars, engine.fieldPits());
    hud.updateProximity(cars);
    if (now - this.timingClock < timingPeriod) return;
    this.timingClock = now;
    this.timing = engine.timing();
    this.ctx.onTiming(this.timing);
    const info = engine.session();
    hud.updateField(cars, this.timing, info, this.penalties());
    if (this.garage.open) this.garage.update(this.timing, info);
    if (this.ctx.stage === "qualifying") this.updateQualifying();
    else if (!this.finished && this.playerDone()) this.raceFinished();
    else if (this.podiumNext) this.watchPodium(this.podiumNext);
    else if (this.scale !== 1 && this.everyoneHome()) this.setScale(1);
  }

  private everyoneHome(): boolean {
    const { phase } = this.ctx.engine.session();
    return phase === sessionPhase.complete || phase === sessionPhase.done;
  }

  private penalties(): string[] {
    return this.timing.map((row) =>
      penaltyBadge(this.ctx.engine.stewardCar(row.index)),
    );
  }

  private playerDone(): boolean {
    const mine = this.timing[0];
    return mine ? mine.finished || mine.retired : false;
  }

  private followPlayerRun(): void {
    const run = this.ctx.engine.session().playerRun;
    const onTrack = run === playerRun.outLap || run === playerRun.flying;
    if (this.garage.open && onTrack) this.leaveGarage();
    else if (!this.garage.open && run === playerRun.done) this.enterGarage();
  }

  private updateQualifying(): void {
    const info = this.ctx.engine.session();
    if (info.phase === sessionPhase.complete && this.ctx.resultsRoot.hidden)
      this.segmentResults();
  }

  private setScale(value: number): void {
    this.scale = value;
    this.ctx.engine.timeScale(value);
  }

  private setGarageOpen(open: boolean): void {
    if (open) {
      this.garage.show();
      this.garage.update(this.ctx.engine.timing(), this.ctx.engine.session());
    } else this.garage.hide();
    this.ctx.hudRoot.hidden = open;
  }

  private enterGarage(): void {
    const { pit, sound } = this.ctx;
    pit.startInGarage();
    sound.mute(true);
    this.setGarageOpen(true);
  }

  private leaveGarage(): void {
    const { pit, sound } = this.ctx;
    this.setScale(1);
    this.setGarageOpen(false);
    pit.goToTrack();
    sound.mute(false);
  }

  private leaveToMenu(): void {
    saveWeekend(null);
    this.ctx.restart(false);
  }

  private skipToRace(): void {
    this.setScale(1);
    saveWeekend({ stage: "race", grid: null });
    this.ctx.restart(true);
  }

  private segmentResults(): void {
    const { engine, field, trackLabel, restart, music } = this.ctx;
    music.play("menu");
    const info = engine.session();
    const name = segmentNames[info.segment] ?? "Q";
    const next = segmentNames[info.segment + 1];
    this.setGarageOpen(false);
    this.setScale(1);
    this.timing = engine.timing();
    showClassification(
      `${trackLabel} - Qualifying`,
      `${name} Results`,
      field.entrants,
      this.timing,
      "qualifying",
      dangerLine(this.timing, info.segment),
      this.penalties(),
      [
        {
          label: next ? `Advance To ${next}` : "Advance To Grid",
          run: () => {
            this.advanceSegment();
          },
        },
        {
          label: "Restart Qualifying",
          run: () => {
            saveWeekend(null);
            restart(true);
          },
        },
        {
          label: "Main Menu",
          run: () => {
            this.leaveToMenu();
          },
        },
      ],
    );
  }

  private advanceSegment(): void {
    const result = this.ctx.engine.advanceSession();
    this.timing = this.ctx.engine.timing();
    if (result === 2) {
      this.finishQualifying();
      return;
    }
    hideClassification();
    this.ctx.music.stop();
    this.startSegment();
  }

  private finishQualifying(): void {
    const { field, trackLabel, settings, restart } = this.ctx;
    const codeOf = (index: number) => field.entrants[index]?.code ?? "";
    const codes = this.ctx.engine.grid().map(codeOf);
    const times = new Map(
      this.timing.map((row) => [codeOf(row.index), row.best]),
    );
    hideClassification();
    void showGrid(
      `${trackLabel} - Qualifying Result`,
      field.entrants,
      codes,
      times,
    ).then(() => {
      if (settings.session === "weekend") {
        saveWeekend({ stage: "race", grid: codes });
        restart(true);
      } else this.leaveToMenu();
    });
  }

  private raceFinished(): void {
    const { engine, sound, music } = this.ctx;
    this.finished = true;
    this.flagAt = this.timingClock;
    this.ctx.flagged();
    this.ctx.preparePodium();
    engine.autopilot(true);
    sound.mute(true);
    this.timing = engine.timing();
    const mine = this.timing.find((row) => row.index === 0);
    const onPodium =
      mine !== undefined &&
      mine.finished &&
      !mine.disqualified &&
      mine.position <= 3;
    music.play(onPodium ? "victory" : "menu");
    const results = () => {
      this.raceResults();
    };
    const highlights = () => {
      if (!this.ctx.highlights(results)) results();
    };
    this.watchPodium(highlights);
  }

  private watchPodium(next: () => void): void {
    const { engine, resultsRoot, field } = this.ctx;
    const timing = engine.timing();
    const settled = podiumSettled(timing, this.everyoneHome());
    const waiting = resultsRoot.hidden;
    if (waiting) showFinish(field.entrants[0], timing);
    if (!settled || (this.podiumNext && this.timingClock < this.pageUntil)) {
      this.podiumNext = next;
      if (waiting) this.waitForTop();
      return;
    }
    this.setScale(1);
    this.podiumNext = null;
    hideClassification();
    void this.ctx.podium(next).then((started) => {
      hideFinish();
      if (!started) next();
    });
  }

  private waitForTop(): void {
    const mine = this.timing.find((row) => row.index === 0);
    const waited = this.timingClock - this.flagAt;
    if (mine?.finished && waited < patience) return;
    this.pageUntil = this.timingClock + shortestPage;
    this.raceResults();
  }

  private raceResults(): void {
    const { engine, field, trackLabel, restart } = this.ctx;
    this.timing = engine.timing();
    hideFinish();
    if (!this.everyoneHome()) this.setScale(fastForward);
    showClassification(
      `${trackLabel} - Race`,
      "Race Result",
      field.entrants,
      this.timing,
      "race",
      Infinity,
      this.penalties(),
      [
        {
          label: "Watch Highlights",
          run: () => {
            this.watchHighlights();
          },
        },
        {
          label: "Watch Podium",
          run: () => {
            this.watchPodium(() => {
              this.raceResults();
            });
          },
        },
        {
          label: "Restart Race",
          run: () => {
            restart(true);
          },
        },
        {
          label: "Main Menu",
          run: () => {
            this.leaveToMenu();
          },
        },
      ],
    );
    if (this.refresh) return;
    this.refresh = sessionInterval(() => {
      this.timing = engine.timing();
      updateClassificationRows(field.entrants, this.timing, this.penalties());
    }, resultsRefresh);
  }

  private watchHighlights(): void {
    this.setScale(1);
    hideClassification();
    const back = () => {
      this.raceResults();
    };
    if (!this.ctx.highlights(back)) back();
  }
}
