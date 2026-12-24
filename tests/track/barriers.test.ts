import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { drifts } from "../../apps/client/src/game/barrier-drift.ts";
import type { Vec, WallSpot } from "../../apps/client/src/game/barrier-kit.ts";
import type { BoardSpan } from "../../apps/client/src/game/trackside-plan.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import { armcoParts } from "../../apps/client/src/game/venue-barriers.ts";
import {
  barrierBody,
  barrierFaces,
  cageParts,
  runPath,
  streetClimate,
  type StreetTrack,
  wallRuns,
} from "../../apps/client/src/game/street-layout.ts";
import {
  type Part,
  place,
  roadEdge,
  type Station,
  stationAt,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import {
  smearCell,
  smearOver,
  wallHits,
} from "../../apps/client/src/game/wall-hits.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const boardFiles: Record<string, string> = {
  "neon-boulevard": "dressing.json",
  "dune-bay": "venue.json",
  monza: "venue.json",
};
const circuits = ["neon-boulevard", "dune-bay", "monza"];
const leafy = { rust: 0.3, damp: 0.5, drift: drifts.leaves };
const wallTop = 1.1;

function content(id: string, file: string): unknown {
  const at = path.join(repoRoot, "content/tracks", id, file);
  return JSON.parse(readFileSync(at, "utf8"));
}

function circuit(id: string) {
  const track = content(id, "track.json") as StreetTrack;
  const { boards } = content(id, boardFiles[id] ?? "") as {
    boards: BoardSpan[];
  };
  const list = stations(track, null);
  const every = wallRuns(track);
  const runs = every.slice(0, 1);
  return { track, list, runs, every, boards, frame: centrelineFrame(track) };
}

function points(part: Part, step = 1): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < part.position.length; i += 3 * step)
    out.push([
      part.position[i] ?? 0,
      part.position[i + 1] ?? 0,
      part.position[i + 2] ?? 0,
    ]);
  return out;
}

function named(parts: Part[], name: string): Part {
  const found = parts.find((part) => part.name === name);
  if (!found) throw new Error(`no part ${name}`);
  return found;
}

function fromWall(foot: WallSpot[], [x, y, z]: [number, number, number]) {
  let best = { gap: Infinity, out: 0, rise: 0 };
  const spots = foot.map((spot) => ({
    foot: spot.foot as Vec,
    out: spot.out as Vec,
  }));
  spots.forEach((a, i) => {
    const b = spots[i + 1];
    if (!b) return;
    const dx = b.foot[0] - a.foot[0];
    const dz = b.foot[2] - a.foot[2];
    const span = dx * dx + dz * dz || 1;
    const px = x - a.foot[0];
    const pz = z - a.foot[2];
    const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / span));
    const ox = px - dx * t;
    const oz = pz - dz * t;
    const gap = Math.hypot(ox, oz);
    if (gap >= best.gap) return;
    best = {
      gap,
      out: gap * Math.sign(ox * a.out[0] + oz * a.out[2]),
      rise: y - a.foot[1] - (b.foot[1] - a.foot[1]) * t,
    };
  });
  return best;
}

interface Print {
  at: [number, number];
  along: [number, number];
  front: [number, number];
  size: number;
  height: number;
}

const cellSize = 4;
const cellOf = (x: number, z: number) =>
  `${String(Math.floor(x / cellSize))},${String(Math.floor(z / cellSize))}`;

function printOf(faces: Part, k: number): Print | null {
  const vertex = (data: number[] | Float32Array, i: number) =>
    [...data.slice(i * 3, i * 3 + 3)] as Vec;
  const [first = 0, ...rest] = [...faces.index.slice(k, k + 6)].sort(
    (one, other) => one - other,
  );
  const a = vertex(faces.position, first);
  const across = (to: Vec) => Math.hypot(to[0] - a[0], to[2] - a[2]);
  const b = rest
    .map((corner) => vertex(faces.position, corner))
    .reduce((far, to) => (across(to) > across(far) ? to : far), a);
  const [nx, ny, nz] = vertex(faces.normal, first);
  const size = across(b);
  if (size < 0.04 || Math.abs(ny) > 0.5) return null;
  const x = (b[0] - a[0]) / size;
  const z = (b[2] - a[2]) / size;
  const turn = nx * z - nz * x > 0 ? 1 : -1;
  return {
    at: [a[0], a[2]],
    along: [x, z],
    front: [z * turn, -x * turn],
    size,
    height: a[1],
  };
}

