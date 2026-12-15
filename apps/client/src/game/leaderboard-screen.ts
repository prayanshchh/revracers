import { api, type BoardEntry, type Leaderboard } from "./api.ts";
import { button, el, loading, prompt } from "./dom.ts";
import { flagImage } from "./flags.ts";
import { lapTime } from "./hud.ts";
import { playerMessage } from "./player-error.ts";
import { tracks } from "./settings.ts";
import { compounds } from "./tyres.ts";

function fromMs(ms: number | null | undefined): string {
  return ms ? lapTime(ms / 1000) : "--:--.---";
}

function gapText(ms: number): string {
  return `+${(ms / 1000).toFixed(3)}`;
}

function headerRow(labels: string[]): HTMLTableRowElement {
  const row = el("tr");
  row.append(...labels.map((label) => el("th", "", label)));
  return row;
}

function stat(label: string, value: string): HTMLElement {
  const box = el("div", "records-stat");
  box.append(el("b", "", value), el("span", "", label));
  return box;
}

function compoundLetter(id: string | null): HTMLElement {
  const compound = compounds.find((c) => c.id === id);
  const mark = el("i", "records-compound", compound?.letter ?? "");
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
    el("td", leader ? "time purple" : "time", fromMs(entry.timeMs)),
    el("td", "gap", leader ? "" : gapText(entry.timeMs - leaderMs)),
    el("td", "board-date", day(entry.setAt)),
  );
  return row;
}

function yourStats(board: Leaderboard, leaderMs: number): HTMLElement {
  const you = board.you;
  const stats = el("section", "records-stats");
  stats.append(
    stat("Drivers", String(board.drivers)),
    stat("Your position", you ? `P${String(you.position)}` : "--"),
    stat("Your best", fromMs(you?.timeMs)),
    stat(
      "Gap to P1",
      you
        ? you.position === 1
          ? "Leader"
          : gapText(you.timeMs - leaderMs)
        : "--",
    ),
  );
  return stats;
}

export class LeaderboardScreen {
  private readonly root: HTMLElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly body = el("div", "records-body board-body");
  private focus: number;
  private ticket = 0;
  private close: () => void = () => undefined;
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.code === "KeyQ" || event.key === "ArrowLeft") this.move(-1);
    else if (event.code === "KeyE" || event.key === "ArrowRight") this.move(1);
    else return;
    event.preventDefault();
  };

  constructor(
    private readonly car: string,
    track: string,
  ) {
    const found = document.querySelector<HTMLElement>("[data-records=root]");
    if (!found)
      throw new Error("drive page markup is missing the records page");
    this.root = found;
    this.focus = Math.max(
      0,
      tracks.findIndex((t) => t.id === track),
    );
    this.tabs = tracks.map((t, index) =>
      button("tab", t.label, () => {
        this.focus = index;
        void this.open();
      }),
    );
  }

  async run(): Promise<void> {
    const stage = el("div", "stage");
    const head = el("header", "front-heading");
    head.append(el("span", "front-tag", "Leaderboards"));
    const bar = el("nav", "board-tabs");
    const left = el("i", "btn-glyph", "Q");
    const right = el("i", "btn-glyph", "E");
    left.addEventListener("click", () => {
      this.move(-1);
    });
    right.addEventListener("click", () => {
      this.move(1);
    });
    bar.append(left, ...this.tabs, right);
    const foot = el("footer", "front-foot");
    const back = prompt("Esc", "Back");
    back.addEventListener("click", () => {
      this.close();
    });
    foot.append(back);
    stage.append(head, bar, this.body, foot);
    this.root.replaceChildren(stage);
    this.root.hidden = false;
    window.addEventListener("keydown", this.onKey);
    const done = new Promise<void>((resolve) => {
      this.close = () => {
        this.ticket++;
        this.root.hidden = true;
        window.removeEventListener("keydown", this.onKey);
        resolve();
      };
    });
    await this.open();
    return done;
  }

  private move(delta: number): void {
    this.focus = (this.focus + delta + tracks.length) % tracks.length;
    void this.open();
  }

  private async open(): Promise<void> {
    const track = tracks[this.focus] ?? tracks[0];
    this.tabs.forEach((tab, index) => {
      tab.classList.toggle("active", index === this.focus);
    });
    const ticket = ++this.ticket;
    this.body.replaceChildren(loading("Loading leaderboard", "records-note"));
    try {
      const board = await api.leaderboard(track.id, this.car, 0);
      if (ticket === this.ticket) this.render(board, ticket);
    } catch (error) {
      if (ticket !== this.ticket) return;
      this.body.replaceChildren(
        el(
          "p",
          "records-note",
          playerMessage(error, "Could not load the leaderboard."),
        ),
      );
    }
  }

  private render(board: Leaderboard, ticket: number): void {
    const leaderMs = board.entries[0]?.timeMs ?? 0;
    if (board.drivers === 0) {
      this.body.replaceChildren(
        el(
          "p",
          "records-note",
          "No laps here yet. Finish a clean lap at this circuit to set the first time.",
        ),
        el("p", "board-rules", rules),
      );
      return;
    }
    const table = el("table", "records-table board-table");
    const head = el("thead");
    head.append(headerRow(["Pos", "Driver", "Tyre", "Time", "Gap", "Set"]));
    const rows = el("tbody");
    const pinned = el("tbody", "board-pinned");
    table.append(head, rows, pinned);
    const more = el("button", "records-more", "Load more");
    more.type = "button";
    const add = (page: Leaderboard) => {
      rows.append(...page.entries.map((entry) => entryRow(entry, leaderMs)));
      const shown = rows.querySelector("tr.you") !== null;
      pinned.replaceChildren();
      if (page.you && !shown) {
        const gap = el("tr", "board-skip");
        const dots = el("td", "", "...");
        dots.colSpan = 6;
        gap.append(dots);
        pinned.append(gap, entryRow(page.you, leaderMs));
      }
      more.hidden = page.next === null;
      more.onclick = () => {
        if (page.next === null) return;
        more.disabled = true;
        const track = tracks[this.focus] ?? tracks[0];
        void api
          .leaderboard(track.id, this.car, page.next)
          .then((next) => {
            if (ticket === this.ticket) add(next);
          })
          .catch(() => undefined)
          .finally(() => {
            more.disabled = false;
          });
      };
    };
    add(board);
    this.body.replaceChildren(
      yourStats(board, leaderMs),
      table,
      more,
      el("p", "board-rules", rules),
    );
  }
}
