import { sessionSignal } from "./session-life.ts";
import { type CarTiming, sessionPhase, type SessionInfo } from "./engine.ts";
import { putText } from "./hud-dom.ts";
import { lapText, surname } from "./tower.ts";
import { compounds } from "./tyres.ts";
import {
  canStartLap,
  type Entrant,
  playerRun,
  segmentNames,
} from "./weekend.ts";

const statusLabels = [
  "On Track",
  "Out Lap",
  "Flying Lap",
  "In Lap",
  "Pit Lane",
  "Garage",
  "Finished",
  "Retired",
  "Knocked Out",
  "Next Out",
];
const knockouts = [6, 6, 0];
const garageCompounds = [0, 1, 2];
const compactRows = 12;

function find(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`missing element ${selector}`);
  return node;
}

function cell(text: string, className = ""): HTMLTableCellElement {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function ranked(timing: CarTiming[]): CarTiming[] {
  return [...timing].sort((a, b) => a.position - b.position);
}

function dangerFrom(timing: CarTiming[], segment: number): number {
  const alive = timing.filter((row) => !row.eliminated).length;
  return alive - (knockouts[segment] ?? 0);
}

function tyreCell(compound: number): HTMLTableCellElement {
  const td = document.createElement("td");
  td.className = "tyre-cell";
  const tyre = compounds[compound] ?? compounds[1];
  const badge = document.createElement("i");
  badge.textContent = tyre.letter;
  badge.style.setProperty("--tyre", tyre.colour);
  td.append(badge);
  return td;
}

function garageNote(mine: CarTiming | undefined, info: SessionInfo): string {
  if (mine?.eliminated)
    return "You are knocked out. Fast forward or skip to see who goes through.";
  if (info.playerRun === playerRun.queued)
    return "Heading out. The car on track is called in.";
  if (info.playerRun === playerRun.done)
    return mine && mine.segmentBest > 0
      ? `Your lap: ${lapText(mine.segmentBest)}, P${String(mine.position)}. Fast forward or skip the other laps.`
      : "Your lap was not timed. Fast forward or skip the other laps.";
  return "Leave the pits, do an out lap to bring the tyres and battery up, then your next lap is timed. Nobody else is on track.";
}

function qualifyingGap(row: CarTiming, leaderBest: number): string {
  return row.segmentBest > 0 && row.position > 1
    ? `+${(row.segmentBest - leaderBest).toFixed(3)}`
    : "";
}

function garageTime(row: CarTiming): string {
  if (row.eliminated) return "Out";
  return row.segmentBest > 0 ? lapText(row.segmentBest) : "No time";
}

export interface RowExtras {
  state: string;
  sectors: (number | null)[];
}

function sectorCell(sectors: (number | null)[]): HTMLTableCellElement {
  const td = cell("", "sectors");
  td.append(
    ...[0, 1, 2].map((k) => {
      const part = document.createElement("i");
      const time = sectors[k] ?? null;
      part.textContent = time !== null && time > 0 ? time.toFixed(3) : "";
      return part;
    }),
  );
  return td;
}

export function garageRow(
  row: CarTiming,
  entrant: Entrant | undefined,
  danger: number,
  leaderBest: number,
  extras: RowExtras | null = null,
): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.classList.toggle("me", row.index === 0);
  tr.classList.toggle("out", row.eliminated);
  tr.classList.toggle("danger", !row.eliminated && row.position > danger);
  tr.append(
    cell(String(row.position), "pos"),
    cell(entrant ? surname(entrant) : "", "name"),
    cell(extras?.state ?? statusLabels[row.status] ?? "", "state"),
    ...(extras ? [sectorCell(extras.sectors)] : []),
    cell(garageTime(row), "time"),
    cell(qualifyingGap(row, leaderBest), "gap"),
  );
  return tr;
}

export interface GarageActions {
  go: (compound: number) => void;
  fast: (() => boolean) | null;
  skip: (() => void) | null;
  race: (() => void) | null;
}

export interface GarageBoard {
  title: string;
  subtitle: string;
  clock: string;
  note: string;
  ready: boolean;
  goLabel: string;
  rows: HTMLTableRowElement[];
  out?: boolean;
}

export class GarageScreen {
  private readonly root = find("[data-garage=root]");
  private compound = 0;
  private fastOn = false;
  private ready = false;
  private out = false;

