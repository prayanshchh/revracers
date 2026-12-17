import { el } from "./dom.ts";
import { keyBindings } from "./key-bindings.ts";
import { teamLogo } from "./team-logos.ts";
import { voiceChat, type VoiceLine, type VoiceState } from "./voice-chat.ts";

export interface VoiceName {
  id: string;
  name: string;
  team: string;
  colour: string;
}

const speaker =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="cone" d="M3 9.5h4l5.5-4.5v14L7 14.5H3z"/><path class="wave" d="M15.5 9a4 4 0 0 1 0 6"/><path class="wave far" d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const mic =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="cone" x="9" y="2.5" width="6" height="11.5" rx="3"/><path class="stand" d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21.5"/><path class="cross" d="M4 3.5 20 19.5"/></svg>';

let started = false;
let names: VoiceName[] = [];
let list: HTMLElement | null = null;

function surname(name: string): string {
  return (name.trim().split(/\s+/).at(-1) ?? name).toUpperCase();
}

function muteKey(): string {
  return keyBindings.labels("voiceMute")[0] ?? "";
}

function typing(event: KeyboardEvent): boolean {
  const target = event.target;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

const onKey = (event: KeyboardEvent): void => {
  if (!keyBindings.has("voiceMute", event.code) || typing(event)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type === "keydown" && !event.repeat) voiceChat().toggleMute();
};

function markState(id: string, state: VoiceState): string {
  if (id === state.you) {
    if (state.mic !== "live") return state.mic === "denied" ? "off" : "idle";
    if (state.muted) return "muted";
  } else if (!state.linked.has(id)) return "none";
  return state.speaking.has(id) ? "talking" : "idle";
}

export function paintVoiceMarks(root: ParentNode): void {
  const state = voiceChat().state;
  root.querySelectorAll<HTMLElement>("[data-voice]").forEach((mark) => {
    const id = mark.dataset["voice"] ?? "";
    const own = id === state.you;
    if (mark.dataset["own"] !== String(own)) {
      mark.dataset["own"] = String(own);
      mark.innerHTML = own ? mic : speaker;
    }
    mark.dataset["state"] = markState(id, state);
  });
}

export function voiceMark(id: string): HTMLElement {
  const mark = el("span", "voice-mark");
  mark.dataset["voice"] = id;
  return mark;
}

function pill(name: VoiceName): HTMLElement {
  const row = el("div", "voice-pill");
  row.dataset["voiceTalking"] = name.id;
  const icon = el("i", "voice-icon");
  icon.innerHTML = speaker;
  const logo = el("i", "voice-logo");
  logo.append(teamLogo(name.team, name.colour));
  row.append(icon, logo, el("b", "", surname(name.name)));
  return row;
}

function mutedPill(): HTMLElement {
  const row = el("div", "voice-pill muted");
  row.dataset["voiceMuted"] = "";
  const icon = el("i", "voice-icon");
  icon.innerHTML = mic;
  row.append(icon, el("b", "", "Mic Muted"));
  const key = muteKey();
  if (key) row.append(el("kbd", "", key));
  row.addEventListener("click", () => {
    voiceChat().toggleMute();
  });
  return row;
}

function paintList(state: VoiceState): void {
  if (!list) return;
  const rows = names
    .filter((name) => state.speaking.has(name.id))
    .map((name) => pill(name));
  if (state.mic === "live" && state.muted) rows.push(mutedPill());
  list.replaceChildren(...rows);
}

function paint(state: VoiceState): void {
  paintVoiceMarks(document);
  paintList(state);
}

export function joinVoice(line: VoiceLine, roster: Iterable<string>): void {
  voiceChat().join(line, roster);
  if (started) return;
  started = true;
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  voiceChat().subscribe(paint);
}

export function voiceRoster(roster: Iterable<string>): void {
  voiceChat().roster(roster);
}

export function showVoiceList(drivers: VoiceName[]): void {
  names = drivers;
  if (!list) {
    list = el("div", "voice-list");
    list.dataset["voiceList"] = "";
    document.body.append(list);
  }
  paintList(voiceChat().state);
}

export function micPrompt(): HTMLElement {
  const box = el("span", "prompt voice-prompt");
  box.dataset["voicePrompt"] = "";
  const glyph = el("i", "btn-glyph", muteKey());
  const label = el("span", "", "Mute Mic");
  box.append(glyph, label);
  box.addEventListener("click", () => {
    voiceChat().toggleMute();
  });
  voiceChat().subscribe((state) => {
    box.hidden = state.mic !== "live";
    glyph.textContent = muteKey();
    label.textContent = state.muted ? "Unmute Mic" : "Mute Mic";
  });
  return box;
}
