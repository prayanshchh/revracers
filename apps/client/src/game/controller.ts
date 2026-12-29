import {
  analogActions,
  type ControllerAction,
  type ControllerBindingStore,
  type ControllerInput,
  controllerBindings,
  controllerInputs,
  type GamepadLike,
  inputLabel,
  inputValue,
  padHint,
  extraInputs,
  pauseInput,
  shaped,
  wheelBindings,
} from "./controller-bindings.ts";
import { steerKind } from "../../../api/src/race-inputs.ts";
import { type InputSources, inputSources } from "./input-sources.ts";
import { type ControlAction, keyBindings } from "./key-bindings.ts";
import { type WheelForce, wheelForce } from "./wheel-force.ts";
import { type WheelInfo, Wheels, WheelSetup } from "./wheel.ts";

const pressAt = 0.5;
const releaseAt = 0.35;
const firstRepeat = 0.38;
const nextRepeat = 0.09;
const repeating = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const rumbleEvery = 0.08;
const rumbleLength = 140;
const rumbleFloor = 0.02;

export type InputDevice = "keyboard" | "controller";
export type KeyMap = Partial<Record<ControllerInput, string>>;

interface Rumble {
  startDelay: number;
  duration: number;
  weakMagnitude: number;
  strongMagnitude: number;
}

interface Actuator {
  playEffect?(type: "dual-rumble", params: Rumble): Promise<unknown>;
  reset?(): Promise<unknown>;
}

export type Pad = GamepadLike & {
  readonly vibrationActuator?: Actuator | null;
  readonly wheel?: WheelInfo;
};

const steeringInputs: ReadonlySet<ControllerInput> = new Set([
  "LS-Left",
  "LS-Right",
]);
const restingInputs: ReadonlySet<ControllerInput> = new Set([
  ...steeringInputs,
  "LT",
  "RT",
]);
const padIgnored: ReadonlySet<ControllerInput> = new Set(extraInputs);
const wheelMenus = new WeakMap<KeyMap, KeyMap>();

function wheelMenu(keys: KeyMap): KeyMap {
  const known = wheelMenus.get(keys);
  if (known) return known;
  const made = Object.fromEntries(
    Object.entries(keys).filter(
      ([input]) => !steeringInputs.has(input as ControllerInput),
    ),
  ) as KeyMap;
  wheelMenus.set(keys, made);
  return made;
}

export interface StickDrive {
  steer: number;
  throttle: number;
  brake: number;
  stick: number;
}

export interface PadPress {
  input: ControllerInput;
  actions: ControllerAction[];
}

export interface PadFrame {
  pressed: PadPress[];
  released: ControllerInput[];
  pause: boolean;
}

export interface Edges {
  pressed: ControllerInput[];
  released: ControllerInput[];
}

export class PressWatch {
  private readonly down = new Set<ControllerInput>();

  update(pad: GamepadLike | null): Edges {
    const pressed: ControllerInput[] = [];
    const released: ControllerInput[] = [];
    for (const input of controllerInputs) {
      const value = pad ? inputValue(pad, input) : 0;
      const was = this.down.has(input);
      if (!was && value >= pressAt) {
        this.down.add(input);
        pressed.push(input);
      } else if (was && value < releaseAt) {
        this.down.delete(input);
        released.push(input);
      }
    }
    return { pressed, released };
  }

  isDown(input: ControllerInput): boolean {
    return this.down.has(input);
  }
}

function stickDrive(
  pad: Pad,
  store: Pick<ControllerBindingStore, "current" | "tuning">,
): StickDrive {
  const bindings = store.current;
  const t = store.tuning;
  const value = (action: ControllerAction) => {
    const input = bindings[action];
    return input === null ? 0 : inputValue(pad, input);
  };
  return {
    steer: pad.wheel
      ? shaped(
          (-(pad.axes[0] ?? 0) * (pad.wheel.range ?? t.wheelRange)) /
            t.steerRotation,
          t.steerDeadzone,
          0,
          t.steerLinearity,
        )
      : shaped(
          value("steerLeft") - value("steerRight"),
          t.steerDeadzone,
          t.steerSaturation,
          t.steerLinearity,
        ),
    throttle: shaped(
      value("accelerate"),
      t.throttleDeadzone,
      t.throttleSaturation,
    ),
    brake: shaped(value("brake"), t.brakeDeadzone, t.brakeSaturation),
    stick: pad.wheel ? steerKind.wheel : steerKind.stick,
  };
}

