import { nozzles } from "../../apps/client/src/game/street-nozzles.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { float } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import {
  type Ground,
  type Street,
  streetMesh,
  waterMesh,
} from "../../apps/client/src/game/street-roads.ts";
import { clearLampPath } from "../../apps/client/src/game/floodlights.ts";
import { Ornaments } from "../../apps/client/src/game/street-ornaments.ts";
import { lightingRig } from "../../apps/client/src/game/street-fixtures.ts";
import { rigMeshes } from "../../apps/client/src/game/street-rig.ts";
import { frontages } from "../../apps/client/src/game/street-frontages.ts";
import { decorateHotels } from "../../apps/client/src/game/street-resorts.ts";
import type { CityData } from "../../apps/client/src/game/street-city.ts";
import type { Entrance } from "../../apps/client/src/game/street-entrances.ts";
import { standSeats } from "../../apps/client/src/game/grandstand.ts";
import {
  type StreetTrack,
  streetParts,
} from "../../apps/client/src/game/street-layout.ts";
import {
  dressed,
  type Venue,
} from "../../apps/client/src/game/street-venue.ts";
import {
  place,
  type Station,
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import {
  type FlagRun,
  flagParts,
  type Terrace,
  terraceParts,
  terraceZones,
} from "../../apps/client/src/game/trackside-terrace.ts";
import { inZone, outside } from "../../apps/client/src/game/trackside-props.ts";
import { footings } from "../support/stand-footings.ts";
import { floating } from "../support/floating.ts";
import { repoRoot } from "../support/repo.ts";

interface Point {
  x: number;
  y: number;
  z: number;
  wallLeft: number;
  wallRight: number;
}

const directory = path.join(repoRoot, "content/tracks/neon-boulevard");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as { centerline: Point[] };
const city = read("city.json") as {
  ground: Ground;
  roads: Street[];
  water: number[][];
  monorail: number[][];
  monorailColumns: number[];
  spectators: number[];
  buildings: { ring: number[] }[];
  bridges: { distance: number }[];
  venue: Venue;
  entrances: Entrance[];
  landmarks: { fountains: { x: number; z: number } };
};
const plan = read("dressing.json") as {
  terraces: Terrace[];
  flags: FlagRun[];
};
const columnHalf = 0.7;
const beamDepth = 1.7;
const headroom = 6;
const personHalf = 0.5;
const porticoSteps = 1.5;
const streetLift = 0.08;
const waterLift = 0.05;
const liftSlack = 0.005;
const groundProbe = 0.5;
const groundClear = 0.1;
const roadCell = 20;
const lampHeight = (66 * Math.PI) / 180;

function groundAt(x: number, z: number): number {
  const g = city.ground;
  const column = (x - g.x) / g.step;
  const row = (g.z - z) / g.step;
  const c = Math.min(g.columns - 2, Math.floor(column));
  const r = Math.min(g.rows - 2, Math.floor(row));
  const fc = column - c;
  const fr = row - r;
  const at = (i: number, j: number) => g.heights[i * g.columns + j] ?? 0;
  const a = at(r, c);
  const b = at(r + 1, c);
  const d = at(r + 1, c + 1);
  const e = at(r, c + 1);
  return fr >= fc
    ? a + fr * (b - a) + fc * (d - b)
    : a + fc * (e - a) + fr * (d - e);
}

function streetLevel(list: Station[]): (x: number, z: number) => number {
  const cells = new Map<number, Station[]>();
  const key = (x: number, z: number) =>
    Math.floor(x / roadCell) * 100003 + Math.floor(z / roadCell);
  for (const station of list) {
    const k = key(station.x, station.z);
    cells.set(k, [...(cells.get(k) ?? []), station]);
  }
  return (x, z) => {
    let level = groundAt(x, z);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const station of cells.get(
          key(x + dx * roadCell, z + dz * roadCell),
        ) ?? [])
          level = Math.max(level, station.y);
    return level;
  };
}

