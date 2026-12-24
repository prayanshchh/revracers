import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  standTone,
  treeCrowding,
  treeTiles,
  treeVariety,
} from "../../apps/client/src/game/scenery-tree-variety.ts";
import { beyondWall } from "../support/hill-country.ts";
import { repoRoot } from "../support/repo.ts";

const stride = 8;
const circuits = ["hill-country", "dune-bay", "pearl-oasis", "monza"];
const table = JSON.parse(
  readFileSync(path.join(repoRoot, "content/scenery/trees/trees.json"), "utf8"),
) as { azimuths: number; species: Record<string, unknown> };
const palm = Object.keys(table.species).indexOf("palm");
const crownShare = (
  JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks/hill-country/source/scenery.json"),
      "utf8",
    ),
  ) as { trees: { clearance: { crownShare: number } } }
).trees.clearance.crownShare;

interface Tree {
  x: number;
  north: number;
  height: number;
  kind: number;
  seed: number;
  look: ReturnType<typeof treeVariety>;
}

function planted(circuit: string): { values: Float32Array; trees: Tree[] } {
  const bytes = readFileSync(
    path.join(repoRoot, "content/tracks", circuit, "trees.bin"),
  );
  const values = new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
  const trees: Tree[] = [];
  for (let i = 0; i < values.length; i += stride) {
    const [x = 0, north = 0, , height = 0, kind = 0, seed = 0] =
      values.subarray(i, i + 6);
    trees.push({
      x,
      north,
      height,
      kind,
      seed,
      look: treeVariety(x, north, height, seed, kind === palm),
    });
  }
  return { values, trees };
}

function twin(a: Tree, b: Tree): boolean {
  const turn = Math.abs(a.seed - b.seed);
  const frames = Math.min(turn, 1 - turn) * table.azimuths;
  return (
    a.kind === b.kind &&
    a.look.mirror === b.look.mirror &&
    frames < 1 &&
    Math.abs(a.height / b.height - 1) < 0.08 &&
    Math.abs(a.look.widen / b.look.widen - 1) < 0.04
  );
}

function ahead(tree: Tree, other: Tree, reach: number): boolean {
  const later =
    other.x > tree.x || (other.x === tree.x && other.north > tree.north);
  return (
    later && Math.hypot(other.x - tree.x, other.north - tree.north) < reach
  );
}

function neighbours(trees: Tree[], reach: number): [Tree, Tree][] {
  const cells = new Map<string, Tree[]>();
  const key = (x: number, north: number) =>
    `${String(Math.floor(x / reach))}|${String(Math.floor(north / reach))}`;
  for (const tree of trees) {
    const list = cells.get(key(tree.x, tree.north)) ?? [];
    list.push(tree);
    cells.set(key(tree.x, tree.north), list);
  }
  const steps = [0, reach].flatMap((dx) =>
    [-reach, 0, reach].map((dn) => [dx, dn]),
  );
  const pairs: [Tree, Tree][] = [];
  for (const tree of trees)
    for (const [dx = 0, dn = 0] of steps)
      for (const other of cells.get(key(tree.x + dx, tree.north + dn)) ?? [])
        if (ahead(tree, other, reach)) pairs.push([tree, other]);
  return pairs;
}

