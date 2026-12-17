import { renderSVG } from "uqr";
import {
  canStart,
  type LobbyDriver,
  type LobbyView,
  startingLine,
} from "../../../api/src/lobby.ts";
import { button, el, prompt } from "./dom.ts";
import { countryName, flagUrl } from "./flags.ts";
import { formatShort } from "./qualifying-format.ts";
import type { FrontScreen } from "./race-event.ts";
import { raceAddress } from "./race-link.ts";
import { tracks } from "./settings.ts";
import { teamLogo } from "./team-logos.ts";
import { teamOf } from "./teams.ts";
import { micPrompt, paintVoiceMarks, voiceMark } from "./voice-panel.ts";

export interface LobbyActions {
  ready(on: boolean): void;
  start(): void;
  finish(): void;
  leave(): void;
}

export type LinkState = "full" | "expired" | "invalid" | "replaced" | "error";

type Keys = Record<string, () => void>;

const copiedFor = 2000;
const linkTexts: Record<LinkState, [string, string, string]> = {
  full: [
    "Lobby full",
    "This race is full",
    "All 22 seats are taken. Try again when a driver leaves.",
  ],
  expired: [
    "Link expired",
    "This race link has expired",
    "Lobbies close 24 hours after the last driver leaves. Ask the host for a new link.",
  ],
  invalid: [
    "Invalid link",
    "That race link isn't right",
    "Race links look like revracers.com/race/ABC234. Check the link you were sent.",
  ],
  replaced: [
    "Opened elsewhere",
    "This race is open in another tab",
    "You joined this lobby from another tab or window. Carry on there.",
  ],
  error: [
    "Offline",
    "Can't reach the lobby",
    "Check your connection and try again.",
  ],
};

export function markLobby(state: string): void {
  document.body.dataset["lobby"] = state;
}

function mainMenu(): void {
  location.assign("/");
}

function fullName(driver: { firstName: string; lastName: string }): string {
  return `${driver.firstName} ${driver.lastName}`;
}

function heading(tag: string, title: string, detail: string): HTMLElement {
  const box = el("header", "front-heading");
  box.append(el("span", "front-tag", tag), el("h1", "", title));
  box.append(el("p", "", detail));
  return box;
}

export function linkScreen(
  screen: FrontScreen,
  state: LinkState,
  retry?: () => void,
): void {
  markLobby(state);
  const [tag, title, detail] = linkTexts[state];
  const logo = el("div", "front-brand");
  logo.innerHTML = '<svg class="brand-mark"><use href="#brand-logo" /></svg>';
  const actions = el("div", "front-auth lobby-link-actions");
  if (retry) {
    const again = button("front-primary", "Try Again", retry);
    again.dataset["lobby"] = "retry";
    actions.append(again);
  }
  const menu = button("lobby-secondary", "Main Menu", mainMenu);
  menu.dataset["lobby"] = "menu";
  actions.append(menu);
  screen.show(
    { Enter: retry ?? mainMenu, Escape: mainMenu },
    logo,
    heading(tag, title, detail),
    actions,
  );
}

const namesShown = 4;

function isReady(driver: LobbyDriver, view: LobbyView): boolean {
  return driver.team !== "" && (driver.ready || driver.id === view.hostId);
}

function stateText(driver: LobbyDriver, view: LobbyView): string {
  const racing = view.phase === "starting" && view.racers.includes(driver.id);
  if (racing) return "Racing";
  if (!driver.connected) return "Reconnecting";
  if (driver.team === "") return "Choosing Team";
  if (view.phase === "starting") return "Waiting";
  return isReady(driver, view) ? "Ready" : "Not Ready";
}

function nameList(names: string[]): string {
  const shown = names.slice(0, namesShown);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${String(more)} more`;
  if (shown.length < 2) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) ?? ""}`;
}