function sunk(positions: ArrayLike<number>, lift: number): number[][] {
  const off: number[][] = [];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    const above = y - groundAt(x, z);
    if (Math.abs(above - lift) > liftSlack) off.push([x, z, above]);
  }
  return off;
}

function area(mesh: THREE.Mesh): number {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const triangle = new THREE.Triangle();
  let total = 0;
  for (let i = 0; index && i + 2 < index.count; i += 3) {
    triangle.setFromAttributeAndIndices(
      position,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    );
    total += triangle.getArea();
  }
  return total;
}

function nearest(x: number, z: number) {
  const points = track.centerline;
  let best = 0;
  let gap = Infinity;
  points.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  const count = points.length;
  const at = points[best] ?? points[0];
  const before = points[(best + count - 1) % count] ?? at;
  const after = points[(best + 1) % count] ?? at;
  if (!at || !before || !after) throw new Error("empty centreline");
  const tx = after.x - before.x;
  const tz = after.z - before.z;
  const size = Math.hypot(tx, tz);
  const lateral = ((x - at.x) * tz - (z - at.z) * tx) / size;
  const wall = lateral >= 0 ? at.wallLeft : at.wallRight;
  return { lateral, wall, road: at.y };
}

function footprint(ring: number[]) {
  const xs = ring.filter((_, i) => i % 2 === 0);
  const zs = ring.filter((_, i) => i % 2 === 1);
  return {
    ring,
    left: Math.min(...xs),
    right: Math.max(...xs),
    near: Math.min(...zs),
    far: Math.max(...zs),
  };
}

function crossings(ring: number[], x: number, z: number): number {
  let count = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + ring.length - 2) % ring.length;
    const ax = Number(ring[i]);
    const az = Number(ring[i + 1]);
    const bx = Number(ring[j]);
    const bz = Number(ring[j + 1]);
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      count += 1;
  }
  return count;
}

function covers(
  shape: ReturnType<typeof footprint>,
  x: number,
  z: number,
): boolean {
  const boxed =
    x >= shape.left && x <= shape.right && z >= shape.near && z <= shape.far;
  return boxed && crossings(shape.ring, x, z) % 2 === 1;
}

function clothArea(part: { position: number[]; index: number[] }): number {
  const corner = (k: number) =>
    new THREE.Vector3().fromArray(part.position, (part.index[k] ?? 0) * 3);
  let total = 0;
  for (let i = 0; i < part.index.length; i += 3)
    total += new THREE.Triangle(
      corner(i),
      corner(i + 1),
      corner(i + 2),
    ).getArea();
  return total;
}

