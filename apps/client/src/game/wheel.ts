import type { ControllerInput, GamepadLike } from "./controller-bindings.ts";
import { controllerInputs, inputLabel } from "./controller-bindings.ts";
import { loadText, saveText } from "./key-bindings.ts";
import type { Notice } from "./stewards.ts";

const storageKey = "revracers.wheels";
const usageAxes = 9;
const hatAxis = 9;
const hatStep = 2 / 7;

interface Pedal {
  axis: number;
  rest: number;
  full: number;
}

export interface WheelLayout {
  steer: { axis: number; left: number };
  throttle: Pedal;
  brake: Pedal;
  buttons: Partial<Record<ControllerInput, number>>;
}

export interface WheelInfo {
  drives: boolean;
  exclusive: boolean;
  range: number | null;
  ready: boolean;
  labels: Partial<Record<ControllerInput, string>>;
}

export type WheelPad = GamepadLike & { readonly wheel: WheelInfo };

type Family = "shapes" | "letters" | "thrustmaster" | "other";
type Buttons = WheelLayout["buttons"];
type Labels = WheelInfo["labels"];

const families: Readonly<Record<string, Family>> = {
  "046d:c24f": "shapes",
  "046d:c260": "shapes",
  "046d:c266": "shapes",
  "046d:c267": "shapes",
  "046d:c261": "letters",
  "046d:c262": "letters",
  "046d:c26d": "letters",
  "046d:c26e": "letters",
};

const confirmed = new Set(["046d:c24f", "046d:c266"]);
const confirmedAxes = [6, 10];
const confirmedButtons = 25;
const fixedRanges: Readonly<Record<string, number>> = { "046d:c294": 270 };

const otherWheels = new Set(
  [
    "0079:1864 11ff:0511 1209:ffb0 36e6:400f 045e:02a2",
    "046d:c268 046d:c269 046d:c272 046d:c294 046d:c295 046d:c298 046d:c299",
    "046d:c29a 046d:c29b 046d:ca03",
    "0483:0522 0483:a355 16d0:0d5a 16d0:0d5f 16d0:0d60 16d0:0d61",
    "0eb7:0001 0eb7:0004 0eb7:0005 0eb7:0006 0eb7:0007 0eb7:0011 0eb7:0020",
    "0eb7:0197 0eb7:038e 0eb7:0e03",
    "2433:f300 2433:f301 2433:f303 2433:f306 3416:0301 3416:0302",
    "346e:0000 346e:0002 346e:0004 346e:0005 346e:0006",
  ].flatMap((line) => line.split(" ")),
);

const thrustmasterWheels = new Set(
  "044f:b655 044f:b65d 044f:b65e 044f:b664 044f:b669 044f:b66d 044f:b66e 044f:b66f 044f:b677 044f:b67f 044f:b691 044f:b692 044f:b696 044f:b668 044f:b66a 044f:b689".split(
    " ",
  ),
);

const wheelName =
  /steering wheel|racing wheel|driving force|wheel ?base|\bG(25|27|29|920|923)\b/i;

const shapeButtons: Buttons = {
  A: 0,
  X: 1,
  B: 2,
  Y: 3,
  RB: 4,
  LB: 5,
  E2: 6,
  E1: 7,
  View: 8,
  Menu: 9,
  RSB: 10,
  LSB: 11,
  E3: 19,
  E4: 20,
  E5: 21,
  E6: 22,
  E7: 23,
  E8: 24,
};

const letterButtons: Buttons = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  RB: 4,
  LB: 5,
  Menu: 6,
  View: 7,
  RSB: 8,
  LSB: 9,
  E1: 10,
};

const thrustmasterButtons: Buttons = { LB: 0, RB: 1 };

const spareInputs: readonly ControllerInput[] = [
  "A",
  "B",
  "X",
  "Y",
  "RB",
  "LB",
  "Menu",
  "View",
  "RSB",
  "LSB",
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
  "E6",
  "E7",
  "E8",
];

const controlLabels: Labels = {
  LT: "Brake Pedal",
  RT: "Throttle Pedal",
  LB: "Left Paddle",
  RB: "Right Paddle",
  "LS-Left": "Wheel ←",
  "LS-Right": "Wheel →",
};