describe.each(circuits)("tree variety at %s", (circuit) => {
  const { values, trees } = planted(circuit);

  test("neighbouring trees are not copies of one picture", () => {
    const pairs = neighbours(trees, 25);
    expect(pairs.length).toBeGreaterThan(1000);
    const twins = pairs.filter(([a, b]) => twin(a, b)).length;
    expect(twins / pairs.length).toBeLessThan(0.01);
    const mirrored = trees.filter((tree) => tree.look.mirror < 0).length;
    expect(mirrored / trees.length).toBeGreaterThan(0.44);
    expect(mirrored / trees.length).toBeLessThan(0.56);
  });

  test("a lean never carries a crown more than 1.2 m from its roots, and palms lean most", () => {
    const tilt = (tree: Tree) => Math.hypot(...tree.look.lean);
    for (const tree of trees)
      expect(tilt(tree) * tree.height).toBeLessThanOrEqual(1.2 + 1e-6);
    const upright = trees.filter((tree) => tilt(tree) < 0.004).length;
    expect(upright / trees.length).toBeLessThan(0.1);
    const mean = (list: Tree[]) =>
      list.reduce((sum, tree) => sum + tilt(tree), 0) / (list.length || 1);
    const palms = trees.filter((t) => t.kind === palm && t.height < 10);
    const leafy = trees.filter((t) => t.kind !== palm && t.height < 10);
    if (palms.length > 50 && leafy.length > 50)
      expect(mean(palms)).toBeGreaterThan(mean(leafy) * 1.5);
  });

  test("colour drifts by stand: neighbours agree, far woods differ, nothing leaves a natural range", () => {
    const value = (tree: Tree) => standTone(tree.x, tree.north)[1];
    const near = neighbours(trees, 12).map(([a, b]) =>
      Math.abs(value(a) - value(b)),
    );
    near.sort((a, b) => a - b);
    expect(near[Math.floor(near.length * 0.95)]).toBeLessThan(0.03);
    const all = trees.map(value);
    expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.15);
    for (const tree of trees)
      for (const channel of tree.look.tone) {
        expect(channel).toBeGreaterThan(0.72);
        expect(channel).toBeLessThan(1.3);
      }
  });

  test("the whole forest draws in a handful of calls", () => {
    const tiles = treeTiles(values, stride);
    expect(tiles.size).toBeLessThanOrEqual(9);
    const listed = [...tiles.values()].flat();
    expect(listed.length).toBe(trees.length);
    expect(new Set(listed).size).toBe(trees.length);
  });

  test("trees deep in a wood are shaded by their neighbours, open-ground trees are not", () => {
    const crowding = treeCrowding(values, stride);
    const alone = new Set(trees);
    for (const [a, b] of neighbours(trees, 14)) {
      alone.delete(a);
      alone.delete(b);
    }
    trees.forEach((tree, index) => {
      if (alone.has(tree)) expect(crowding[index]).toBe(0);
      expect(crowding[index]).toBeGreaterThanOrEqual(0);
      expect(crowding[index]).toBeLessThanOrEqual(1);
    });
    expect(Math.max(...crowding)).toBeGreaterThan(0.9);
  });
});

describe("tree variety rules", () => {
  test("a short tree under tall neighbours is shaded, the tall ones above it are not shaded by it", () => {
    const row = (x: number, north: number, height: number) => [
      x,
      north,
      0,
      height,
      0,
      0.5,
      0,
      1,
    ];
    const ring = Array.from({ length: 8 }, (_, i) =>
      row(Math.cos(i * 0.785) * 60, Math.sin(i * 0.785) * 60, 18),
    );
    const sapling = row(0, 0, 4);
    const giants = Array.from({ length: 6 }, (_, i) =>
      row(Math.cos(i * 1.047) * 5, Math.sin(i * 1.047) * 5, 18),
    );
    const values = new Float32Array([...ring, sapling, ...giants].flat());
    const crowding = treeCrowding(values, stride);
    expect(crowding[8]).toBeGreaterThan(0.6);
    for (let i = 0; i < 8; i++) expect(crowding[i]).toBe(0);
    const lone = new Float32Array([sapling, row(4, 0, 1.5)].flat());
    expect(treeCrowding(lone, stride)[0]).toBe(0);
  });

  test("leaning, widened Hill Country crowns still clear the barriers", () => {
    const { trees } = planted("hill-country");
    const offenders = trees.filter((tree) => {
      const crown = tree.height * crownShare * tree.look.widen;
      const lean = Math.hypot(...tree.look.lean) * tree.height;
      return beyondWall(tree.x, tree.north) < crown + lean + 1;
    });
    expect(offenders).toEqual([]);
  });
});