function cellsNear({ at: [x, z], size }: Print): Set<string> {
  const reach = Math.ceil((size + 1) / cellSize);
  const steps = Array.from({ length: reach * 2 + 1 }, (_, i) => i - reach);
  return new Set(
    steps.flatMap((i) =>
      steps.map((j) => cellOf(x + i * cellSize, z + j * cellSize)),
    ),
  );
}

function printsOf(faces: Part): Map<string, Print[]> {
  const cells = new Map<string, Print[]>();
  for (let k = 0; k < faces.index.length; k += 6) {
    const print = printOf(faces, k);
    if (!print) continue;
    for (const cell of cellsNear(print)) {
      const list = cells.get(cell) ?? [];
      list.push(print);
      cells.set(cell, list);
    }
  }
  return cells;
}

function printMetres(faces: Part): number[] {
  const [print = new Float32Array()] = faces.uvs;
  const feet = points(faces).map(([x, , z], k) => ({
    x,
    z,
    u: print[k * 2] ?? 0,
    v: print[k * 2 + 1] ?? 0,
  }));
  return Array.from(faces.index).flatMap((corner, k) => {
    const next = faces.index[k % 3 === 2 ? k - 2 : k + 1];
    const a = feet[corner];
    const b = feet[next ?? corner];
    if (!a || !b || a.v !== b.v) return [];
    const metres = Math.hypot(a.x - b.x, a.z - b.z);
    const turned = Math.abs(a.u - b.u);
    return turned > 1e-3 && metres > 0.2 ? [metres / turned] : [];
  });
}

function screens(
  { at, along, front, size }: Print,
  [x, z]: [number, number],
  way: [number, number],
  deep: number,
): boolean {
  const facing = way[0] * front[0] + way[1] * front[1];
  if (facing <= 0) return false;
  const out = (x - at[0]) * front[0] + (z - at[1]) * front[1];
  const walk = -out / facing;
  if (walk < -0.01 || walk > deep) return false;
  const reach =
    (x + way[0] * walk - at[0]) * along[0] +
    (z + way[1] * walk - at[1]) * along[1];
  return reach > -0.05 && reach < size + 0.05;
}

function inFront(blocks: Part, faces: Part): string[] {
  const deep = 0.65;
  const cells = printsOf(faces);
  const found = new Set<string>();
  for (const [x, y, z] of points(blocks)) {
    const beside = (cells.get(cellOf(x, z)) ?? []).filter(
      ({ height }) => Math.abs(height - y) < 2,
    );
    for (const { at, along, front, size } of beside) {
      const reach = (x - at[0]) * along[0] + (z - at[1]) * along[1];
      const out = (x - at[0]) * front[0] + (z - at[1]) * front[1];
      if (reach < -0.05 || reach > size + 0.05) continue;
      if (out <= 0.01 || out >= deep + 0.35) continue;
      if (beside.some((other) => screens(other, [x, z], front, deep))) continue;
      found.add(`${x.toFixed(2)},${z.toFixed(2)} by ${out.toFixed(2)}`);
    }
  }
  return [...found];
}

function uncovered(tyres: Part, faces: Part, list: Station[]): string[] {
  const cells = printsOf(faces);
  const spots = new Map(
    points(tyres).map(([x, , z]) => [
      `${(x * 20).toFixed(0)},${(z * 20).toFixed(0)}`,
      [x, z] as [number, number],
    ]),
  );
  return [...spots.values()].flatMap(([x, z]) => {
    const away = (station: Station) => Math.hypot(station.x - x, station.z - z);
    const road = list.reduce((near, station) =>
      away(station) < away(near) ? station : near,
    );
    const far = away(road);
    const way: [number, number] = [(road.x - x) / far, (road.z - z) / far];
    const boards = cells.get(cellOf(x, z)) ?? [];
    return boards.some((board) => screens(board, [x, z], way, 4))
      ? []
      : [`${x.toFixed(2)},${z.toFixed(2)}`];
  });
}

function pinchedLoops(foot: WallSpot[]): [number, number][] {
  const flat = foot.map(
    ({ foot: [x = 0, , z = 0] }) => [x, z] as [number, number],
  );
  const inside = new Set<number>();
  flat.forEach(([x, z], i) => {
    const back = flat
      .slice(i + 40, i + 200)
      .findIndex(([ox, oz]) => Math.hypot(ox - x, oz - z) < 2);
    for (let k = i; back >= 0 && k <= i + 40 + back; k++) inside.add(k);
  });
  return [...inside].map((k) => flat[k] ?? [0, 0]);
}

