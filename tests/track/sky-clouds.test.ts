import path from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { float } from "three/tsl";
import * as THREE from "three/webgpu";
import { CloudLife } from "../../apps/client/src/game/cloud-life.ts";
import {
  cloudFilesFor,
  SkyClouds,
} from "../../apps/client/src/game/sky-clouds.ts";
import { lfsMissing } from "../support/lfs.ts";

const circuits = [
  "hill-country",
  "monza",
  "pearl-oasis",
  "dune-bay",
  "neon-boulevard",
];
const horizonRows = 16;
const seamRows = 4;

const pictureFile = (url: string) =>
  path.join("content/scenery/sky", path.basename(url.split("?")[0] ?? ""));

async function picture(url: string) {
  const { data, info } = await sharp(pictureFile(url))
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const at = (x: number, y: number) => data[y * width + x] ?? 0;
  return { width, rows: height / 2, at };
}

type Picture = Awaited<ReturnType<typeof picture>>;

function step({ rows, at }: Picture, left: number, right: number): number {
  let sum = 0;
  for (let y = 0; y < rows * 2; y++)
    sum += Math.abs(at(left, y) - at(right, y));
  return sum / (rows * 2);
}

test
  .skipIf(
    lfsMissing(...circuits.flatMap((id) => cloudFilesFor(id).map(pictureFile))),
  )
  .each(circuits)(
  "%s has clouds without a seam behind the car or a hard line on the horizon",
  async (circuit) => {
    for (const url of cloudFilesFor(circuit)) {
      const clouds = await picture(url);
      const { width, rows, at } = clouds;
      const neighbours = Array.from({ length: 64 }, (_, i) =>
        step(clouds, i * 60, i * 60 + 1),
      );
      expect(step(clouds, width - 1, 0)).toBeLessThan(
        Math.max(...neighbours) + 2,
      );
      const lowest = Array.from({ length: width * horizonRows }, (_, i) =>
        at(i % width, rows - seamRows - horizonRows + Math.floor(i / width)),
      );
      expect(
        lowest.reduce((most, cover) => Math.max(most, cover), 0),
      ).toBeLessThan(12);
    }
  },
);

const raceLength = 3 * 3600;

function stateAt(life: CloudLife, time: number): number[] {
  life.show(time);
  const { turns, creep, spin, beat } = life;
  const around = [...turns.value.toArray().slice(0, 3), ...creep.value];
  return [
    ...around.flatMap((turn) => [
      Math.cos(turn * 2 * Math.PI),
      Math.sin(turn * 2 * Math.PI),
    ]),
    turns.value.w,
    ...spin.value,
    ...beat.value,
  ];
}

test("clouds change without a jump through a whole race and look the same again after a flashback", () => {
  const life = new CloudLife({
    drift: 1.4e-4,
    second: 1.05e-4,
    veil: 3e-5,
    lean: 0.05,
  });
  const seen = new Map<number, number[]>();
  let last = stateAt(life, 0);
  for (let time = 1; time <= raceLength; time++) {
    const now = stateAt(life, time);
    const change = Math.max(...now.map((v, i) => Math.abs(v - (last[i] ?? 0))));
    expect(change).toBeLessThan(0.03);
    if (time % 600 === 7) seen.set(time, now);
    last = now;
  }
  for (const [time, state] of [...seen].reverse())
    expect(stateAt(life, time)).toEqual(state);
});

test("cloud shadows are drawn again when the clock moves on, jumps back or the cloud cover changes", () => {
  const clouds = new SkyClouds(
    "hill-country",
    new THREE.Texture(),
    new THREE.Texture(),
    { time: float(0), broken: float(0), overcast: float(0), rain: float(0) },
  );
  expect(clouds.show(100, 0.5)).toBe(false);
  clouds.face(new THREE.Vector3(0.6, 0, 0.8), 0, 0);
  expect(clouds.show(100, 0.5)).toBe(true);
  expect(clouds.show(100.01, 0.5)).toBe(false);
  expect(clouds.show(101, 0.5)).toBe(true);
  expect(clouds.show(100, 0.5)).toBe(true);
  expect(clouds.show(100, 0.7)).toBe(true);
  expect(clouds.show(100, 0)).toBe(false);
});
