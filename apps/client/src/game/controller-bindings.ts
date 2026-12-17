import {
  canShare,
  type Control,
  type ControlAction,
  controls,
  loadText,
  saveText,
} from "./key-bindings.ts";

const buttonInputs = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "View",
  "Menu",
  "LSB",
  "RSB",
  "Up",
  "Down",
  "Left",
  "Right",
] as const;

const stickInputs = [
  "LS-Left",
  "LS-Right",
  "LS-Up",
  "LS-Down",
  "RS-Left",
  "RS-Right",
  "RS-Up",
  "RS-Down",
] as const;

export type ControllerInput =
  (typeof buttonInputs)[number] | (typeof stickInputs)[number];

export const controllerInputs: readonly ControllerInput[] = [
  ...buttonInputs,
  ...stickInputs,
];

const sticks: Readonly<
  Record<(typeof stickInputs)[number], [axis: number, sign: number]>
> = {
  "LS-Left": [0, -1],
  "LS-Right": [0, 1],
  "LS-Up": [1, -1],
  "LS-Down": [1, 1],
  "RS-Left": [2, -1],
  "RS-Right": [2, 1],
  "RS-Up": [3, -1],
  "RS-Down": [3, 1],
};

interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value: number;
}

export interface GamepadLike {
  readonly id: string;
  readonly index: number;
  readonly mapping: string;
  readonly connected: boolean;
  readonly buttons: readonly GamepadButtonLike[];
  readonly axes: readonly number[];
}

export function stickDirection(
  input: ControllerInput,
): readonly [axis: number, sign: number] | null {
  return input in sticks ? sticks[input as keyof typeof sticks] : null;
}

export function inputValue(pad: GamepadLike, input: ControllerInput): number {
  const stick = stickDirection(input);
  if (stick) {
    const value = (pad.axes[stick[0]] ?? 0) * stick[1];
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  }
  const button = pad.buttons[controllerInputs.indexOf(input)];
  if (!button) return 0;
  const value = Number.isFinite(button.value) ? button.value : 0;
  if (value > 0) return Math.min(1, value);
  return button.pressed ? 1 : 0;
}

const inputNames: Readonly<Record<ControllerInput, string>> = {
  A: "A",
  B: "B",
  X: "X",
  Y: "Y",
  LB: "LB",
  RB: "RB",
  LT: "LT",
  RT: "RT",
  View: "View",
  Menu: "Menu",
  LSB: "LSB",
  RSB: "RSB",
  Up: "D-pad ↑",
  Down: "D-pad ↓",
  Left: "D-pad ←",
  Right: "D-pad →",
  "LS-Left": "LS ←",
  "LS-Right": "LS →",
  "LS-Up": "LS ↑",
  "LS-Down": "LS ↓",
  "RS-Left": "RS ←",
  "RS-Right": "RS →",
  "RS-Up": "RS ↑",
  "RS-Down": "RS ↓",
};

export function inputLabel(input: ControllerInput): string {
  return inputNames[input];
}

export function isControllerInput(value: unknown): value is ControllerInput {
  return (
    typeof value === "string" &&
    (controllerInputs as readonly string[]).includes(value)
  );
}

export type ControllerAction = Exclude<ControlAction, "phone" | "voiceMute">;

function onPad(action: ControlAction): action is ControllerAction {
  return action !== "phone" && action !== "voiceMute";
}

export const controllerControls: readonly (Control & {
  id: ControllerAction;
})[] = controls.filter((c): c is Control & { id: ControllerAction } =>
  onPad(c.id),
);

export const analogActions: readonly ControllerAction[] = [
  "accelerate",
  "brake",
  "steerLeft",
  "steerRight",
];

const defaultInputs: Readonly<
  Partial<Record<ControllerAction, ControllerInput>>
> = {
  accelerate: "RT",
  brake: "LT",
  steerLeft: "LS-Left",
  steerRight: "LS-Right",
  gearUp: "A",
  gearDown: "X",
  straightMode: "Y",
  boost: "LB",
  pitStop: "A",
  camera: "RB",
  replay: "View",
  mfd: "B",
  tower: "RSB",
  ersMode: "Up",
  fuelMix: "Down",
  brakeBiasDown: "Left",
  brakeBiasUp: "Right",
  differentialDown: "RS-Left",
  differentialUp: "RS-Right",
  wingChange: "RS-Down",
  tyreNext: "LSB",
};

