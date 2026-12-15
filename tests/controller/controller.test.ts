import { describe, expect, test } from "vitest";
import {
  ControllerBindingStore,
  type ControllerInput,
  controllerInputs,
} from "../../apps/client/src/game/controller-bindings.ts";
import {
  Controller,
  type KeyMap,
  type Pad,
} from "../../apps/client/src/game/controller.ts";
import {
  padGlyph,
  pausedLabel,
  screenKeys,
} from "../../apps/client/src/game/controller-menus.ts";

class FakePad {
  readonly buttons = Array.from({ length: 17 }, () => 0);
  readonly axes = [0, 0, 0, 0];
  readonly effects: { weak: number; strong: number }[] = [];
  resets = 0;
  connected = true;

  constructor(readonly index = 0) {}

  set(input: ControllerInput, value: number): void {
    const sticks: Partial<Record<ControllerInput, [number, number]>> = {
      "LS-Left": [0, -1],
      "LS-Right": [0, 1],
      "LS-Up": [1, -1],
      "LS-Down": [1, 1],
    };
    const stick = sticks[input];
    if (stick) this.axes[stick[0]] = value * stick[1];
    else this.buttons[controllerInputs.indexOf(input)] = value;
  }

  get gamepad(): Pad {
    return {
      id: "fake",
      index: this.index,
      mapping: "standard",
      connected: this.connected,
      axes: [...this.axes],
      buttons: this.buttons.map((value) => ({ pressed: value >= 0.5, value })),
      vibrationActuator: {
        playEffect: (_type, params) => {
          this.effects.push({
            weak: params.weakMagnitude,
            strong: params.strongMagnitude,
          });
          return Promise.resolve();
        },
        reset: () => {
          this.resets++;
          return Promise.resolve();
        },
      },
    };
  }
}

interface Rig {
  pad: FakePad;
  pads: FakePad[];
  keys: string[];
  painted: (KeyMap | null)[];
  overlay: { on: boolean };
  store: ControllerBindingStore;
  controller: Controller;
}

function rig(): Rig {
  const pad = new FakePad();
  const pads = [pad];
  const keys: string[] = [];
  const painted: (KeyMap | null)[] = [];
  const overlay = { on: false };
  const store = new ControllerBindingStore();
  const controller = new Controller(store);
  controller.use({
    gamepads: () => pads.map((p) => p.gamepad),
    emit: (type, key, repeat) => {
      keys.push(
        `${type === "keydown" ? "down" : "up"} ${key}${repeat ? " repeat" : ""}`,
      );
    },
    menu: () => ({ keys: screenKeys, overlay: overlay.on }),
    paint: (shown) => {
      painted.push(shown);
    },
  });
  return { pad, pads, keys, painted, overlay, store, controller };
}

describe("controller in menus", () => {
  test("the d-pad and stick move through menus with key repeat, A accepts and B goes back", () => {
    const { pad, keys, controller } = rig();
    controller.tick(0, false);
    pad.set("Down", 1);
    controller.tick(0.01, false);
    controller.tick(0.3, false);
    controller.tick(0.4, false);
    controller.tick(0.45, false);
    controller.tick(0.5, false);
    pad.set("Down", 0);
    controller.tick(0.52, false);
    expect(keys).toEqual([
      "down ArrowDown",
      "down ArrowDown repeat",
      "down ArrowDown repeat",
      "up ArrowDown",
    ]);
    keys.length = 0;
    pad.set("A", 1);
    controller.tick(1, false);
    pad.set("A", 0);
    pad.set("B", 1);
    controller.tick(1.1, false);
    expect(keys).toEqual(["down Enter", "up Enter", "down Escape"]);
  });

  test("a stick has to pass halfway to move the menu and stays held until it comes back under a third", () => {
    const { pad, keys, controller } = rig();
    controller.tick(0, false);
    pad.set("LS-Left", 0.45);
    controller.tick(0.01, false);
    expect(keys).toEqual([]);
    pad.set("LS-Left", 0.6);
    controller.tick(0.02, false);
    pad.set("LS-Left", 0.4);
    controller.tick(0.03, false);
    expect(keys).toEqual(["down ArrowLeft"]);
    pad.set("LS-Left", 0.2);
    controller.tick(0.04, false);
    expect(keys).toEqual(["down ArrowLeft", "up ArrowLeft"]);
  });

  test("a button held while a menu closes is not pressed again in the race, and one held while a menu opens does not click in it", () => {
    const { pad, keys, controller } = rig();
    controller.tick(0, false);
    pad.set("A", 1);
    controller.tick(0.1, false);
    expect(keys).toEqual(["down Enter"]);
    const race = controller.tick(0.2, true);
    expect(race?.pressed).toEqual([]);
    expect(keys).toEqual(["down Enter", "up Enter"]);
    pad.set("A", 0);
    controller.tick(0.3, true);
    pad.set("B", 1);
    expect(controller.tick(0.4, true)?.pressed.map((p) => p.input)).toEqual([
      "B",
    ]);
    keys.length = 0;
    controller.tick(0.5, false);
    controller.tick(0.6, false);
    expect(keys).toEqual([]);
    pad.set("B", 0);
    controller.tick(0.7, false);
    pad.set("B", 1);
    controller.tick(0.8, false);
    expect(keys).toEqual(["down Escape"]);
  });

  test("controls panel capture ignores the button that opened it, takes the next one without it reaching the menu, and Menu cancels", () => {
    const { pad, keys, controller } = rig();
    controller.tick(0, false);
    pad.set("A", 1);
    controller.tick(0.1, false);
    const captured: (ControllerInput | null)[] = [];
    controller.listen((input) => captured.push(input));
    controller.tick(0.2, false);
    expect(captured).toEqual([]);
    pad.set("B", 1);
    controller.tick(0.3, false);
    expect(captured).toEqual(["B"]);
    expect(keys).toEqual(["down Enter"]);
    pad.set("B", 0);
    pad.set("A", 0);
    controller.tick(0.4, false);
    controller.listen((input) => captured.push(input));
    pad.set("Menu", 1);
    controller.tick(0.5, false);
    expect(captured).toEqual(["B", null]);
    expect(controller.listening).toBe(false);
  });

  test("on-screen prompts show the controller button for each key, and the pause menu keeps Restart off A", () => {
    expect(padGlyph("↵", screenKeys)).toEqual({ label: "A", input: "A" });
    expect(padGlyph("Esc", screenKeys)).toEqual({ label: "B", input: "B" });
    expect(padGlyph("R", screenKeys)).toEqual({ label: "X", input: "X" });
    expect(padGlyph("⌫", screenKeys)).toEqual({ label: "Y", input: "Y" });
    expect(padGlyph("Q", screenKeys)).toEqual({ label: "LB", input: "LB" });
    expect(padGlyph("←→", screenKeys)).toEqual({
      label: "D-pad ←→",
      input: "Left",
    });
    expect(padGlyph("M", screenKeys)).toBeNull();
    expect(padGlyph("", screenKeys)).toBeNull();
    expect(pausedLabel("Enter")).toBe("Y");
    expect(pausedLabel("Escape")).toBe("B");
  });
});

