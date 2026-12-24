import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  carPoses,
  sessionKind,
  startField,
  subset,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

interface Placing extends Weekend {
  _sdTrackLength: () => number;
  _sdAiLineCount: () => number;
  _sdAiLine: (sample: number, out: number) => void;
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
}

const turnIn = 3216;
const wallEnd = 3290;
const followers = [9.5, 10, 10.5];
const strip = 5000;
const lineSpeed = 0.97;
const carWidth = 2;

function lineAt(m: Placing, distance: number) {
  const out = m._malloc(48);
  const share = distance / m._sdTrackLength();
  m._sdAiLine(Math.round(share * m._sdAiLineCount()), out);
  const [lateral = 0, , , , speed = 0] = new Float64Array(
    m.HEAPF64.buffer,
    out,
    6,
  );
  m._free(out);
  return { lateral, speed };
}

function exitOf(m: Placing, gap: number): number {
  const { lateral, speed } = lineAt(m, turnIn);
  m._sdCarPlace(0, strip + 400, 0, 60);
  m._sdCarPlace(1, turnIn, lateral, speed * lineSpeed);
  if (gap > 0) {
    const behind = turnIn - gap;
    m._sdCarPlace(2, behind, lineAt(m, behind).lateral, speed * lineSpeed);
  } else {
    m._sdCarPlace(2, strip, 0, 60);
  }
  for (let k = 0; k < 4000; k++) {
    m._sdStep(5);
    const { distance = 0, toMiddle = 0 } = carPoses(m, 3)[1] ?? {};
    if (distance >= wallEnd) return toMiddle;
  }
  return NaN;
}

describe.runIf(existsSync(wasm))("a computer car followed closely", () => {
  test("it leaves turn twelve on the same line as it does alone", async () => {
    const m = (await startField({
      kind: sessionKind.race,
      laps: 9,
      seed: 1,
      plan: subset(planWeekend("corvus", 0, null), 3),
      track: "neon-boulevard",
      rules: { safetyCar: 0, redFlags: false },
    })) as Placing;
    for (let k = 0; k < 600; k++) m._sdStep(50);
    const alone = exitOf(m, 0);
    for (const gap of followers)
      expect(Math.abs(exitOf(m, gap) - alone)).toBeLessThan(carWidth);
  }, 120_000);
});
