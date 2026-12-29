import { describe, expect, test } from "vitest";
import {
  ControllerBindingStore,
  controllerControls,
  type ControllerInput,
  defaultControllerBindings,
  inputValue,
  unboundActions,
  wheelProfile,
} from "../../apps/client/src/game/controller-bindings.ts";
import { Controller } from "../../apps/client/src/game/controller.ts";
import { screenKeys } from "../../apps/client/src/game/controller-menus.ts";
import { InputSources } from "../../apps/client/src/game/input-sources.ts";
import {
  centreCommands,
  shakeCommand,
  steeringWeight,
  WheelForce,
} from "../../apps/client/src/game/wheel-force.ts";
import {
  deviceKey,
  setupSteps,
  Wheels,
  WheelSetup,
} from "../../apps/client/src/game/wheel.ts";
import { g29Id, RawWheel } from "../support/wheel.ts";

function rig(wheel = new RawWheel()) {
  const keys: string[] = [];
  const felt: string[] = [];
  const store = new ControllerBindingStore(wheelProfile);
  const wheels = new Wheels();
  const pads = [wheel];
  const controller = new Controller(
    new ControllerBindingStore(),
    new InputSources(null, () => 0),
    store,
    wheels,
    {
      drive: (weight, shake) => {
        felt.push(`drive ${weight.toFixed(2)} ${shake.toFixed(2)}`);
      },
      rest: () => {
        felt.push("rest");
      },
    },
  );
  controller.use({
    gamepads: () => pads.map((pad) => pad.gamepad),
    emit: (type, key) => {
      keys.push(`${type} ${key}`);
    },
    menu: () => ({ keys: screenKeys, overlay: false }),
    paint: () => undefined,
  });
  return { wheel, pads, keys, felt, store, wheels, controller };
}

function down(wheels: Wheels, wheel: RawWheel): ControllerInput[] {
  const pad = wheels.adapt(wheel.gamepad);
  const inputs: ControllerInput[] = [
    "A",
    "B",
    "X",
    "Y",
    "LB",
    "RB",
    "View",
    "Menu",
    "Up",
    "Down",
    "Left",
    "Right",
    "E3",
  ];
  return inputs.filter((input) => inputValue(pad, input) > 0.5);
}

describe("steering wheel in the race", () => {
  test("half of the 360 degree steering rotation is full lock on a 900 degree wheel, in direct proportion and left positive", () => {
    const { wheel, controller, store } = rig();
    controller.tick(0, true);
    const steerAt = (degrees: number) => {
      wheel.axes[0] = degrees / 450;
      controller.tick(1, true);
      return controller.analog()?.steer ?? NaN;
    };
    expect(steerAt(0)).toBeCloseTo(0, 5);
    expect(steerAt(-90)).toBeCloseTo(0.5, 5);
    expect(steerAt(9)).toBeCloseTo(-0.05, 5);
    expect(steerAt(180)).toBe(-1);
    expect(steerAt(400)).toBe(-1);
    store.tune("steerRotation", 720);
    expect(steerAt(-90)).toBeCloseTo(0.25, 5);
    expect(controller.analog()?.stick).toBe(2);
  });

  test("pedals read as released until the browser gets their first report, then run from rest to floor", () => {
    const { wheel, controller } = rig();
    wheel.axes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    controller.tick(0, true);
    controller.tick(1, true);
    expect(controller.analog()).toMatchObject({ throttle: 0, brake: 0 });
    wheel.axes = [0, 1, -1, 0, 0, 1, 0, 0, 0, 9 / 7];
    expect(controller.tick(2, true)?.pressed.flatMap((p) => p.actions)).toEqual(
      [],
    );
    expect(controller.analog()).toMatchObject({ throttle: 1, brake: 0 });
    wheel.axes[2] = 1;
    wheel.axes[5] = 0;
    controller.tick(3, true);
    expect(controller.analog()?.throttle).toBe(0);
    expect(controller.analog()?.brake).toBeCloseTo(0.5, 1);
  });

  test("the paddles change gear, right for up, and Options pauses", () => {
    const { wheel, controller } = rig();
    controller.tick(0, true);
    wheel.buttons[4] = true;
    expect(controller.tick(1, true)?.pressed[0]?.actions).toContain("gearUp");
    wheel.buttons[4] = false;
    wheel.buttons[5] = true;
    expect(controller.tick(2, true)?.pressed[0]?.actions).toEqual(["gearDown"]);
    wheel.buttons[9] = true;
    expect(controller.tick(3, true)?.pause).toBe(true);
  });

  test("the motor follows weight and road feel while driving and rests in menus", () => {
    const { controller, felt } = rig();
    controller.tick(0, false);
    expect(felt.at(-1)).toBe("rest");
    felt.length = 0;
    controller.tick(1, true);
    controller.feel(1, 0.4, 1);
    expect(felt).toEqual(["drive 0.50 0.20"]);
    controller.tick(2, false);
    controller.feel(1, 1, 2);
    expect(felt.at(-1)).toBe("rest");
  });
});