export const pauseInput: ControllerInput = "Menu";

const reserved: Readonly<Partial<Record<ControllerInput, string>>> = {
  Menu: "Menu is kept for Pause.",
};

export type ControllerBindings = Record<
  ControllerAction,
  ControllerInput | null
>;

export function defaultControllerBindings(): ControllerBindings {
  return Object.fromEntries(
    controllerControls.map((c) => [c.id, defaultInputs[c.id] ?? null]),
  ) as ControllerBindings;
}

function clash(
  bindings: Partial<ControllerBindings>,
  action: ControllerAction,
  input: ControllerInput,
): boolean {
  return controllerControls.some(
    (c) =>
      c.id !== action && !canShare(c.id, action) && bindings[c.id] === input,
  );
}

export type ControllerAssignment =
  | { ok: true; bindings: ControllerBindings; moved: ControllerAction[] }
  | { ok: false; reason: string };

export function assignInput(
  bindings: ControllerBindings,
  action: ControllerAction,
  input: ControllerInput,
): ControllerAssignment {
  const refused = reserved[input];
  if (refused) return { ok: false, reason: refused };
  const next = { ...bindings };
  const moved: ControllerAction[] = [];
  for (const c of controllerControls) {
    if (c.id === action || canShare(c.id, action) || next[c.id] !== input)
      continue;
    next[c.id] = null;
    moved.push(c.id);
  }
  next[action] = input;
  return { ok: true, bindings: next, moved };
}

export function clearInput(
  bindings: ControllerBindings,
  action: ControllerAction,
): ControllerBindings {
  return { ...bindings, [action]: null };
}

function actionsOnInput(
  bindings: ControllerBindings,
  input: ControllerInput,
): ControllerAction[] {
  return controllerControls
    .filter((c) => bindings[c.id] === input)
    .map((c) => c.id);
}

const directionHints: Readonly<
  Partial<Record<ControllerInput, [family: string, arrow: string]>>
> = {
  Up: ["D", "↑"],
  Down: ["D", "↓"],
  Left: ["D", "←"],
  Right: ["D", "→"],
  "LS-Left": ["LS", "←"],
  "LS-Right": ["LS", "→"],
  "LS-Up": ["LS", "↑"],
  "LS-Down": ["LS", "↓"],
  "RS-Left": ["RS", "←"],
  "RS-Right": ["RS", "→"],
  "RS-Up": ["RS", "↑"],
  "RS-Down": ["RS", "↓"],
};

export function padHint(
  bindings: ControllerBindings,
  actions: readonly ControlAction[],
): string {
  const tokens: string[] = [];
  const arrows = new Map<string, string>();
  for (const action of actions) {
    const input = onPad(action) ? bindings[action] : null;
    if (input === null) continue;
    const direction = directionHints[input];
    const token = direction?.[0] ?? inputLabel(input);
    if (!tokens.includes(token)) tokens.push(token);
    if (!direction) continue;
    const had = arrows.get(token) ?? "";
    if (!had.includes(direction[1])) arrows.set(token, had + direction[1]);
  }
  return tokens.map((token) => token + (arrows.get(token) ?? "")).join(" ");
}

export function unboundActions(bindings: ControllerBindings): Control[] {
  return controllerControls.filter(
    (c) => c.required === true && bindings[c.id] === null,
  );
}

export const tuningRows = [
  {
    id: "steerDeadzone",
    label: "Steering Deadzone",
    info: "How far the stick moves before the wheels turn. Raise it if the car drifts to one side on its own.",
    min: 0,
    max: 50,
    step: 1,
    base: 8,
  },
  {
    id: "steerLinearity",
    label: "Steering Linearity",
    info: "Higher values make small stick movements gentler, so the car is calmer around the centre.",
    min: 0,
    max: 100,
    step: 5,
    base: 0,
  },
  {
    id: "steerSaturation",
    label: "Steering Saturation",
    info: "How much of the stick's outer travel already counts as full steering.",
    min: 0,
    max: 50,
    step: 1,
    base: 5,
  },
  {
    id: "throttleDeadzone",
    label: "Throttle Deadzone",
    info: "How far the trigger moves before the throttle opens.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "throttleSaturation",
    label: "Throttle Saturation",
    info: "How much of the trigger's last travel already counts as full throttle.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "brakeDeadzone",
    label: "Brake Deadzone",
    info: "How far the trigger moves before the brakes bite.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "brakeSaturation",
    label: "Brake Saturation",
    info: "How much of the trigger's last travel already counts as full braking.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "vibration",
    label: "Vibration Strength",
    info: "How hard the controller shakes over kerbs, grass and in crashes. 0 turns vibration off.",
    min: 0,
    max: 100,
    step: 5,
    base: 70,
  },
] as const;

