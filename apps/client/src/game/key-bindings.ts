export const controlGroups = [
  { id: "driving", label: "Driving Controls" },
  { id: "view", label: "Cameras, Replays & Screens" },
  { id: "mfd", label: "MFD Shortcuts" },
] as const;

type GroupId = (typeof controlGroups)[number]["id"];

interface ActionSpec {
  label: string;
  group: GroupId;
  keys: readonly (string | null)[];
  info: string;
  required?: boolean;
}

const specs = {
  accelerate: {
    label: "Accelerate",
    group: "driving",
    keys: ["KeyW", "ArrowUp"],
    info: "Hold to open the throttle.",
    required: true,
  },
  brake: {
    label: "Brake/Reverse",
    group: "driving",
    keys: ["KeyS", "ArrowDown"],
    info: "Hold to brake. Keep holding when stopped to reverse.",
    required: true,
  },
  steerLeft: {
    label: "Steer Left",
    group: "driving",
    keys: ["KeyA", "ArrowLeft"],
    info: "Hold to turn the wheel left.",
    required: true,
  },
  steerRight: {
    label: "Steer Right",
    group: "driving",
    keys: ["KeyD", "ArrowRight"],
    info: "Hold to turn the wheel right.",
    required: true,
  },
  gearUp: {
    label: "Gear Up",
    group: "driving",
    keys: ["Space", "KeyE"],
    info: "Shift up a gear with the manual gearbox. Can share a key with Manual Pit Stop.",
  },
  gearDown: {
    label: "Gear Down",
    group: "driving",
    keys: ["ShiftLeft", "KeyQ"],
    info: "Shift down a gear with the manual gearbox.",
  },
  straightMode: {
    label: "Activate S Mode",
    group: "driving",
    keys: ["KeyF", null],
    info: "Arms the low-drag wing for the next Straight Mode zone.",
  },
  boost: {
    label: "Overtake/Boost",
    group: "driving",
    keys: ["KeyM", "KeyB"],
    info: "Turns Boost on or off for extra electric power.",
  },
  pitStop: {
    label: "Manual Pit Stop",
    group: "driving",
    keys: ["Space", null],
    info: "Press as the turn-in counter reaches zero to steer into your pit box. Can share a key with Gear Up.",
  },
  camera: {
    label: "Next Camera",
    group: "view",
    keys: ["KeyC", null],
    info: "Steps through the car cameras.",
  },
  replay: {
    label: "Replay/Rewind",
    group: "view",
    keys: ["KeyX", "KeyR"],
    info: "Opens the instant replay, where you can take a flashback.",
  },
  photo: {
    label: "Photo Mode",
    group: "view",
    keys: ["KeyO", null],
    info: "Freezes the race and opens photo mode.",
  },
  mfd: {
    label: "MFD (Next Screen)",
    group: "view",
    keys: ["KeyY", "Numpad0"],
    info: "Shows the next screen of the multi-function display at the bottom right.",
  },
  tower: {
    label: "Timing Tower",
    group: "view",
    keys: ["Tab", null],
    info: "Opens or shrinks the timing tower.",
  },
  phone: {
    label: "Phone Controller",
    group: "view",
    keys: ["KeyP", null],
    info: "Shows the code to drive with your phone.",
  },
  voiceMute: {
    label: "Mute Microphone",
    group: "view",
    keys: ["KeyV", null],
    info: "Mutes or unmutes your microphone in multiplayer voice chat.",
  },
  ersMode: {
    label: "ERS Mode",
    group: "mfd",
    keys: ["KeyJ", null],
    info: "Steps to the next energy deployment mode.",
  },
  fuelMix: {
    label: "Fuel Mix",
    group: "mfd",
    keys: ["KeyG", null],
    info: "Steps to the next fuel mix.",
  },
  brakeBiasUp: {
    label: "Brake Bias Increase",
    group: "mfd",
    keys: ["BracketRight", null],
    info: "Moves brake balance one step towards the front.",
  },
  brakeBiasDown: {
    label: "Brake Bias Decrease",
    group: "mfd",
    keys: ["BracketLeft", null],
    info: "Moves brake balance one step towards the rear.",
  },
  differentialUp: {
    label: "Differential Increase",
    group: "mfd",
    keys: ["Period", null],
    info: "Locks the differential more on throttle.",
  },
  differentialDown: {
    label: "Differential Decrease",
    group: "mfd",
    keys: ["Comma", null],
    info: "Opens the differential on throttle.",
  },
  wingChange: {
    label: "Front Wing Change",
    group: "mfd",
    keys: ["KeyN", null],
    info: "Asks the crew to fit a new front wing at your next stop.",
  },
  tyreNext: {
    label: "Pit Tyres: Next",
    group: "mfd",
    keys: ["KeyT", null],
    info: "Steps through the tyres the crew will fit at your next stop.",
  },
  tyreSoft: {
    label: "Pit Tyres: Soft",
    group: "mfd",
    keys: ["Digit1", null],
    info: "Fits Softs at your next stop.",
  },
  tyreMedium: {
    label: "Pit Tyres: Medium",
    group: "mfd",
    keys: ["Digit2", null],
    info: "Fits Mediums at your next stop.",
  },
  tyreHard: {
    label: "Pit Tyres: Hard",
    group: "mfd",
    keys: ["Digit3", null],
    info: "Fits Hards at your next stop.",
  },
  tyreInter: {
    label: "Pit Tyres: Intermediate",
    group: "mfd",
    keys: ["Digit4", null],
    info: "Fits Intermediates at your next stop.",
  },
  tyreWet: {
    label: "Pit Tyres: Wet",
    group: "mfd",
    keys: ["Digit5", null],
    info: "Fits Full Wets at your next stop.",
  },
} as const satisfies Record<string, ActionSpec>;

