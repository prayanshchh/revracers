import { readFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, test } from "vitest";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import {
  edgeProfile,
  edgeShape,
  shiftedField,
  vergeShape,
  vergeWear,
} from "../../apps/client/src/game/ground-edge.ts";
import { skirtReach } from "../../apps/client/src/game/kerb-shape.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import * as THREE from "three/webgpu";
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

const baked = path.join(repoRoot, "content/tracks/hill-country/textures/baked");
const masks = ["apron_a.png", "apron_b.png", "apron_c.png"];
const masksMissing = lfsMissing(
  ...masks.map((name) => `content/tracks/hill-country/textures/baked/${name}`),
);
const wobbles = Array.from({ length: 41 }, (_, i) => i / 20 - 1);

const monza = path.join(repoRoot, "content/tracks/monza");
const monzaJson = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(monza, name), "utf8"));

function mask(name: string) {
  return PNG.sync.read(readFileSync(path.join(baked, name)));
}

function lit(image: PNG, texel: number, channel: number) {
  return (image.data[texel * 4 + channel] ?? 0) > 127;
}

function paintedOrGravel(a: PNG, b: PNG, c: PNG) {
  const other = new Uint8Array(b.width * b.height);
  const marks: [PNG, number][] = [
    [a, 0],
    [a, 1],
    [a, 2],
    [a, 3],
    [c, 0],
    [c, 2],
    [b, 3],
  ];
  for (let i = 0; i < other.length; i++)
    other[i] = marks.some(([image, channel]) => lit(image, i, channel)) ? 1 : 0;
  return other;
}

function lonelyGroups(b: PNG, channel: number, other: Uint8Array) {
  const { width, height } = b;
  const seen = new Uint8Array(width * height);
  const sizes: number[] = [];
  const around = (at: number, reach: number) => {
    const x = at % width;
    const y = Math.floor(at / width);
    const cells: number[] = [];
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++)
        if (x + dx >= 0 && x + dx < width)
          cells.push(((y + dy + height) % height) * width + x + dx);
    return cells;
  };
  const grow = (from: number) => {
    const group = [from];
    seen[from] = 1;
    let lonely = true;
    for (let n = 0; n < group.length; n++) {
      const at = group[n] ?? 0;
      const x = at % width;
      lonely &&=
        x >= 2 &&
        x <= width - 3 &&
        !around(at, 3).some((q) => other[q] || lit(b, q, 1 - channel));
      for (const q of around(at, 1))
        if (lit(b, q, channel) && !seen[q]) {
          seen[q] = 1;
          group.push(q);
        }
    }
    return lonely ? group.length : 0;
  };
  for (let i = 0; i < seen.length; i++)
    if (lit(b, i, channel) && !seen[i]) sizes.push(grow(i));
  return sizes.filter((size) => size > 0);
}

