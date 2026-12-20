import { existsSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import {
  carField,
  carStride,
  frameIndex,
  tyreLoad,
} from "../../apps/client/src/game/frame-layout.ts";
import { TyreFlex } from "../../apps/client/src/game/tyre-flex.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { Pilot } from "../support/pilot.ts";
import { startRace } from "../support/race-systems.ts";
import { sessionKind, startField, subset } from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

vi.stubGlobal("document", { querySelector: () => null });
const { tyreLook } = await import("../../apps/client/src/game/tyre-paint.ts");

const wheels = 4;
const visualRadius = 0.3525;
const mm = 0.001;

interface Sample {
  load: number;
  lateral: number;
  longitudinal: number;
  ground: number;
  flatten: number;
  lean: number;
  shear: number;
  sag: number;
}

function lapSamples(): Promise<Sample[][]> {
  return startRace({ compound: 1 }).then((m) => {
    const frame = () =>
      new Float64Array(m.HEAPF64.buffer, m._sdFrame(), frameIndex.size);
    const flexes = Array.from({ length: wheels }, () => new TyreFlex());
    const looks = Array.from({ length: wheels }, (_, i) => tyreLook(i));
    const samples: Sample[][] = flexes.map(() => []);
    const pilot = new Pilot(m, 0.97);
    pilot.driveUntil(() => {
      const f = frame();
      flexes.forEach((flex, i) => {
        const at = frameIndex.tyreLoads + i * tyreLoad.stride;
        const look = looks[i] ?? tyreLook(i);
        flex.step(f, at, f[frameIndex.time] ?? 0, 0.3);
        flex.apply(look, visualRadius);
        samples[i]?.push({
          load: f[at + tyreLoad.load] ?? 0,
          lateral: f[at + tyreLoad.lateral] ?? 0,
          longitudinal: f[at + tyreLoad.longitudinal] ?? 0,
          ground: f[at + tyreLoad.ground] ?? 0,
          flatten: look.flex.x,
          lean: look.flex.y,
          shear: look.flex.z,
          sag: look.sag,
        });
      });
      return pilot.distance() > 3000 && pilot.lapsDone() >= 1;
    }, 200000);
    return samples;
  });
}

function correlation(xs: number[], ys: number[]): number {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  xs.forEach((x, i) => {
    const dy = (ys[i] ?? 0) - my;
    sxy += (x - mx) * dy;
    sxx += (x - mx) ** 2;
    syy += dy ** 2;
  });
  return sxy / Math.sqrt(sxx * syy);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

describe.runIf(existsSync(wasm))("tyre flex", () => {
  const laps = lapSamples();

  test("the tyre squashes with its load, a few millimetres like an 18-inch tyre", async () => {
    for (const wheel of await laps) {
      const loaded = wheel.filter((s) => s.load > 0);
      const byLoad = [...loaded].sort((a, b) => a.load - b.load);
      const tenth = Math.floor(byLoad.length / 10);
      const light = median(byLoad.slice(0, tenth).map((s) => s.flatten));
      const heavy = median(byLoad.slice(-tenth).map((s) => s.flatten));
      expect(
        correlation(
          loaded.map((s) => s.load),
          loaded.map((s) => s.flatten),
        ),
      ).toBeGreaterThan(0.9);
      expect(heavy).toBeGreaterThan(light * 2);
      expect(median(loaded.map((s) => s.flatten))).toBeGreaterThan(4 * mm);
      expect(median(loaded.map((s) => s.flatten))).toBeLessThan(10 * mm);
      expect(Math.max(...loaded.map((s) => s.flatten))).toBeLessThan(16 * mm);
    }
  }, 120000);

  test("the squashed tyre still touches the road", async () => {
    for (const wheel of await laps) {
      const radius = Math.min(
        ...wheel.filter((s) => s.load > 0).map((s) => s.ground),
      );
      const gaps = wheel
        .filter((s) => s.load > 0)
        .map((s) => Math.abs(s.ground - s.sag - (visualRadius - s.flatten)))
        .sort((x, y) => x - y);
      expect(gaps[Math.floor(gaps.length * 0.99)]).toBeLessThan(0.1 * mm);
      expect(gaps.at(-1)).toBeLessThan(2 * mm);
      expect(radius).toBeGreaterThan(visualRadius);
    }
  }, 120000);

  test("the contact patch is pushed the way the road pushes the tyre", async () => {
    for (const wheel of await laps) {
      const cornering = wheel.filter((s) => Math.abs(s.lateral) > 4000);
      const braking = wheel.filter((s) => s.longitudinal < -3000);
      expect(cornering.length).toBeGreaterThan(50);
      expect(braking.length).toBeGreaterThan(50);
      for (const s of cornering.slice(10))
        expect(Math.sign(s.lean)).toBe(Math.sign(s.lateral));
      expect(median(braking.map((s) => s.shear))).toBeLessThan(-mm);
    }
  }, 120000);

  test("a wheel off the ground lifts round and lands without a wobble", () => {
    const flex = new TyreFlex();
    const look = tyreLook(1);
    const radius = 0.36;
    const feed = new Float64Array(tyreLoad.stride);
    let clock = 0;
    const run = (load: number, ground: number) => {
      const seen: number[] = [];
      for (let frame = 0; frame < 36; frame++) {
        feed[tyreLoad.load] = load;
        feed[tyreLoad.ground] = ground;
        flex.step(feed, 0, clock, 0.3);
        flex.apply(look, visualRadius);
        seen.push(look.flex.x);
        clock += 1 / 120;
      }
      return seen;
    };
    run(4000, radius);
    const settled = look.flex.x;
    run(0, radius + 0.02);
    const bottom = radius + 0.02 - look.sag - (visualRadius - look.flex.x);
    expect(look.flex.x).toBeLessThan(0.1 * mm);
    expect(bottom).toBeCloseTo(0.02, 3);
    const landing = run(4000, radius);
    expect(Math.max(...landing)).toBeLessThanOrEqual(settled + 1e-6);
    expect(landing.at(-1)).toBeCloseTo(settled, 6);
  });

  test("every car's tyre loads reach the renderer", async () => {
    const fieldCars = 4;
    const m = await startField({
      kind: sessionKind.race,
      laps: 2,
      seed: 4,
      plan: subset(planWeekend("corvus", 0, null), fieldCars),
      autopilot: true,
    });
    m._sdStep(100);
    const memory = m._malloc(fieldCars * carStride * 8);
    m._sdCars(memory);
    const cars = new Float64Array(
      m.HEAPF64.buffer,
      memory,
      fieldCars * carStride,
    );
    const frame = new Float64Array(
      m.HEAPF64.buffer,
      m._sdFrame(),
      frameIndex.size,
    );
    const carry = (data: Float64Array, from: number) => {
      const loads = Array.from({ length: wheels }, (_, i) => ({
        load: data[from + i * tyreLoad.stride + tyreLoad.load] ?? 0,
        ground: data[from + i * tyreLoad.stride + tyreLoad.ground] ?? 0,
      }));
      const weight = loads.reduce((sum, w) => sum + w.load, 0);
      expect(weight).toBeGreaterThan(6500);
      expect(weight).toBeLessThan(9500);
      for (const w of loads) {
        expect(w.load).toBeGreaterThan(weight * 0.15);
        expect(w.ground).toBeGreaterThan(0.355);
        expect(w.ground).toBeLessThan(0.37);
      }
    };
    carry(frame, frameIndex.tyreLoads);
    for (let car = 0; car < fieldCars; car++)
      carry(cars, car * carStride + carField.tyreLoads);
    m._free(memory);
  }, 120000);
});