type KeyEmit = (
  type: "keydown" | "keyup",
  key: string,
  repeat: boolean,
) => void;

class MenuKeys {
  private readonly watch = new PressWatch();
  private readonly held = new Map<
    ControllerInput,
    { key: string; next: number }
  >();

  constructor(private readonly emit: KeyEmit) {}

  update(
    pad: GamepadLike | null,
    now: number,
    keys: KeyMap,
    live = true,
  ): void {
    const { pressed, released } = this.watch.update(pad);
    for (const input of released) {
      const held = this.held.get(input);
      if (!held) continue;
      this.held.delete(input);
      this.emit("keyup", held.key, false);
    }
    if (!live) return;
    for (const [, held] of this.held) {
      if (!repeating.has(held.key) || now < held.next) continue;
      held.next = now + nextRepeat;
      this.emit("keydown", held.key, true);
    }
    for (const input of pressed) {
      const key = keys[input];
      if (key === undefined) continue;
      this.held.set(input, { key, next: now + firstRepeat });
      this.emit("keydown", key, false);
    }
  }

  releaseAll(): void {
    for (const [, held] of this.held) this.emit("keyup", held.key, false);
    this.held.clear();
  }

  prime(pad: GamepadLike | null): void {
    this.watch.update(pad);
  }
}

export interface MenuTarget {
  keys: KeyMap;
  overlay: boolean;
}

export interface ControllerHooks {
  gamepads: () => readonly (Pad | null)[];
  emit: KeyEmit;
  menu: () => MenuTarget;
  paint: (keys: KeyMap | null) => void;
}

const quietHooks: ControllerHooks = {
  gamepads: () => [],
  emit: () => undefined,
  menu: () => ({ keys: {}, overlay: false }),
  paint: () => undefined,
};

function anyDown(pad: Pad): boolean {
  return controllerInputs.some(
    (input) =>
      !(pad.wheel ? restingInputs : padIgnored).has(input) &&
      inputValue(pad, input) >= pressAt,
  );
}

