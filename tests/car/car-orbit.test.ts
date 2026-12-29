import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import { CarOrbit } from "../../apps/client/src/game/car-orbit.ts";

const menuEye = [8.2, -7.1, 2.1] as const;
const menuTarget = [0, 0, 0.42] as const;

function view(orbit: CarOrbit) {
  const target = new THREE.Vector3(...menuTarget);
  const eye = new THREE.Vector3(...menuEye);
  orbit.place(eye, target);
  return eye;
}

function settle(orbit: CarOrbit, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) orbit.step(1 / 60, false);
}

describe("turning the menu car", () => {
  test("an untouched car keeps the menu's own framing", () => {
    const orbit = new CarOrbit();
    settle(orbit, 1);
    expect(orbit.yaw).toBe(0);
    expect(view(orbit).distanceTo(new THREE.Vector3(...menuEye))).toBeLessThan(
      1e-9,
    );
  });

  test("a long drag looks up at the floor of the car without flipping over, and turns back at once", () => {
    const orbit = new CarOrbit();
    orbit.grab(0);
    orbit.drag(0, -50, 16);
    const low = view(orbit).z;
    expect(low).toBeLessThan(-6);
    expect(Math.hypot(view(orbit).x, view(orbit).y)).toBeGreaterThan(2);
    orbit.drag(0, 0.1, 32);
    expect(view(orbit).z).toBeGreaterThan(low + 0.5);
  });

  test("a flick spins on and stops, and a held car stays where it was left", () => {
    const flicked = new CarOrbit();
    flicked.grab(0);
    flicked.drag(0.05, 0, 16);
    flicked.release(20);
    const left = flicked.yaw;
    settle(flicked, 5);
    expect(flicked.yaw).toBeGreaterThan(left + 0.1);
    const stopped = flicked.yaw;
    settle(flicked, 1);
    expect(flicked.yaw).toBeCloseTo(stopped, 3);

    const parked = new CarOrbit();
    parked.grab(0);
    parked.drag(0.05, 0, 16);
    parked.release(400);
    const rest = parked.yaw;
    settle(parked, 1);
    expect(parked.yaw).toBe(rest);
  });

  test("changing screen brings the car home by less than half a turn", () => {
    const orbit = new CarOrbit();
    orbit.grab(0);
    orbit.drag(3, 0.2, 16);
    orbit.scroll(-4000);
    orbit.home();
    expect(Math.abs(orbit.yaw)).toBeLessThanOrEqual(Math.PI);
    settle(orbit, 6);
    expect(orbit.yaw).toBeCloseTo(0, 3);
    expect(view(orbit).distanceTo(new THREE.Vector3(...menuEye))).toBeLessThan(
      0.01,
    );
  });
});
