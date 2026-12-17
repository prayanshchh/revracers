import type {
  Entrant,
  LobbyDriver,
  LobbyView,
  RaceTicket,
  RoomSummary,
  Taken,
} from "../../../api/src/lobby.ts";
import type { Closing } from "../../../api/src/lobby-room.ts";
import type { RaceSettings } from "../../../api/src/lobby-settings.ts";
import { type Driver, rememberDriver, roomApi } from "./api.ts";
import type { FrontEnd, RoomEntry } from "./front-end.ts";
import { LobbyLine } from "./lobby-line.ts";
import {
  type LinkState,
  LobbyScreen,
  linkScreen,
  markLobby,
} from "./lobby-screen.ts";
import { type SharedStart, startMultiplayerRace } from "./multiplayer-race.ts";
import type { RaceLink } from "./race-link.ts";
import { gameAudio } from "./school-early.ts";
import type { Settings } from "./settings.ts";
import { teamOf } from "./teams.ts";
import { voiceChat } from "./voice-chat.ts";
import { joinVoice, voiceRoster } from "./voice-panel.ts";
import { warmEvent } from "./warm-cache.ts";

export interface LobbyDeps {
  front: FrontEnd;
  settings: Settings;
  status: (text: string) => void;
}

const joining = "Joining race…";
const leaveWait = 1500;
const backToLobby = "Press Esc to bring everyone back to the lobby.";

function never(): Promise<never> {
  return new Promise(() => undefined);
}