const shapeLabels: Labels = {
  A: "✕",
  B: "○",
  X: "□",
  Y: "△",
  View: "Share",
  Menu: "Options",
  LSB: "L3",
  RSB: "R3",
  E1: "L2",
  E2: "R2",
  E3: "+",
  E4: "−",
  E5: "Dial ↻",
  E6: "Dial ↺",
  E7: "Dial Press",
  E8: "Home",
};

export function deviceKey(id: string): string | null {
  const named = /vendor:\s*([0-9a-f]{1,4}).*product:\s*([0-9a-f]{1,4})/i.exec(
    id,
  );
  const found = named ?? /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id);
  if (!found) return null;
  return [found[1], found[2]]
    .map((part) => (part ?? "").toLowerCase().padStart(4, "0"))
    .join(":");
}

function familyOf(pad: GamepadLike): Family | null {
  const key = deviceKey(pad.id) ?? "";
  const family = families[key];
  if (family) return family;
  if (thrustmasterWheels.has(key)) return "thrustmaster";
  return otherWheels.has(key) || wheelName.test(pad.id) ? "other" : null;
}

type PedalOrder = "clutchFirst" | "gasFirst" | "gasLast" | "raised";

const pedalOrders: Readonly<Record<string, PedalOrder>> = {
  "046d:c261": "gasFirst",
  "046d:c262": "gasFirst",
  "046d:c26d": "gasFirst",
  "046d:c26e": "gasFirst",
  "046d:c294": "gasFirst",
  "046d:c295": "gasFirst",
  "046d:c298": "gasFirst",
  "046d:c29a": "gasFirst",
  "046d:ca03": "gasFirst",
  "046d:c268": "raised",
  "046d:c269": "raised",
  "046d:c272": "raised",
};

const pedalAxes: Readonly<
  Record<PedalOrder, { usage: [number, number]; packed: [number, number] }>
> = {
  clutchFirst: { usage: [2, 5], packed: [2, 3] },
  gasFirst: { usage: [1, 2], packed: [1, 2] },
  gasLast: { usage: [5, 1], packed: [2, 1] },
  raised: { usage: [3, 4], packed: [1, 2] },
};

const checkedPedals = new Set([
  ...["046d:c24f", "046d:c266", "046d:c299", "046d:c29b", "046d:c262"],
  ...["046d:c26e", "046d:c268", "046d:c272", "044f:b677", "044f:b67f"],
  ...["044f:b696", "0eb7:0020", "0eb7:0e03", "0eb7:0005", "0eb7:0001"],
  ...["0eb7:0004", "0eb7:0006", "0eb7:0007"],
]);

function hasCheckedPedals(pad: GamepadLike): boolean {
  return (
    checkedPedals.has(deviceKey(pad.id) ?? "") &&
    confirmedAxes.includes(pad.axes.length)
  );
}

function hasHat(pad: GamepadLike): boolean {
  if (pad.mapping === "standard") return true;
  return pad.axes.length >= usageAxes || hasCheckedPedals(pad);
}

function rangeOf(pad: GamepadLike): number | null {
  return fixedRanges[deviceKey(pad.id) ?? ""] ?? null;
}

function isKnown(pad: GamepadLike): boolean {
  if (pad.mapping === "standard") return true;
  return (
    confirmed.has(deviceKey(pad.id) ?? "") &&
    confirmedAxes.includes(pad.axes.length) &&
    pad.buttons.length >= confirmedButtons
  );
}

function pedalsOf(
  pad: GamepadLike,
  family: Family,
): Pick<WheelLayout, "throttle" | "brake"> {
  const order =
    pedalOrders[deviceKey(pad.id) ?? ""] ??
    (family === "thrustmaster" ? "gasLast" : "clutchFirst");
  const shape = pad.axes.length >= usageAxes ? "usage" : "packed";
  const [throttle, brake] = pedalAxes[order][shape];
  const rest = order === "raised" ? -1 : 1;
  return {
    throttle: { axis: throttle, rest, full: -rest },
    brake: { axis: brake, rest, full: -rest },
  };
}