export type ControlAction = keyof typeof specs;
export type Slot = 0 | 1;
type KeyPair = [string | null, string | null];
export type Bindings = Record<ControlAction, KeyPair>;

export interface Control extends ActionSpec {
  id: ControlAction;
}

export const controls: readonly Control[] = Object.entries(specs).map(
  ([id, spec]) => ({ ...spec, id: id as ControlAction }),
);

export const pitTyreActions: readonly ControlAction[] = [
  "tyreSoft",
  "tyreMedium",
  "tyreHard",
  "tyreInter",
  "tyreWet",
];

const sharing: readonly (readonly ControlAction[])[] = [["gearUp", "pitStop"]];

const reserved: Readonly<Record<string, string>> = {
  Escape: "Esc is kept for Pause.",
  MetaLeft: "The system key can't be used.",
  MetaRight: "The system key can't be used.",
  OSLeft: "The system key can't be used.",
  OSRight: "The system key can't be used.",
  ContextMenu: "The menu key can't be used.",
};

export const fixedControls = [
  { label: "Pause", keys: "Esc" },
  { label: "TV Cameras", keys: "F2–F11" },
] as const;

export function controlOf(action: ControlAction): Control {
  return { ...specs[action], id: action };
}

export function canShare(a: ControlAction, b: ControlAction): boolean {
  return sharing.some((pair) => pair.includes(a) && pair.includes(b));
}

export function defaultBindings(): Bindings {
  return Object.fromEntries(
    controls.map((c) => [c.id, [c.keys[0] ?? null, c.keys[1] ?? null]]),
  ) as Bindings;
}

function copy(bindings: Bindings): Bindings {
  return Object.fromEntries(
    controls.map((c) => [c.id, [...bindings[c.id]]]),
  ) as Bindings;
}

function storedPair(value: unknown): KeyPair | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const valid = value.every(
    (code) => code === null || (typeof code === "string" && code.length > 0),
  );
  return valid ? (value as KeyPair) : null;
}

function taken(
  bindings: Partial<Bindings>,
  action: ControlAction,
  code: string,
): boolean {
  return controls.some(
    (c) =>
      c.id !== action &&
      !canShare(c.id, action) &&
      bindings[c.id]?.includes(code) === true,
  );
}

