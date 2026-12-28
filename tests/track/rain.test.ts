import { RainLens } from "../../apps/client/src/game/rain-lens.ts";
import { stormFlash } from "../../apps/client/src/game/storm-flash.ts";
import * as THREE from "three/webgpu";
import { expect, test } from "vitest";
import {
  frameIndex,
  carField,
  carStride,
} from "../../apps/client/src/game/frame-layout.ts";
import {
  RainStreaks,
  nearRain,
  Spray,
} from "../../apps/client/src/game/rain.ts";

const eye = new THREE.Vector3(0, -5, 1);
const light = new THREE.Color(1, 1, 1);

test("rain draws more drops as rainfall increases and hides the layer in dry weather", () => {
  const rain = new RainStreaks({ ...nearRain, count: 100 });
  rain.update(0.25, eye, 0, light);
  const lightCount = rain.mesh.geometry.drawRange.count;
  expect(lightCount).toBeGreaterThan(0);
  rain.update(1, eye, 0.05, light);
  expect(rain.mesh.visible).toBe(true);
  expect(rain.mesh.geometry.drawRange.count).toBe(600);
  expect(lightCount).toBeLessThan(600);
  rain.update(0, eye, 0.1, light);
  expect(rain.mesh.visible).toBe(false);
});

function car(speed: number) {
  const player = new Float64Array(frameIndex.size);
  new THREE.Matrix4().toArray(player, frameIndex.posMat);
  player[frameIndex.speed] = speed;
  return player;
}

test("spray comes from surface water and moving tyres, then dissipates as the road dries", () => {
  const spray = new Spray();
  const player = car(60);
  const dry = { lamp: 0, water: 0 };
  const wet = { lamp: 1, water: 0.6 };
  spray.update(0, dry, player, null, eye, light);
  spray.update(0.05, dry, player, null, eye, light);
  expect(spray.root.visible).toBe(false);
  spray.update(0.1, wet, car(0), null, eye, light);
  expect(spray.root.visible).toBe(false);
  spray.update(0.15, wet, player, null, eye, light);
  expect(spray.root.visible).toBe(true);
  expect(spray.root.count).toBeGreaterThan(0);
  for (let i = 4; i <= 100; i++)
    spray.update(i / 20, dry, player, null, eye, light);
  expect(spray.root.count).toBe(0);
  expect(spray.root.visible).toBe(false);
});

test("only visible opponents emit spray and replay seeks remove old plumes", () => {
  const spray = new Spray();
  const player = car(0);
  const field = new Float64Array(carStride * 2);
  new THREE.Matrix4().makeTranslation(0, 10, 0).toArray(field, carStride);
  field[carStride + carField.speed] = 60;
  const update = (t: number) => {
    spray.update(t, { lamp: 0, water: 0.8 }, player, field, eye, light);
  };
  update(1);
  update(1.05);
  expect(spray.root.visible).toBe(false);
  field[carStride + carField.visible] = 1;
  update(1.1);
  expect(spray.root.visible).toBe(true);
  update(0);
  expect(spray.root.count).toBe(0);
  expect(spray.root.visible).toBe(false);
  update(0.05);
  expect(spray.root.visible).toBe(true);
  update(5);
  expect(spray.root.visible).toBe(false);
});

const aspect = 16 / 9;

function lensAfterTwoSeconds(rain: number, wind: number) {
  const lens = new RainLens();
  for (let frame = 0; frame <= 60; frame++)
    lens.update(frame / 30, rain, wind, aspect);
  return lens;
}

function coverage(lens: RainLens) {
  const pixels = lens.texture.image.data;
  if (!pixels) throw new Error("Missing lens texture data");
  let sum = 0;
  for (let i = 3; i < pixels.length; i += 4) sum += Number(pixels[i]);
  return sum;
}

test("each rain setting leaves progressively more water on the lens", () => {
  const amounts = [0, 1 / 3, 2 / 3, 1].map((rain) =>
    coverage(lensAfterTwoSeconds(rain, 0.4)),
  );
  expect(amounts[0]).toBe(0);
  expect(new Set(amounts).size).toBe(4);
  expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
});

test("pause freezes the beads, then airflow moves them and they dry after rain ends", () => {
  const still = lensAfterTwoSeconds(1, 0);
  const moving = lensAfterTwoSeconds(1, 0);
  const version = moving.texture.version;
  expect(moving.update(2, 0, 1, aspect)).toBe(true);
  expect(moving.texture.version).toBe(version);
  expect(coverage(still)).toBe(coverage(moving));
  still.update(2.05, 0, 0, aspect);
  expect(moving.update(2.05, 0, 1, aspect)).toBe(true);
  expect(coverage(still)).not.toBe(coverage(moving));
  for (let frame = 42; frame < 220; frame++)
    moving.update(frame / 20, 0, 1, aspect);
  expect(coverage(moving)).toBe(0);
  expect(moving.update(11, 0, 1, aspect)).toBe(false);
});

test("seeking past a shower clears lens deposits and keeps dry frames idle", () => {
  const lens = lensAfterTwoSeconds(0.8, 0.4);
  expect(lens.update(0, 0, 0, aspect)).toBe(false);
  const version = lens.texture.version;
  expect(lens.update(0.1, 0, 0, aspect)).toBe(false);
  expect(lens.texture.version).toBe(version);
  expect(lens.update(0.2, 1, 0, aspect)).toBe(true);
  expect(lens.update(25, 0, 0, aspect)).toBe(false);
});

test("lightning only strikes in a storm, stays rare and never strobes", () => {
  const step = 1 / 60;
  const levels = Array.from({ length: 36000 }, (_, i) =>
    stormFlash(i * step, 1),
  );
  expect(Math.max(...levels)).toBeGreaterThan(0.3);
  expect(Math.max(...levels)).toBeLessThanOrEqual(1.5);
  expect(levels.every((_, i) => stormFlash(i * step, 2 / 3) === 0)).toBe(true);
  const rises = levels.flatMap((level, i) =>
    level > 0.1 && (levels[i - 1] ?? 0) <= 0.1 ? [i * step] : [],
  );
  expect(rises.length).toBeGreaterThan(10);
  for (const from of rises)
    expect(
      rises.filter((at) => at >= from && at < from + 1).length,
    ).toBeLessThanOrEqual(2);
});

test("the wake of a car at speed climbs above its rear wing and hangs behind it", () => {
  const spray = new Spray();
  const wet = { lamp: 0, water: 0.8 };
  const player = car(70);
  for (let frame = 0; frame < 120; frame++) {
    player[frameIndex.posMat + 12] = (frame * 70) / 60;
    spray.update(frame / 60, wet, player, null, eye, light);
  }
  const heights: number[] = [];
  const behind: number[] = [];
  const { centre } = spray;
  for (let i = 0; i < spray.root.count; i++) {
    heights.push(centre.getZ(i));
    behind.push((119 * 70) / 60 - centre.getX(i));
  }
  expect(Math.max(...heights)).toBeGreaterThan(3);
  expect(Math.max(...heights)).toBeLessThan(12);
  expect(Math.max(...behind)).toBeGreaterThan(40);
});
