import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import {
  KerbField,
  KerbRide,
  type WheelSpot,
} from "../../apps/client/src/game/kerb-ride.ts";
import {
  flatKerb,
  type KerbKind,
  kerbHeight,
  kerbStrip,
  type KerbRow,
  ribbedKerb,
} from "../../apps/client/src/game/kerb-shape.ts";

const frame = 1 / 120;
const kerbWidth = 1.5;
const kerbLength = 40;
const physicsKerb = 0.02;
const upright = new THREE.Matrix4().makeRotationX(Math.PI / 2);

function straightRows(): KerbRow[] {
  return Array.from({ length: kerbLength + 1 }, (_, k) => ({
    inner: new THREE.Vector3(k, 0, 0),
    outer: new THREE.Vector3(k, 0, kerbWidth),
    taper: 1,
    along: k,
  }));
}

function rideOf(kind: KerbKind): KerbRide {
  const field = new KerbField();
  field.add(kerbStrip(straightRows(), kind).trace, upright);
  return new KerbRide(field, 1);
}

function spotAt(x: number, y: number): WheelSpot {
  return { x, y, forward: [1, 0], right: [0, -1] };
}

const drawnUnder = (kind: KerbKind, x: number, u: number) =>
  u >= 0 && u <= 1 ? kerbHeight(u, x, 1, kind) : 0;

interface Pass {
  bottom: number[];
  drawn: number[];
  highest: number[];
}

function drive(
  kind: KerbKind,
  speed: number,
  lateral: (x: number) => number,
  physics: (x: number, u: number) => number,
  feed: boolean,
): Pass {
  const ride = rideOf(kind);
  const pass: Pass = { bottom: [], drawn: [], highest: [] };
  for (let x = 6; x < 32; x += speed * frame) {
    const u = lateral(x) / kerbWidth;
    const felt = physics(x, u);
    ride.useRises(feed ? [felt, 0, 0, 0] : null);
    const lift = ride.lift(0, 0, spotAt(x, -lateral(x)), frame);
    pass.bottom.push(felt + lift);
    pass.drawn.push(drawnUnder(kind, x, u));
    let highest = 0;
    for (let d = -0.12; d <= 0.12; d += 0.005)
      highest = Math.max(highest, drawnUnder(kind, x + d, u));
    pass.highest.push(highest);
  }
  return pass;
}

const ramp = (_: number, u: number) => (u >= 0 && u <= 1 ? physicsKerb * u : 0);
const rough = (x: number, u: number) =>
  ramp(x, u) + (u >= 0 && u <= 1 ? 0.005 * Math.sin(x * 27.6) * u : 0);

function steps(values: number[]): number[] {
  return values.slice(1).map((v, i) => Math.abs(v - (values[i] ?? v)));
}

const mean = (values: number[]) =>
  values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

describe("the wheel rides the drawn kerb", () => {
  test.each([
    ["ribbed", ribbedKerb],
    ["flat", flatKerb],
  ] as const)(
    "on a %s kerb the tyre never sinks into the kerb or floats above its highest point",
    (_, kind) => {
      for (const speed of [15, 45, 75]) {
        const pass = drive(kind, speed, () => 0.6, rough, true);
        pass.bottom.forEach((bottom, i) => {
          expect(bottom).toBeGreaterThan((pass.drawn[i] ?? 0) - 0.0005);
          expect(bottom).toBeLessThan((pass.highest[i] ?? 0) + 0.0005);
        });
      }
    },
  );

  test("over the ribs at racing speed the wheel rides the rib tops with only a small frame-to-frame jitter", () => {
    const pass = drive(ribbedKerb, 60, () => 0.6, rough, true);
    const top = Math.max(...pass.highest);
    const moves = steps(pass.bottom);
    expect(mean(pass.bottom)).toBeGreaterThan(top - 0.004);
    expect(Math.max(...moves)).toBeLessThan(0.004);
    expect(Math.sqrt(mean(moves.map((m) => m * m)))).toBeLessThan(0.002);
    expect(Math.max(...moves)).toBeGreaterThan(0.0003);
  });

  test("the physics roughness under the wheel never shows on top of the drawn kerb", () => {
    const smooth = drive(ribbedKerb, 45, () => 0.6, ramp, true);
    const shaken = drive(ribbedKerb, 45, () => 0.6, rough, true);
    smooth.bottom.forEach((bottom, i) => {
      expect(Math.abs(bottom - (shaken.bottom[i] ?? 0))).toBeLessThan(1e-9);
    });
  });

  test("the wheel stays on the road beside the kerb and settles back down after leaving it", () => {
    const beside = drive(ribbedKerb, 45, () => -0.6, ramp, false);
    expect(Math.max(...beside.bottom.map(Math.abs))).toBe(0);
    const leaving = drive(
      flatKerb,
      30,
      (x) => (x < 18 ? 0.6 : -0.6),
      ramp,
      false,
    );
    const after = leaving.bottom.filter((_, i) => 6 + i * 30 * frame > 21);
    expect(Math.max(...after.map(Math.abs))).toBeLessThan(1e-6);
  });
});
