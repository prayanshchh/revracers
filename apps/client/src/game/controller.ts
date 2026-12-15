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
  pauseInput,
  shaped,
} from "./controller-bindings.ts";
import { type InputSources, inputSources } from "./input-sources.ts";
import { type ControlAction, keyBindings } from "./key-bindings.ts";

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
};

export interface StickDrive {
  steer: number;
  throttle: number;
  brake: number;
  stick: true;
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
  pad: GamepadLike,
  store: Pick<ControllerBindingStore, "current" | "tuning">,
): StickDrive {
  const bindings = store.current;
  const t = store.tuning;
  const value = (action: ControllerAction) => {
    const input = bindings[action];
    return input === null ? 0 : inputValue(pad, input);
  };
  return {
    steer: shaped(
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
    stick: true,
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

function anyDown(pad: GamepadLike): boolean {
  return controllerInputs.some((input) => inputValue(pad, input) >= pressAt);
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
  private rumbleAt = -Infinity;
  private rumbling = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: ControllerBindingStore = controllerBindings,
    private readonly sources: InputSources = inputSources,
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
    const menu = this.hooks.menu();
    const driving = wantDrive && !menu.overlay && this.capture === null;
    if (driving !== this.driving) this.switchMode(driving);
    if (this.capture) {
      this.captured(pad);
      this.menuKeys.update(pad, now, {}, false);
      return null;
    }
    if (!driving) {
      this.menuKeys.update(pad, now, menu.keys, live);
      this.paintGlyphs(now, menu.keys);
      return null;
    }
    const frame = this.frame(pad);
    return live ? frame : null;
  }

  analog(): StickDrive | null {
    if (this.current !== "controller" || !this.pad || !this.driving)
      return null;
    return stickDrive(this.pad, this.store);
  }

  preview(): StickDrive {
    return this.pad
      ? stickDrive(this.pad, this.store)
      : { steer: 0, throttle: 0, brake: 0, stick: true };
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
      .filter((pad): pad is Pad => pad?.connected === true);
    const active = pads.find((pad) => pad.index === this.padIndex);
    const woken = pads.find((pad) => pad !== active && anyDown(pad));
    const next = woken ?? active ?? pads[0] ?? null;
    if (next?.index !== this.padIndex) {
      this.quiet();
      this.padIndex = next?.index ?? null;
      this.pad = next;
      this.notify();
    } else this.pad = next;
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
        actions: this.store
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
    const input = capture.watch.update(pad).pressed[0];
    if (input === undefined) return;
    this.capture = null;
    capture.done(input === pauseInput ? null : input);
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
      ? controllerBindings.label(action)
      : "Unassigned";
  return pad === "Unassigned" ? keyBindings.label(action) : pad;
}

export function hintLabel(actions: readonly ControlAction[]): string {
  if (controller.device === "controller")
    return padHint(controllerBindings.current, actions);
  return actions
    .flatMap((action) => keyBindings.labels(action)[0] ?? [])
    .join(" ");
}

export function pauseLabel(): string {
  return controller.device === "controller" ? inputLabel(pauseInput) : "Esc";
}
