import { describe, expect, test } from "vitest";
import {
  actionsOn,
  assign,
  controls,
  defaultBindings,
  HeldActions,
  keyLabel,
  readBindings,
  unassign,
  unbound,
  writeBindings,
} from "../../apps/client/src/game/key-bindings.ts";

describe("keyboard bindings", () => {
  test("no two actions share a default key, except Gear Up and Manual Pit Stop on Space", () => {
    const defaults = defaultBindings();
    const shared = new Map<string, string[]>();
    for (const control of controls)
      for (const code of defaults[control.id])
        if (code !== null)
          shared.set(code, [...(shared.get(code) ?? []), control.id]);
    const clashes = [...shared].filter(([, ids]) => ids.length > 1);
    expect(clashes).toEqual([["Space", ["gearUp", "pitStop"]]]);
  });

  test("binding a key another action uses moves it over and says where from; an action left with no key is flagged", () => {
    const first = assign(defaultBindings(), "boost", 0, "KeyW");
    if (!first.ok) throw new Error(first.reason);
    expect(first.bindings.boost).toEqual(["KeyW", "KeyB"]);
    expect(first.bindings.accelerate).toEqual([null, "ArrowUp"]);
    expect(first.moved).toEqual([{ action: "accelerate", slot: 0 }]);
    expect(unbound(first.bindings)).toEqual([]);

    const second = assign(first.bindings, "boost", 1, "ArrowUp");
    if (!second.ok) throw new Error(second.reason);
    expect(second.bindings.accelerate).toEqual([null, null]);
    expect(unbound(second.bindings).map((c) => c.id)).toEqual(["accelerate"]);
    expect(actionsOn(second.bindings, "ArrowUp")).toEqual(["boost"]);
    expect(actionsOn(second.bindings, "KeyB")).toEqual([]);
  });

  test("a key moves between an action's own slots instead of appearing twice, and Gear Up keeps a key it shares with Manual Pit Stop", () => {
    const own = assign(defaultBindings(), "accelerate", 1, "KeyW");
    if (!own.ok) throw new Error(own.reason);
    expect(own.bindings.accelerate).toEqual([null, "KeyW"]);
    expect(own.moved).toEqual([]);

    const shared = assign(defaultBindings(), "pitStop", 1, "KeyE");
    if (!shared.ok) throw new Error(shared.reason);
    expect(shared.bindings.pitStop).toEqual(["Space", "KeyE"]);
    expect(shared.bindings.gearUp).toEqual(["Space", "KeyE"]);
    expect(shared.moved).toEqual([]);

    const gearDown = assign(defaultBindings(), "gearDown", 0, "Space");
    if (!gearDown.ok) throw new Error(gearDown.reason);
    expect(gearDown.bindings.gearUp).toEqual([null, "KeyE"]);
    expect(gearDown.bindings.pitStop).toEqual([null, null]);
  });

  test("Esc stays on Pause and the system key can't be bound", () => {
    expect(assign(defaultBindings(), "accelerate", 0, "Escape")).toEqual({
      ok: false,
      reason: "Esc is kept for Pause.",
    });
    expect(assign(defaultBindings(), "boost", 1, "MetaLeft").ok).toBe(false);
  });

  test("saved keys come back as saved, survive bad data, and win over defaults of actions the save doesn't know", () => {
    const custom = unassign(
      (() => {
        const moved = assign(defaultBindings(), "accelerate", 0, "KeyI");
        if (!moved.ok) throw new Error(moved.reason);
        return moved.bindings;
      })(),
      "brake",
      1,
    );
    expect(readBindings(writeBindings(custom))).toEqual(custom);

    expect(readBindings("{not json")).toEqual(defaultBindings());
    expect(readBindings(null)).toEqual(defaultBindings());

    const old = readBindings(
      JSON.stringify({ version: 1, keys: { boost: ["KeyW", null] } }),
    );
    expect(old.boost).toEqual(["KeyW", null]);
    expect(old.accelerate).toEqual([null, "ArrowUp"]);

    const broken = readBindings(
      JSON.stringify({
        keys: {
          accelerate: ["Escape", "KeyK"],
          brake: ["KeyK", 7],
          steerLeft: ["KeyK"],
        },
      }),
    );
    expect(broken.accelerate).toEqual([null, "KeyK"]);
    expect(broken.brake).toEqual(["KeyS", "ArrowDown"]);
    expect(broken.steerLeft).toEqual(["KeyA", "ArrowLeft"]);
  });

  test("keys are named by the player's own keyboard layout when the browser gives one", () => {
    const azerty = new Map([
      ["KeyQ", "a"],
      ["KeyW", "z"],
      ["Semicolon", "m"],
    ]);
    expect(keyLabel("KeyW", azerty)).toBe("Z");
    expect(keyLabel("KeyQ", azerty)).toBe("A");
    expect(keyLabel("Semicolon", azerty)).toBe("M");
    expect(keyLabel("ArrowUp", azerty)).toBe("↑");
    expect(keyLabel("KeyW")).toBe("W");
    expect(keyLabel("Numpad0")).toBe("Num 0");
    expect(keyLabel("ShiftLeft")).toBe("Shift");
    expect(keyLabel("Lang1")).toBe("Lang1");
  });

  test("with two keys held for one pedal, letting go of one keeps it held; a pause lets go of everything", () => {
    const held = new HeldActions();
    held.press("KeyW", ["accelerate"]);
    held.press("ArrowUp", ["accelerate"]);
    held.press("Space", ["gearUp", "pitStop"]);
    expect(held.lift("KeyW")).toEqual([]);
    expect(held.lift("ArrowUp")).toEqual(["accelerate"]);
    expect(held.lift("ArrowUp")).toEqual([]);
    held.press("KeyS", ["brake"]);
    expect(held.releaseAll().sort()).toEqual(["brake", "gearUp", "pitStop"]);
    expect(held.lift("KeyS")).toEqual([]);
  });
});