describe("steering wheel in menus", () => {
  test("a wheel left turned never moves a menu, the d-pad does", () => {
    const { wheel, controller, keys } = rig();
    controller.tick(0, false);
    wheel.axes[0] = -1;
    controller.tick(1, false);
    controller.tick(2, false);
    expect(keys).toEqual([]);
    wheel.axes[9] = -1 + 4 * (2 / 7);
    controller.tick(3, false);
    expect(keys).toEqual(["keydown ArrowDown"]);
  });

  test("a turned wheel or held pedal does not take over from a controller in use", () => {
    const { wheel, controller, pads } = rig(new RawWheel(g29Id, 1));
    const other = new RawWheel("Some pad", 0, 17);
    other.axes = [0, 0, 0, 0];
    pads.unshift(other);
    controller.tick(0, false);
    wheel.axes[0] = -1;
    wheel.axes[2] = -1;
    controller.tick(1, false);
    expect(controller.wheel).toBeNull();
    wheel.buttons[0] = true;
    controller.tick(2, false);
    expect(controller.wheel).not.toBeNull();
  });
});

describe("wheel models", () => {
  test("the browser id styles all give the same device", () => {
    expect(deviceKey(g29Id)).toBe("046d:c24f");
    expect(deviceKey("046d-c24f-G29 Driving Force")).toBe("046d:c24f");
    expect(deviceKey("46d-c24f-G29 Driving Force")).toBe("046d:c24f");
    expect(deviceKey("Some pad")).toBeNull();
  });

  test("an ordinary controller is passed through untouched", () => {
    const pad = new RawWheel("Pad (Vendor: 045e Product: 028e)").gamepad;
    expect(new Wheels().adapt(pad)).toBe(pad);
  });

  test("diagonals on the hat press both directions and its rest value presses none", () => {
    const wheel = new RawWheel();
    const wheels = new Wheels();
    expect(down(wheels, wheel)).toEqual([]);
    wheel.axes[9] = -1 + 2 / 7;
    expect(down(wheels, wheel)).toEqual(["Up", "Right"]);
    wheel.axes[9] = 1;
    expect(down(wheels, wheel)).toEqual(["Up", "Left"]);
    wheel.axes[9] = 0;
    expect(down(wheels, wheel)).toEqual([]);
  });

  test("on Linux the G29 has six packed axes with the hat last", () => {
    const wheel = new RawWheel();
    wheel.axes = [0, 1, -1, 1, 0, 1];
    const pad = new Wheels().adapt(wheel.gamepad);
    expect(inputValue(pad, "RT")).toBe(1);
    expect(inputValue(pad, "LT")).toBe(0);
    expect(inputValue(pad, "Down")).toBe(1);
  });

  test.each([
    ["046d", "c262", [0, 1, 1, 0, 0, 1], 1, 2, -1],
    ["046d", "c268", [0, 0, 0, -1, -1, -1], 3, 4, 1],
    ["044f", "b677", [0, 1, 0, 0, 0, 1], 5, 1, -1],
    ["0eb7", "0020", [0, 1, 1, 0, 0, 1], 2, 5, -1],
  ])(
    "%s:%s idles with both pedals up, and each pedal reaches the floor, even when it was held as the wheel connected",
    (vendor, product, rest, throttle, brake, floor) => {
      const wheel = new RawWheel(
        `Wheel (Vendor: ${vendor} Product: ${product})`,
      );
      const start = [...rest, 0, 0, 0, 9 / 7];
      const wheels = new Wheels();
      const read = () => {
        const pad = wheels.adapt(wheel.gamepad);
        return [inputValue(pad, "RT"), inputValue(pad, "LT")];
      };
      wheel.axes = [...start];
      wheel.axes[throttle] = floor;
      expect(read()).toEqual([1, 0]);
      wheel.axes = [...start];
      expect(read()).toEqual([0, 0]);
      wheel.axes[brake] = floor;
      expect(read()).toEqual([0, 1]);
    },
  );

  test("a wheel with pedals nobody has checked never drives by itself: a combined pedal axis resting at the centre leaves the keyboard in charge until setup", () => {
    const wheel = new RawWheel("Driving Force (Vendor: 046d Product: c294)");
    wheel.axes = [0.004, 0.004, 0, 0, 0, 0, 0, 0, 0, 9 / 7];
    const { controller } = rig(wheel);
    controller.tick(0, true);
    expect(controller.preview()).toMatchObject({ throttle: 0, brake: 0 });
    expect(controller.analog()).toBeNull();
    expect(controller.wheel).toMatchObject({ drives: false, exclusive: false });
  });

  test("a pedal at the end of an unknown wheel's axes is not taken for a held direction", () => {
    const wheel = new RawWheel("Mystery Racing Wheel", 0, 14);
    wheel.axes = [0, 0, 0, 0, 1, 1];
    expect(down(new Wheels(), wheel)).toEqual([]);
  });

  test("a button box with a latched high button does not fight a controller over who is driving", () => {
    const { controller, pads } = rig(new RawWheel("Button box", 1, 32));
    const trigger = new RawWheel("Some pad", 0, 17);
    trigger.axes = [0, 0, 0, 0];
    trigger.buttons[7] = true;
    pads.unshift(trigger);
    if (pads[1]) {
      pads[1].axes = [];
      pads[1].buttons[26] = true;
    }
    for (let now = 0; now < 4; now++) {
      controller.tick(now, true);
      expect(controller.slot).toBe(1);
    }
  });

  test("a G29 reported in a shape the game has not been checked with asks for setup instead of locking the keyboard out", () => {
    const ready = (axes: number, buttons: number) => {
      const wheel = new RawWheel(g29Id, 0, buttons);
      wheel.axes = Array.from({ length: axes }, () => 0);
      const { controller } = rig(wheel);
      controller.tick(0, false);
      return controller.wheel?.ready;
    };
    expect(ready(10, 25)).toBe(true);
    expect(ready(6, 25)).toBe(true);
    expect(ready(5, 29)).toBe(false);
    expect(ready(10, 12)).toBe(false);
  });

  test("every wheel action has its own default button, and none needed is missing", () => {
    const defaults = defaultControllerBindings(wheelProfile);
    const inputs = controllerControls.flatMap((c) =>
      c.id === "pitStop" ? [] : (defaults[c.id] ?? []),
    );
    expect(new Set(inputs).size).toBe(inputs.length);
    expect(unboundActions(defaults)).toEqual([]);
  });
});