function filled(buttons: Buttons, count: number): Buttons {
  const used = new Set(Object.values(buttons));
  const free = Array.from({ length: count }, (_, i) => i).filter(
    (i) => !used.has(i),
  );
  const result = { ...buttons };
  for (const input of spareInputs) {
    if (result[input] !== undefined) continue;
    const raw = free.shift();
    if (raw === undefined) break;
    result[input] = raw;
  }
  return result;
}

function guessedButtons(family: Family, count: number): Buttons {
  if (family === "shapes") return shapeButtons;
  if (family === "letters") return letterButtons;
  return filled(family === "thrustmaster" ? thrustmasterButtons : {}, count);
}

function guess(pad: GamepadLike, family: Family): WheelLayout {
  return {
    steer: { axis: 0, left: -1 },
    ...pedalsOf(pad, family),
    buttons: guessedButtons(family, pad.buttons.length),
  };
}

function labelsOf(family: Family, layout: WheelLayout): Labels {
  const labels: Labels = { ...controlLabels };
  if (family === "letters") {
    if (layout.buttons.E1 === letterButtons.E1) labels.E1 = "Home";
    return labels;
  }
  for (const input of spareInputs) {
    const raw = layout.buttons[input];
    if (raw === undefined || labels[input]) continue;
    labels[input] =
      family === "shapes" && raw === shapeButtons[input]
        ? (shapeLabels[input] ?? inputLabel(input))
        : `Button ${String(raw + 1)}`;
  }
  return labels;
}

const hatTurns: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
const hatFree = [0, 0] as const;

function hatDirections(pad: GamepadLike): readonly [number, number] {
  const { axes } = pad;
  if (axes.length < usageAxes)
    return !hasCheckedPedals(pad)
      ? hatFree
      : [Math.round(axes.at(-2) ?? 0), Math.round(axes.at(-1) ?? 0)];
  const turn = ((axes[hatAxis] ?? 2) + 1) / hatStep;
  const nearest = Math.round(turn);
  if (Math.abs(turn - nearest) > 0.15) return hatFree;
  return hatTurns[nearest] ?? hatFree;
}

function isPedal(value: unknown): value is Pedal {
  if (typeof value !== "object" || value === null) return false;
  const { axis, rest, full } = value as Record<string, unknown>;
  return (
    Number.isInteger(axis) &&
    typeof rest === "number" &&
    typeof full === "number" &&
    Math.abs(full - rest) > 0.1
  );
}

function isTurn(value: unknown): value is WheelLayout["steer"] {
  if (typeof value !== "object" || value === null) return false;
  const { axis, left } = value as Record<string, unknown>;
  return Number.isInteger(axis) && (left === 1 || left === -1);
}

function isLayout(value: unknown): value is WheelLayout {
  if (typeof value !== "object" || value === null) return false;
  const { steer, throttle, brake, buttons } = value as Record<string, unknown>;
  return (
    isTurn(steer) &&
    isPedal(throttle) &&
    isPedal(brake) &&
    Object.values(buttons ?? {}).every((raw) => Number.isInteger(raw))
  );
}

function readLayouts(raw: string | null): Map<string, WheelLayout> {
  const layouts = new Map<string, WheelLayout>();
  try {
    const saved: unknown = JSON.parse(raw ?? "{}");
    for (const [id, layout] of Object.entries(saved ?? {}))
      if (isLayout(layout)) layouts.set(id, layout);
  } catch {
    return layouts;
  }
  return layouts;
}

interface Resolved {
  layout: WheelLayout;
  info: WheelInfo;
}

export class Wheels {
  private readonly layouts = readLayouts(loadText(storageKey));
  private readonly resolved = new Map<string, Resolved | null>();
  private readonly awake = new Set<string>();

  adapt<T extends GamepadLike>(pad: T): T | WheelPad {
    const found = this.resolve(pad);
    if (!found) return pad;
    if (pad.mapping === "standard" && !this.layouts.has(pad.id))
      return {
        id: pad.id,
        index: pad.index,
        mapping: "standard",
        connected: pad.connected,
        axes: [pad.axes[0] ?? 0, 0, 0, 0],
        buttons: pad.buttons,
        wheel: found.info,
      };
    return this.translate(pad, found);
  }