describe.each(circuits)("%s barriers", (id) => {
  const climate = id === "neon-boulevard" ? streetClimate : leafy;
  const { track, list, runs, every, boards, frame } = circuit(id);
  const body = barrierBody(list, track, runs, climate, boards);
  const cage = cageParts(list, track, runs, climate.rust, boards);
  const foot = runs.flatMap((run) =>
    runPath(list, track.length, run, 0, 0, boards),
  );
  const tight = pinchedLoops(foot);
  const seen = (part: Part, step: number) =>
    points(part, step)
      .filter(([x, , z]) =>
        tight.every(([px, pz]) => Math.hypot(x - px, z - pz) > 5),
      )
      .map((at) => ({ ...fromWall(foot, at), onTrack: offTrack(at) < 0 }));
  const near = 8;
  const edges = [1, -1].map((sign) => {
    const edge = list.map((station) => ({
      foot: place(station, roadEdge(station, sign) * sign),
      out: [station.lx * sign, 0, station.lz * sign],
      drop: 0,
    }));
    return [...edge.slice(-near), ...edge, ...edge.slice(0, near + 1)];
  });
  const offTrack = (at: [number, number, number]) => {
    const { s, lateral } = frame.lateralOf(at[0], at[2]);
    const row = Math.round((s / track.length) * list.length);
    const edge = edges[lateral > 0 ? 0 : 1] ?? [];
    return fromWall(edge.slice(row, row + 2 * near + 1), at).out;
  };

  test("settled wall blocks stay behind the wall the car hits and reach the ground", () => {
    const wall = seen(named(body, "wall concrete"), 23);
    expect(wall.filter(({ out }) => out < -0.12)).toEqual([]);
    expect(Math.min(...wall.map(({ rise }) => rise))).toBeGreaterThan(-0.3);
    expect(wall.filter(({ rise }) => rise < 0.12).length).toBeGreaterThan(
      wall.length / 8,
    );
  });

  test("no wall block stands in front of a printed board", () => {
    const blocks = barrierBody(list, track, every, climate, boards);
    const faces = barrierFaces(list, track, every, boards);
    expect(inFront(named(blocks, "wall concrete"), faces)).toEqual([]);
  });

  test("letters on the wall keep one width where the wall swings away from the track", () => {
    const metres = printMetres(barrierFaces(list, track, every, boards));
    expect(metres.length).toBeGreaterThan(1000);
    expect(Math.max(...metres) / Math.min(...metres)).toBeLessThan(1.02);
  });

  test("fence posts stand on the wall and the whole cage stays off the asphalt", () => {
    const steel = seen(named(cage, "fence steel"), 97);
    const mesh = seen(named(cage, "debris fence"), 29);
    for (const part of [steel, mesh]) {
      expect(part.filter(({ onTrack }) => onTrack)).toEqual([]);
      const lowest = Math.min(...part.map(({ rise }) => rise));
      expect(Math.abs(lowest - wallTop)).toBeLessThan(0.3);
    }
  });

  test("dirt at the wall foot never reaches the driven surface", () => {
    const part = named(body, "barrier soil");
    const soil = seen(part, 5);
    expect(points(part).filter((at) => offTrack(at) < 0)).toEqual([]);
    expect(Math.max(...soil.map(({ rise }) => rise))).toBeLessThan(0.4);
  });

  test("neighbouring fence panels hang differently and every load is the same", () => {
    const mesh = named(cage, "debris fence");
    const perBay = 5 * 6;
    const slack = new Set<string>();
    for (let bay = 0; bay < 40; bay++) {
      const at = (row: number, column: number) =>
        mesh.position[(bay * perBay + column * 6 + row) * 3 + 1] ?? 0;
      slack.add((at(5, 2) - (at(5, 0) + at(5, 4)) / 2).toFixed(4));
    }
    expect(slack.size).toBeGreaterThan(30);
    const again = cageParts(list, track, runs, climate.rust, boards);
    expect(named(again, "debris fence").position).toEqual(mesh.position);
  });
});