export class LobbyScreen {
  private view: LobbyView | null = null;
  private you = "";
  private built = false;
  private lost = false;
  private readonly page = el("section", "ev-page lobby");
  private readonly head = el("header", "front-heading lobby-heading");
  private readonly status = el("p", "lobby-status");
  private readonly notice = el("p", "lobby-notice");
  private readonly grid = el("ol", "lobby-grid");
  private readonly link = el("code", "lobby-url");
  private readonly copyButton = button("lobby-copy", "Copy", () => {
    void this.copy();
  });
  private readonly qr = el("div", "lobby-qr");
  private readonly confirm = el("div", "lobby-confirm");
  private confirming = false;
  private readonly readyPrompt = prompt("↵", "Ready");
  private readonly startPrompt = prompt("S", "Start Race");
  private readonly leavePrompt = prompt("Esc", "Leave");
  private readonly micPrompt = micPrompt();
  private copyTimer = 0;

  constructor(
    private readonly screen: FrontScreen,
    private readonly card: () => HTMLElement,
    private readonly actions: LobbyActions,
  ) {
    this.link.dataset["lobby"] = "link";
    this.confirm.dataset["lobby"] = "confirm";
    this.confirm.hidden = true;
    this.copyButton.dataset["lobby"] = "copy";
    this.readyPrompt.dataset["lobby"] = "ready";
    this.startPrompt.dataset["lobby"] = "start";
    this.leavePrompt.dataset["lobby"] = "leave";
    this.readyPrompt.classList.add("primary");
    this.readyPrompt.addEventListener("click", () => {
      this.toggleReady();
    });
    this.startPrompt.addEventListener("click", () => {
      this.start();
    });
    this.leavePrompt.addEventListener("click", () => {
      this.leave();
    });
  }

  reset(): void {
    this.built = false;
  }

  connection(lost: boolean): void {
    this.lost = lost;
    this.notice.textContent = lost ? "Connection lost. Reconnecting…" : "";
  }

  get me(): LobbyDriver | undefined {
    return this.view?.members.find((member) => member.id === this.you);
  }

  get hosting(): boolean {
    return this.view?.hostId === this.you;
  }

  paint(view: LobbyView, you: string): void {
    this.view = view;
    this.you = you;
    if (!this.built) this.build(view);
    const racing = view.phase === "starting" && !view.racers.includes(you);
    markLobby(racing ? "racing" : view.phase === "lobby" ? "open" : "starting");
    this.page.dataset["phase"] = view.phase;
    this.paintHead(view, racing);
    this.paintGrid(view);
    this.paintFoot(view);
    if (this.confirming) this.askToStart(view);
  }

  private keys(): Keys {
    return {
      Enter: () => {
        if (this.confirming) this.confirmStart();
        else if (this.hosting) this.start();
        else this.toggleReady();
      },
      s: () => {
        this.start();
      },
      S: () => {
        this.start();
      },
      c: () => void this.copy(),
      C: () => void this.copy(),
      Escape: () => {
        if (this.confirming) this.closeConfirm();
        else this.leave();
      },
    };
  }

