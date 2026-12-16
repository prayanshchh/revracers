import { api, type Driver, type DriverProfile, rememberDriver } from "./api.ts";
import { ControlsScreen } from "./controls-panel.ts";
import { CreditsScreen } from "./credits-screen.ts";
import { button, el, loading, prompt } from "./dom.ts";
import { countries, countryName, flagImage, guessCountry } from "./flags.ts";
import { playerMessage } from "./player-error.ts";
import { LeaderboardScreen } from "./leaderboard-screen.ts";
import {
  type EventMode,
  type EventPick,
  type FootPrompt,
  type FrontScreen,
  RaceEvent,
} from "./race-event.ts";
import { carOf, type Settings, trackOf } from "./settings.ts";
import { LoadBar } from "./load-bar.ts";
import { framings, type Studio } from "./studio.ts";
import type { EventStep } from "./warm-cache.ts";
import { teamLogo } from "./team-logos.ts";
import { type Team, teamOf, teams, type TeamRatings } from "./teams.ts";

export interface HubChoice {
  action: "race" | "tutorial" | "multiplayer";
  driver: Driver;
}

export interface RoomEntry {
  host: string;
  teams: string[];
  claimable: string[];
  numbers: number[];
  only?: "team" | "number";
  note?: string;
}

const pickAgain = {
  team: "Team chosen. Both seats in your team were just taken, please choose a different one.",
  number: "Your number was taken. Pick another number.",
};

interface Seats {
  full: Set<string>;
  claimable: Set<string>;
}

function seatNote(team: Team, seats: Seats): string {
  if (seats.full.has(team.id))
    return `Team chosen. Both ${team.name} seats are taken, please choose a different team.`;
  if (seats.claimable.has(team.id))
    return `Both ${team.name} seats are taken, but you rank higher on the leaderboards than one of its drivers. Join and you take that seat.`;
  return "";
}

function seatTag(team: Team, seats: Seats): HTMLElement | null {
  const full = seats.full.has(team.id) || seats.claimable.has(team.id);
  return full ? el("em", "front-team-full", "Full") : null;
}

interface ListItem {
  label: string;
  detail: string;
  run: () => void;
}

const insights: { id: keyof TeamRatings; label: string }[] = [
  { id: "performance", label: "Performance" },
  { id: "aero", label: "Aerodynamics" },
  { id: "power", label: "Power Unit" },
  { id: "reliability", label: "Reliability" },
];
const numberColumns = 3;
const driverNumbers = 99;
const numberStep = 3;
const teamStep = 4;

type Keys = Record<string, () => void>;

function errorText(error: unknown): string {
  return playerMessage(error, "Something went wrong. Try again.");
}

function heading(tag: string, title: string, detail = ""): HTMLElement {
  const box = el("header", "front-heading");
  box.append(el("span", "front-tag", tag), el("h1", "", title));
  if (detail) box.append(el("p", "", detail));
  return box;
}

function draftOf(driver: Driver): DriverProfile {
  return {
    firstName: driver.firstName ?? "",
    lastName: driver.lastName ?? "",
    nationality: driver.nationality ?? guessCountry(),
    number: driver.number ?? 1,
    team: driver.team ?? teams[0]?.id ?? "",
  };
}

export class FrontEnd {
  private keys: Keys = {};
  private readonly stage: HTMLElement;
  private readonly carLoader = loading("Loading", "front-car-loading");
  private readonly carBar = new LoadBar(
    this.carLoader.querySelector<HTMLElement>(".loader") ?? undefined,
  );
  private carRequest = 0;
  private event: RaceEvent | null = null;
  private room: RoomEntry | null = null;
  private readonly keyHandler = (event: KeyboardEvent): void => {
    const action = this.keys[event.key];
    if (!action) return;
    const typing = event.target instanceof HTMLInputElement;
    if (
      typing &&
      !["Enter", "Escape", "ArrowUp", "ArrowDown"].includes(event.key)
    )
      return;
    event.preventDefault();
    action();
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly studio: Studio,
    private readonly settings: Settings,
    private readonly picked: (step: EventStep) => void = () => undefined,
  ) {
    this.stage = el("div", "stage");
    root.append(this.stage);
  }

