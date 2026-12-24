import { clubGuests } from "../../apps/client/src/game/desert-architecture.ts";
import {
  place,
  stationAt,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as THREE from "three";
import { afterAll, describe, expect, test, vi } from "vitest";
import {
  type DesertVenue,
  desertParts,
  exitKerb,
} from "../../apps/client/src/game/desert-layout.ts";
import {
  bollards,
  groundAt,
  grove,
  lanterns,
  onHill,
  parasols,
  saplings,
  sidesOf,
  toPaving,
  ways,
} from "../../apps/client/src/game/desert-lookout-hill.ts";
import { lookoutTrees } from "../../apps/client/src/game/desert-lookout-plan.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { circuitOf } from "../../apps/client/src/game/circuits.ts";
import { headed } from "../../apps/client/src/game/map-heading.ts";
import {
  desertMasts,
  type FloodMap,
  floodMap,
  type Pole,
  sampleFlood,
} from "../../apps/client/src/game/floodlights.ts";
import { desertPoles } from "../../apps/client/src/game/desert-lights.ts";
import { gantryParts } from "../../apps/client/src/game/trackside-gantry.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { floating } from "../support/floating.ts";
import { repoRoot, run } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/dune-bay");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack;
const venue = read("venue.json") as DesertVenue;
const points = track.centerline;

const { step, frameAt, lateralOf } = centrelineFrame(track);

describe("dune bay circuit", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "dune-bay-"));
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  test("dune-bay.xml and sd-frame.json are generated from the current track.json", () => {
    for (const file of ["track.json", "circuit-map.json"])
      copyFileSync(path.join(directory, file), path.join(scratch, file));
    const result = run("node", ["tools/sd-track.mjs", scratch]);
    expect(result.code, result.output).toBe(0);
    for (const file of ["dune-bay.xml", "sd-frame.json"])
      expect(readFileSync(path.join(scratch, file), "utf8")).toBe(
        readFileSync(path.join(directory, file), "utf8"),
      );
  });

  test("the pit wall is on the right, between the track and the pit lane", () => {
    const xml = readFileSync(path.join(directory, "dune-bay.xml"), "utf8");
    const segments = xml
      .split("\n")
      .filter((line) => line.startsWith('<section name="s'));
    const right = segments.filter((line) =>
      /name="Right Border">(?:(?!<\/section>).)*val="wall"/.test(line),
    ).length;
    const left = segments.filter((line) =>
      /name="Left Border">(?:(?!<\/section>).)*val="wall"/.test(line),
    ).length;
    const span =
      ((track.pitLane.wallEnd - track.pitLane.wallStart + track.length) %
        track.length) /
      step;
    expect(right).toBeGreaterThan(span * 0.95);
    expect(left).toBe(0);
  });

  test("the pit lane runs on the right between the track edge and the garages", () => {
    const lane = (
      track.pitLane as unknown as { centerline: { x: number; z: number }[] }
    ).centerline;
    for (const p of lane.filter((_, i) => i % 5 === 0)) {
      const { s, lateral } = lateralOf(p.x, p.z);
      const station = frameAt(s).point;
      expect(lateral).toBeLessThan(-station.width / 2 - 1);
      expect(-lateral).toBeLessThan(station.wallRight);
    }
  });

  function expectOutsideWalls(
    x: number,
    z: number,
    label: string,
    strict = false,
  ): void {
    const { s, lateral } = lateralOf(x, z);
    const station = frameAt(s).point;
    const wall = lateral > 0 ? station.wallLeft : station.wallRight;
    expect(Math.abs(lateral), `${label} at s ${s.toFixed(0)}`).toBeGreaterThan(
      strict ? wall : Math.min(wall, station.width / 2 + 4),
    );
  }

  function expectPlanted(x: number, z: number, root = 0): void {
    if (!onHill(x, z)) return;
    expect(root, "root").toBeCloseTo(groundAt(x, z) - 0.1, 3);
    expect(toPaving(x, z), "plant on a path").toBeGreaterThan(0);
  }

  test("no building, stand, garage, terrace, service prop, car park, road or lawn lies between the walls", () => {
    const { parts } = desertParts(track, null, venue);
    const built = parts.filter((part) =>
      /^(Dune Bay decks|Dune Bay screens|Dune Bay frontages|Dune Bay skyline|scenery walls|scenery shades|marquee walls|stand concrete|garage front|paddock hall|service white|lot surface|lot cars white|service roads|lawns)$/.test(
        part.name,
      ),
    );
    expect(built.map((part) => part.name).sort()).toEqual([
      "Dune Bay decks",
      "Dune Bay frontages",
      "Dune Bay screens",
      "Dune Bay skyline",
      "garage front",
      "lawns",
      "lot cars white",
      "lot surface",
      "marquee walls",
      "paddock hall",
      "scenery shades",
      "scenery walls",
      "service roads",
      "service white",
      "stand concrete",
    ]);
    for (const part of built) {
      expect(part.position.length, part.name).toBeGreaterThan(0);
      for (let i = 0; i < part.position.length; i += 3 * 37)
        expectOutsideWalls(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
          part.name,
        );
    }
  });

  test("no overhead sign or light mast stands on the run-off, and signs clear the cars", () => {
    const list = stations(track, null);
    const { deck } = gantryParts(list, track.length, venue.gantries);
    for (let i = 0; i < deck.count; i++) {
      const [x = 0, y = 0, z = 0] = deck.position.slice(i * 3, i * 3 + 3);
      if (y < 5) expectOutsideWalls(x, z, "sign leg", true);
      else expect(y).toBeGreaterThan(5.2);
    }
    const { parts } = desertParts(track, null, venue);
    for (const { base } of desertPoles(track, parts, venue.landmarks?.tower))
      expectOutsideWalls(base.x, base.z, "light mast", true);
  });

  test("a board or a bare rail closes both sides of the lap, and tall fences stand only where venue.json names them", () => {
    const { parts } = desertParts(track, null, venue);
    const list = stations(track, null);
    const near = 4;
    const cell = (x: number, z: number) =>
      [Math.floor(x / near), Math.floor(z / near)].join();
    const spots = (names: RegExp) => {
      const cells = new Map<string, [number, number][]>();
      for (const part of parts.filter(({ name }) => names.test(name)))
        for (let i = 0; i < part.position.length; i += 3) {
          const x = part.position[i] ?? 0;
          const z = part.position[i + 2] ?? 0;
          const known = cells.get(cell(x, z)) ?? [];
          known.push([x, z]);
          cells.set(cell(x, z), known);
        }
      return ([x = 0, , z = 0]: number[]) =>
        [-near, 0, near].some((dx) =>
          [-near, 0, near].some((dz) =>
            (cells.get(cell(x + dx, z + dz)) ?? []).some(
              ([px, pz]) => Math.hypot(px - x, pz - z) < near,
            ),
          ),
        );
    };
    const closed = spots(/^(wall concrete|armco rails)$/);
    const fenced = spots(/^debris fence$/);
    const { garageStart, garageEnd, wallStart, wallEnd } = track.pitLane;
    const within = (s: number, from: number, to: number) =>
      (s - from + track.length) % track.length <=
      (to - from + track.length) % track.length;
    const named = (side: string, s: number, margin: number) =>
      venue.fences.some(
        (span) =>
          span.side === side && within(s, span.from - margin, span.to + margin),
      );
    const faults = (side: string, s: number) => {
      const station = stationAt(list, track.length, s);
      const right = side === "right";
      if (right && within(s, garageStart - 8, garageEnd + 8)) return [];
      const reach = right ? -station.wallRight : station.wallLeft;
      const wall = place(station, reach, 0);
      const loose =
        named(side, s, 8) || (right && within(s, wallStart - 8, wallEnd + 8));
      const fits = fenced(wall) ? loose : !named(side, s, -8);
      const label = `${side} ${String(s)}`;
      return [
        ...(closed(wall) ? [] : [`open wall ${label}`]),
        ...(fits ? [] : [`misplaced fence ${label}`]),
      ];
    };
    const found: string[] = [];
    for (let s = 2; s < track.length; s += 4)
      found.push(...faults("left", s), ...faults("right", s));
    expect(found).toEqual([]);
  });

  test("every exit kerb named in venue.json is painted as one", () => {
    const painted = desertParts(track, null, venue).parts.filter(
      (part) => part.material === exitKerb,
    );
    expect(painted).toHaveLength(venue.exitKerbs.length);
  });

  test("hospitality guests stand on both decks behind the pit railings", () => {
    const pad = venue.paddock;
    if (!pad) throw new Error("missing paddock");
    const list = stations(track, null);
    const guests = clubGuests(list, track.length, pad);
    expect(guests.length).toBeGreaterThan(0);
    const floors = new Set<number>();
    for (let i = 0; i < guests.length; i += 3) {
      const { s, lateral } = lateralOf(
        Number(guests[i]),
        Number(guests[i + 2]),
      );
      expect(s).toBeGreaterThanOrEqual(pad.from - 1);
      expect(s).toBeLessThanOrEqual(pad.to + 1);
      expect(-lateral).toBeGreaterThan(pad.front - 1);
      expect(-lateral).toBeLessThan(pad.front + 1);
      const y = Number(guests[i + 1]);
      expect(y).toBeGreaterThan(10);
      expect(y + 2).toBeLessThan(pad.height);
      floors.add(Math.round(y));
    }
    expect(floors.size).toBe(2);
    expect(clubGuests(list, track.length, null)).toEqual([]);
  });

  test("nothing built around the circuit hangs in the air", () => {
    const { parts } = desertParts(track, null, venue);
    expect(parts.length).toBeGreaterThan(20);
    expect(floating(parts, () => 0)).toEqual([]);
  });

  test("the pit lane, its cushions and bollards stay off the racing surface on the right", () => {
    const { parts } = desertParts(track, null, venue);
    const pit = parts.filter((part) =>
      /^(pit lane|pit cushions red|pit cushions white|pit bollards)$/.test(
        part.name,
      ),
    );
    expect(pit.map((part) => part.name).sort()).toEqual([
      "pit bollards",
      "pit cushions red",
      "pit cushions white",
      "pit lane",
    ]);
    for (const part of pit) {
      expect(part.position.length, part.name).toBeGreaterThan(0);
      for (let i = 0; i < part.position.length; i += 3 * 5) {
        const { s, lateral } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        const station = frameAt(s).point;
        expect(lateral, `${part.name} at s ${s.toFixed(0)}`).toBeLessThan(
          -station.width / 2,
        );
      }
    }
  });

  function flat(p: { x: number; y: number; z: number }): THREE.Vector3 {
    return new THREE.Vector3(p.x, -p.z, p.y);
  }

  function standing(): THREE.Vector3[] {
    const { parts } = desertParts(track, null, venue);
    const poles = desertPoles(track, parts, venue.landmarks?.tower);
    const tops = parts.flatMap(({ position }) =>
      Array.from({ length: position.length / 3 }, (_, i) =>
        new THREE.Vector3().fromArray(position, i * 3),
      ),
    );
    const { buffer } = Uint8Array.from(
      readFileSync(path.join(directory, "trees.bin")),
    );
    const rows = new THREE.InterleavedBuffer(new Float32Array(buffer), 8);
    const roots = new THREE.InterleavedBufferAttribute(rows, 3, 0);
    return [
      ...poles.map(
        ({ base, head }) => new THREE.Vector3(base.x, head.y, base.z),
      ),
      ...tops.filter(({ y }) => y > 0.5),
      ...Array.from(
        { length: roots.count },
        (_, i) => new THREE.Vector3(roots.getX(i), 0, -roots.getY(i)),
      ),
    ];
  }

  function nightLights(): { masts: Pole[]; venueLamps: Pole[] } {
    const { lamps, parts } = desertParts(track, null, venue);
    const of = (p: number[]) =>
      flat({ x: p[0] ?? 0, y: p[1] ?? 0, z: p[2] ?? 0 });
    const masts = desertPoles(track, parts, venue.landmarks?.tower).map(
      (pole): Pole => ({
        ...pole,
        head: flat(pole.head),
        aim: flat(pole.aim),
      }),
    );
    const venueLamps = lamps.map((lamp): Pole => {
      const head = of(lamp.head);
      const aim = of(lamp.aim);
      return {
        base: aim,
        head,
        aim,
        power: lamp.gain * head.distanceToSquared(aim),
        reach: lamp.reach,
      };
    });
    return { masts, venueLamps };
  }

  function nightMap(lights: Pole[]): FloodMap {
    return floodMap(
      points.map(flat),
      lights,
      desertMasts.brightest,
      desertMasts.spill,
      desertMasts.floor,
      {
        level: desertMasts.wash ?? 0,
        near: desertMasts.washNear ?? 0,
        far: desertMasts.washFar ?? 1,
      },
    );
  }

  function openDesert(map: FloodMap, lights: Pole[]): number[] {
    const values: number[] = [];
    const right = map.originX + map.width * map.texel;
    const top = map.originY + map.height * map.texel;
    for (let x = map.originX; x < right; x += 37)
      for (let y = map.originY; y < top; y += 37) {
        const near = lights.some(
          (lamp) => Math.hypot(lamp.head.x - x, lamp.head.y - y) < 60,
        );
        const fromTrack = Math.min(
          ...points.map((p) => Math.hypot(p.x - x, -p.z - y)),
        );
        if (!near && fromTrack > 200) values.push(sampleFlood(map, x, y));
      }
    return values;
  }

  test("at night the open desert is dark and only lit near the track and under venue lamps", () => {
    const { masts, venueLamps } = nightLights();
    const lights = [...masts, ...venueLamps];
    const map = nightMap(lights);
    const pooled = venueLamps.filter(
      (lamp) => sampleFlood(map, lamp.aim.x, lamp.aim.y) > 0.25,
    ).length;
    expect(pooled / venueLamps.length).toBeGreaterThan(0.9);
    for (let s = 0; s < track.length; s += 97)
      for (const side of [1, -1]) {
        const { point, lx, lz } = frameAt(s);
        const beside = flat({
          x: point.x + lx * side * 40,
          y: 0,
          z: point.z + lz * side * 40,
        });
        expect(
          sampleFlood(map, beside.x, beside.y),
          `s ${String(s)} side ${String(side)}`,
        ).toBeGreaterThan(0.45);
      }
    const open = openDesert(map, lights);
    expect(open.length).toBeGreaterThan(200);
    expect(
      open.filter((value) => value < 0.05).length / open.length,
    ).toBeGreaterThan(0.95);
  });

  test("lamps reach every metre of the road, without help from the night fill light", () => {
    const { masts } = nightLights();
    const map = floodMap(points.map(flat), masts, 9, desertMasts.spill, 0);
    const levels = points.map(flat).map(({ x, y }) => sampleFlood(map, x, y));
    expect(Math.min(...levels)).toBeGreaterThan(0.85);
    expect(Math.max(...levels)).toBeLessThan(1.3);
  });

  test("the minimap and the circuit card start heading left like the reference and still turn right into Turn 1", () => {
    const heading = circuitOf("dune-bay").mapHeading;
    const plan = points.map((p): [number, number] => [p.x, p.z]);
    const world = points.map((p): [number, number] => [p.x, -p.z]);
    const turns = read("circuit-map.json") as { turns: { distance: number }[] };
    const turn1 = Math.round(
      ((turns.turns[0]?.distance ?? 0) / track.length) * points.length,
    );
    for (const [shown, yUp] of [
      [headed(plan, heading, false), false],
      [headed(world, heading, true), true],
    ] as const) {
      const screen = shown.map(([x, y]): [number, number] => [x, yUp ? -y : y]);
      const angle = (a: number, b: number) => {
        const p = screen[a] ?? [0, 0];
        const q = screen[b] ?? [0, 0];
        return Math.atan2(q[1] - p[1], q[0] - p[0]);
      };
      expect(Math.abs(Math.cos(angle(0, 2)) + 1)).toBeLessThan(0.01);
      const bend =
        angle(turn1 + 30, turn1 + 33) - angle(turn1 - 60, turn1 - 57);
      expect(Math.sin(bend), yUp ? "minimap" : "card").toBeGreaterThan(0);
    }
  });

  test("every palm and shrub grows outside the walls", () => {
    const bytes = readFileSync(path.join(directory, "trees.bin"));
    const values = new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
    const stride = 8;
    expect(values.length / stride).toBeGreaterThan(1000);
    for (let i = 0; i < values.length; i += stride)
      expectOutsideWalls(values[i] ?? 0, -(values[i + 1] ?? 0), "tree", true);
  });

  test("the Turn 1 building and its planted bank stand behind the barrier, with no tree at the foot of its plinth", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => null }),
      querySelector: () => null,
    });
    const { lookoutMesh } =
      await import("../../apps/client/src/game/desert-lookout.ts");
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(readFileSync(path.join(directory, "trees.bin"))),
      ),
    );
    const tower = venue.landmarks?.tower;
    if (!tower) throw new Error("no Turn 1 building in venue.json");
    const spots = new Set<string>();
    lookoutMesh(tower).traverse((node) => {
      const { position } =
        node instanceof THREE.Mesh
          ? (node.geometry as THREE.BufferGeometry).attributes
          : {};
      for (let i = 0; position && i < position.count; i++)
        spots.add(
          `${position.getX(i).toFixed(0)},${position.getZ(i).toFixed(0)}`,
        );
    });
    expect(spots.size).toBeGreaterThan(1000);
    for (const spot of spots) {
      const [x = 0, z = 0] = spot.split(",").map(Number);
      expectOutsideWalls(x, z, "Turn 1 building", true);
    }
    const rows = await lookoutTrees("trees.bin", Promise.resolve(venue));
    vi.unstubAllGlobals();
    const [x0, z0, radius] = tower.plinth;
    let near = 0;
    for (let i = 0; i < rows.length; i += 8) {
      const x = rows[i] ?? 0;
      const z = -(rows[i + 1] ?? 0);
      const gap = Math.hypot(x - x0, z - z0);
      if (gap > 200) continue;
      near++;
      expect(gap, "tree at the foot of the plinth").toBeGreaterThan(
        radius + 10,
      );
      expectOutsideWalls(x, z, "plant", true);
      expectPlanted(x, z, rows[i + 2]);
    }
    expect(near).toBeGreaterThan(20);
  });

  test("the canopies, trees and lights of the Turn 1 garden stand clear of its road, the buildings and the masts", () => {
    const { parts } = desertParts(track, null, venue);
    const solid = desertPoles(track, parts, venue.landmarks?.tower).map(
      ({ base }) => [base.x, base.z],
    );
    for (const { position } of parts)
      for (let i = 0; i < position.length; i += 3)
        if ((position[i + 1] ?? 0) > 0.5)
          solid.push([position[i] ?? 0, position[i + 2] ?? 0]);
    const roads = ways
      .filter(({ finish }) => finish === "road")
      .flatMap(({ line }) => sidesOf(line, 1));
    const standing = [
      ...parasols.map(([x, z]) => ({ x, z, reach: 7.6, foot: 1 })),
      ...[...saplings, ...grove].map(([x, z]) => ({ x, z, reach: 2, foot: 1 })),
      ...[...lanterns, ...bollards].map(([x, z]) => ({
        x,
        z,
        reach: 0.6,
        foot: 0.2,
      })),
    ];
    for (const { x, z, reach, foot } of standing) {
      const label = `garden piece at ${x.toFixed(1)}, ${z.toFixed(1)}`;
      expectOutsideWalls(x, z, label, true);
      expect(
        solid.filter(([px = 0, pz = 0]) => Math.hypot(px - x, pz - z) < reach),
        label,
      ).toEqual([]);
      const spot = new THREE.Vector2(x, z);
      for (const [left, right] of roads)
        expect(
          spot.distanceTo(left.clone().lerp(right, 0.5)),
          `${label} on the road`,
        ).toBeGreaterThan(left.distanceTo(right) / 2 + foot);
    }
  });

  test("the paddock canopies touch no building, mast, tree or pit lane, and the terrace hall stands outside the walls", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => null }),
      querySelector: () => null,
    });
    const { paddockCanopies } =
      await import("../../apps/client/src/game/desert-paddock-canopies.ts");
    vi.unstubAllGlobals();
    const plan = venue.landmarks?.canopies;
    if (!plan) throw new Error("no paddock canopies in venue.json");
    paddockCanopies(plan).traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const built = (node.geometry as THREE.BufferGeometry).getAttribute(
        "position",
      );
      for (let i = 0; i < built.count; i += 5)
        expectOutsideWalls(built.getX(i), built.getZ(i), "paddock", true);
    });
    const solid = standing();
    for (const [x, z, under] of plan.small)
      expect(
        solid.filter((p) => {
          const gap = Math.hypot(p.x - x, p.z - z);
          return gap < 0.9 || (gap < 7.6 && p.y > under - 0.2);
        }),
        `canopy at ${String(x)}, ${String(z)}`,
      ).toEqual([]);
  });
});