describe("wheel setup", () => {
  test("teaches an unknown wheel with a mirrored axis, unusual pedals and shuffled buttons", () => {
    const wheel = new RawWheel("Mystery Racing Wheel", 0, 14);
    wheel.axes = [1, 0.02, -1, 0, 0, 0, 0, 0, 0, 9 / 7];
    const { controller, wheels } = rig(wheel);
    controller.tick(0, false);
    expect(controller.wheel?.ready).toBe(false);
    let done = false;
    expect(
      controller.startSetup(() => {
        done = true;
      }),
    ).toBe(true);
    let now = 1;
    const tick = () => controller.tick(now++, false);
    const axis = (i: number, values: number[]) => {
      for (const value of values) {
        wheel.axes[i] = value;
        tick();
      }
    };
    tick();
    axis(1, [0.1, 0.3, 0.02]);
    axis(2, [0, 0.9, 0, -1]);
    axis(0, [0.3, -1, 0.4, 1]);
    for (const raw of [7, 6, 11, 12, 13]) {
      wheel.buttons[raw] = true;
      tick();
      wheel.buttons[raw] = false;
      tick();
    }
    expect(done).toBe(true);
    expect(controller.wheel?.ready).toBe(true);
    wheel.axes[1] = 0.2;
    wheel.axes[2] = 0.9;
    wheel.buttons[7] = true;
    const pad = wheels.adapt(wheel.gamepad);
    expect(pad.axes[0]).toBeCloseTo(-0.2, 5);
    expect(inputValue(pad, "RT")).toBe(1);
    expect(inputValue(pad, "LT")).toBe(0);
    expect(down(wheels, wheel)).toEqual(["RB"]);
  });

  test("the button chosen for Pause does not also press Pause as setup ends", () => {
    const { controller, wheel, keys } = rig();
    controller.tick(0, false);
    let done = false;
    controller.startSetup(() => {
      done = true;
    });
    let now = 1;
    const tick = () => controller.tick(now++, false);
    tick();
    for (const [i, value] of [
      [0, -0.3],
      [0, 0],
      [2, -1],
      [2, 1],
      [5, -1],
      [5, 1],
    ] as const) {
      wheel.axes[i] = value;
      tick();
    }
    for (const raw of [4, 5, 0, 2, 8]) {
      wheel.buttons[raw] = true;
      tick();
      tick();
      wheel.buttons[raw] = false;
      tick();
    }
    expect(done).toBe(true);
    expect(keys).toEqual([]);
    wheel.buttons[8] = true;
    tick();
    expect(keys).toEqual(["keydown Escape"]);
  });

  test("listening for one button ends setup, and starting setup ends listening", () => {
    const { controller, wheel } = rig();
    controller.tick(0, false);
    controller.startSetup(() => undefined);
    let heard = "";
    controller.listen((input) => {
      heard = String(input);
    });
    expect(controller.setupStep).toBeNull();
    wheel.buttons[3] = true;
    controller.tick(1, false);
    expect(heard).toBe("Y");
    controller.tick(2, true);
    expect(controller.analog()).not.toBeNull();
    controller.listen(() => undefined);
    controller.startSetup(() => undefined);
    expect(controller.listening).toBe(false);
  });

  test("a pedal axis waking from the browser's placeholder zero is not taken for a press", () => {
    const wheel = new RawWheel();
    wheel.axes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const setup = new WheelSetup({});
    setup.update(wheel.gamepad);
    wheel.axes = [0.01, 1, 1, 0, 0, 1, 0, 0, 0, 9 / 7];
    setup.update(wheel.gamepad);
    expect(setup.text).toBe(setupSteps[0].text);
    wheel.axes[0] = -0.3;
    setup.update(wheel.gamepad);
    expect(setup.at).toBe(1);
  });
});

