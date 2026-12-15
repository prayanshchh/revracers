import { describe, expect, test } from "vitest";
import {
  assignInput,
  clearInput,
  controllerControls,
  type ControllerInput,
  defaultControllerBindings,
  defaultTuning,
  type GamepadLike,
  inputValue,
  padHint,
  readControllerSettings,
  shaped,
  unboundActions,
  writeControllerSettings,
} from "../../apps/client/src/game/controller-bindings.ts";

function pad(
  axes: number[] = [0, 0, 0, 0],
  values: Partial<Record<number, { pressed?: boolean; value?: number }>> = {},
): GamepadLike {
  return {
    id: "test",
    index: 0,
    mapping: "standard",
    connected: true,
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({
      pressed: values[i]?.pressed ?? false,
      value: values[i]?.value ?? 0,
    })),
  };
}

describe("controller bindings", () => {
  test("no two actions share a default button, except Gear Up and Manual Pit Stop on A", () => {
    const defaults = defaultControllerBindings();
    const shared = new Map<ControllerInput, string[]>();
    for (const control of controllerControls) {
      const input = defaults[control.id];
      if (input !== null)
        shared.set(input, [...(shared.get(input) ?? []), control.id]);
    }
    const clashes = [...shared].filter(([, ids]) => ids.length > 1);
    expect(clashes).toEqual([["A", ["gearUp", "pitStop"]]]);
    expect(unboundActions(defaults)).toEqual([]);
  });

  test("binding a button another action uses moves it over and says where from; Menu stays on Pause", () => {
    const moved = assignInput(defaultControllerBindings(), "boost", "Y");
    if (!moved.ok) throw new Error(moved.reason);
    expect(moved.bindings.boost).toBe("Y");
    expect(moved.bindings.straightMode).toBeNull();
    expect(moved.moved).toEqual(["straightMode"]);

    const pedal = assignInput(moved.bindings, "boost", "RT");
    if (!pedal.ok) throw new Error(pedal.reason);
    expect(pedal.bindings.accelerate).toBeNull();
    expect(unboundActions(pedal.bindings).map((c) => c.id)).toEqual([
      "accelerate",
    ]);

    const shared = assignInput(defaultControllerBindings(), "pitStop", "A");
    if (!shared.ok) throw new Error(shared.reason);
    expect(shared.bindings.gearUp).toBe("A");
    expect(shared.moved).toEqual([]);

    expect(assignInput(defaultControllerBindings(), "camera", "Menu")).toEqual({
      ok: false,
      reason: "Menu is kept for Pause.",
    });
  });

  test("saved buttons and tuning come back as saved and survive bad data", () => {
    const moved = assignInput(defaultControllerBindings(), "gearUp", "RB");
    if (!moved.ok) throw new Error(moved.reason);
    const saved = {
      bindings: clearInput(moved.bindings, "mfd"),
      tuning: { ...defaultTuning(), steerDeadzone: 20, vibration: 0 },
    };
    expect(readControllerSettings(writeControllerSettings(saved))).toEqual(
      saved,
    );

    const fresh = {
      bindings: defaultControllerBindings(),
      tuning: defaultTuning(),
    };
    expect(readControllerSettings("{not json")).toEqual(fresh);
    expect(readControllerSettings(null)).toEqual(fresh);
    expect(readControllerSettings("[]")).toEqual(fresh);

    const broken = readControllerSettings(
      JSON.stringify({
        buttons: {
          accelerate: "Turbo",
          brake: "Menu",
          gearUp: "LB",
          boost: "LB",
          camera: 4,
        },
        tuning: { steerDeadzone: 400, brakeSaturation: "lots", vibration: -5 },
      }),
    );
    expect(broken.bindings.accelerate).toBe("RT");
    expect(broken.bindings.brake).toBe("LT");
    expect(broken.bindings.gearUp).toBe("LB");
    expect(broken.bindings.boost).toBeNull();
    expect(broken.bindings.camera).toBe("RB");
    expect(broken.tuning.steerDeadzone).toBe(50);
    expect(broken.tuning.brakeSaturation).toBe(defaultTuning().brakeSaturation);
    expect(broken.tuning.vibration).toBe(0);
  });

  test("HUD hints name each controller button once, so they fit the small glyphs: a stick or the d-pad once with its arrows, unbound actions left out", () => {
    const defaults = defaultControllerBindings();
    expect(
      padHint(defaults, ["accelerate", "steerLeft", "brake", "steerRight"]),
    ).toBe("RT LS←→ LT");
    expect(padHint(defaults, ["brakeBiasDown", "brakeBiasUp"])).toBe("D←→");
    expect(padHint(defaults, ["fuelMix"])).toBe("D↓");
    expect(padHint(defaults, ["differentialDown", "differentialUp"])).toBe(
      "RS←→",
    );
    expect(padHint(defaults, ["wingChange"])).toBe("RS↓");
    expect(padHint(defaults, ["tyreSoft", "tyreMedium"])).toBe("");
    expect(padHint(defaults, ["phone"])).toBe("");
    expect(padHint(defaults, ["gearUp"])).toBe("A");
  });

  test("stick directions, triggers and buttons read as 0 to 1, whatever the browser reports", () => {
    const state = pad([-0.8, 0.3, 0.5, Number.NaN], {
      0: { pressed: true, value: 0 },
      6: { pressed: true, value: 0.4 },
      7: { value: 1.7 },
    });
    expect(inputValue(state, "LS-Left")).toBeCloseTo(0.8);
    expect(inputValue(state, "LS-Right")).toBe(0);
    expect(inputValue(state, "LS-Down")).toBeCloseTo(0.3);
    expect(inputValue(state, "LS-Up")).toBe(0);
    expect(inputValue(state, "RS-Right")).toBeCloseTo(0.5);
    expect(inputValue(state, "RS-Up")).toBe(0);
    expect(inputValue(state, "RS-Down")).toBe(0);
    expect(inputValue(state, "A")).toBe(1);
    expect(inputValue(state, "LT")).toBeCloseTo(0.4);
    expect(inputValue(state, "RT")).toBe(1);
    expect(inputValue(pad([], {}), "LS-Left")).toBe(0);
  });

  test("deadzone ignores small movements, saturation reaches full early and linearity softens the centre", () => {
    expect(Object.is(shaped(-0.05, 8, 0), 0)).toBe(true);
    expect(shaped(0.08, 8, 0)).toBe(0);
    expect(shaped(0.54, 8, 0)).toBeCloseTo(0.5);
    expect(shaped(-0.54, 8, 0)).toBeCloseTo(-0.5);
    expect(shaped(0.9, 0, 10)).toBe(1);
    expect(shaped(0.45, 0, 10)).toBeCloseTo(0.5);
    expect(shaped(1, 8, 5)).toBe(1);
    const soft = shaped(0.5, 0, 0, 100);
    expect(soft).toBeLessThan(0.2);
    expect(soft).toBeGreaterThan(0);
    expect(shaped(1, 0, 0, 100)).toBe(1);
    expect(shaped(0.6, 50, 50)).toBe(1);
  });
});