export type TuningId = (typeof tuningRows)[number]["id"];
export type Tuning = Record<TuningId, number>;

export function defaultTuning(): Tuning {
  return Object.fromEntries(
    tuningRows.map((row) => [row.id, row.base]),
  ) as Tuning;
}

function clampTuning(id: TuningId, value: number): number {
  const row = tuningRows.find((r) => r.id === id);
  if (!row || !Number.isFinite(value)) return row?.base ?? 0;
  const stepped = Math.round(value / row.step) * row.step;
  return Math.min(row.max, Math.max(row.min, stepped));
}

export function shaped(
  raw: number,
  deadzone: number,
  saturation: number,
  linearity = 0,
): number {
  const amount = Math.min(1, Math.abs(raw));
  const start = deadzone / 100;
  const end = Math.max(start + 0.01, 1 - saturation / 100);
  const t = Math.min(1, Math.max(0, (amount - start) / (end - start)));
  if (t === 0) return 0;
  return Math.sign(raw) * t ** (1 + linearity / 50);
}

export interface ControllerSettings {
  bindings: ControllerBindings;
  tuning: Tuning;
}

function parsed(raw: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function storedInput(value: unknown): ControllerInput | null | undefined {
  if (value === null) return null;
  return isControllerInput(value) && !reserved[value] ? value : undefined;
}

export function readControllerSettings(raw: string | null): ControllerSettings {
  const stored = parsed(raw);
  const buttons = record(stored["buttons"]);
  const result: Partial<ControllerBindings> = {};
  const usable = (action: ControllerAction, input: ControllerInput | null) =>
    input !== null && clash(result, action, input) ? null : input;
  for (const c of controllerControls) {
    const input = storedInput(buttons[c.id]);
    if (input !== undefined) result[c.id] = usable(c.id, input);
  }
  for (const c of controllerControls)
    if (!(c.id in result))
      result[c.id] = usable(c.id, defaultInputs[c.id] ?? null);
  const tuning = defaultTuning();
  const savedTuning = record(stored["tuning"]);
  for (const row of tuningRows) {
    const value = savedTuning[row.id];
    if (typeof value === "number") tuning[row.id] = clampTuning(row.id, value);
  }
  return { bindings: result as ControllerBindings, tuning };
}

export function writeControllerSettings(settings: ControllerSettings): string {
  return JSON.stringify({
    version: 1,
    buttons: settings.bindings,
    tuning: settings.tuning,
  });
}

const storageKey = "revracers.controller";

export class ControllerBindingStore {
  private settings: ControllerSettings;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.settings = readControllerSettings(loadText(storageKey));
  }

  get current(): Readonly<ControllerBindings> {
    return this.settings.bindings;
  }

  get tuning(): Readonly<Tuning> {
    return this.settings.tuning;
  }

  replace(bindings: ControllerBindings): void {
    this.settings = { ...this.settings, bindings: { ...bindings } };
    this.save();
  }

  tune(id: TuningId, value: number): void {
    const next = clampTuning(id, value);
    if (next === this.settings.tuning[id]) return;
    this.settings = {
      ...this.settings,
      tuning: { ...this.settings.tuning, [id]: next },
    };
    this.save();
  }

  reset(): void {
    this.settings = {
      bindings: defaultControllerBindings(),
      tuning: defaultTuning(),
    };
    this.save();
  }

  actions(input: ControllerInput): ControllerAction[] {
    return actionsOnInput(this.settings.bindings, input);
  }

  label(action: ControlAction): string {
    if (!onPad(action)) return "Unassigned";
    const input = this.settings.bindings[action];
    return input === null ? "Unassigned" : inputLabel(input);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private save(): void {
    saveText(storageKey, writeControllerSettings(this.settings));
    for (const listener of this.listeners) listener();
  }
}

export const controllerBindings = new ControllerBindingStore();