describe("street city around the circuit", () => {
  test("the resort fronts and freestanding LED panels stay behind the barriers", () => {
    const { signs, marquees, buildings } = read("city.json") as CityData;
    const detail = new Ornaments();
    decorateHotels(detail, buildings);
    const all = frontages(detail, signs, marquees);
    const mesh = detail.mesh("resorts", float(1));
    const pos = mesh.geometry.getAttribute("position");
    expect(pos.count).toBeGreaterThan(0);
    expect(pos.array.every(Number.isFinite)).toBe(true);
    expect(mesh.geometry.getAttribute("neonTint").count).toBe(pos.count);
    const gaps: number[] = [];
    for (const board of all.signs) {
      if (board.wall) continue;
      for (const side of [-1, 0, 1]) {
        const span = (side * board.width) / 2;
        const at = nearest(
          board.x - span * Math.sin(board.facing),
          board.z - span * Math.cos(board.facing),
        );
        gaps.push(Math.abs(at.lateral) - at.wall);
      }
    }
    expect(Math.min(...gaps)).toBeGreaterThan(0.5);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  test("no grandstand seat is inside a building", () => {
    const layout = read("track.json") as TrainingTrack;
    const seats = standSeats(
      stations(layout, null),
      layout.length,
      city.venue.stands.map(dressed),
    );
    const shapes = city.buildings.map((building) => footprint(building.ring));
    const blocked: number[] = [];
    for (let i = 0; i < seats.length; i += 3) {
      const [x = 0, , z = 0] = seats.slice(i, i + 3);
      if (shapes.some((shape) => covers(shape, x, z))) blocked.push(i / 3);
    }
    expect(seats.length / 3).toBeGreaterThan(30000);
    expect(blocked).toEqual([]);
  });

  test("hospitality terraces and flags stand behind the wall and outside every building", () => {
    const layout = read("track.json") as TrainingTrack;
    const list = stations(layout, null);
    const built = terraceParts(list, layout.length, plan.terraces);
    const flags = flagParts(list, layout.length, plan.flags);
    const shapes = city.buildings.map((building) => footprint(building.ring));
    const inside: number[][] = [];
    const blocked: number[][] = [];
    for (const part of [built.glass, built.deck, built.roof, flags.cloth])
      for (let i = 0; i < part.position.length; i += 3) {
        const [x = 0, , z = 0] = part.position.slice(i, i + 3);
        const { lateral, wall } = nearest(x, z);
        if (Math.abs(lateral) < wall + 0.3) inside.push([x, z, lateral]);
        if (shapes.some((shape) => covers(shape, x, z))) blocked.push([x, z]);
      }
    const flagCount = plan.flags.reduce(
      (sum, run) => sum + Math.floor((run.to - run.from) / run.every) + 1,
      0,
    );
    expect(built.glass.position.length).toBeGreaterThan(0);
    expect(clothArea(flags.cloth)).toBeGreaterThan(flagCount * 2 * 3);
    expect(inside).toEqual([]);
    expect(blocked).toEqual([]);
  });

  test("nothing else is left standing where a terrace is built", () => {
    const layout = read("track.json") as TrainingTrack;
    const list = stations(layout, null);
    const zones = terraceZones(list, layout.length, plan.terraces);
    const taken = (values: number[], stride: number) => {
      const found: number[][] = [];
      for (let i = 0; i + stride <= values.length; i += stride) {
        const [x = 0, , z = 0] = values.slice(i, i + 3);
        if (inZone(zones, list, layout.length, x, z)) found.push([x, z]);
      }
      return found;
    };
    const seats = standSeats(
      list,
      layout.length,
      city.venue.stands.map(dressed),
    );
    const people = outside(city.spectators, 3, zones, list, layout.length);
    expect(taken(seats, 3)).toEqual([]);
    expect(taken(city.monorailColumns, 6)).toEqual([]);
    expect(taken(people, 3)).toEqual([]);
    expect(people.length).toBeGreaterThan(city.spectators.length * 0.8);
  });

  test("no monorail beam hangs far without a column under it", () => {
    const columns: { x: number; z: number; arm: number }[] = [];
    for (let i = 0; i + 6 <= city.monorailColumns.length; i += 6) {
      const [x = 0, , z = 0, , , arm = 0] = city.monorailColumns.slice(i);
      columns.push({ x, z, arm });
    }
    const hanging = city.monorail.map((line) => {
      let free = 0;
      let longest = 0;
      for (let i = 3; i + 3 <= line.length; i += 3) {
        const [ax = 0, , az = 0, bx = 0, , bz = 0] = line.slice(i - 3, i + 3);
        const steps = Math.ceil(Math.hypot(bx - ax, bz - az));
        for (let k = 1; k <= steps; k++) {
          const x = ax + ((bx - ax) * k) / steps;
          const z = az + ((bz - az) * k) / steps;
          const carried = columns.some(
            (c) => Math.hypot(c.x - x, c.z - z) < c.arm / 2 + 1,
          );
          free = carried ? 0 : free + Math.hypot(bx - ax, bz - az) / steps;
          longest = Math.max(longest, free);
        }
      }
      return Math.round(longest);
    });
    expect(Math.max(...hanging)).toBeGreaterThan(20);
    expect(Math.max(...hanging)).toBeLessThan(70);
  });

  test("no monorail column stands between the walls", () => {
    const inside: number[][] = [];
    for (let i = 0; i + 6 <= city.monorailColumns.length; i += 6) {
      const [x = 0, , z = 0] = city.monorailColumns.slice(i, i + 3);
      const { lateral, wall } = nearest(x, z);
      if (Math.abs(lateral) < wall + columnHalf) inside.push([x, z, lateral]);
    }
    expect(city.monorailColumns.length).toBeGreaterThan(0);
    expect(inside).toEqual([]);
  });

  test("no spectator stands between the walls", () => {
    const inside: number[][] = [];
    for (let i = 0; i + 3 <= city.spectators.length; i += 3) {
      const [x = 0, , z = 0] = city.spectators.slice(i, i + 3);
      const { lateral, wall } = nearest(x, z);
      if (Math.abs(lateral) < wall + personHalf) inside.push([x, z, lateral]);
    }
    expect(city.spectators.length).toBeGreaterThan(0);
    expect(inside).toEqual([]);
  });

  test("no tower of the light rig stands in a spectator", () => {
    const layout = read("track.json") as TrainingTrack;
    const list = stations(layout, null);
    const bays = lightingRig(list, layout.length).flatMap(({ bay }) =>
      bay ? [bay] : [],
    );
    const at = new THREE.Vector3();
    const place = new THREE.Matrix4();
    const towers = rigMeshes(bays, float(1), city.spectators).filter(
      ({ name }) => name === "rig towers",
    );
    let nearest = Infinity;
    for (const mesh of towers)
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, place);
        at.setFromMatrixPosition(place);
        for (let k = 0; k + 3 <= city.spectators.length; k += 3) {
          const [x = 0, , z = 0] = city.spectators.slice(k, k + 3);
          nearest = Math.min(nearest, Math.hypot(x - at.x, z - at.z));
        }
      }
    expect(nearest).toBeGreaterThan(0.6);
  });

  test("no hotel entrance or its lit paving reaches over the walls", () => {
    const inside: number[][] = [];
    for (const entrance of city.entrances) {
      const { x, z, facing, width, depth, pool, kind } = entrance;
      const reach = pool + (kind === "portico" ? porticoSteps : 0);
      const [ox, oz] = [Math.cos(facing), -Math.sin(facing)];
      const half = width / 2 + reach;
      for (let a = -half; a <= half; a += 0.5)
        for (let b = 0; b <= depth + reach; b += 0.5) {
          const at = [x + ox * b + oz * a, z + oz * b - ox * a] as const;
          const { lateral, wall } = nearest(...at);
          if (Math.abs(lateral) < wall) inside.push([...at, lateral]);
        }
    }
    expect(city.entrances.length).toBeGreaterThan(0);
    expect(inside).toEqual([]);
  });

  test("streets and ponds lie on the ground instead of sinking into it", () => {
    const streets = streetMesh(city.roads, city.ground, float(1));
    const ponds = waterMesh(
      city.water,
      city.ground,
      new THREE.MeshBasicMaterial(),
    );
    const expected = city.roads.reduce((sum, street) => {
      let length = 0;
      for (let i = 2; i + 1 < street.line.length; i += 2)
        length += Math.hypot(
          (street.line[i] ?? 0) - (street.line[i - 2] ?? 0),
          (street.line[i + 1] ?? 0) - (street.line[i - 1] ?? 0),
        );
      return sum + length * street.width;
    }, 0);
    expect(area(streets)).toBeGreaterThan(expected * 0.9);
    expect(area(ponds)).toBeGreaterThan(0);
    expect(
      sunk(streets.geometry.attributes["position"]?.array ?? [], streetLift),
    ).toEqual([]);
    expect(
      sunk(ponds.geometry.attributes["position"]?.array ?? [], waterLift),
    ).toEqual([]);
  });

  test("every fountain nozzle stands in the lake", () => {
    const [ring = []] = city.water;
    const crossings = (x: number, z: number) =>
      ring.filter((_, i) => {
        if (i % 2) return false;
        const [ax = 0, az = 0] = ring.slice(i, i + 2);
        const [bx = 0, bz = 0] = ring.slice(i + 2).concat(ring.slice(0, 2));
        return az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax;
      }).length;
    const spot = city.landmarks.fountains;
    const ashore = nozzles
      .map(({ x, z }) => [x + spot.x, z + spot.z] as const)
      .filter(([x, z]) => crossings(x, z) % 2 === 0);
    expect(nozzles.length).toBeGreaterThan(200);
    expect(ashore).toEqual([]);
  });

  test("the city ground never rises through the road or the run-off between the walls", () => {
    const layout = read("track.json") as TrainingTrack;
    const above: number[][] = [];
    for (const station of stations(layout, null))
      for (
        let lateral = -station.wallRight;
        lateral <= station.wallLeft;
        lateral += groundProbe
      ) {
        const [x = 0, y = 0, z = 0] = place(station, lateral);
        const rise = groundAt(x, z) - y;
        if (rise > -groundClear) above.push([station.s, lateral, rise]);
      }
    expect(above).toEqual([]);
  });

  test("nothing built around the circuit hangs in the air", () => {
    const layout = read("track.json") as StreetTrack;
    const { parts } = streetParts(
      layout,
      null,
      city.bridges.map((bridge) => bridge.distance),
      city.venue,
      city.ground,
    );
    const { pads, shallowest } = footings(parts, groundAt);
    expect(pads).toBeGreaterThan(500);
    expect(shallowest).toBeGreaterThan(0.1);
    expect(parts.length).toBeGreaterThan(20);
    expect(floating(parts, streetLevel(stations(layout, null)))).toEqual([]);
  });

  test("the monorail beam clears the cars where it passes over the track", () => {
    const low: number[][] = [];
    for (const line of city.monorail)
      for (let i = 0; i + 3 <= line.length; i += 3) {
        const [x = 0, y = 0, z = 0] = line.slice(i, i + 3);
        const { lateral, wall, road } = nearest(x, z);
        if (Math.abs(lateral) < wall && y - beamDepth - road < headroom)
          low.push([x, z, y - beamDepth - road]);
      }
    expect(low).toEqual([]);
  });
});

