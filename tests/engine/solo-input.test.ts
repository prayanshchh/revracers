import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { engineKey } from "../../apps/client/src/game/keys.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  type CarInput,
  type CarInputs,
  sendInput,
  stateHash,
} from "../support/car-input.ts";
import { carPoses, sessionKind, startField } from "../support/race-weekend.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import { wasm } from "../support/speed-dreams.ts";

type Solo = RaceSystems &
  CarInputs &
  Awaited<ReturnType<typeof startField>> & {
    _sdKey: (key: number, state: number) => void;
  };

interface Controls {
  key: (
    name: "accelerate" | "brake" | "steerLeft" | "steerRight",
    down: boolean,
  ) => void;
  analog: (
    active: boolean,
    steer: number,
    throttle: number,
    brake: number,
  ) => void;
  direct: (on: boolean) => void;
  stick: (kind: number) => void;
  limit: (speed: number) => void;
  hold: (on: boolean) => void;
  mode: (mode: number) => void;
  overtake: () => void;
}

const slot: Record<string, keyof CarInput> = {
  accelerate: "accelerate",
  brake: "decelerate",
  steerLeft: "left",
  steerRight: "right",
};

function viewerControls(m: Solo): Controls {
  return {
    key: (name, down) => {
      m._sdKey(engineKey(name) ?? 0, down ? 1 : 0);
    },
    analog: (active, steer, throttle, brake) => {
      m._sdInputAnalog(active ? 1 : 0, steer, throttle, brake);
    },
    direct: (on) => {
      m._sdInputSteerDirect(on ? 1 : 0);
    },
    stick: (kind) => {
      m._sdInputStick(kind);
    },
    limit: (speed) => {
      m._sdInputSpeedLimit(speed);
    },
    hold: (on) => {
      m._sdInputPitHold(on ? 1 : 0);
    },
    mode: (mode) => {
      m._sdEnergyMode(mode);
    },
    overtake: () => {
      m._sdEnergyOvertake(1);
    },
  };
}

function carControls(m: Solo): Controls {
  const state: CarInput = {};
  const send = (once: CarInput = {}) => sendInput(m, 0, { ...state, ...once });
  return {
    key: (name, down) => {
      state[slot[name] ?? "left"] = down ? 1 : 0;
      send();
    },
    analog: (active, steer, throttle, brake) => {
      Object.assign(state, { analog: active ? 1 : 0, steer, throttle, brake });
      send();
    },
    direct: (on) => {
      state.steerDirect = on ? 1 : 0;
      send();
    },
    stick: (kind) => {
      state.stick = kind;
      send();
    },
    limit: (speed) => {
      state.speedLimit = speed;
      send();
    },
    hold: (on) => {
      state.pitHold = on ? 1 : 0;
      send();
    },
    mode: (energyMode) => send({ energyMode }),
    overtake: () => send({ overtake: 1 }),
  };
}

function script(c: Controls, step: number): void {
  const events: Record<number, () => void> = {
    0: () => {
      c.key("accelerate", true);
    },
    600: () => {
      c.key("steerLeft", true);
    },
    700: () => {
      c.key("steerLeft", false);
    },
    1200: () => {
      c.key("steerRight", true);
    },
    1230: () => {
      c.key("steerLeft", true);
    },
    1260: () => {
      c.key("steerRight", false);
    },
    1300: () => {
      c.key("steerLeft", false);
    },
    1800: () => {
      c.key("accelerate", false);
      c.key("brake", true);
    },
    2300: () => {
      c.key("brake", false);
    },
    3000: () => {
      c.overtake();
    },
    3200: () => {
      c.mode(3);
    },
    3500: () => {
      c.limit(15);
    },
    3800: () => {
      c.stick(1);
    },
    4400: () => {
      c.limit(0);
    },
    4600: () => {
      c.hold(true);
    },
    4300: () => {
      c.stick(2);
    },
    4800: () => {
      c.hold(false);
    },
    4900: () => {
      c.stick(0);
    },
    5200: () => {
      c.direct(true);
    },
  };
  events[step]?.();
  if (step >= 2400 && step % 50 === 0)
    c.analog(
      true,
      Math.sin(step / 400) * 0.3,
      0.6 + Math.sin(step / 170) * 0.4,
      step % 900 < 120 ? 0.7 : 0,
    );
}

async function drive(route: (m: Solo) => Controls) {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no field");
  const m = (await startField({
    kind: sessionKind.race,
    laps: 3,
    seed: 2,
    plan: { entrants: [player], slots: [0] },
    autopilot: false,
  })) as unknown as Solo;
  const controls = route(m);
  const clock = () =>
    new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 1)[0] ?? 0;
  while (clock() < 0) {
    controls.analog(true, 0, 0, 1);
    m._sdStep(5);
  }
  controls.analog(false, 0, 0, 0);
  const hashes: string[] = [];
  for (let step = 0; step < 6000; step++) {
    script(controls, step);
    m._sdStep(1);
    if (step % 500 === 499) hashes.push(stateHash(m, 0));
  }
  return { hashes, distance: carPoses(m, 1)[0]?.distance ?? 0 };
}

describe.runIf(existsSync(wasm))("one input path for solo and server", () => {
  test("the solo keyboard and pad exports drive the car bit for bit like the per-car input", async () => {
    const viewer = await drive(viewerControls);
    const car = await drive(carControls);
    expect(viewer.distance).toBeGreaterThan(100);
    expect(car.hashes).toEqual(viewer.hashes);
  }, 600_000);
});