describe("controller in the race", () => {
  test("a connected controller lying still does not take over from the keyboard; using it does, and a key gives control back", () => {
    const { pad, controller } = rig();
    pad.set("RT", 0.3);
    controller.tick(0, true);
    expect(controller.device).toBe("keyboard");
    expect(controller.analog()).toBeNull();
    pad.set("RT", 0.9);
    controller.tick(0.1, true);
    expect(controller.device).toBe("controller");
    expect(controller.analog()?.throttle).toBeGreaterThan(0.85);
    controller.useKeyboard();
    expect(controller.analog()).toBeNull();
  });

  test("sticks and triggers go through calibration, steering left is positive, and nothing is sent while a menu is open", () => {
    const { pad, store, controller } = rig();
    controller.tick(0, true);
    pad.set("A", 1);
    controller.tick(0.05, true);
    pad.set("A", 0);
    pad.set("LS-Left", 0.05);
    pad.set("LT", 0.02);
    controller.tick(0.1, true);
    expect(controller.analog()).toEqual({
      steer: 0,
      throttle: 0,
      brake: 0,
      stick: true,
    });
    pad.set("LS-Right", 1);
    pad.set("LT", 1);
    controller.tick(0.2, true);
    expect(controller.analog()?.steer).toBe(-1);
    expect(controller.analog()?.brake).toBe(1);
    store.tune("steerDeadzone", 50);
    pad.set("LS-Right", 0.4);
    controller.tick(0.25, true);
    expect(controller.analog()?.steer).toBe(0);
    controller.tick(0.3, false);
    expect(controller.analog()).toBeNull();
  });

  test("buttons fire their actions once per press, pedals stay analog, Menu pauses and releases are reported", () => {
    const { pad, controller } = rig();
    controller.tick(0, true);
    pad.set("A", 1);
    pad.set("RT", 1);
    const first = controller.tick(0.1, true);
    expect(first?.pressed).toEqual([
      { input: "A", actions: ["gearUp", "pitStop"] },
      { input: "RT", actions: [] },
    ]);
    expect(controller.tick(0.2, true)?.pressed).toEqual([]);
    pad.set("A", 0);
    pad.set("Menu", 1);
    const second = controller.tick(0.3, true);
    expect(second?.released).toEqual(["A"]);
    expect(second?.pause).toBe(true);
  });

  test("an overlay on screen during the race, like the garage, turns the controller back into a menu pad", () => {
    const { pad, keys, overlay, controller } = rig();
    controller.tick(0, true);
    overlay.on = true;
    expect(controller.tick(0.1, true)).toBeNull();
    pad.set("A", 1);
    expect(controller.tick(0.2, true)).toBeNull();
    expect(keys).toEqual(["down Enter"]);
  });

  test("vibration follows kerbs and crashes, scales with the strength setting, is rate limited and stops in menus", () => {
    const { pad, store, controller } = rig();
    controller.tick(0, true);
    pad.set("A", 1);
    controller.tick(0.01, true);
    controller.rumble(0.5, 1, 0);
    controller.rumble(0.5, 1, 0.03);
    controller.rumble(0.5, 1, 0.1);
    expect(pad.effects).toEqual([
      { weak: 0.35, strong: 0.7 },
      { weak: 0.35, strong: 0.7 },
    ]);
    controller.tick(0.2, false);
    expect(pad.resets).toBe(1);
    controller.rumble(1, 1, 0.3);
    expect(pad.effects).toHaveLength(2);
    controller.tick(0.4, true);
    store.tune("vibration", 0);
    controller.rumble(1, 1, 0.5);
    expect(pad.effects).toHaveLength(2);
  });

  test("with two controllers the one that was last used drives", () => {
    const { pads, controller } = rig();
    const second = new FakePad(1);
    pads.push(second);
    controller.tick(0, true);
    expect(controller.slot).toBe(1);
    second.set("RT", 1);
    controller.tick(0.1, true);
    expect(controller.slot).toBe(2);
    expect(controller.analog()?.throttle).toBe(1);
  });
});