describe("start straight at night", () => {
  test("no grandstand shades one half of the road", () => {
    const road = new THREE.Group();
    const list = stations(track as unknown as TrainingTrack, null);
    const { parts } = streetParts(
      track as unknown as StreetTrack,
      null,
      [],
      city.venue,
    );
    const paint = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const part of parts)
      if (/^stand (?:roof|steelwork|columns|concrete)$/.test(part.name)) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.BufferAttribute(part.position, 3),
        );
        geometry.setIndex(new THREE.BufferAttribute(part.index, 1));
        const mesh = new THREE.Mesh(geometry, paint);
        mesh.name = part.name.replaceAll(" ", "_");
        mesh.castShadow = true;
        road.add(mesh);
      }
    const shaded = () => {
      const casters = road.children.filter(({ castShadow }) => castShadow);
      const ray = new THREE.Raycaster();
      return list.slice(0, 60).filter((at, i) => {
        const next = list[i + 1] ?? at;
        const along = new THREE.Vector3(next.x - at.x, 0, next.z - at.z);
        const across = new THREE.Vector3(along.z, 0, -along.x).normalize();
        return [-1, 1].some((side) => {
          const lamp = across
            .clone()
            .multiplyScalar(side * Math.cos(lampHeight))
            .setY(Math.sin(lampHeight));
          const spot = across
            .clone()
            .multiplyScalar(side * at.half * 0.6)
            .add(new THREE.Vector3(at.x, at.y + 0.2, at.z));
          ray.set(spot, lamp);
          return ray.intersectObjects(casters).length > 0;
        });
      }).length;
    };
    clearLampPath(road, false);
    expect(shaded()).toBeGreaterThan(0);
    clearLampPath(road, true);
    expect(shaded()).toBe(0);
  });
});
