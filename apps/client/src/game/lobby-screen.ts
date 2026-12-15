import { renderSVG } from "uqr";
import type { LobbyDriver, LobbyView } from "../../../api/src/lobby.ts";
import { button, el, prompt } from "./dom.ts";
import { countryName, flagUrl } from "./flags.ts";
import { formatShort } from "./qualifying-format.ts";
import type { FrontScreen } from "./race-event.ts";
import { raceAddress } from "./race-link.ts";
import { tracks } from "./settings.ts";
import { teamLogo } from "./team-logos.ts";
import { teamOf } from "./teams.ts";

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

function canStart(view: LobbyView): boolean {
  const present = view.members.filter((member) => member.connected);
  return (
    view.phase === "lobby" &&
    present.some((member) => member.id === view.hostId) &&
    present.every((member) => member.ready)
  );
}

function stateText(driver: LobbyDriver, view: LobbyView): string {
  const racing = view.phase === "starting" && view.racers.includes(driver.id);
  if (racing) return "Racing";
  if (!driver.connected) return "Reconnecting";
  if (view.phase === "starting") return "Waiting";
  return driver.ready ? "Ready" : "Not Ready";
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
  private readonly readyPrompt = prompt("↵", "Ready");
  private readonly startPrompt = prompt("S", "Start Race");
  private readonly leavePrompt = prompt("Esc", "Leave");
  private copyTimer = 0;

  constructor(
    private readonly screen: FrontScreen,
    private readonly card: () => HTMLElement,
    private readonly actions: LobbyActions,
  ) {
    this.link.dataset["lobby"] = "link";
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
  }

  private keys(): Keys {
    return {
      Enter: () => {
        this.toggleReady();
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
        this.leave();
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
    foot.append(this.readyPrompt, this.startPrompt, this.leavePrompt);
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
    const present = view.members.filter((member) => member.connected);
    const ready = present.filter((member) => member.ready).length;
    if (view.phase !== "lobby") return "The race is starting";
    if (!canStart(view))
      return `${String(ready)} of ${String(present.length)} drivers ready`;
    return this.hosting
      ? "Everyone is ready. Press S to start the race."
      : `Everyone is ready. Waiting for ${hostName} to start.`;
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
    row.dataset["ready"] = String(driver.ready);
    row.dataset["connected"] = String(driver.connected);
    row.dataset["host"] = String(driver.id === view.hostId);
    row.classList.toggle("you", driver.id === this.you);
    const flag = el("img", "flag");
    flag.src = flagUrl(driver.nationality);
    flag.alt = countryName(driver.nationality);
    const name = el("span", "lobby-name");
    name.append(el("span", "", driver.firstName), el("b", "", driver.lastName));
    const teamBox = el("span", "lobby-team");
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
    );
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
    this.readyPrompt.hidden = !lobby;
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
    if (this.view && this.hosting && canStart(this.view)) this.actions.start();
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