describe("Bahrain boards", () => {
  const track = content("pearl-oasis", "track.json") as StreetTrack;
  const { parts } = oasisParts(
    track,
    null,
    content("pearl-oasis", "venue.json") as OasisVenue,
  );
  const faces = named(parts, "oasis boards");

  test("no wall concrete stands in front of a printed board", () => {
    const blocks = named(parts, "wall concrete");
    expect(blocks.position.length).toBeGreaterThan(1000);
    expect(inFront(blocks, faces)).toEqual([]);
  });

  test("a printed belt covers every tyre seen from the track", () => {
    const rubber = named(parts, "oasis tyre walls");
    const list = stations(track, null).filter((_, k) => k % 4 === 0);
    expect(rubber.position.length).toBeGreaterThan(1000);
    expect(uncovered(rubber, faces, list)).toEqual([]);
  });

  test("letters keep nearly one width all round the lap", () => {
    const metres = printMetres(faces).sort((a, b) => a - b);
    const share = (t: number) => metres[Math.floor(metres.length * t)] ?? 0;
    expect(metres.length).toBeGreaterThan(1000);
    expect(share(0.99) / share(0.01)).toBeLessThan(1.6);
  });
});

test.each([...circuits, "hill-country", "pearl-oasis"])(
  "%s has six to twelve old tyre marks, all different, on walls a sliding car can reach",
  (id) => {
    const track = content(id, "track.json") as StreetTrack;
    const list = stations(track, null);
    const hits = wallHits(list);
    expect(hits.length).toBeGreaterThanOrEqual(6);
    expect(hits.length).toBeLessThanOrEqual(12);
    expect(new Set(hits.map(({ seed }) => seed)).size).toBe(hits.length);
    const gaps = hits.slice(1).map(({ s }, i) => s - (hits[i]?.s ?? 0));
    expect(
      new Set(gaps.map((gap) => Math.round(gap / 10))).size,
    ).toBeGreaterThan(gaps.length / 2);
    for (const { s, side, at, along, seed } of hits) {
      const ahead = stationAt(list, track.length, (s + 2) % track.length);
      const here = stationAt(list, track.length, s);
      const forward =
        (ahead.x - here.x) * along[0] + (ahead.z - here.z) * along[2];
      expect(forward).toBeGreaterThan(0);
      const end: Vec = [at[0] + along[0] * 4, at[1], at[2] + along[2] * 4];
      const mark = smearOver(hits, [at, end]);
      expect(mark(end) - mark(at)).toBeCloseTo(4, 3);
      expect(Math.floor(mark(at) / smearCell)).toBe(seed);
      expect(Math.abs(side)).toBe(1);
    }
  },
);

test("a few tired rail posts lean, but never towards the track", () => {
  const { track, list } = circuit("monza");
  const side = -1;
  const { posts } = armcoParts(
    list,
    track.length,
    [{ side, from: 2400, to: 4400 }],
    () => null,
  );
  const perPost = 3 * 5 * 4 + 3 * 5 * 4;
  const leans = Array.from({ length: posts.count / perPost }, (_, k) => {
    const corner = (i: number) =>
      posts.position.slice((k * perPost + i) * 3, (k * perPost + i) * 3 + 3);
    const [fx = 0, , fz = 0] = corner(0);
    const [hx = 0, , hz = 0] = corner(3);
    const { lx, lz } = list.reduce((near, station) =>
      Math.hypot(station.x - fx, station.z - fz) <
      Math.hypot(near.x - fx, near.z - fz)
        ? station
        : near,
    );
    return {
      away: side * ((hx - fx) * lx + (hz - fz) * lz),
      total: Math.hypot(hx - fx, hz - fz),
    };
  });
  const tired = leans.filter(({ total }) => total > 0.025);
  expect(tired.length / leans.length).toBeGreaterThan(0.01);
  expect(tired.length / leans.length).toBeLessThan(0.05);
  expect(Math.min(...leans.map(({ away }) => away))).toBeGreaterThan(-0.016);
});

test("guard rail beams overlap at every splice instead of leaving a gap", () => {
  const { track, list } = circuit("monza");
  const { rails } = armcoParts(
    list,
    track.length,
    [{ side: -1, from: 3000, to: 3060, rails: 1 }],
    () => null,
  );
  const position = rails.position;
  const perBeam = 6 * 9;
  const corner = (beam: number, column: number) => {
    const i = (beam * perBeam + column * 9) * 3;
    return [position[i] ?? 0, position[i + 2] ?? 0] as const;
  };
  for (let beam = 1; beam < rails.count / perBeam; beam++) {
    const [ax, az] = corner(beam - 1, 5);
    const [bx, bz] = corner(beam, 0);
    const [cx, cz] = corner(beam, 5);
    const ahead = (bx - ax) * (cx - ax) + (bz - az) * (cz - az);
    expect(ahead).toBeLessThan(0);
  }
});