describe("weathered ground edges", () => {
  test("paint, kerb borders and open turf away from an edge stay exactly as they were", () => {
    for (const wobble of wobbles)
      for (const footprint of [0, 0.05, 0.4]) {
        const ground = edgeProfile(0, wobble, footprint);
        const paved = edgeProfile(1, wobble, footprint);
        expect(ground).toEqual({ cover: 0, soil: 0, grit: 0, seam: 0 });
        expect(paved).toEqual({ cover: 1, soil: 0, grit: 0, seam: 0 });
      }
  });

  test("the breakup never moves a paved edge by more than a few centimetres", () => {
    const reach = 0.16;
    let furthest = 0;
    for (const wobble of wobbles)
      for (let field = 0; field <= 1; field += 0.01)
        furthest = Math.max(
          furthest,
          Math.abs(shiftedField(field, wobble) - field) * reach * 2,
        );
    expect(furthest).toBeGreaterThan(0.03);
    expect(furthest).toBeLessThan(0.07);
  });

  test("soil stays on the ground side, grit on the paving, and the edge stays monotonic", () => {
    for (const wobble of wobbles) {
      let last = -1;
      let soil = 0;
      let grit = 0;
      for (let field = 0; field <= 1.0001; field += 0.005) {
        const at = edgeProfile(field, wobble);
        expect(at.cover).toBeGreaterThanOrEqual(last);
        last = at.cover;
        if (at.cover > 0.99) expect(at.soil).toBeLessThan(0.02);
        if (at.cover < 0.01) expect(at.grit).toBeLessThan(0.02);
        soil = Math.max(soil, at.soil);
        grit = Math.max(grit, at.grit);
      }
      expect(soil).toBeGreaterThan(0.6);
      expect(grit).toBeGreaterThan(0.6);
    }
  });

  test("a wide pixel footprint widens the transition instead of aliasing it", () => {
    const near = edgeProfile(0.56, 0, 0);
    const far = edgeProfile(0.56, 0, 0.5);
    expect(near.cover).toBe(1);
    expect(far.cover).toBeGreaterThan(0.5);
    expect(far.cover).toBeLessThan(0.75);
    expect(edgeShape.nearFootprint).toBeLessThan(edgeShape.farFootprint);
  });

  test.skipIf(masksMissing)(
    "Hill Country has no stray concrete specks out in the grass",
    () => {
      const [a, b, c] = masks.map(mask);
      if (!a || !b || !c) throw new Error("masks missing");
      const other = paintedOrGravel(a, b, c);
      const texel = 0.3 * (5513 / b.height);
      const specks = [0, 1].flatMap((channel) =>
        lonelyGroups(b, channel, other)
          .map((size) => size * texel)
          .filter((area) => area <= 20),
      );
      expect(specks).toEqual([]);
    },
  );

  test("the grit behind a kerb ends in a gently wandering line, not teeth", () => {
    const row = (along: number) => ({
      inner: new THREE.Vector3(),
      outer: new THREE.Vector3(),
      taper: 1,
      along,
    });
    let steepest = 0;
    let narrowest = Infinity;
    let widest = 0;
    for (let along = 0; along < 600; along += 0.3) {
      const here = skirtReach(row(along), 0.45);
      const next = skirtReach(row(along + 0.3), 0.45);
      steepest = Math.max(steepest, Math.abs(next - here));
      narrowest = Math.min(narrowest, here);
      widest = Math.max(widest, here);
    }
    expect(steepest).toBeLessThan(0.035);
    expect(narrowest).toBeGreaterThan(0.28);
    expect(widest - narrowest).toBeGreaterThan(0.06);
  });

  test("Monza's worn soil lies only on the grass, never on the asphalt border", () => {
    for (const wobble of wobbles) {
      for (let beyond = -0.6; beyond <= 0; beyond += 0.01)
        expect(vergeWear(beyond, wobble)).toEqual({ soil: 0, seam: 0 });
      let last = Infinity;
      for (let beyond = 0.01; beyond <= 0.6; beyond += 0.005) {
        const { soil, seam } = vergeWear(beyond, wobble);
        expect(soil).toBeLessThanOrEqual(last + 1e-9);
        last = soil;
        if (beyond >= vergeShape.seam) expect(seam).toBe(0);
        if (beyond > vergeShape.reach + vergeShape.wander) expect(soil).toBe(0);
      }
      expect(vergeWear(0.015, wobble).soil).toBeGreaterThan(0.9);
      expect(vergeWear(0.01, wobble).seam).toBeGreaterThan(0.9);
    }
  });

  test("Monza's grass starts exactly at the asphalt border on both sides all lap", () => {
    const track = monzaJson("track.json") as StreetTrack;
    const parts = monzaParts(
      track,
      null,
      monzaJson("venue.json") as DesertVenue,
    ).parts;
    const road = parts.find((part) => part.name === "road");
    const verge = parts.find((part) => part.name === "verge");
    if (!road || !verge) throw new Error("road or verge missing");
    const rows = road.position.length / 3 / 11;
    expect(verge.position.length / 3).toBe(rows * 8);
    const offset = verge.uvs[0] ?? new Float32Array();
    let worst = 0;
    let checked = 0;
    for (const [block, column] of [
      [0, 0],
      [1, 10],
    ] as const)
      for (let row = 0; row < rows; row++) {
        const inner = (block * rows + row) * 4;
        const edge = row * 11 + column;
        expect(offset[inner * 2]).toBeCloseTo(track.runoff, 4);
        worst = Math.max(
          worst,
          Math.hypot(
            (verge.position[inner * 3] ?? 0) - (road.position[edge * 3] ?? 0),
            (verge.position[inner * 3 + 2] ?? 0) -
              (road.position[edge * 3 + 2] ?? 0),
          ),
        );
        checked++;
      }
    expect(checked).toBeGreaterThan(5000);
    expect(worst).toBeLessThan(0.01);
  });
});