export class Controller {
  private hooks: ControllerHooks = quietHooks;
  private current: InputDevice = "keyboard";
  private pad: Pad | null = null;
  private padIndex: number | null = null;
  private readonly drive = new PressWatch();
  private menuKeys = new MenuKeys(quietHooks.emit);
  private driving = false;
  private ticked = -Infinity;
  private painted = -Infinity;
  private paintedKeys: KeyMap | null = null;
  private capture: {
    watch: PressWatch;
    done: (input: ControllerInput | null) => void;
  } | null = null;
  private setup: { steps: WheelSetup; done: () => void } | null = null;
  private raw: Pad | null = null;
  private rumbleAt = -Infinity;
  private rumbling = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: ControllerBindingStore = controllerBindings,
    private readonly sources: InputSources = inputSources,
    private readonly wheelStore: ControllerBindingStore = wheelBindings,
    private readonly wheels = new Wheels(),
    private readonly force: Pick<WheelForce, "drive" | "rest"> = wheelForce,
  ) {}

  use(hooks: ControllerHooks): void {
    this.hooks = hooks;
    this.menuKeys = new MenuKeys(hooks.emit);
  }

  get device(): InputDevice {
    return this.current;
  }

  get connected(): boolean {
    return this.pad !== null;
  }

  get wheel(): WheelInfo | null {
    return this.pad?.wheel ?? null;
  }

  get bindings(): ControllerBindingStore {
    return this.pad?.wheel ? this.wheelStore : this.store;
  }

  readonly label = (input: ControllerInput): string =>
    this.pad?.wheel?.labels[input] ?? inputLabel(input);

  get setupStep(): WheelSetup | null {
    return this.setup?.steps ?? null;
  }

  startSetup(done: () => void): boolean {
    if (!this.raw || (!this.wheel && this.raw.mapping === "standard"))
      return false;
    this.capture = null;
    this.setup = {
      steps: new WheelSetup(this.wheels.baseButtons(this.raw)),
      done,
    };
    return true;
  }

  stopSetup(): void {
    this.setup = null;
  }

  get slot(): number | null {
    return this.pad ? this.pad.index + 1 : null;
  }

  get standard(): boolean {
    return this.pad?.mapping === "standard";
  }

  get listening(): boolean {
    return this.capture !== null;
  }

  value(input: ControllerInput): number {
    return this.pad ? inputValue(this.pad, input) : 0;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  listen(done: (input: ControllerInput | null) => void): void {
    const watch = new PressWatch();
    watch.update(this.pad);
    this.setup = null;
    this.capture = { watch, done };
  }

  stopListening(): void {
    this.capture = null;
  }

  lastTick(): number {
    return this.ticked;
  }

  tick(now: number, wantDrive: boolean): PadFrame | null {
    this.ticked = now;
    const pad = this.poll();
    const live = this.sources.active === "controller";
    this.setDevice(live ? "controller" : "keyboard");
    const { keys, overlay } = this.menu(pad);
    const driving = wantDrive && !overlay && !this.busy;
    if (driving !== this.driving) this.switchMode(driving);
    if (!driving || !live) this.letGo(pad, now);
    if (this.busy) {
      this.captured(pad);
      this.advanceSetup();
      this.menuKeys.update(this.pad, now, {}, false);
      return null;
    }
    if (!driving) {
      this.menuKeys.update(pad, now, keys, live);
      this.paintGlyphs(now, keys);
      return null;
    }
    const frame = this.frame(pad);
    return live ? frame : null;
  }

  private get busy(): boolean {
    return this.capture !== null || this.setup !== null;
  }

  private menu(pad: Pad | null): MenuTarget {
    const menu = this.hooks.menu();
    return pad?.wheel ? { ...menu, keys: wheelMenu(menu.keys) } : menu;
  }

  private letGo(pad: Pad | null, now: number): void {
    if (pad?.wheel)
      this.force.rest(this.wheelStore.tuning.steerWeight / 100, now);
  }

  analog(): StickDrive | null {
    if (this.current !== "controller" || !this.pad || !this.driving)
      return null;
    if (this.pad.wheel?.drives === false) return null;
    return stickDrive(this.pad, this.bindings);
  }

  preview(): StickDrive {
    return this.pad
      ? stickDrive(this.pad, this.bindings)
      : { steer: 0, throttle: 0, brake: 0, stick: steerKind.stick };
  }

  feel(weight: number, shake: number, now: number): void {
    if (!this.pad?.wheel || this.current !== "controller" || !this.driving)
      return;
    const t = this.wheelStore.tuning;
    this.force.drive(
      (weight * t.steerWeight) / 100,
      (shake * t.vibration) / 100,
      now,
    );
  }

  rumble(weak: number, strong: number, now: number): void {
    const actuator = this.pad?.vibrationActuator;
    if (!actuator?.playEffect) return;
    const scale = this.store.tuning.vibration / 100;
    const weakMagnitude = Math.min(1, Math.max(0, weak * scale));
    const strongMagnitude = Math.min(1, Math.max(0, strong * scale));
    const still =
      this.current !== "controller" ||
      !this.driving ||
      (weakMagnitude < rumbleFloor && strongMagnitude < rumbleFloor);
    if (still) {
      this.quiet();
      return;
    }
    if (now - this.rumbleAt < rumbleEvery) return;
    this.rumbleAt = now;
    this.rumbling = true;
    actuator
      .playEffect("dual-rumble", {
        startDelay: 0,
        duration: rumbleLength,
        weakMagnitude,
        strongMagnitude,
      })
      .catch(() => undefined);
  }

  quiet(): void {
    if (!this.rumbling) return;
    this.rumbling = false;
    this.rumbleAt = -Infinity;
    this.pad?.vibrationActuator?.reset?.().catch(() => undefined);
  }

  private poll(): Pad | null {
    const pads = this.hooks
      .gamepads()
      .filter((pad): pad is Pad => pad?.connected === true)
      .map((pad): Pad => this.wheels.adapt(pad));
    const active = pads.find((pad) => pad.index === this.padIndex);
    const woken = pads.find((pad) => pad !== active && anyDown(pad));
    const next = woken ?? active ?? pads[0] ?? null;
    if (next?.index !== this.padIndex) {
      this.quiet();
      if (this.padIndex !== null) this.wheels.forget(this.padIndex);
      this.padIndex = next?.index ?? null;
      this.pad = next;
      this.notify();
    } else this.pad = next;
    this.raw =
      this.hooks.gamepads().find((pad) => pad?.index === next?.index) ?? null;
    this.sources.set("controller", next !== null);
    return next;
  }

  private switchMode(driving: boolean): void {
    this.driving = driving;
    this.drive.update(this.pad);
    this.menuKeys.releaseAll();
    this.menuKeys.prime(this.pad);
    if (!driving) this.quiet();
  }

  private frame(pad: Pad | null): PadFrame {
    const { pressed, released } = this.drive.update(pad);
    return {
      pressed: pressed.map((input) => ({
        input,
        actions: this.bindings
          .actions(input)
          .filter((action) => !analogActions.includes(action)),
      })),
      released,
      pause: pressed.includes(pauseInput),
    };
  }

  private captured(pad: Pad | null): void {
    const capture = this.capture;
    if (!capture) return;
    const input = capture.watch
      .update(pad)
      .pressed.find((i) => !(pad?.wheel ? steeringInputs : padIgnored).has(i));
    if (input === undefined) return;
    this.capture = null;
    capture.done(input === pauseInput ? null : input);
  }

  private advanceSetup(): void {
    const { setup, raw } = this;
    if (!setup || !raw) return;
    const before = setup.steps.at;
    const layout = setup.steps.update(raw);
    if (layout) {
      this.setup = null;
      this.wheels.save(raw, layout);
      this.poll();
      this.notify();
      setup.done();
    } else if (setup.steps.at !== before) this.notify();
  }

  private paintGlyphs(now: number, keys: KeyMap): void {
    const shown = this.current === "controller" ? keys : null;
    const changed = shown !== this.paintedKeys;
    if (!changed && now - this.painted < 0.15) return;
    this.painted = now;
    this.paintedKeys = shown;
    this.hooks.paint(shown);
  }

  private setDevice(device: InputDevice): void {
    if (device === this.current) return;
    this.current = device;
    if (device === "keyboard") this.quiet();
    this.hooks.paint(null);
    this.paintedKeys = null;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const controller = new Controller();

export function actionLabel(action: ControlAction): string {
  const pad =
    controller.device === "controller"
      ? controller.bindings.label(action, controller.label)
      : "Unassigned";
  return pad === "Unassigned" ? keyBindings.label(action) : pad;
}

const wheelHints: Readonly<Partial<Record<ControllerInput, string>>> = {
  LT: "Brake",
  RT: "Gas",
  LB: "L Paddle",
  RB: "R Paddle",
};

function wheelHint(input: ControllerInput): string {
  return wheelHints[input] ?? controller.label(input);
}

export function hintLabel(actions: readonly ControlAction[]): string {
  if (controller.device === "controller")
    return controller.wheel
      ? padHint(controller.bindings.current, actions, wheelHint).replace(
          /LS[←→]+/,
          "Wheel",
        )
      : padHint(controllerBindings.current, actions);
  return actions
    .flatMap((action) => keyBindings.labels(action)[0] ?? [])
    .join(" ");
}

export function pauseLabel(): string {
  return controller.device === "controller"
    ? controller.label(pauseInput)
    : "Esc";
}