describe("force feedback", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  const wrongInterface = () => Promise.reject(new Error("wrong interface"));

  async function motor(delay?: () => Promise<void>) {
    const sent: number[][] = [];
    const make = () => ({
      opened: true,
      vendorId: 0x046d,
      productId: 0xc24f,
      collections: [{ usagePage: 1, usage: 4, outputReports: [{}] }],
      open: () => Promise.resolve(),
      sendReport: async (_id: number, data: Uint8Array) => {
        sent.push([...data]);
        await delay?.();
      },
    });
    let device = make();
    const heard = new Map<string, (event: { device: typeof device }) => void>();
    const force = new WheelForce({
      getDevices: () =>
        Promise.resolve([
          { ...device, collections: [], sendReport: wrongInterface },
          device,
        ]),
      requestDevice: () => Promise.resolve([device]),
      addEventListener: (type, listener) => {
        heard.set(type, listener);
      },
    });
    await force.resume();
    await settle();
    const replug = () => {
      heard.get("disconnect")?.({ device });
      expect(force.state).toBe("off");
      device = make();
      heard.get("connect")?.({ device });
    };
    return { sent, force, replug };
  }

  test("starting clears a push left over from a page that closed mid-shake", async () => {
    const { sent } = await motor();
    expect(sent[0]?.[0]).toBe(0x13);
  });

  test("force feedback comes back by itself after the wheel is unplugged and plugged in", async () => {
    const { sent, force, replug } = await motor();
    replug();
    await settle();
    expect(force.state).toBe("on");
    sent.length = 0;
    force.drive(1, 0, 5);
    expect(sent[0]?.[0]).toBe(0xfe);
  });

  test("a closing page stops the shake at once, without waiting for the report on its way, and nothing pushes after it", async () => {
    const waiting: (() => void)[] = [];
    let slow = false;
    const { sent, force } = await motor(() =>
      slow
        ? new Promise((resolve) => waiting.push(resolve))
        : Promise.resolve(),
    );
    slow = true;
    force.drive(1, 1, 1);
    expect(sent.at(-1)?.[0]).toBe(0xfe);
    const before = sent.length;
    force.stop();
    expect(sent.slice(before).map((c) => c[0])).toEqual([0x13]);
    slow = false;
    waiting.forEach((resolve) => {
      resolve();
    });
    await settle();
    expect(sent.slice(before).map((c) => c[0])).not.toContain(0x11);
  });

  test("with Steering Weight at 0 the wheel stays free in menus too", async () => {
    const { sent, force } = await motor();
    force.drive(0, 0, 1);
    await settle();
    force.rest(0, 2);
    await settle();
    expect(sent.some((c) => c[0] === 0xfe)).toBe(false);
  });

  test("the centring spring uses the driver's command and never leaves its byte range", () => {
    expect(centreCommands(0)).toEqual([[0xf5, 0, 0, 0, 0, 0, 0]]);
    expect(centreCommands(0xaaaa / 0xffff)[0]).toEqual([
      0xfe, 0x0d, 6, 6, 0x80, 0, 0,
    ]);
    for (let m = 0; m <= 1.2; m += 0.05)
      for (const byte of centreCommands(m).flat()) {
        expect(Number.isInteger(byte)).toBe(true);
        expect(byte).toBeLessThanOrEqual(0xff);
      }
  });

  test("shaking pushes equally both ways around no force, capped at a third of the motor", () => {
    const right = (shakeCommand(5, true)[2] ?? 0) - 0x80;
    const left = (shakeCommand(5, false)[2] ?? 0) - 0x80;
    expect(right).toBe(-left);
    expect(right).toBeGreaterThan(20);
    expect(right).toBeLessThan(43);
  });

  test("the wheel is heavier at speed and lighter when the front tyres slide", () => {
    const grip = [{ skid: 0 }, { skid: 0 }];
    const slide = [{ skid: 1 }, { skid: 1 }];
    expect(steeringWeight(80, grip)).toBeGreaterThan(steeringWeight(10, grip));
    expect(steeringWeight(80, slide)).toBeLessThan(
      0.6 * steeringWeight(80, grip),
    );
  });

  test("a shake is always switched off, even when the stop arrives while a report is still being sent", async () => {
    let release: () => void = () => undefined;
    let slow = false;
    const { sent, force } = await motor(() =>
      slow
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve(),
    );
    force.drive(1, 0, 0);
    await settle();
    slow = true;
    force.drive(1, 1, 1);
    expect(sent.at(-1)?.[0]).toBe(0x11);
    force.rest(1, 1.01);
    slow = false;
    release();
    await settle();
    expect(sent.at(-1)?.[0]).toBe(0x13);
  });

  test("a shake stops by itself when the game stalls", async () => {
    const { sent, force } = await motor();
    force.drive(1, 1, 1);
    await settle();
    expect(sent.at(-1)?.[0]).toBe(0x11);
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(sent.findLast((c) => c[0] !== 0xf5)?.[0]).toBe(0x13);
  });
});
