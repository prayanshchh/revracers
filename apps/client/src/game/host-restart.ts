import type { RestartKind } from "../../../api/src/race-restart.ts";
import { el, prompt } from "./dom.ts";
import type { Notice } from "./stewards.ts";

const noteKey = "revracers-restarted";
const noticeSeconds = 8;

interface Ask {
  title: string;
  detail: string;
  label: string;
  notice: string;
}

const asks: Record<RestartKind, Ask> = {
  qualifying: {
    title: "Restart qualifying?",
    detail:
      "Every driver goes back to the garage, all lap times are wiped and qualifying starts again from the first session.",
    label: "Restart Qualifying",
    notice: "Qualifying restarted",
  },
  race: {
    title: "Restart the race?",
    detail:
      "Every driver goes back to their grid slot with fresh tyres, a full tank and no damage or penalties, and the race starts again from the lights.",
    label: "Restart Race",
    notice: "Race restarted",
  },
};

export class HostRestart {
  private readonly root = el("div", "host-restart");
  private kind: RestartKind | null = null;

  constructor(
    readonly hosting: boolean,
    private readonly ask: (kind: RestartKind) => void,
  ) {
    this.root.dataset["hostRestart"] = "root";
    this.root.hidden = true;
    if (!hosting) return;
    document.body.append(this.root);
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("keyup", this.onKey, true);
  }

  get open(): boolean {
    return this.kind !== null;
  }

  toggle(kind: RestartKind | null): void {
    if (this.kind) this.close();
    else if (kind && this.hosting) this.show(kind);
  }

  close(): void {
    this.kind = null;
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private show(kind: RestartKind): void {
    this.kind = kind;
    const text = asks[kind];
    const go = prompt("↵", text.label);
    go.classList.add("primary");
    go.dataset["hostRestart"] = "confirm";
    go.addEventListener("click", () => {
      this.confirm();
    });
    const stay = prompt("Esc", "Keep Driving");
    stay.dataset["hostRestart"] = "cancel";
    stay.addEventListener("click", () => {
      this.close();
    });
    const actions = el("div", "lobby-confirm-actions");
    actions.append(go, stay);
    const card = el("section", "lobby-confirm-card");
    card.append(el("h2", "", text.title), el("p", "", text.detail), actions);
    const stage = el("div", "stage");
    stage.append(card);
    this.root.replaceChildren(stage);
    this.root.hidden = false;
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (!this.kind) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type !== "keydown" || event.repeat) return;
    if (event.key === "Enter") this.confirm();
    else if (event.key === "Escape") this.close();
  };

  private confirm(): void {
    const kind = this.kind;
    this.close();
    if (kind) this.ask(kind);
  }
}

export function noteRestart(kind: RestartKind | null): void {
  if (kind) sessionStorage.setItem(noteKey, kind);
}

export function takeRestart(): RestartKind | null {
  const kind = sessionStorage.getItem(noteKey);
  sessionStorage.removeItem(noteKey);
  return kind === "qualifying" || kind === "race" ? kind : null;
}

export function restartNotice(kind: RestartKind): Notice {
  const what = kind === "race" ? "the race" : "qualifying";
  return {
    kind: "info",
    title: asks[kind].notice,
    detail: `The host restarted ${what} for everyone`,
    seconds: noticeSeconds,
  };
}
