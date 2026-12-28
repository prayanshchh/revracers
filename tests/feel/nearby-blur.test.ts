import { Matrix4 } from "three/webgpu";
import { expect, test } from "vitest";
import { NearbyBlur } from "../../apps/client/src/game/nearby-blur.ts";

function drive(
  blur: NearbyBlur,
  { pace = 83, rate = 60, from = 0, seconds = 0.5, driving = true } = {},
): number {
  const camera = new Matrix4();
  let time = from;
  for (let frame = 0; frame <= seconds * rate; frame++) {
    time = from + frame / rate;
    camera.setPosition(time * pace, 12, 1);
    blur.update(camera, 0, time, driving);
  }
  return time;
}

test("the streak is as long at 30 frames a second as at 240", () => {
  const streaks = [30, 60, 120, 240].map((rate) => {
    const blur = new NearbyBlur();
    drive(blur, { rate });
    return blur.streak;
  });
  for (const streak of streaks) expect(streak).toBeCloseTo(83 / 120, 3);
});

test("a slow car leaves the ground sharp", () => {
  const blur = new NearbyBlur();
  drive(blur, { pace: 7 });
  expect(blur.streak).toBe(0);
});

test("cinematics, a pause and the setting each stop the streaks", () => {
  const blur = new NearbyBlur();
  drive(blur);
  expect(blur.streak).toBeGreaterThan(0);
  drive(blur, { from: 1, driving: false });
  expect(blur.streak).toBe(0);
  drive(blur, { from: 2 });
  expect(blur.streak).toBeGreaterThan(0);
  blur.still();
  expect(blur.streak).toBe(0);
  blur.enabled = false;
  drive(blur, { from: 3 });
  expect(blur.streak).toBe(0);
  blur.enabled = true;
  drive(blur, { from: 4 });
  expect(blur.streak).toBeGreaterThan(0);
});

test("a jump to another place never smears the ground", () => {
  const blur = new NearbyBlur();
  const time = drive(blur);
  blur.update(new Matrix4().setPosition(900, 400, 1), 0, time + 1 / 60, true);
  expect(blur.streak).toBe(0);
});