function nameOf(person: {
  firstName: string | null;
  lastName: string | null;
}): string {
  return `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim();
}

function roomSettings(settings: Settings): RaceSettings {
  const { track, compound, tyreWear } = settings;
  const { timeOfDay, clouds, rain, season } = settings;
  const { laps, weatherSeed } = settings;
  return {
    track,
    compound,
    tyreWear,
    startType: "standing",
    timeOfDay,
    clouds,
    rain,
    season,
    laps,
    weatherSeed,
    buildUp: false,
  } as RaceSettings;
}

function useRoom(deps: LobbyDeps, settings: RaceSettings): void {
  Object.assign(deps.settings, settings);
  warmEvent(deps.settings);
}

function racersOf(view: LobbyView): Entrant[] {
  return view.racers.flatMap((id) => {
    const member = view.members.find((each) => each.id === id);
    if (!member) return [];
    const { firstName, lastName, nationality, number, team } = member;
    return [{ id, firstName, lastName, nationality, number, team }];
  });
}

function lostSeatNote(me: LobbyDriver): string {
  const lost = me.lostSeat;
  if (!lost) return "Your team is full. Please choose a different one.";
  return `${lost.to} ranks higher on the leaderboards and took your ${teamOf(lost.team).name} seat. Please choose a different team.`;
}

function stopAt(deps: LobbyDeps, state: LinkState, retry?: () => void): void {
  deps.status("");
  linkScreen(deps.front.lobbyStage().screen, state, retry);
}

function retried(deps: LobbyDeps): Promise<void> {
  return new Promise((resolve) => {
    stopAt(deps, "error", resolve);
  });
}

async function summaryOf(
  code: string,
  deps: LobbyDeps,
): Promise<RoomSummary | null> {
  for (;;) {
    const summary = await roomApi.summary(code).catch(() => undefined);
    if (summary !== undefined) return summary;
    await retried(deps);
    deps.status(joining);
  }
}

class Room {
  private line: LobbyLine;
  private readonly screen: LobbyScreen;
  private racing = false;
  private picking = false;
  private greet = true;
  private you = "";

  constructor(
    private readonly code: string,
    private driver: Driver,
    private readonly deps: LobbyDeps,
    private readonly host: string,
    private readonly started: (start: SharedStart) => void,
  ) {
    const stage = deps.front.lobbyStage();
    this.screen = new LobbyScreen(stage.screen, stage.card, {
      ready: (on) => {
        void gameAudio().resume();
        this.line.send({ type: "ready", ready: on });
      },
      start: () => {
        this.line.send({ type: "start" });
      },
      finish: () => {
        this.line.send({ type: "finish" });
      },
      leave: () => {
        this.line.send({ type: "leave" });
        window.setTimeout(() => {
          location.assign("/");
        }, leaveWait);
      },
    });
    this.line = this.newLine();
  }

  open(): void {
    void this.line.open();
  }

  private newLine(): LobbyLine {
    return new LobbyLine(this.code, {
      lobby: (view, you, race) => {
        this.lobby(view, you, race);
      },
      start: (settings, drivers, race) => {
        this.begin(settings, drivers, race, this.screen.hosting);
      },
      refused: (reason, taken) => {
        void this.refused(reason, taken);
      },
      lost: () => {
        this.greet = true;
        this.screen.connection(true);
      },
      voice: (message) => {
        voiceChat().heard(message);
      },
    });
  }

  private voice(view: LobbyView): void {
    const ids = view.members.map((member) => member.id);
    if (!this.greet) {
      voiceRoster(ids);
      return;
    }
    this.greet = false;
    joinVoice(
      { you: this.you, send: (command) => this.line.send(command) },
      ids,
    );
  }

  private lobby(view: LobbyView, you: string, race: RaceTicket | null): void {
    this.you = you;
    this.voice(view);
    if (this.picking) return;
    const me = view.members.find((member) => member.id === you);
    if (view.phase === "lobby" && me?.team === "") {
      void this.chooseAgain(me);
      return;
    }
    this.screen.connection(false);
    if (view.phase === "starting" && view.racers.includes(you))
      this.begin(view.settings, racersOf(view), race, view.hostId === you);
    else if (view.phase === "lobby" && this.racing) this.racing = false;
    if (!this.racing) this.deps.status("");
    this.screen.paint(view, you);
  }

  private begin(
    settings: RaceSettings,
    drivers: Entrant[],
    race: RaceTicket | null,
    hosting: boolean,
  ): void {
    const me = drivers.find((driver) => driver.id === this.you);
    if (this.racing || !me) return;
    this.racing = true;
    if (race) {
      this.line.close();
      useRoom(this.deps, settings);
      this.started({
        driver: this.driver,
        race: { ticket: race, settings, drivers, me, hosting },
      });
      return;
    }
    startMultiplayerRace(settings, drivers, me, {
      status: (text) => {
        this.deps.status(hosting ? `${text}. ${backToLobby}` : text);
      },
    });
  }

  private async refused(reason: Closing, taken: Taken): Promise<void> {
    if (reason === "team" || reason === "number") {
      await this.pickAgain(reason, taken);
      return;
    }
    if (reason === "left") location.assign("/");
    else if (reason === "full")
      stopAt(this.deps, "full", () => {
        this.reopen();
      });
    else if (reason === "replaced" || reason === "gone")
      stopAt(this.deps, reason === "gone" ? "expired" : "replaced");
  }

  private async chooseAgain(me: LobbyDriver): Promise<void> {
    this.picking = true;
    const summary = await roomApi.summary(this.code).catch(() => null);
    const taken: Taken = summary ?? { teams: [], claimable: [], numbers: [] };
    await this.pickAgain("team", taken, lostSeatNote(me));
  }

  private async pickAgain(
    only: "team" | "number",
    taken: Taken,
    note?: string,
  ) {
    this.picking = true;
    this.deps.status("");
    markLobby("onboarding");
    const { teams, claimable, numbers } = taken;
    const entry: RoomEntry = {
      host: this.host,
      teams,
      claimable,
      numbers,
      only,
    };
    if (note) entry.note = note;
    this.driver = await this.deps.front.onboard(this.driver, entry);
    rememberDriver(this.driver);
    this.deps.settings.car = this.driver.team ?? this.deps.settings.car;
    warmEvent(this.deps.settings);
    this.picking = false;
    this.reopen();
  }

  private reopen(): void {
    this.line.close();
    this.deps.status(joining);
    markLobby("connecting");
    this.deps.front.lobbyStage();
    this.screen.reset();
    this.greet = true;
    this.line = this.newLine();
    this.open();
  }
}

function enterLobby(
  code: string,
  driver: Driver,
  deps: LobbyDeps,
  host: string,
): Promise<SharedStart> {
  deps.settings.car = driver.team ?? deps.settings.car;
  warmEvent(deps.settings);
  markLobby("connecting");
  deps.status(joining);
  return new Promise((started) => {
    new Room(code, driver, deps, host, started).open();
  });
}

export async function joinRace(
  link: RaceLink,
  deps: LobbyDeps,
  known: Promise<Driver | null>,
): Promise<SharedStart> {
  if ("invalid" in link) {
    stopAt(deps, "invalid");
    return never();
  }
  markLobby("connecting");
  deps.status(joining);
  const summary = await summaryOf(link.code, deps);
  if (!summary) {
    stopAt(deps, "expired");
    return never();
  }
  useRoom(deps, summary.settings);
  const host = summary.host ? nameOf(summary.host) : "the host";
  let driver = (await known) ?? (await deps.front.welcome());
  if (!driver.onboarded) {
    if (summary.drivers >= summary.capacity) {
      stopAt(deps, "full", () => {
        location.reload();
      });
      return never();
    }
    deps.status("");
    markLobby("onboarding");
    const { teams, claimable, numbers } = summary;
    driver = await deps.front.onboard(driver, {
      host,
      teams,
      claimable,
      numbers,
    });
    rememberDriver(driver);
  }
  return enterLobby(link.code, driver, deps, host);
}

export async function hostRace(
  deps: LobbyDeps,
  driver: Driver,
): Promise<SharedStart> {
  markLobby("connecting");
  deps.status("Opening lobby…");
  for (;;) {
    const code = await roomApi
      .create(roomSettings(deps.settings))
      .catch(() => null);
    if (code) {
      history.pushState(null, "", `/race/${code}`);
      return enterLobby(code, driver, deps, nameOf(driver));
    }
    await retried(deps);
    deps.status("Opening lobby…");
  }
}