  open(): void {
    this.root.hidden = false;
    this.studio.start();
    window.addEventListener("keydown", this.keyHandler);
  }

  close(): void {
    this.root.hidden = true;
    this.studio.stop();
    window.removeEventListener("keydown", this.keyHandler);
    this.keys = {};
  }

  private showCar(team: string, enter = true): void {
    this.carRequest += 1;
    const request = this.carRequest;
    this.root.append(this.carLoader);
    this.carBar.follow(() => this.studio.teamsLoaded());
    const done = () => {
      if (request !== this.carRequest) return;
      this.carBar.set(1);
      this.carLoader.remove();
      this.picked("hub");
    };
    this.studio.select(team, enter).then(done, done);
  }

  private hideCar(): void {
    this.carRequest += 1;
    this.carBar.stop();
    this.carLoader.remove();
    this.studio.hideCar();
  }

  private show(keys: Keys, ...nodes: HTMLElement[]): void {
    this.keys = keys;
    this.stage.replaceChildren(...nodes);
    if (this.room) this.stage.append(this.roomBanner(this.room));
    this.stage.classList.remove("enter");
    void this.stage.getBoundingClientRect();
    this.stage.classList.add("enter");
  }

  private footer(...prompts: FootPrompt[]): HTMLElement {
    const foot = el("footer", "front-foot");
    for (const [glyph, label, action, primary] of prompts) {
      const item = prompt(glyph, label);
      item.classList.toggle("primary", primary === true);
      item.addEventListener("click", action);
      foot.append(item);
    }
    return foot;
  }

  private screen(): FrontScreen {
    return {
      show: (keys, ...nodes) => {
        this.show(keys, ...nodes);
      },
      footer: (...prompts) => this.footer(...prompts),
      picked: this.picked,
    };
  }

  async raceEvent(mode: EventMode = "solo"): Promise<EventPick> {
    this.studio.frame(framings.empty);
    this.hideCar();
    this.root.classList.add("event-mode");
    this.event ??= new RaceEvent(this.screen(), this.settings);
    const pick = await this.event.run(mode);
    this.root.classList.remove("event-mode");
    return pick;
  }

  lobbyStage(): { screen: FrontScreen; card: () => HTMLElement } {
    this.studio.frame(framings.empty);
    this.hideCar();
    this.root.classList.add("event-mode");
    const screen = this.screen();
    return {
      screen,
      card: () => new RaceEvent(screen, this.settings).card("multiplayer"),
    };
  }

  private roomBanner(room: RoomEntry): HTMLElement {
    const banner = el("div", "front-room-banner");
    banner.dataset["front"] = "room-banner";
    banner.append(el("b", "", `Joining ${room.host}'s race`));
    const note = room.note ?? (room.only ? pickAgain[room.only] : "");
    if (note) banner.append(el("span", "", note));
    return banner;
  }

  async welcome(): Promise<Driver> {
    this.root.classList.remove("event-mode");
    this.studio.frame(framings.empty);
    this.hideCar();
    return new Promise((resolve) => {
      this.offlineScreen(resolve);
    });
  }