  private build(view: LobbyView): void {
    this.built = true;
    const url = raceAddress(view.code);
    this.link.textContent = url.replace(/^https?:\/\//, "");
    this.qr.innerHTML = renderSVG(url, { border: 2 });
    const invite = el("section", "lobby-invite");
    const words = el("div", "lobby-invite-words");
    const row = el("div", "lobby-link-row");
    row.append(this.link, this.copyButton);
    words.append(
      el("h2", "", "Invite drivers"),
      row,
      el("p", "", "Anyone who opens this link on a computer joins the lobby."),
    );
    invite.append(this.qr, words);
    const foot = el("footer", "front-foot lobby-foot");
    foot.append(
      this.readyPrompt,
      this.startPrompt,
      this.micPrompt,
      this.leavePrompt,
    );
    const shade = el("div", "ev-shade");
    const card = this.card();
    card.classList.add("lobby-card");
    this.page.replaceChildren(
      shade,
      this.head,
      this.status,
      this.notice,
      this.grid,
      invite,
      card,
      this.confirm,
    );
    this.page.dataset["code"] = view.code;
    this.screen.show(this.keys(), this.page, foot);
  }

  private paintHead(view: LobbyView, racing: boolean): void {
    const host = view.members.find((member) => member.id === view.hostId);
    const hostName = host ? fullName(host) : "The host";
    const track =
      tracks.find((each) => each.id === view.settings.track)?.label ?? "";
    const count = `${String(view.members.length)} of ${String(view.capacity)} drivers`;
    this.head.replaceChildren(
      el(
        "span",
        "front-tag",
        racing ? "Race in progress" : "Multiplayer Lobby",
      ),
      el(
        "h1",
        "",
        racing ? "Waiting for the next race" : track.replace(/ Circuit$/, ""),
      ),
      el(
        "p",
        "",
        racing
          ? `${hostName}'s race is under way at ${track}. You'll line up when it finishes.`
          : `Hosted by ${hostName} · ${count}`,
      ),
    );
    if (!racing) {
      const format = el("p", "lobby-format", formatShort(view.members.length));
      format.dataset["lobby"] = "format";
      this.head.append(format);
    }
    this.status.textContent = racing ? "" : this.readiness(view, hostName);
  }

  private readiness(view: LobbyView, hostName: string): string {
    if (view.phase !== "lobby") return "The race is starting";
    const ready = startingLine(view).length;
    const total = view.members.length;
    const counted = `${String(ready)} of ${String(total)} drivers ready`;
    if (this.hosting) return this.hostReadiness(view, counted, total);
    if (this.me?.ready !== true)
      return `${counted}. Press Enter when you're ready.`;
    return ready === total
      ? `Everyone is ready. Waiting for ${hostName} to start.`
      : `${counted}. ${hostName} can start the race any time.`;
  }

  private hostReadiness(
    view: LobbyView,
    counted: string,
    total: number,
  ): string {
    if (total < 2) return "Share the link. You need at least one more driver.";
    if (!canStart(view))
      return `${counted}. You can start once another driver is ready.`;
    return startingLine(view).length === total
      ? "Everyone is ready. Press S to start the race."
      : `${counted}. Press S to start now, or wait for the rest.`;
  }

  private paintGrid(view: LobbyView): void {
    const slots = Array.from({ length: view.capacity }, (_, index) => {
      const driver = view.members[index];
      return driver ? this.slot(driver, index, view) : this.openSlot(index);
    });
    this.grid.replaceChildren(...slots);
  }

  private slot(driver: LobbyDriver, index: number, view: LobbyView) {
    const team = teamOf(driver.team);
    const row = el("li", "lobby-slot");
    row.dataset["driver"] = driver.id;
    row.dataset["ready"] = String(isReady(driver, view));
    row.dataset["connected"] = String(driver.connected);
    row.dataset["host"] = String(driver.id === view.hostId);
    row.classList.toggle("you", driver.id === this.you);
    const flag = el("img", "flag");
    flag.src = flagUrl(driver.nationality);
    flag.alt = countryName(driver.nationality);
    const name = el("span", "lobby-name");
    name.append(el("span", "", driver.firstName), el("b", "", driver.lastName));
    const teamBox = el("span", "lobby-team");
    if (driver.team === "") teamBox.append(el("span", "", "No team"));
    else
      teamBox.append(teamLogo(team.id, team.brand), el("span", "", team.name));
    const badges = el("span", "lobby-badges");
    if (driver.id === view.hostId) badges.append(el("i", "lobby-host", "Host"));
    if (driver.id === this.you) badges.append(el("i", "lobby-you", "You"));
    const label = stateText(driver, view);
    const state = el("span", "lobby-state", label);
    state.dataset["state"] = label.toLowerCase().replace(" ", "-");
    row.append(
      el("span", "lobby-pos", `P${String(index + 1)}`),
      el("b", "lobby-number", String(driver.number)),
      flag,
      name,
      teamBox,
      badges,
      state,
      voiceMark(driver.id),
    );
    paintVoiceMarks(row);
    return row;
  }

  private openSlot(index: number): HTMLElement {
    const row = el("li", "lobby-slot open");
    row.append(
      el("span", "lobby-pos", `P${String(index + 1)}`),
      el("span", "lobby-name", "Open seat"),
    );
    return row;
  }

  private paintFoot(view: LobbyView): void {
    const lobby = view.phase === "lobby";
    const ready = this.me?.ready === true;
    this.readyPrompt.hidden = !lobby || this.hosting;
    this.startPrompt.classList.toggle("primary", this.hosting);
    this.readyPrompt.lastElementChild?.replaceChildren(
      ready ? "Not Ready" : "Ready",
    );
    this.readyPrompt.dataset["ready"] = String(ready);
    this.startPrompt.hidden = !this.hosting || !lobby;
    this.startPrompt.classList.toggle("disabled", !canStart(view));
    this.startPrompt.setAttribute("aria-disabled", String(!canStart(view)));
    this.leavePrompt.lastElementChild?.replaceChildren(
      !lobby && this.hosting ? "Back to Lobby" : "Leave",
    );
  }

  private toggleReady(): void {
    if (this.view?.phase !== "lobby" || this.lost) return;
    this.actions.ready(this.me?.ready !== true);
  }

  private start(): void {
    const view = this.view;
    if (!view || !this.hosting || !canStart(view) || this.lost) return;
    if (startingLine(view).length === view.members.length) {
      this.actions.start();
      return;
    }
    this.confirming = true;
    this.askToStart(view);
  }

  private askToStart(view: LobbyView): void {
    const line = startingLine(view);
    const left = view.members.filter((member) => !line.includes(member.id));
    if (!this.hosting || !canStart(view) || left.length === 0) {
      this.closeConfirm();
      return;
    }
    const racing = line.length;
    const title = `Only ${String(racing)} of ${String(view.members.length)} drivers are ready`;
    const who = nameList(left.map(fullName));
    const verb = left.length === 1 ? "isn't" : "aren't";
    const go = prompt("↵", "Start Race");
    go.classList.add("primary");
    go.dataset["lobby"] = "confirm-start";
    go.addEventListener("click", () => {
      this.confirmStart();
    });
    const wait = prompt("Esc", "Wait");
    wait.dataset["lobby"] = "confirm-wait";
    wait.addEventListener("click", () => {
      this.closeConfirm();
    });
    const actions = el("div", "lobby-confirm-actions");
    actions.append(go, wait);
    const box = el("section", "lobby-confirm-card");
    box.append(
      el("h2", "", title),
      el(
        "p",
        "",
        `${who} ${verb} ready. If you start now, they sit this race out and wait in the lobby for the next one.`,
      ),
      el(
        "p",
        "lobby-confirm-format",
        `${String(racing)} drivers race · ${formatShort(racing)}`,
      ),
      actions,
    );
    this.confirm.replaceChildren(box);
    this.confirm.hidden = false;
  }

  private confirmStart(): void {
    const view = this.view;
    this.closeConfirm();
    if (view && this.hosting && canStart(view)) this.actions.start();
  }

  private closeConfirm(): void {
    this.confirming = false;
    this.confirm.hidden = true;
    this.confirm.replaceChildren();
  }

  private leave(): void {
    if (this.view?.phase !== "lobby" && this.hosting) this.actions.finish();
    else this.actions.leave();
  }

  private async copy(): Promise<void> {
    if (!this.view) return;
    const url = raceAddress(this.view.code);
    const copied = await navigator.clipboard.writeText(url).then(
      () => true,
      () => false,
    );
    if (!copied) getSelection()?.selectAllChildren(this.link);
    this.copyButton.textContent = copied ? "Copied" : "Press Ctrl+C";
    window.clearTimeout(this.copyTimer);
    this.copyTimer = window.setTimeout(() => {
      this.copyButton.textContent = "Copy";
    }, copiedFor);
  }
}