function storedKeys(raw: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (!parsed || typeof parsed !== "object" || !("keys" in parsed)) return {};
    const { keys } = parsed;
    return keys && typeof keys === "object"
      ? (keys as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function usable(
  result: Partial<Bindings>,
  action: ControlAction,
  pair: readonly (string | null)[],
): KeyPair {
  const keep = (code: string | null | undefined) =>
    code != null && !reserved[code] && !taken(result, action, code)
      ? code
      : null;
  return [keep(pair[0]), keep(pair[1])];
}

export function readBindings(raw: string | null): Bindings {
  const stored = storedKeys(raw);
  const result: Partial<Bindings> = {};
  for (const c of controls) {
    const pair = storedPair(stored[c.id]);
    if (pair) result[c.id] = usable(result, c.id, pair);
  }
  for (const c of controls) result[c.id] ??= usable(result, c.id, c.keys);
  return result as Bindings;
}

export function writeBindings(bindings: Bindings): string {
  return JSON.stringify({ version: 1, keys: bindings });
}

export interface Moved {
  action: ControlAction;
  slot: Slot;
}

export type Assignment =
  | { ok: true; bindings: Bindings; moved: Moved[] }
  | { ok: false; reason: string };

export function assign(
  bindings: Bindings,
  action: ControlAction,
  slot: Slot,
  code: string,
): Assignment {
  const refused = reserved[code];
  if (refused) return { ok: false, reason: refused };
  const next = copy(bindings);
  const moved: Moved[] = [];
  for (const c of controls) {
    if (c.id === action || canShare(c.id, action)) continue;
    next[c.id].forEach((bound, i) => {
      if (bound !== code) return;
      next[c.id][i] = null;
      moved.push({ action: c.id, slot: i as Slot });
    });
  }
  const own = next[action];
  if (own[1 - slot] === code) own[1 - slot] = null;
  own[slot] = code;
  return { ok: true, bindings: next, moved };
}

export function unassign(
  bindings: Bindings,
  action: ControlAction,
  slot: Slot,
): Bindings {
  const next = copy(bindings);
  next[action][slot] = null;
  return next;
}

export function actionsOn(bindings: Bindings, code: string): ControlAction[] {
  return controls.filter((c) => bindings[c.id].includes(code)).map((c) => c.id);
}

export function unbound(bindings: Bindings): Control[] {
  return controls.filter(
    (c) => c.required === true && bindings[c.id].every((code) => code === null),
  );
}

const names: Readonly<Record<string, string>> = {
  Space: "Space",
  ShiftLeft: "Shift",
  ShiftRight: "Right Shift",
  ControlLeft: "Ctrl",
  ControlRight: "Right Ctrl",
  AltLeft: "Alt",
  AltRight: "Right Alt",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "Page Up",
  PageDown: "Page Down",
  CapsLock: "Caps Lock",
  Escape: "Esc",
  NumpadEnter: "Num Enter",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num −",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

const printable =
  /^(Key[A-Z]|Digit\d|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|Semicolon|Quote|Comma|Period|Slash)$/;

const patterns: readonly [RegExp, (match: string) => string][] = [
  [/^Key([A-Z])$/, (match) => match],
  [/^Digit(\d)$/, (match) => match],
  [/^Numpad(\d)$/, (match) => `Num ${match}`],
];

export function keyLabel(
  code: string,
  layout?: ReadonlyMap<string, string>,
): string {
  const typed = printable.test(code) ? layout?.get(code) : undefined;
  if (typed && typed.trim() !== "") return typed.toUpperCase();
  const named = names[code];
  if (named) return named;
  for (const [pattern, name] of patterns) {
    const match = pattern.exec(code)?.[1];
    if (match) return name(match);
  }
  return code;
}

export class HeldActions {
  private readonly held = new Map<ControlAction, Set<string>>();

  press(code: string, actions: readonly ControlAction[]): void {
    for (const action of actions) {
      const codes = this.held.get(action) ?? new Set<string>();
      this.held.set(action, codes);
      codes.add(code);
    }
  }

  lift(code: string): ControlAction[] {
    const released: ControlAction[] = [];
    for (const [action, codes] of this.held) {
      if (!codes.delete(code) || codes.size > 0) continue;
      this.held.delete(action);
      released.push(action);
    }
    return released;
  }

  releaseAll(): ControlAction[] {
    const released = [...this.held.keys()];
    this.held.clear();
    return released;
  }
}

const storageKey = "revracers.keys";

function storage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadText(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function saveText(key: string, text: string): void {
  try {
    storage()?.setItem(key, text);
  } catch {
    return;
  }
}

interface KeyboardLayoutApi {
  keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> };
}

export class KeyBindingStore {
  private bindings: Bindings;
  private layout: ReadonlyMap<string, string> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.bindings = readBindings(loadText(storageKey));
  }

  get current(): Readonly<Bindings> {
    return this.bindings;
  }

  replace(next: Bindings): void {
    this.bindings = copy(next);
    saveText(storageKey, writeBindings(this.bindings));
    this.notify();
  }

  reset(): void {
    this.replace(defaultBindings());
  }

  actions(code: string): ControlAction[] {
    return actionsOn(this.bindings, code);
  }

  has(action: ControlAction, code: string): boolean {
    return this.bindings[action].includes(code);
  }

  keyName(code: string): string {
    return keyLabel(code, this.layout);
  }

  labels(action: ControlAction): string[] {
    return this.bindings[action]
      .filter((code): code is string => code !== null)
      .map((code) => this.keyName(code));
  }

  label(action: ControlAction): string {
    return this.labels(action)[0] ?? "Unassigned";
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async readLayout(): Promise<void> {
    const api = (globalThis.navigator as KeyboardLayoutApi | undefined)
      ?.keyboard;
    if (!api?.getLayoutMap) return;
    try {
      this.layout = await api.getLayoutMap();
    } catch {
      return;
    }
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const keyBindings = new KeyBindingStore();
