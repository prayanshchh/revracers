import { api, type BoardEntry, type Leaderboard } from "./api.ts";
import { buildUpVenue } from "./buildup-venues.ts";
import { el, loading } from "./dom.ts";
import { flagImage } from "./flags.ts";
import { lapTime } from "./hud.ts";
import { playerMessage } from "./player-error.ts";
import { type Track, trackName } from "./settings.ts";
import { footageOf } from "./show-media.ts";
import { compounds } from "./tyres.ts";

const step = 94;
const heldWithin = 200;
const ahead = 600;

function gapText(ms: number): string {
  return `+${(ms / 1000).toFixed(3)}`;
}

function headerRow(labels: string[]): HTMLTableRowElement {
  const row = el("tr");
  row.append(...labels.map((label) => el("th", "", label)));
  return row;
}

function stat(label: string, value: string): HTMLElement {
  const box = el("div");
  box.append(el("dt", "", label), el("dd", "", value));
  return box;
}

function compoundLetter(id: string | null): HTMLElement {
  const compound = compounds.find((c) => c.id === id);
  const mark = el("i", "board-compound", compound?.letter ?? "");
  mark.style.setProperty("--tyre", compound?.colour ?? "#777");
  return mark;
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const rules =
  "Each driver's fastest lap counts. Laps deleted for track limits or rewound with a flashback do not.";

function driverCell(entry: BoardEntry): HTMLTableCellElement {
  const cell = el("td", "board-driver");
  const who = el("div", "board-who");
  const name = el("span", "board-name");
  if (entry.firstName === null && entry.lastName === null)
    name.append(el("b", "", "Unnamed driver"));
  else
    name.append(
      el("span", "", entry.firstName ?? ""),
      el("b", "", entry.lastName ?? ""),
    );
  who.append(flagImage(entry.nationality), name);
  if (entry.number !== null)
    who.append(el("small", "", `#${String(entry.number)}`));
  cell.append(who);
  return cell;
}

function entryRow(entry: BoardEntry, leaderMs: number): HTMLTableRowElement {
  const row = el("tr");
  row.classList.toggle("you", entry.you);
  const tyre = el("td", "board-tyre");
  tyre.append(compoundLetter(entry.compound));
  const leader = entry.position === 1;
  row.append(
    el("td", "pos", String(entry.position)),
    driverCell(entry),
    tyre,
    el("td", leader ? "time purple" : "time", lapTime(entry.timeMs / 1000)),
    el("td", "gap", leader ? "" : gapText(entry.timeMs - leaderMs)),
    el("td", "board-date", day(entry.setAt)),
  );
  return row;
}

function gapToLeader({ entries, you }: Leaderboard): string {
  if (!you) return "--";
  if (you.position === 1) return "Leader";
  return gapText(you.timeMs - (entries[0]?.timeMs ?? 0));
}

function yourStats(board: Leaderboard): HTMLElement[] {
  const { you } = board;
  return [
    stat("Your Position", you ? `P${String(you.position)}` : "--"),
    stat("Drivers", String(board.drivers)),
    stat("Your Best Lap", you ? lapTime(you.timeMs / 1000) : "No lap yet"),
    stat("Gap to P1", gapToLeader(board)),
  ];
}

export class CircuitLeaderboard {
  readonly nodes: HTMLElement[];
  private readonly stats = el("dl", "board-stats");
  private readonly sheet = el("div", "board-sheet");
  private readonly rows = el("tbody");
  private readonly pinned = el("tbody", "board-pinned");
  private readonly note = el("p", "board-note");
  private next: number | null = 0;
  private leaderMs = 0;
  private busy = false;
  private pressed = -Infinity;

  constructor(
    private readonly track: Track,
    private readonly car: string,
  ) {
    const venue = buildUpVenue(track.id);
    const picture = el("img", "board-picture");
    picture.src = footageOf(track.id, "hero").still;
    picture.alt = "";
    const place = el("div", "ev-place");
    place.append(flagImage(venue.country), el("b", "", venue.event));
    const head = el("header", "board-head ev-slidein");
    head.append(
      place,
      el("h2", "", trackName(track)),
      el("span", "front-tag", "Leaderboard"),
      this.stats,
      el("p", "board-rules", rules),
    );
    this.sheet.classList.add("ev-rise");
    this.sheet.append(loading("Loading leaderboard", "board-note"));
    this.sheet.addEventListener("scroll", () => {
      this.fill();
    });
    this.nodes = [picture, head, this.sheet];
    void this.load();
  }

  scroll(rows: number): void {
    const now = performance.now();
    const held = now - this.pressed < heldWithin;
    this.pressed = now;
    this.sheet.scrollBy({
      top: rows * step,
      behavior: held ? "instant" : "smooth",
    });
    this.fill();
  }

  private fill(): void {
    const { scrollHeight, scrollTop, clientHeight } = this.sheet;
    if (scrollHeight - scrollTop - clientHeight < ahead) void this.load();
  }

  private async load(): Promise<void> {
    const from = this.next;
    if (this.busy || from === null) return;
    this.busy = true;
    try {
      const page = await api.leaderboard(this.track.id, this.car, from);
      this.note.textContent = "";
      if (from === 0) this.open(page);
      this.add(page);
    } catch (error) {
      this.note.textContent = playerMessage(
        error,
        "Could not load the leaderboard.",
      );
      if (from === 0) this.sheet.replaceChildren(this.note);
    } finally {
      this.busy = false;
    }
  }

  private open(board: Leaderboard): void {
    if (board.drivers === 0) {
      this.note.textContent =
        "No laps here yet. Finish a clean lap at this circuit to set the first time.";
      this.sheet.replaceChildren(this.note);
      return;
    }
    this.leaderMs = board.entries[0]?.timeMs ?? 0;
    this.stats.replaceChildren(...yourStats(board));
    const table = el("table", "board-table");
    const head = el("thead");
    head.append(headerRow(["Pos", "Driver", "Tyre", "Time", "Gap", "Set"]));
    table.append(head, this.rows, this.pinned);
    this.sheet.replaceChildren(table, this.note);
  }

  private add(page: Leaderboard): void {
    this.next = page.next;
    this.rows.append(
      ...page.entries.map((entry) => entryRow(entry, this.leaderMs)),
    );
    this.pinned.replaceChildren();
    if (!page.you || this.rows.querySelector("tr.you")) return;
    const gap = el("tr", "board-skip");
    const dots = el("td", "", "...");
    dots.colSpan = 6;
    gap.append(dots);
    this.pinned.append(gap, entryRow(page.you, this.leaderMs));
  }
}