  constructor(
    private readonly entrants: Entrant[],
    private readonly actions: GarageActions,
  ) {
    find("[data-garage=go]").addEventListener("click", () => {
      this.go();
    });
    const fast = find("[data-garage=fast]");
    fast.hidden = actions.fast === null;
    fast.addEventListener("click", () => {
      this.toggleFast();
    });
    const skip = find("[data-garage=skip]");
    skip.hidden = actions.skip === null;
    skip.addEventListener("click", () => {
      this.actions.skip?.();
    });
    const race = find("[data-garage=race]");
    race.hidden = actions.race === null;
    race.addEventListener("click", () => {
      this.actions.race?.();
    });
    window.addEventListener(
      "keydown",
      (event) => {
        if (this.root.hidden || event.key === "Escape") return;
        event.stopPropagation();
        this.onKey(event);
      },
      { capture: true, signal: sessionSignal() },
    );
    this.buildTyres();
  }

  private onKey(event: KeyboardEvent): void {
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (event.key === "Enter") this.go();
    else if (key === "f") this.toggleFast();
    else if (key === "s") this.actions.skip?.();
    else if (key === "r" && this.actions.race) this.actions.race();
    else if (event.key === "ArrowLeft") this.nudge(-1);
    else if (event.key === "ArrowRight") this.nudge(1);
    else return;
    event.preventDefault();
  }

  private go(): void {
    if (!this.ready) return;
    this.ready = false;
    this.actions.go(this.compound);
  }

  private nudge(delta: number): void {
    if (this.out) return;
    const next = garageCompounds.indexOf(this.compound) + delta;
    this.compound = garageCompounds[next] ?? this.compound;
    this.buildTyres();
  }

  private toggleFast(): void {
    if (!this.actions.fast) return;
    this.fastOn = this.actions.fast();
    find("[data-garage=fast-label]").textContent = this.fastOn
      ? "Normal Speed"
      : "Fast Forward";
  }