  save(pad: GamepadLike, layout: WheelLayout): void {
    this.layouts.set(pad.id, layout);
    this.resolved.clear();
    saveText(storageKey, JSON.stringify(Object.fromEntries(this.layouts)));
  }

  baseButtons(pad: GamepadLike): Buttons {
    const family = familyOf(pad);
    return family === "shapes" || family === "letters"
      ? guessedButtons(family, pad.buttons.length)
      : {};
  }

  forget(index: number): void {
    for (const key of this.awake)
      if (key.startsWith(`${String(index)}:`)) this.awake.delete(key);
  }

  private resolve(pad: GamepadLike): Resolved | null {
    const key = `${pad.id}/${String(pad.axes.length)}/${String(pad.buttons.length)}`;
    const known = this.resolved.get(key);
    if (known !== undefined) return known;
    const result = this.describe(pad);
    this.resolved.set(key, result);
    return result;
  }

  private describe(pad: GamepadLike): Resolved | null {
    const saved = this.layouts.get(pad.id);
    const family = familyOf(pad) ?? (saved ? "other" : null);
    if (!family) return null;
    const layout = saved ?? guess(pad, family);
    const mapped = pad.mapping === "standard" && !saved;
    const ready = saved !== undefined || isKnown(pad);
    return {
      layout,
      info: {
        ready,
        drives: ready || hasCheckedPedals(pad),
        exclusive: ready && hasHat(pad),
        range: rangeOf(pad),
        labels: mapped ? controlLabels : labelsOf(family, layout),
      },
    };
  }

  private translate(pad: GamepadLike, { layout, info }: Resolved): WheelPad {
    const values = new Map<ControllerInput, number>([
      ["RT", this.pedal(pad, layout.throttle, info.drives)],
      ["LT", this.pedal(pad, layout.brake, info.drives)],
    ]);
    const [x, y] = hatDirections(pad);
    if (x !== 0) values.set(x < 0 ? "Left" : "Right", 1);
    if (y !== 0) values.set(y < 0 ? "Up" : "Down", 1);
    for (const input of spareInputs) {
      const raw = layout.buttons[input];
      const button = raw === undefined ? undefined : pad.buttons[raw];
      if (button?.pressed) values.set(input, 1);
    }
    const turned = pad.axes[layout.steer.axis] ?? 0;
    return {
      id: pad.id,
      index: pad.index,
      mapping: "standard",
      connected: pad.connected,
      axes: [turned * -layout.steer.left, 0, 0, 0],
      buttons: controllerInputs.map((input) => {
        const value = values.get(input) ?? 0;
        return { pressed: value >= 0.5, value };
      }),
      wheel: info,
    };
  }

  private pedal(
    pad: GamepadLike,
    { axis, rest, full }: Pedal,
    trusted: boolean,
  ): number {
    const value = pad.axes[axis] ?? 0;
    if (!trusted || !Number.isFinite(value)) return 0;
    const key = `${String(pad.index)}:${String(axis)}`;
    if (value !== 0) this.awake.add(key);
    if (!this.awake.has(key)) return 0;
    return Math.min(1, Math.max(0, (value - rest) / (full - rest)));
  }
}

export const wheelSetupNotice: Notice = {
  kind: "info",
  title: "Set up your wheel",
  detail: "Pause, open Wheel and choose Set Up Wheel",
  seconds: 8,
};

export const setupSteps = [
  { id: "steer", text: "Turn the wheel a quarter turn to the left." },
  {
    id: "throttle",
    text: "Press the throttle pedal all the way down, then let it go.",
  },
  {
    id: "brake",
    text: "Press the brake pedal all the way down, then let it go.",
  },
  { id: "RB", text: "Pull the right paddle (gear up)." },
  { id: "LB", text: "Pull the left paddle (gear down)." },
  { id: "A", text: "Press the button you want for Accept in menus." },
  { id: "B", text: "Press the button you want for Back in menus." },
  { id: "Menu", text: "Press the button you want for Pause." },
] as const;

const steerMove = 0.15;
const pedalMove = 0.5;
const pedalBack = 0.25;

