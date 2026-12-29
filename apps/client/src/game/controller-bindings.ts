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

export const extraInputs = [
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
  "E6",
  "E7",
  "E8",
] as const;

export type ControllerInput =
  | (typeof buttonInputs)[number]
  | (typeof stickInputs)[number]
  | (typeof extraInputs)[number];

export const controllerInputs: readonly ControllerInput[] = [
  ...buttonInputs,
  ...stickInputs,
  ...extraInputs,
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
  E1: "Extra 1",
  E2: "Extra 2",
  E3: "Extra 3",
  E4: "Extra 4",
  E5: "Extra 5",
  E6: "Extra 6",
  E7: "Extra 7",
  E8: "Extra 8",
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

type DefaultInputs = Readonly<
  Partial<Record<ControllerAction, ControllerInput>>
>;

const defaultInputs: DefaultInputs = {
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

const wheelInputs: DefaultInputs = {
  accelerate: "RT",
  brake: "LT",
  steerLeft: "LS-Left",
  steerRight: "LS-Right",
  gearUp: "RB",
  gearDown: "LB",
  straightMode: "Y",
  boost: "A",
  pitStop: "RB",
  camera: "X",
  replay: "View",
  mfd: "B",
  tower: "RSB",
  ersMode: "Up",
  fuelMix: "Down",
  brakeBiasDown: "Left",
  brakeBiasUp: "Right",
  differentialDown: "E4",
  differentialUp: "E3",
  wingChange: "E1",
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

export function defaultControllerBindings(
  profile: BindingProfile = padProfile,
): ControllerBindings {
  return Object.fromEntries(
    controllerControls.map((c) => [c.id, profile.inputs[c.id] ?? null]),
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
  names: (input: ControllerInput) => string = inputLabel,
): string {
  const tokens = new Map<string, string>();
  for (const action of actions) {
    const input = onPad(action) ? bindings[action] : null;
    if (input === null) continue;
    const [token, arrow] = directionHints[input] ?? [names(input), ""];
    const had = tokens.get(token) ?? "";
    tokens.set(token, had.includes(arrow) ? had : had + arrow);
  }
  return [...tokens].map(([token, arrows]) => token + arrows).join(" ");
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

export const wheelRows = [
  {
    id: "steerRotation",
    label: "Steering Rotation",
    info: "How far you turn the wheel from full left to full right. A Formula car uses about 360 degrees. Lower values steer more for the same movement.",
    min: 180,
    max: 1080,
    step: 10,
    base: 360,
  },
  {
    id: "wheelRange",
    label: "Wheel Range",
    info: "The rotation your wheel is set to in its own software. Most Logitech wheels use 900 degrees and most Thrustmaster wheels 1080.",
    min: 180,
    max: 1080,
    step: 10,
    base: 900,
  },
  {
    id: "steerDeadzone",
    label: "Steering Deadzone",
    info: "How far the wheel turns before the car steers. Raise it only if the wheel has play around the centre.",
    min: 0,
    max: 20,
    step: 1,
    base: 0,
  },
  {
    id: "steerLinearity",
    label: "Steering Linearity",
    info: "0 steers in direct proportion to the wheel, like a real car. Higher values make the centre calmer.",
    min: 0,
    max: 100,
    step: 5,
    base: 0,
  },
  {
    id: "throttleDeadzone",
    label: "Throttle Deadzone",
    info: "How far the pedal moves before the throttle opens.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "throttleSaturation",
    label: "Throttle Saturation",
    info: "How much of the pedal's last travel already counts as full throttle.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "brakeDeadzone",
    label: "Brake Deadzone",
    info: "How far the pedal moves before the brakes bite.",
    min: 0,
    max: 50,
    step: 1,
    base: 3,
  },
  {
    id: "brakeSaturation",
    label: "Brake Saturation",
    info: "How much of the pedal's last travel already counts as full braking. Raise it if the brake pedal is too stiff to press all the way.",
    min: 0,
    max: 80,
    step: 1,
    base: 5,
  },
  {
    id: "steerWeight",
    label: "Steering Weight",
    info: "How hard the wheel pulls back to the centre. It gets heavier with speed and goes light when the front tyres slide.",
    min: 0,
    max: 100,
    step: 5,
    base: 50,
  },
  {
    id: "vibration",
    label: "Road Feel",
    info: "How hard the wheel shakes over kerbs, grass and in crashes. 0 turns it off.",
    min: 0,
    max: 100,
    step: 5,
    base: 50,
  },
] as const;

export type TuningRow =
  (typeof tuningRows)[number] | (typeof wheelRows)[number];
export type TuningId = TuningRow["id"];
export type Tuning = Record<TuningId, number>;

interface BindingProfile {
  key: string;
  inputs: DefaultInputs;
  rows: readonly TuningRow[];
}

const padProfile: BindingProfile = {
  key: "revracers.controller",
  inputs: defaultInputs,
  rows: tuningRows,
};

export const wheelProfile: BindingProfile = {
  key: "revracers.wheel",
  inputs: wheelInputs,
  rows: wheelRows,
};

export function defaultTuning(profile: BindingProfile = padProfile): Tuning {
  return Object.fromEntries(
    [...wheelRows, ...tuningRows, ...profile.rows].map((row) => [
      row.id,
      row.base,
    ]),
  ) as Tuning;
}

function clampTuning(
  profile: BindingProfile,
  id: TuningId,
  value: number,
): number {
  const row = profile.rows.find((r) => r.id === id);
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

export function readControllerSettings(
  raw: string | null,
  profile: BindingProfile = padProfile,
): ControllerSettings {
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
      result[c.id] = usable(c.id, profile.inputs[c.id] ?? null);
  const tuning = defaultTuning(profile);
  const savedTuning = record(stored["tuning"]);
  for (const row of profile.rows) {
    const value = savedTuning[row.id];
    if (typeof value === "number")
      tuning[row.id] = clampTuning(profile, row.id, value);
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

export class ControllerBindingStore {
  private settings: ControllerSettings;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly profile: BindingProfile = padProfile) {
    this.settings = readControllerSettings(loadText(profile.key), profile);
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
    const next = clampTuning(this.profile, id, value);
    if (next === this.settings.tuning[id]) return;
    this.settings = {
      ...this.settings,
      tuning: { ...this.settings.tuning, [id]: next },
    };
    this.save();
  }

  reset(): void {
    this.settings = {
      bindings: defaultControllerBindings(this.profile),
      tuning: defaultTuning(this.profile),
    };
    this.save();
  }

  actions(input: ControllerInput): ControllerAction[] {
    return actionsOnInput(this.settings.bindings, input);
  }

  label(
    action: ControlAction,
    names: (input: ControllerInput) => string = inputLabel,
  ): string {
    if (!onPad(action)) return "Unassigned";
    const input = this.settings.bindings[action];
    return input === null ? "Unassigned" : names(input);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private save(): void {
    saveText(this.profile.key, writeControllerSettings(this.settings));
    for (const listener of this.listeners) listener();
  }
}

export const controllerBindings = new ControllerBindingStore();
export const wheelBindings = new ControllerBindingStore(wheelProfile);