  private buildTyres(): void {
    find("[data-garage=tyres]").replaceChildren(
      ...garageCompounds.map((index) => {
        const tyre = compounds[index] ?? compounds[0];
        const button = document.createElement("button");
        button.type = "button";
        button.classList.toggle("active", index === this.compound);
        const badge = document.createElement("i");
        badge.textContent = tyre.letter;
        badge.style.setProperty("--tyre", tyre.colour);
        button.append(badge, tyre.label);
        button.addEventListener("click", () => {
          this.compound = index;
          this.buildTyres();
        });
        return button;
      }),
    );
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(): void {
    this.root.hidden = false;
    this.fastOn = false;
    find("[data-garage=fast-label]").textContent = "Fast Forward";
  }

  hide(): void {
    this.root.hidden = true;
  }

  paint(board: GarageBoard): void {
    find("[data-garage=title]").textContent = board.title;
    find("[data-garage=subtitle]").textContent = board.subtitle;
    find("[data-garage=clock]").textContent = board.clock;
    find("[data-garage=note]").textContent = board.note;
    this.ready = board.ready;
    this.out = board.out === true;
    find("[data-garage=panel-title]").textContent = this.out
      ? "Knocked Out"
      : "Your Lap";
    find("[data-garage=tyres]").hidden = this.out;
    find("[data-garage=go]").hidden = this.out;
    find("[data-garage=go]").toggleAttribute("disabled", !board.ready);
    find("[data-garage=go-label]").textContent = board.goLabel;
    find("[data-garage=rows]").replaceChildren(...board.rows);
  }

  update(timing: CarTiming[], info: SessionInfo): void {
    const out = knockouts[info.segment] ?? 0;
    const alive = timing.filter((row) => !row.eliminated).length;
    const mine = timing[0];
    find("[data-garage=skip]").toggleAttribute(
      "disabled",
      info.phase !== sessionPhase.running,
    );
    const danger = out ? dangerFrom(timing, info.segment) : Infinity;
    const leader = ranked(timing)[0]?.segmentBest ?? 0;
    this.paint({
      title: segmentNames[info.segment] ?? "Q",
      subtitle: segmentSubtitle(info.segment),
      clock: `${String(alive - info.toRun)}/${String(alive)}`,
      note: garageNote(mine, info),
      ready: canStartLap(
        mine,
        info.phase === sessionPhase.running,
        info.playerRun,
      ),
      goLabel:
        info.playerRun === playerRun.queued ? "Next Out" : "Start Your Lap",
      rows: ranked(timing).map((row) =>
        garageRow(row, this.entrants[row.index], danger, leader),
      ),
    });
  }
}

function segmentSubtitle(segment: number): string {
  const out = knockouts[segment] ?? 0;
  return out
    ? `One timed lap - bottom ${String(out)} knocked out`
    : "One timed lap - top ten shootout for pole";
}

export function dangerLine(timing: CarTiming[], segment: number): number {
  return knockouts[segment] ? dangerFrom(timing, segment) : Infinity;
}

export function rankedTiming(timing: CarTiming[]): CarTiming[] {
  return ranked(timing);
}

const pointsTable = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

function racePoints(row: CarTiming): number {
  if (!row.finished || row.disqualified) return 0;
  return pointsTable[row.position - 1] ?? 0;
}

function fastestBest(timing: CarTiming[]): number {
  const times = timing.map((row) => row.best).filter((t) => t > 0);
  return times.length > 0 ? Math.min(...times) : 0;
}

export interface ClassificationAction {
  label: string;
  run: () => void;
}

function raceGap(row: CarTiming, winner: CarTiming | undefined): string {
  if (row.disqualified) return "DSQ";
  if (row.retired) return "DNF";
  if (!row.finished)
    return row.lapsDown > 0 ? `+${String(row.lapsDown)} Lap` : "Running";
  if (!winner || row.index === winner.index) return lapText(row.finishTime);
  if (row.lapsDown > 0) return `+${String(row.lapsDown)} Lap`;
  return `+${(row.finishTime - winner.finishTime).toFixed(3)}`;
}

export function showFinish(
  entrant: Entrant | undefined,
  timing: CarTiming[],
): void {
  const [winner] = ranked(timing);
  const mine = timing.find((row) => row.index === 0);
  if (!mine?.finished) return;
  const won = mine.index === winner?.index;
  putText(find("[data-finish=place]"), `P${String(mine.position)}`);
  putText(find("[data-finish=name]"), entrant?.name ?? "");
  putText(
    find("[data-finish=gap]"),
    won ? "Race Winner" : raceGap(mine, winner),
  );
  find("[data-finish-root]").hidden = false;
  find("[data-finish=caption]").classList.add("on");
}

export function hideFinish(): void {
  find("[data-finish-root]").hidden = true;
}

function driverCells(entrant: Entrant | undefined): HTMLTableCellElement[] {
  if (!entrant) return [cell(""), cell("", "team-cell")];
  return [cell(entrant.name), cell(entrant.team, "team-cell")];
}

function fastestCell(best: number): HTMLTableCellElement {
  const td = cell("", "time purple");
  td.innerHTML = '<svg class="fl-mark"><use href="#stopwatch" /></svg>';
  td.append(lapText(best));
  return td;
}

function raceCells(
  row: CarTiming,
  leader: CarTiming | undefined,
  fastest: number,
  penalty: string,
): HTMLTableCellElement[] {
  const purple = fastest > 0 && row.best === fastest;
  const points = racePoints(row);
  return [
    cell(String(row.pits), "stops"),
    purple ? fastestCell(row.best) : cell(lapText(row.best), "time"),
    cell(raceGap(row, leader), "gap"),
    cell(penalty, "pen"),
    cell(points > 0 ? String(points) : "", "pts"),
  ];
}

function classificationRow(
  row: CarTiming,
  entrant: Entrant | undefined,
  leader: CarTiming | undefined,
  mode: "race" | "qualifying",
  penalty: string,
  fastest: number,
): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.classList.toggle("me", row.index === 0);
  tr.append(
    cell(String(row.position), "pos"),
    ...driverCells(entrant),
    tyreCell(row.compound),
    ...(mode === "race"
      ? raceCells(row, leader, fastest, penalty)
      : [
          cell(lapText(row.segmentBest || row.best), "time"),
          cell(qualifyingGap(row, leader?.segmentBest ?? 0), "gap"),
          cell(penalty, "pen"),
        ]),
  );
  return tr;
}