export class WheelSetup {
  private step = 0;
  private from: number[] | null = null;
  private last: readonly number[] = [];
  private far: { axis: number; value: number } | null = null;
  private steer: WheelLayout["steer"] | null = null;
  private throttle: Pedal | null = null;
  private brake: Pedal | null = null;
  private readonly buttons: Buttons = {};
  private down = new Set<number>();

  constructor(private readonly base: Buttons) {}

  get at(): number {
    return this.step;
  }

  get text(): string {
    return setupSteps[this.step]?.text ?? "";
  }

  update(pad: GamepadLike): WheelLayout | null {
    const step = setupSteps[this.step];
    if (!step) return null;
    const fresh = this.presses(pad);
    this.settle(pad);
    if (step.id === "steer") this.turn(pad);
    else if (step.id === "throttle" || step.id === "brake")
      this.press(pad, step.id);
    else {
      const raw = fresh.find((i) => !Object.values(this.buttons).includes(i));
      if (raw !== undefined) {
        this.buttons[step.id] = raw;
        this.next();
      }
    }
    return this.finished(pad);
  }

  private presses(pad: GamepadLike): number[] {
    const now = new Set(
      pad.buttons.flatMap((button, i) => (button.pressed ? [i] : [])),
    );
    const fresh = this.from ? [...now].filter((i) => !this.down.has(i)) : [];
    this.down = now;
    return fresh;
  }

  private settle(pad: GamepadLike): void {
    this.from ??= [...pad.axes];
    for (const [i, value] of pad.axes.entries())
      if (this.last[i] === 0 && Math.abs(value) > 0.9) this.from[i] = value;
    this.last = [...pad.axes];
  }

  private watches(pad: GamepadLike, axis: number, value: number): boolean {
    const hat = axis === hatAxis && pad.axes.length >= usageAxes;
    return !hat && axis !== this.steer?.axis && Math.abs(value) <= 1.05;
  }

  private moved(pad: GamepadLike): { axis: number; value: number } {
    let best = { axis: 0, value: this.from?.[0] ?? 0 };
    let most = 0;
    for (const [axis, value] of pad.axes.entries()) {
      if (!this.watches(pad, axis, value)) continue;
      const by = Math.abs(value - (this.from?.[axis] ?? 0));
      if (by <= most) continue;
      most = by;
      best = { axis, value };
    }
    return best;
  }

  private turn(pad: GamepadLike): void {
    const { axis, value } = this.moved(pad);
    const by = value - (this.from?.[axis] ?? 0);
    if (Math.abs(by) < steerMove) return;
    this.steer = { axis, left: Math.sign(by) };
    this.next();
  }

  private press(pad: GamepadLike, which: "throttle" | "brake"): void {
    const now = this.moved(pad);
    const travel = (axis: number, value: number) =>
      Math.abs(value - (this.from?.[axis] ?? 0));
    if (
      travel(now.axis, now.value) >= pedalMove &&
      !this.taken(now.axis, now.value) &&
      (!this.far ||
        travel(now.axis, now.value) > travel(this.far.axis, this.far.value))
    )
      this.far = now;
    if (!this.far) return;
    const { axis, value: full } = this.far;
    if (travel(axis, pad.axes[axis] ?? 0) > pedalBack * travel(axis, full))
      return;
    this[which] = { axis, rest: this.from?.[axis] ?? 0, full };
    this.next();
  }

  private taken(axis: number, value: number): boolean {
    const used = this.throttle;
    if (!used || used.axis !== axis) return false;
    const way = Math.sign(value - (this.from?.[axis] ?? 0));
    return way === Math.sign(used.full - used.rest);
  }

  private next(): void {
    this.step++;
    this.far = null;
    this.from = [...this.last];
  }

  private finished(pad: GamepadLike): WheelLayout | null {
    const { steer, throttle, brake } = this;
    if (this.step < setupSteps.length || !steer || !throttle || !brake)
      return null;
    const used = new Set(Object.values(this.buttons));
    const kept = Object.fromEntries(
      Object.entries(this.base).filter(([, raw]) => !used.has(raw)),
    ) as Buttons;
    return {
      steer,
      throttle,
      brake,
      buttons: filled({ ...kept, ...this.buttons }, pad.buttons.length),
    };
  }
}
