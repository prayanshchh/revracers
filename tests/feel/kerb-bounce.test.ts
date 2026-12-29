import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import {
  bounceMatrix,
  Rumble,
  type Shake,
} from "../../apps/client/src/game/rumble.ts";

const frame = 1 / 60;
const cockpitPixelsPerRadian = 1080 / ((50 * Math.PI) / 180);
const wheelbase = 3.6;
const left = [1, 3];
const drawnAbovePhysics = 0.008;

function drive(
  kmh: number,
  from: number,
  until: number,
  start: number,
  seconds = 2,
  ribbed?: boolean,
  lift = 0,
): Shake[] {
  const rumble = new Rumble();
  const speed = kmh / 3.6;
  const lag = wheelbase / speed;
  const shakes: Shake[] = [];
  for (let t = 0; t < seconds; t += frame) {
    const wheels = [0, 1, 2, 3].map((i) => {
      const delay = i >= 2 ? lag : 0;
      const on = left.includes(i) && t >= from + delay && t < until + delay;
      return { surface: on ? 1 : 0, ribbed, lift: on ? lift : 0 };
    });
    shakes.push(rumble.update(wheels, speed, frame, start + t));
  }
  return shakes;
}

function bouncePixels(shakes: Shake[], from: number): number {
  const view = shakes.map(
    (s) => (s.pitch + s.buzzPitch) * cockpitPixelsPerRadian,
  );
  const reach = 7;
  const fast = view.map((v, i) => {
    const near = view.slice(Math.max(0, i - reach), i + reach + 1);
    return v - near.reduce((a, b) => a + b, 0) / near.length;
  });
  const window = fast.slice(
    Math.round((from - 0.2) / frame),
    Math.round((from + 0.8) / frame),
  );
  return Math.max(...window) - Math.min(...window);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

describe("kerb bounce", () => {
  test("leaves the view and the car still on smooth tarmac", () => {
    const rumble = new Rumble();
    const flat = [0, 1, 2, 3].map(() => ({ surface: 0 }));
    for (let t = 0; t < 2; t += frame) {
      const s = rumble.update(flat, 80, frame, t);
      const moves = [s.heave, s.pitch, s.roll, s.buzzYaw, s.buzzPitch];
      expect(Math.max(...moves.map(Math.abs))).toBe(0);
    }
  });

  test("bounces the cockpit view about as hard as the reference footage on a kerb strike", () => {
    const strikes = [17, 40, 93, 211, 377].map((start) =>
      bouncePixels(
        drive(200, 0.4, 1, start, 2, undefined, drawnAbovePhysics),
        0.4,
      ),
    );
    expect(median(strikes)).toBeGreaterThan(6);
    expect(median(strikes)).toBeLessThan(11);
  });

  test("a flat kerb rides smoother than a ribbed one, though climbing it still jolts the car", () => {
    const starts = [17, 40, 93, 211, 377];
    const ride = (ribbed: boolean) =>
      median(
        starts.map((start) => {
          const shakes = drive(200, 0.4, 2, start, 2.2, ribbed).slice(
            Math.round(1.1 / frame),
            Math.round(1.9 / frame),
          );
          const view = shakes.map(
            (s) => (s.pitch + s.buzzPitch) * cockpitPixelsPerRadian,
          );
          return Math.max(...view) - Math.min(...view);
        }),
      );
    expect(ride(false)).toBeLessThan(ride(true) * 0.6);
    const strikes = starts.map((start) =>
      bouncePixels(drive(200, 0.4, 1, start, 2, false, drawnAbovePhysics), 0.4),
    );
    expect(median(strikes)).toBeGreaterThan(6);
    expect(median(strikes)).toBeLessThan(11);
  });

  test("barely moves when crawling over a kerb", () => {
    const strikes = [17, 40, 93].map((start) =>
      bouncePixels(drive(25, 0.4, 1, start), 0.4),
    );
    expect(Math.max(...strikes)).toBeLessThan(2);
  });

  test("settles after the kerb and stays sane through a long frame hitch", () => {
    const rumble = new Rumble();
    const kerb = [0, 1, 2, 3].map((i) => ({
      surface: left.includes(i) ? 1 : 0,
    }));
    const flat = [0, 1, 2, 3].map(() => ({ surface: 0 }));
    rumble.update(kerb, 60, frame, 1);
    rumble.update(kerb, 60, 0.5, 1.5);
    const hitched = rumble.update(kerb, 60, 2, 3.5);
    expect(Math.abs(hitched.pitch)).toBeLessThan(0.02);
    expect(Math.abs(hitched.heave)).toBeLessThan(0.02);
    let settled = hitched;
    for (let t = 3.5; t < 5.5; t += frame)
      settled = rumble.update(flat, 60, frame, t);
    expect(Math.abs(settled.pitch)).toBeLessThan(1e-4);
    expect(Math.abs(settled.roll)).toBeLessThan(1e-4);
    expect(Math.abs(settled.heave)).toBeLessThan(1e-4);
  });

  test("a front-left wheel climbing a kerb lifts the nose and the left side", () => {
    const rumble = new Rumble();
    const flat = [0, 1, 2, 3].map(() => ({ surface: 0 }));
    const frontLeft = [0, 1, 2, 3].map((i) => ({ surface: i === 1 ? 1 : 0 }));
    rumble.update(flat, 55, frame, 10);
    const shake = rumble.update(frontLeft, 55, frame, 10 + frame);
    const body = bounceMatrix(shake, 1, new THREE.Matrix4());
    const height = (x: number, y: number) =>
      new THREE.Vector3(x, y, 0).applyMatrix4(body).z;
    expect(height(2, 0)).toBeGreaterThan(height(-2, 0));
    expect(height(0, 0.8)).toBeGreaterThan(height(0, -0.8));
  });

  test("a side held up on a kerb carries its side of the body up with it, and the other side stays down", () => {
    const rumble = new Rumble();
    const held = 0.03;
    const wheels = [0, 1, 2, 3].map((i) => ({
      surface: left.includes(i) ? 1 : 0,
      ribbed: false,
      lift: left.includes(i) ? held : 0,
    }));
    const shakes: Shake[] = [];
    for (let t = 0; t < 12; t += frame)
      shakes.push(rumble.update(wheels, 50, frame, t));
    const riding = shakes.slice(60);
    const mean = (height: (s: Shake) => number) =>
      riding.reduce((sum, s) => sum + height(s), 0) / riding.length;
    expect(mean((s) => s.heave + 0.8 * s.roll)).toBeCloseTo(held, 2);
    expect(mean((s) => s.heave - 0.8 * s.roll)).toBeCloseTo(0, 2);
  });

  test("stays still on the road when a tyre only brushes the kerb beside it", () => {
    const rumble = new Rumble();
    for (let t = 0; t < 2; t += frame) {
      const wheels = [0, 1, 2, 3].map((i) => ({
        surface: 0,
        lift: left.includes(i) ? 0.006 * Math.abs(Math.sin(t * 25)) : 0,
      }));
      const { heave, pitch, roll } = rumble.update(wheels, 60, frame, t);
      expect(Math.max(...[heave, pitch, roll].map(Math.abs))).toBe(0);
    }
  });

  test.each([120, 200, 300])(
    "is calm again within 0.15 s of leaving a kerb at %i km/h",
    (kmh) => {
      const moves = Array.from({ length: 41 }, (_, i) => {
        const until = 0.6 + 0.02 * i;
        const off = until + wheelbase / (kmh / 3.6);
        const shakes = drive(
          kmh,
          0,
          until,
          0,
          3,
          true,
          drawnAbovePhysics,
        ).slice(Math.ceil((off + 0.15) / frame));
        return Math.max(
          ...shakes.flatMap((s) =>
            [1.49, -2.01].flatMap((x) =>
              [0.8, -0.8].map((y) =>
                Math.abs(s.heave + x * s.pitch + y * s.roll),
              ),
            ),
          ),
        );
      });
      expect(median(moves)).toBeLessThan(0.001);
    },
  );

  test("keeps moving with the wheels all the way along a ribbed kerb", () => {
    const rumble = new Rumble();
    const speed = 50;
    const corner: number[] = [];
    const hub: number[] = [];
    const kerb = [0, 1, 2, 3].map((i) => ({
      surface: left.includes(i) ? 1 : 0,
      ribbed: true,
    }));
    for (let t = 0; t < 12; t += frame) {
      const shake = rumble.update(kerb, speed, frame, t);
      if (t < 1) continue;
      corner.push(shake.heave + 1.49 * shake.pitch + 0.8 * shake.roll);
      hub.push(rumble.hop(1));
    }
    const mean = (values: number[]) =>
      values.reduce((a, b) => a + b, 0) / values.length;
    const swing = (values: number[]) => {
      const middle = mean(values);
      return values.map((v) => v - middle);
    };
    const [body, wheel] = [swing(corner), swing(hub)];
    const size = (values: number[]) =>
      Math.sqrt(mean(values.map((v) => v * v)));
    const together = mean(body.map((v, i) => v * (wheel[i] ?? 0)));
    expect(size(body)).toBeGreaterThan(0.003);
    expect(size(body)).toBeLessThan(0.012);
    expect(together / (size(body) * size(wheel))).toBeGreaterThan(0.5);
  });

  test("the rear wheels meet the same bump where the front wheels met it", () => {
    const rumble = new Rumble();
    const speed = 35;
    const step = 1 / 240;
    const kerb = [0, 1, 2, 3].map(() => ({ surface: 1, ribbed: true }));
    const fronts: number[] = [];
    const rears: number[] = [];
    for (let t = 0; t < 3; t += step) {
      rumble.update(kerb, speed, step, t);
      fronts.push(rumble.hop(1));
      rears.push(rumble.hop(3));
    }
    const lag = Math.round(3.501 / speed / step);
    const from = 240;
    for (let i = from; i + lag < fronts.length; i++)
      expect(Math.abs((rears[i + lag] ?? 0) - (fronts[i] ?? 0))).toBeLessThan(
        5e-4,
      );
  });
});
