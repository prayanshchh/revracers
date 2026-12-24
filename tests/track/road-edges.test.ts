import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import { kerbRuns } from "../../apps/client/src/game/kerb-ends.ts";
import {
  type BankedTrack,
  edgeLineGeometry,
} from "../../apps/client/src/game/kerb-relief.ts";
import {
  edgeAt,
  kerbRows,
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import { repoRoot, run } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/hill-country");
const [first, last] = [3270, 3330];
const tip = 3300;
const kerb = 1;
const line = 0.25;
const kerbUse = 0.8;
const slope = 0.6;
const straight = [2.2, 5.8] as const;
const roundness = 4;

const pointed = (away: number) => 2 + slope * Math.abs(away);
const rounded = (away: number) => 2 + Math.hypot(away, roundness) - roundness;

function cornerTrack(shape: (away: number) => number) {
  const file = path.join(directory, "track.json");
  const track = JSON.parse(readFileSync(file, "utf8")) as TrainingTrack &
    BankedTrack;
  const spacing = track.length / track.centerline.length;
  track.centerline.forEach((row, i) => {
    const d = i * spacing;
    delete row.left;
    delete row.right;
    if (d < first || d > last) return;
    row.left = Math.min(row.width / 2, shape(d - tip));
  });
  track.surfaces = [
    { kind: "kerb", side: "left", from: 3280, to: 3320, width: kerb },
  ];
  return track;
}

function pointedCorner() {
  const track = cornerTrack(pointed);
  const list = stations(track, null);
  const painted: THREE.Vector2[] = [];
  for (let s = first; s <= last; s += 0.05) {
    painted.push(flat(edgeAt(list, track.length, s, ({ left }) => left)));
  }
  const gap = (at: THREE.Vector2) =>
    Math.min(...painted.map((other) => other.distanceTo(at)));
  return { track, list, gap };
}

function flat({ x, z }: THREE.Vector3): THREE.Vector2 {
  return new THREE.Vector2(x, z);
}

function slanted(s: number): boolean {
  const away = Math.abs(s - tip);
  return away > straight[0] && away < straight[1];
}

function physicsRows(track: TrainingTrack): number[][] {
  const scratch = mkdtempSync(path.join(tmpdir(), "road-edges-"));
  copyFileSync(
    path.join(directory, "circuit-map.json"),
    path.join(scratch, "circuit-map.json"),
  );
  writeFileSync(path.join(scratch, "track.json"), JSON.stringify(track));
  const result = run("node", ["tools/sd-track.mjs", scratch]);
  const xml = readFileSync(path.join(scratch, "hill-country.xml"), "utf8");
  rmSync(scratch, { recursive: true, force: true });
  expect(result.code, result.output).toBe(0);
  const [edges = ""] = /<section name="Road Edges">.*/.exec(xml) ?? [];
  return [...edges.matchAll(/name="rows \d+" val="([^"]*)"/g)]
    .flatMap(([, text = ""]) => text.split(";"))
    .map((text) => text.split(",").map(Number));
}

describe("a white line that runs across the road", () => {
  const { track, list, gap } = pointedCorner();

  test("keeps its kerb as wide as beside a straight road", () => {
    const [span] = kerbRuns(track);
    if (!span) throw new Error("no kerb");
    const rows = kerbRows(list, track.length, span).filter(({ along }) =>
      slanted(along),
    );
    expect(rows.length).toBeGreaterThan(6);
    for (const { outer, along } of rows)
      expect(gap(flat(outer)), `at ${along.toFixed(1)}`).toBeCloseTo(kerb, 0.7);
  });

  test("is itself as wide as beside a straight road", () => {
    const geometry = edgeLineGeometry(list, track);
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    let seen = 0;
    for (let i = 0; i < position.count; i += 2) {
      const s = 1 - uv.getY(i);
      if (uv.getX(i) < 0 || !slanted(s)) continue;
      const inner = new THREE.Vector3().fromBufferAttribute(position, i);
      expect(gap(flat(inner)), `at ${s.toFixed(1)}`).toBeCloseTo(line, 1.3);
      seen++;
    }
    expect(seen).toBeGreaterThan(6);
  });

  test("has its kerb just as wide in the physics", () => {
    const rows = physicsRows(track);
    let seen = 0;
    for (const { s } of list) {
      const row = rows.find(([at = 0]) => Math.abs(at - s) < 0.4);
      if (!slanted(s)) continue;
      const [, edge = 0, , far = 0] = row ?? [];
      const back = edgeAt(list, track.length, s, () => edge + far);
      expect(gap(flat(back)), `at ${s.toFixed(1)}`).toBeCloseTo(kerb, 0.7);
      seen++;
    }
    expect(seen).toBeGreaterThan(5);
  });
});

test("a round tip stays round between the rows, for the eye and for the wheels", () => {
  const track = cornerTrack(rounded);
  const list = stations(track, null);
  const spacing = track.length / track.centerline.length;
  const own = track.centerline.flatMap(({ left }, i) =>
    left === undefined ? [] : [i * spacing],
  );
  const [from = 0, to = 0] = [own.at(0), own.at(-1)];
  const furthestOff = (rows: (readonly [number, number])[]) => {
    const near = rows.filter(([s]) => Math.abs(s - tip) < 5);
    expect(near.length).toBeGreaterThan(20);
    return Math.max(
      ...near.map(([s, edge]) => Math.abs(edge - rounded(s - tip))),
    );
  };
  const uv = edgeLineGeometry(list, track).getAttribute("uv");
  const drawn = Array.from({ length: uv.count / 2 }, (_, i) => 2 * i + 1)
    .filter((i) => uv.getX(i) > 0)
    .map((i) => [1 - uv.getY(i), uv.getX(i)] as const);
  const driven = physicsRows(track).map(
    ([, edge = 0], k, { length }) =>
      [from + ((to - from) * k) / (length - 1), edge] as const,
  );
  expect(furthestOff(drawn)).toBeLessThan(0.03);
  expect(furthestOff(driven)).toBeLessThan(0.03);
});

test("a rival leaves a pocket of road before the lane closes again", () => {
  const tracks = path.join(repoRoot, "content/tracks");
  let narrowed = 0;
  for (const { name: id } of readdirSync(tracks, {
    withFileTypes: true,
  }).filter((entry) => entry.isDirectory())) {
    const read = (file: string) =>
      JSON.parse(readFileSync(path.join(tracks, id, file), "utf8")) as unknown;
    const track = read("track.json") as TrainingTrack & {
      laneClosing?: number;
    };
    if (track.laneClosing === undefined) continue;
    const rows = track.centerline;
    const reach = (track.laneClosing * track.length) / rows.length;
    const line = read("ai-line.json") as Record<string, number[]>;
    const kerbs = track.surfaces.map(({ width }) => width);
    for (const [side, room] of [
      ["left", "kerbLeft"],
      ["right", "kerbRight"],
    ] as const) {
      const painted = rows.map((row) => row[side] ?? row.width / 2);
      const lane = [...painted];
      for (let i = lane.length - 2; i >= 0; i--)
        if (rows[i]?.[side] !== undefined)
          lane[i] = Math.min(lane[i] ?? 0, (lane[i + 1] ?? 0) + reach);
      painted.forEach((edge, i) => {
        const closing = lane[i] ?? 0;
        if (closing >= edge) return;
        narrowed++;
        expect(
          edge + (line[room]?.[i] ?? 0) * kerbUse - closing,
          `${id} ${side} ${String(i * 2)}`,
        ).toBeLessThan(Math.max(...kerbs) * kerbUse + 0.01);
      });
    }
  }
  expect(narrowed).toBeGreaterThan(50);
});