function classificationRows(
  entrants: Entrant[],
  timing: CarTiming[],
  mode: "race" | "qualifying",
  danger: number,
  penalties: string[],
): HTMLTableRowElement[] {
  const order = ranked(timing);
  const fastest = fastestBest(timing);
  return order.map((row, index) => {
    const tr = classificationRow(
      row,
      entrants[row.index],
      order[0],
      mode,
      penalties[row.index] ?? "",
      fastest,
    );
    tr.style.setProperty("--i", String(index));
    tr.classList.toggle("danger", !row.eliminated && row.position > danger);
    return tr;
  });
}

export function updateClassificationRows(
  entrants: Entrant[],
  timing: CarTiming[],
  penalties: string[],
): void {
  const body = find("[data-results=laps]");
  body.classList.add("settled");
  body.replaceChildren(
    ...classificationRows(entrants, timing, "race", Infinity, penalties),
  );
}

export function showClassification(
  title: string,
  subtitle: string,
  entrants: Entrant[],
  timing: CarTiming[],
  mode: "race" | "qualifying",
  danger: number,
  penalties: string[],
  actions: ClassificationAction[],
): void {
  find("[data-results=tag]").textContent = subtitle;
  find("[data-results=title]").textContent = title;
  const headers =
    mode === "race"
      ? ["Pos", "Driver", "Team", "Tyre", "Stops", "Best", "Gap", "Pen", "Pts"]
      : ["Pos", "Driver", "Team", "Tyre", "Best", "Gap", "Pen"];
  find("[data-results=head]").replaceChildren(
    ...headers.map((label) => {
      const th = document.createElement("th");
      th.textContent = label;
      return th;
    }),
  );
  const body = find("[data-results=laps]");
  body.classList.remove("settled");
  body.replaceChildren(
    ...classificationRows(entrants, timing, mode, danger, penalties),
  );
  body.parentElement?.classList.toggle("compact", timing.length > compactRows);
  find("[data-results=summary]").textContent = "";
  showActions(actions);
}

export function classificationNote(text: string): void {
  find("[data-results=summary]").textContent = text;
}

const actionSteps: Readonly<Record<string, number>> = {
  ArrowUp: -1,
  ArrowLeft: -1,
  ArrowDown: 1,
  ArrowRight: 1,
};

function actionKey(event: KeyboardEvent): void {
  const root = find("[data-results=root]");
  if (root.hidden) return;
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-results=actions] button"),
  );
  const at = buttons.findIndex((button) => button === document.activeElement);
  const step = actionSteps[event.key];
  if (step !== undefined) {
    event.preventDefault();
    const next = at < 0 ? 0 : (at + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  } else if (event.key === "Enter" && !event.repeat) {
    event.preventDefault();
    if (at < 0) buttons[0]?.focus();
    else buttons[at]?.click();
  }
}

let actionKeys = false;

export function showActions(actions: ClassificationAction[]): void {
  const root = find("[data-results=root]");
  const buttons = actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", action.run);
    return button;
  });
  find("[data-results=actions]").replaceChildren(...buttons);
  if (!actionKeys) window.addEventListener("keydown", actionKey, true);
  actionKeys = true;
  root.hidden = false;
  buttons[0]?.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    root.classList.add("open");
  });
}

export function hideClassification(): void {
  const root = find("[data-results=root]");
  root.classList.remove("open");
  root.hidden = true;
}

export function showGrid(
  title: string,
  entrants: Entrant[],
  gridCodes: string[],
  times: Map<string, number>,
): Promise<void> {
  find("[data-grid=title]").textContent = title;
  find("[data-grid=rows]").replaceChildren(
    ...gridCodes.map((code, index) => {
      const entrant = entrants.find((e) => e.code === code);
      const slot = document.createElement("div");
      slot.className = "grid-slot";
      slot.style.setProperty("--i", String(index));
      slot.classList.toggle("me", entrant?.player === true);
      const pos = document.createElement("span");
      pos.textContent = String(index + 1);
      const name = document.createElement("b");
      name.textContent = entrant ? surname(entrant) : code;
      const time = document.createElement("small");
      time.textContent = lapText(times.get(code) ?? 0);
      slot.append(pos, name, time);
      return slot;
    }),
  );
  const root = find("[data-grid=root]");
  root.hidden = false;
  return new Promise((done) => {
    const go = () => {
      root.hidden = true;
      window.removeEventListener("keydown", onKey, true);
      done();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      event.stopPropagation();
      event.preventDefault();
      go();
    };
    window.addEventListener("keydown", onKey, true);
    find("[data-grid=go]").addEventListener("click", go, { once: true });
  });
}
