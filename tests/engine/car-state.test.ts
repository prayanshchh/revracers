import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  type CarInputs,
  fieldHash,
  readState,
  sendInput,
  stateHash,
} from "../support/car-input.ts";
import { Pilot } from "../support/pilot.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import {
  carPoses,
  sessionKind,
  startField,
  subset,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

type Field = Weekend &
  RaceSystems &
  CarInputs & {
    _sdCarPlace: (
      index: number,
      distance: number,
      lateral: number,
      speed: number,
    ) => void;
    _sdCarAids: (index: number, assist: number, antiLock: number) => void;
  };

const cars = 8;
const saveAt = 15;
const runOn = 10;
const human = 0;
const rival = 5;

async function race(): Promise<{ m: Field; drive: (until: number) => void }> {
  const m = (await startField({
    kind: sessionKind.race,
    laps: 3,
    seed: 4,
    plan: subset(planWeekend("corvus", 3, null), cars),
    autopilot: false,
  })) as unknown as Field;
  const pilot = new Pilot(m, 0.85);
  const clock = () =>
    new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 1)[0] ?? 0;
  const drive = (until: number) => {
    while (clock() < until) {
      if (clock() < 0) {
        m._sdInputAnalog(1, 0, 0, 1);
        m._sdStep(1);
      } else pilot.tick();
    }
  };
  return { m, drive };
}

function scramble(m: Field, index: number): void {
  const pose = carPoses(m, cars)[index];
  m._sdCarPlace(index, (pose?.distance ?? 0) + 60, 3, 35);
  if (index !== human) return;
  m._sdCarAids(index, 0, 1);
  sendInput(m, index, { analog: 1, steer: -1, brake: 1, left: 1, pitHold: 1 });
}

async function afterSave(index: number, mode: "keep" | "restore" | "lose") {
  const { m, drive } = await race();
  drive(saveAt);
  const saved = readState(m, index);
  if (mode !== "keep") scramble(m, index);
  if (mode === "restore") m._sdCarStateWrite(index, saved);
  drive(saveAt + runOn);
  return fieldHash(m, cars);
}

describe.runIf(existsSync(wasm))("one car's saved state", () => {
  test.each([
    ["the human-driven car", human],
    ["an AI car", rival],
  ])(
    "setting %s back from its saved state after moving it replays the race bit for bit",
    async (_, index) => {
      const kept = await afterSave(index, "keep");
      const restored = await afterSave(index, "restore");
      const lost = await afterSave(index, "lose");
      expect(restored).toEqual(kept);
      expect(lost).not.toEqual(kept);
    },
    600_000,
  );

  test("two cars' states swapped between them are caught by the hash and swapping back restores both exactly", async () => {
    const { m, drive } = await race();
    drive(saveAt);
    const [a, b] = [2, 6];
    const before = fieldHash(m, cars);
    const poses = carPoses(m, cars);
    const stateA = readState(m, a);
    const stateB = readState(m, b);
    m._sdCarStateWrite(a, stateB);
    m._sdCarStateWrite(b, stateA);
    const swapped = carPoses(m, cars);
    expect(swapped[a]?.x).toBeCloseTo(poses[b]?.x ?? NaN, 3);
    expect(swapped[b]?.y).toBeCloseTo(poses[a]?.y ?? NaN, 3);
    expect(stateHash(m, a)).not.toBe(before[b]);
    expect(stateHash(m, b)).not.toBe(before[a]);
    expect([...fieldHash(m, cars)].sort()).not.toEqual([...before].sort());
    m._sdCarStateWrite(a, stateA);
    m._sdCarStateWrite(b, stateB);
    expect(fieldHash(m, cars)).toEqual(before);
    drive(saveAt + runOn);
    const moved = carPoses(m, cars);
    expect(moved.every((car) => Number.isFinite(car.x + car.y))).toBe(true);
    expect(moved[a]?.distance).not.toBeCloseTo(poses[a]?.distance ?? 0, 0);
  }, 600_000);
});