  private offlineScreen(done: (driver: Driver) => void): void {
    const message = el("p", "front-error");
    message.dataset["front"] = "error";
    const retry = async () => {
      if (go.disabled) return;
      message.textContent = "";
      go.disabled = true;
      go.replaceChildren(loading());
      try {
        done(await api.join());
      } catch (error) {
        message.textContent = errorText(error);
      } finally {
        go.disabled = false;
        go.textContent = label;
      }
    };
    const form = el("form", "front-auth");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void retry();
    });
    const label = "Try Again";
    const go = el("button", "front-primary", label);
    go.dataset["front"] = "retry";
    form.append(message, go);
    const logo = el("div", "front-brand");
    logo.innerHTML = '<svg class="brand-mark"><use href="#brand-logo" /></svg>';
    this.show(
      { Enter: () => void retry() },
      logo,
      heading(
        "Offline",
        "Can't reach RevRacers",
        "Your driver, lap times and race history load once you're back online.",
      ),
      form,
    );
    go.focus();
  }

  async onboard(driver: Driver, room?: RoomEntry): Promise<Driver> {
    this.root.classList.remove("event-mode");
    this.room = room ?? null;
    const draft = draftOf(driver);
    this.freeSeat(draft);
    const done = await this.profileSteps(draft, room?.only);
    this.room = null;
    return done;
  }

  private freeSeat(draft: DriverProfile): void {
    const room = this.room;
    if (!room) return;
    if (room.teams.includes(draft.team))
      draft.team =
        teams.find((team) => !room.teams.includes(team.id))?.id ?? draft.team;
    if (room.numbers.includes(draft.number))
      draft.number =
        Array.from({ length: driverNumbers }, (_, i) => i + 1).find(
          (number) => !room.numbers.includes(number),
        ) ?? draft.number;
  }

  private profileSteps(
    draft: DriverProfile,
    only?: "team" | "number",
  ): Promise<Driver> {
    const all: ((back: () => void, next: () => void) => void)[] = [
      (back, next) => {
        this.nameScreen("firstName", "Enter first name", draft, back, next);
      },
      (back, next) => {
        this.nameScreen("lastName", "Enter last name", draft, back, next);
      },
      (back, next) => {
        this.nationalityScreen(draft, back, next);
      },
      (back, next) => {
        this.numberScreen(draft, back, next);
      },
      (back, next) => {
        this.teamScreen(draft, back, next);
      },
    ];
    const at = only === "number" ? numberStep : teamStep;
    const steps = only ? all.slice(at, at + 1) : all;
    return new Promise((resolve) => {
      const run = (index: number) => {
        const step = steps[index];
        if (!step) {
          this.confirmScreen(
            draft,
            () => {
              run(steps.length - 1);
            },
            resolve,
          );
          return;
        }
        step(
          () => {
            run(Math.max(0, index - 1));
          },
          () => {
            run(index + 1);
          },
        );
      };
      run(0);
    });
  }

  private nameScreen(
    field: "firstName" | "lastName",
    title: string,
    draft: DriverProfile,
    back: () => void,
    next: () => void,
  ): void {
    this.studio.frame(framings.empty);
    this.hideCar();
    const input = el("input", "front-name");
    input.value = draft[field];
    input.maxLength = 24;
    input.autocomplete = field === "firstName" ? "given-name" : "family-name";
    input.dataset["front"] = "name";
    const message = el("p", "front-error");
    const advance = () => {
      const value = input.value.trim();
      if (!value) {
        message.textContent = "Enter a name to continue.";
        return;
      }
      draft[field] = value;
      next();
    };
    const box = el("div", "front-centre");
    box.append(el("h2", "", title), input, message);
    this.show(
      { Enter: advance, Escape: back },
      box,
      this.footer(["↵", "Continue", advance], ["Esc", "Back", back]),
    );
    input.focus();
    input.select();
  }

  private nationalityScreen(
    draft: DriverProfile,
    back: () => void,
    next: () => void,
  ): void {
    this.studio.frame(framings.empty);
    this.hideCar();
    const list = el("div", "front-countries");
    const search = el("input", "front-search");
    search.placeholder = "Search countries";
    search.spellcheck = false;
    const paint = () => {
      const query = search.value.trim().toLowerCase();
      const shown = countries.filter((c) =>
        c.name.toLowerCase().includes(query),
      );
      list.replaceChildren(
        ...shown.map((country) => {
          const row = button("front-country", "", () => {
            draft.nationality = country.code;
            next();
          });
          row.dataset["code"] = country.code;
          row.classList.toggle("active", country.code === draft.nationality);
          row.append(flagImage(country.code), el("span", "", country.name));
          return row;
        }),
      );
      list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    };
    search.addEventListener("input", paint);
    paint();
    const move = (delta: number) => {
      const rows = Array.from(list.children) as HTMLElement[];
      const index = rows.findIndex((row) => row.classList.contains("active"));
      const target =
        rows[Math.max(0, Math.min(rows.length - 1, index + delta))];
      if (!target) return;
      draft.nationality = target.dataset["code"] ?? draft.nationality;
      paint();
    };
    const advance = () => {
      next();
    };
    this.show(
      {
        ArrowUp: () => {
          move(-1);
        },
        ArrowDown: () => {
          move(1);
        },
        Enter: advance,
        Escape: back,
      },
      heading("Driver profile", "Choose nationality"),
      search,
      list,
      this.footer(["↵", "Continue", advance], ["Esc", "Back", back]),
    );
    search.focus();
  }

  private numberScreen(
    draft: DriverProfile,
    back: () => void,
    next: () => void,
  ): void {
    this.studio.frame(framings.empty);
    this.hideCar();
    const grid = el("div", "front-numbers");
    const taken = new Set(this.room?.numbers ?? []);
    const advance = () => {
      if (!taken.has(draft.number)) next();
    };
    const tiles = Array.from({ length: driverNumbers }, (_, index) => {
      const number = index + 1;
      const tile = button("front-number", String(number), () => {
        draft.number = number;
        paint();
      });
      tile.addEventListener("dblclick", advance);
      if (taken.has(number)) {
        tile.disabled = true;
        tile.classList.add("taken");
        tile.title = "Taken in this race";
      }
      return tile;
    });
    grid.append(...tiles);
    const paint = () => {
      tiles.forEach((tile, index) => {
        tile.classList.toggle("active", index + 1 === draft.number);
      });
      tiles[draft.number - 1]?.scrollIntoView({ block: "nearest" });
    };
    const move = (delta: number) => {
      let number = draft.number + delta;
      while (taken.has(number)) number += Math.sign(delta);
      if (number >= 1 && number <= driverNumbers) draft.number = number;
      paint();
    };
    this.show(
      {
        ArrowLeft: () => {
          move(-1);
        },
        ArrowRight: () => {
          move(1);
        },
        ArrowUp: () => {
          move(-numberColumns);
        },
        ArrowDown: () => {
          move(numberColumns);
        },
        Enter: advance,
        Escape: back,
      },
      heading(
        "Driver profile",
        "Choose driver number",
        "Your number appears on the timing tower and the starting grid.",
      ),
      grid,
      this.footer(["↵", "Continue", advance], ["Esc", "Back", back]),
    );
    paint();
  }

  private teamScreen(
    draft: DriverProfile,
    back: () => void,
    next: () => void,
  ): void {
    this.studio.frame(framings.team);
    this.showCar(draft.team);
    let insight = 0;
    const title = el("h1", "front-team-name");
    const details = el("dl", "front-team-details");
    const board = el("div", "front-insight");
    const label = el("span", "front-insight-label");
    const tilesRow = el("div", "front-team-tiles");
    const seats: Seats = {
      full: new Set(this.room?.teams ?? []),
      claimable: new Set(this.room?.claimable ?? []),
    };
    const open = teams.filter((team) => !seats.full.has(team.id));
    const notice = el("p", "front-team-notice");
    notice.dataset["front"] = "team-notice";
    const say = (team: Team) => {
      notice.textContent = seatNote(team, seats);
      notice.hidden = notice.textContent === "";
    };
    const advance = () => {
      if (seats.full.has(draft.team)) say(teamOf(draft.team));
      else next();
    };
    const tiles = teams.map((team) => {
      const tile = button("front-team-tile", "", () => {
        if (seats.full.has(team.id)) say(team);
        else select(team);
      });
      tile.dataset["team"] = team.id;
      tile.title = seats.full.has(team.id) ? `${team.name} · Full` : team.name;
      tile.classList.toggle("taken", seats.full.has(team.id));
      tile.classList.toggle("claim", seats.claimable.has(team.id));
      tile.append(teamLogo(team.id, team.brand));
      const tag = seatTag(team, seats);
      if (tag) tile.append(tag);
      return tile;
    });
    tilesRow.append(...tiles);
    const paintBoard = (selected: Team) => {
      const metric = insights[insight] ?? insights[0];
      if (!metric) return;
      label.textContent = metric.label;
      const ranked = [...teams].sort(
        (a, b) => b.ratings[metric.id] - a.ratings[metric.id],
      );
      const average =
        teams.reduce((sum, team) => sum + team.ratings[metric.id], 0) /
        teams.length;
      board.style.setProperty("--average", `${String(average)}%`);
      board.replaceChildren(
        ...ranked.map((team) => {
          const row = el("div", "front-insight-row");
          row.classList.toggle("active", team.id === selected.id);
          row.style.setProperty("--brand", team.brand);
          row.style.setProperty(
            "--value",
            `${String(team.ratings[metric.id])}%`,
          );
          const name = el("span", "front-insight-name");
          name.append(
            teamLogo(team.id, team.brand),
            el("b", "", team.fullName),
          );
          const tag = seatTag(team, seats);
          if (tag) name.append(tag);
          row.append(name, el("i", "front-insight-bar"));
          return row;
        }),
      );
    };
    const select = (team: Team) => {
      draft.team = team.id;
      title.textContent = team.fullName;
      details.replaceChildren(
        ...(
          [
            ["Team Principal", team.principal],
            ["Chassis", team.chassis],
            ["Base", team.base],
            ["Power Unit", team.powerUnit],
          ] as const
        ).map(([term, value]) => {
          const box = el("div");
          box.append(el("dt", "", term), el("dd", "", value));
          return box;
        }),
      );
      tiles.forEach((tile) => {
        tile.classList.toggle("active", tile.dataset["team"] === team.id);
      });
      say(team);
      paintBoard(team);
      this.showCar(team.id);
    };
    const shift = (delta: number) => {
      const index = open.findIndex((team) => team.id === draft.team);
      const target = open[(index + delta + open.length) % open.length];
      if (target) select(target);
    };
    const nextInsight = () => {
      insight = (insight + 1) % insights.length;
      paintBoard(teamOf(draft.team));
    };
    const insightHead = button("front-insight-head", "", nextInsight);
    insightHead.append(
      el("i", "btn-glyph", "I"),
      el("b", "", "Insights"),
      label,
    );
    const panel = el("aside", "front-insight-panel");
    panel.append(insightHead, board);
    const head = el("header", "front-heading");
    head.append(el("span", "front-tag", "Team select"), title, details);
    this.show(
      {
        ArrowLeft: () => {
          shift(-1);
        },
        ArrowRight: () => {
          shift(1);
        },
        i: nextInsight,
        I: nextInsight,
        Enter: advance,
        Escape: back,
      },
      head,
      panel,
      notice,
      tilesRow,
      this.footer(["↵", "Continue", advance], ["Esc", "Back", back]),
    );
    select(teamOf(draft.team));
  }

  private confirmScreen(
    draft: DriverProfile,
    back: () => void,
    done: (driver: Driver) => void,
  ): void {
    this.studio.frame(framings.confirm);
    this.showCar(draft.team, false);
    const message = el("p", "front-error");
    let saving = false;
    const confirm = async () => {
      if (saving) return;
      saving = true;
      message.replaceChildren(loading("Saving driver"));
      try {
        done(await api.saveProfile(draft));
      } catch (error) {
        message.textContent = errorText(error);
      } finally {
        saving = false;
      }
    };
    const team = teamOf(draft.team);
    const card = el("section", "front-driver-card");
    card.style.setProperty("--brand", team.brand);
    const names = el("div", "front-driver-name");
    names.append(el("span", "", draft.firstName), el("b", "", draft.lastName));
    const meta = el("div", "front-driver-meta");
    meta.append(
      flagImage(draft.nationality),
      el("span", "", countryName(draft.nationality)),
    );
    const number = el("div", "front-driver-number", String(draft.number));
    const teamRow = el("div", "front-driver-team");
    teamRow.append(
      teamLogo(team.id, team.brand),
      el("span", "", team.fullName),
    );
    card.append(number, names, meta, teamRow, message);
    const start = () => void confirm();
    this.show(
      { Enter: start, Escape: back },
      heading("Driver profile", "Confirm settings"),
      card,
      this.footer(["↵", "Confirm", start], ["Esc", "Back", back]),
    );
  }

  async hub(driver: Driver): Promise<HubChoice> {
    this.settings.car = driver.team ?? this.settings.car;
    this.studio.frame(framings.hub);
    this.showCar(driver.team ?? teams[0]?.id ?? "", false);
    return new Promise((resolve) => {
      this.hubScreen(driver, resolve);
    });
  }

  private hubScreen(driver: Driver, done: (choice: HubChoice) => void): void {
    const reopen = (next: Driver) => {
      rememberDriver(next);
      void this.hub(next).then(done);
    };
    const items: ListItem[] = [
      {
        label: "Race",
        detail: `Set up a session at ${trackOf(this.settings).label}`,
        run: () => {
          done({ action: "race", driver });
        },
      },
      {
        label: "Multiplayer",
        detail: "Race friends with a link you share",
        run: () => {
          done({ action: "multiplayer", driver });
        },
      },
      {
        label: "Driving School",
        detail: "Learn the basics in one lap",
        run: () => {
          done({ action: "tutorial", driver });
        },
      },
      {
        label: "Leaderboards",
        detail: "Every driver's fastest lap at each circuit",
        run: () => {
          void new LeaderboardScreen(
            carOf(this.settings).car,
            this.settings.track,
          )
            .run()
            .then(() => {
              reopen(driver);
            });
          this.keys = {};
        },
      },
      {
        label: "Profile",
        detail: "Driver, team and controls",
        run: () => {
          this.profileScreen(driver, reopen);
        },
      },
    ];
    const list = this.pickList(items);
    const credits = () => {
      void new CreditsScreen().run().then(() => {
        reopen(driver);
      });
      this.keys = {};
    };
    this.show(
      list.keys,
      this.driverCard(driver),
      list.nav,
      this.footer(["↵", "Select", list.choose], ["", "Credits", credits]),
    );
  }

  private profileScreen(driver: Driver, leave: (driver: Driver) => void): void {
    const team = teamOf(driver.team ?? "");
    const reopen = (next: Driver) => {
      rememberDriver(next);
      this.studio.frame(framings.hub);
      this.showCar(next.team ?? teams[0]?.id ?? "", false);
      this.profileScreen(next, leave);
    };
    const back = () => {
      leave(driver);
    };
    const list = this.pickList([
      {
        label: "Edit Driver",
        detail: "Name, nationality and number",
        run: () => {
          void this.onboard(driver).then(reopen);
        },
      },
      {
        label: "Change Team",
        detail: `Racing for ${team.name}`,
        run: () => {
          const draft = draftOf(driver);
          this.teamScreen(
            draft,
            () => {
              reopen(driver);
            },
            () => {
              void api.saveProfile(draft).then(reopen);
            },
          );
        },
      },
      {
        label: "Controls",
        detail: "Keyboard keys and controller buttons",
        run: () => {
          void new ControlsScreen().run().then(() => {
            reopen(driver);
          });
          this.keys = {};
        },
      },
    ]);
    list.nav.dataset["front"] = "profile";
    const card = this.driverCard(driver);
    card.append(el("span", "front-tag", "Profile"));
    this.show(
      { ...list.keys, Escape: back },
      card,
      list.nav,
      this.footer(["↵", "Select", list.choose], ["Esc", "Back", back]),
    );
  }

  private driverCard(driver: Driver): HTMLElement {
    const team = teamOf(driver.team ?? "");
    const card = el("section", "front-hub-driver");
    card.style.setProperty("--brand", team.brand);
    const names = el("div", "front-driver-name");
    names.append(
      el("span", "", driver.firstName ?? ""),
      el("b", "", driver.lastName ?? ""),
    );
    const meta = el("div", "front-driver-meta");
    meta.append(
      flagImage(driver.nationality),
      el("span", "", `#${String(driver.number ?? "")}`),
      teamLogo(team.id, team.brand),
      el("span", "", team.name),
    );
    card.append(names, meta);
    return card;
  }

  private pickList(items: ListItem[]): {
    nav: HTMLElement;
    keys: Keys;
    choose: () => void;
  } {
    let focus = 0;
    const nav = el("nav", "front-hub");
    const paint = () => {
      rows.forEach((row, index) => {
        row.classList.toggle("active", index === focus);
      });
    };
    const rows = items.map((item, index) => {
      const row = button("front-hub-item", "", item.run);
      row.append(el("b", "", item.label), el("span", "", item.detail));
      row.addEventListener("pointermove", (event) => {
        if (event.movementX === 0 && event.movementY === 0) return;
        focus = index;
        paint();
      });
      return row;
    });
    nav.append(...rows);
    paint();
    const move = (delta: number) => {
      focus = (focus + delta + items.length) % items.length;
      paint();
    };
    const choose = () => {
      items[focus]?.run();
    };
    return {
      nav,
      choose,
      keys: {
        ArrowUp: () => {
          move(-1);
        },
        ArrowDown: () => {
          move(1);
        },
        Enter: choose,
      },
    };
  }
}
