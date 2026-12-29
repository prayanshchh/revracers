import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";

const speedIndex = 45;
const steerIndex = 55;
const lateralIndex = 4;
const gravity = 9.81;
const keyLeft = (1 << 30) | 80;
const keyRight = (1 << 30) | 79;
const stepMs = 2;
const settlings = [1000, 1040, 1080, 1120, 1160];

type Mode = "tilt" | "stick" | "wheel" | "key";
const kinds = { tilt: 0, stick: 1, wheel: 2, key: 0 };

interface Sample {
  ms: number;
  steer: number;
  lateralG: number;
}

async function turn(
  speed: number,
  mode: Mode,
  input: number,
  ms: number,
  settling = 1000,
): Promise<{ samples: Sample[]; m: SpeedDreams; frame: () => Float64Array }> {
  const m = await startCircuit();
  const memory = m._malloc(320);
  const frame = () => new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 90);
  m._sdStep(settling);
  while ((frame()[speedIndex] ?? 0) < speed) {
    m._sdInputAnalog(1, 0, 1, 0);
    m._sdStep(1);
  }
  m._sdInputStick(kinds[mode]);
  if (mode === "key") {
    m._sdInputAnalog(0, 0, 0, 0);
    m._sdKey(keyLeft, 1);
  } else m._sdInputAnalog(1, input, 0, 0);
  const samples: Sample[] = [];
  for (let step = 1; step * stepMs <= ms; step++) {
    m._sdStep(1);
    m._sdTelemetry(memory);
    const telemetry = new Float64Array(m.HEAPF64.buffer, memory, 40);
    samples.push({
      ms: step * stepMs,
      steer: frame()[steerIndex] ?? 0,
      lateralG: Math.abs(telemetry[lateralIndex] ?? 0) / gravity,
    });
  }
  return { samples, m, frame };
}

function at(samples: Sample[], ms: number): Sample {
  const found = samples.find((s) => s.ms >= ms);
  if (!found) throw new Error(`no sample at ${String(ms)} ms`);
  return found;
}

function meanG(samples: Sample[], from: number, to: number): number {
  const window = samples.filter((s) => s.ms >= from && s.ms <= to);
  return window.reduce((sum, s) => sum + s.lateralG, 0) / window.length;
}

describe.runIf(existsSync(wasm))("controller stick steering", () => {
  test("at 200 km/h a full stick turns the wheels only as far as the tyres can grip, while the phone's tilt path goes to full lock", async () => {
    const speed = 200 / 3.6;
    const stick = await turn(speed, "stick", 1, 600);
    const tilt = await turn(speed, "tilt", 1, 600);
    expect(Math.max(...stick.samples.map((s) => s.steer))).toBeLessThan(0.35);
    expect(Math.max(...tilt.samples.map((s) => s.steer))).toBeGreaterThan(0.95);
    expect(meanG(stick.samples, 200, 600)).toBeGreaterThan(3);
  }, 60_000);

  test("at walking pace a full stick reaches nearly full lock within 0.3 s for hairpins", async () => {
    const { samples } = await turn(5, "stick", 1, 300);
    expect(at(samples, 300).steer).toBeGreaterThan(0.9);
  }, 60_000);

  test.each([120 / 3.6, 200 / 3.6])(
    "at %d m/s half the stick gives about half the steering of a full stick",
    async (speed) => {
      const full = await turn(speed, "stick", 1, 200);
      const half = await turn(speed, "stick", 0.5, 200);
      const ratio = at(half.samples, 200).steer / at(full.samples, 200).steer;
      expect(ratio).toBeGreaterThan(0.38);
      expect(ratio).toBeLessThan(0.62);
    },
    60_000,
  );

  test("a full stick turns in at least twice as fast as the keyboard's steer key at 120 km/h", async () => {
    const speed = 120 / 3.6;
    const stick = await turn(speed, "stick", 1, 200);
    const key = await turn(speed, "key", 1, 200);
    expect(at(stick.samples, 100).steer).toBeGreaterThan(
      2 * at(key.samples, 100).steer,
    );
    expect(at(stick.samples, 100).lateralG).toBeGreaterThan(
      1.5 * at(key.samples, 100).lateralG,
    );
  }, 60_000);

  test.each(settlings)(
    "letting go of the stick brings the wheels back to the centre after %i steps on the grid",
    async (settling) => {
      const speed = 120 / 3.6;
      const { m, frame } = await turn(speed, "stick", 1, 300, settling);
      expect(Math.abs(frame()[steerIndex] ?? 0)).toBeGreaterThan(0.1);
      m._sdInputAnalog(1, 0, 0, 0);
      m._sdStep(150);
      expect(Math.abs(frame()[steerIndex] ?? 0)).toBeLessThan(0.03);
    },
    60_000,
  );
});

describe.runIf(existsSync(wasm))("keyboard steering at 200 km/h", () => {
  const speed = 200 / 3.6;

  test("a quick tap is a small correction, a held key turns in within 0.4 s and stops at the grip limit", async () => {
    const { samples } = await turn(speed, "key", 1, 600);
    expect(at(samples, 80).steer).toBeLessThan(0.06);
    expect(at(samples, 400).steer).toBeGreaterThan(0.2);
    expect(Math.max(...samples.map((s) => s.steer))).toBeLessThan(0.35);
  }, 60_000);

  test("swapping keys in a corner turns the wheels fully the other way within half a second", async () => {
    const { m, frame } = await turn(speed, "key", 1, 300);
    m._sdKey(keyLeft, 0);
    m._sdKey(keyRight, 1);
    m._sdStep(250);
    expect(frame()[steerIndex] ?? 0).toBeLessThan(-0.2);
  }, 60_000);
});

describe.runIf(existsSync(wasm))("steering wheel", () => {
  test.each([5, 200 / 3.6])(
    "at %d m/s the front wheels follow the steering wheel in direct proportion, within a tenth of a second",
    async (speed) => {
      for (const input of [0.05, 0.1, 0.2]) {
        const { samples } = await turn(speed, "wheel", input, 100);
        expect(at(samples, 100).steer).toBeGreaterThan(0.93 * input);
        expect(at(samples, 100).steer).toBeLessThan(1.03 * input);
      }
    },
    60_000,
  );

  test("with Steering Assist off the wheel and pedals still drive the car, both ways", async () => {
    const m = await startCircuit((module) => {
      module._sdInputAssist(0);
    });
    const frame = () => new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 90);
    m._sdStep(1000);
    m._sdInputStick(kinds.wheel);
    m._sdInputAnalog(1, 0, 1, 0);
    m._sdStep(1500);
    const fast = frame()[speedIndex] ?? 0;
    expect(fast).toBeGreaterThan(15);
    m._sdInputAnalog(1, 0.1, 0, 0);
    m._sdStep(50);
    expect(frame()[steerIndex]).toBeCloseTo(0.1, 2);
    m._sdInputAnalog(1, -0.1, 0, 0);
    m._sdStep(50);
    expect(frame()[steerIndex]).toBeCloseTo(-0.1, 2);
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(500);
    expect(frame()[speedIndex]).toBeLessThan(0.7 * fast);
  }, 60_000);
});
