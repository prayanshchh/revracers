import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import {
  carReach,
  crowdDepth,
  findSite,
  parcSpots,
  parkedPose,
  type PitWall,
  type Site,
  stageSize,
  type Terrain,
} from "../../apps/client/src/game/podium-site.ts";
import {
  sessionKind,
  startField,
  type Weekend,
} from "../support/race-weekend.ts";
import { repoRoot } from "../support/repo.ts";

const tracks = path.join(repoRoot, "content/tracks");
const frameOf = (track: string) => path.join(tracks, track, "sd-frame.json");
const clear = 0.5;
const contact = 0.02;
const axles = [1.49, -2.011];
const halfTrack = 0.74;

type Corner = [number, number];

interface Surveyed extends Weekend {
  _sdTrackLength: () => number;
  _sdTrackBarrier: (x: number, y: number, out: number) => void;
  _sdGroundHeight: (x: number, y: number) => number;
}

async function terrainOf(track: string): Promise<Terrain> {
  const engine = (await startField({
    track,
    kind: sessionKind.race,
    laps: 3,
    seed: 3,
  })) as Surveyed;
  const read = (bytes: number, call: (pointer: number) => void) => {
    const pointer = engine._malloc(bytes);
    call(pointer);
    const copy = engine.HEAPF64.buffer.slice(pointer, pointer + bytes);
    engine._free(pointer);
    return copy;
  };
  return {
    trackLength: () => engine._sdTrackLength(),
    trackPoint: (along, across) => {
      const [x = 0, y = 0, z = 0] = new Float32Array(
        read(12, (at) => {
          engine._sdTrackLocal2Global(along, across, at);
        }),
      );
      return [x, y, z];
    },
    barriers: (x, y) =>
      new Float64Array(
        read(64, (at) => {
          engine._sdTrackBarrier(x, y, at);
        }),
      ),
    groundHeight: (x, y) => engine._sdGroundHeight(x, y),
  };
}

function pitOf(track: string): PitWall {
  const frame = readFileSync(frameOf(track), "utf8");
  return (JSON.parse(frame) as { pit: PitWall }).pit;
}

const races = readdirSync(tracks).filter(
  (id) => existsSync(frameOf(id)) && pitOf(id),
);

function carCorners(site: Site, [x, y]: Corner): Corner[] {
  return [carReach.nose, -carReach.tail].flatMap((along) =>
    [1, -1].map((side): Corner => [
      x + along * site.forward,
      y + side * carReach.half,
    ]),
  );
}

function roomAt(site: Site, terrain: Terrain, [x, y]: Corner): number {
  const world = new THREE.Vector3(x, y, 0).applyMatrix4(site.toWorld);
  const at = terrain.barriers(world.x, world.y);
  return Math.min(at[0] ?? 0, at[4] ?? 0);
}

function wallAt(site: Site, x: number): number {
  const slices = site.slices.map((slice) => ({
    along: Math.abs((slice.distance - site.distance) * site.forward - x),
    wall: slice.wall,
  }));
  slices.sort((a, b) => a.along - b.along);
  return Math.min(...slices.slice(0, 2).map((slice) => slice.wall));
}

function expectClear(site: Site, terrain: Terrain, corners: Corner[]): void {
  for (const corner of corners) {
    expect(roomAt(site, terrain, corner)).toBeGreaterThan(clear);
    expect(wallAt(site, corner[0]) - corner[1]).toBeGreaterThan(clear);
  }
}

function expectParked(site: Site, terrain: Terrain): void {
  for (const spot of parcSpots(site)) {
    expectClear(site, terrain, carCorners(site, spot));
    const pose = parkedPose(site, spot, 0);
    for (const axle of axles)
      for (const side of [halfTrack, -halfTrack]) {
        const wheel = new THREE.Vector3(axle, side, 0).applyMatrix4(pose);
        const ground = terrain.groundHeight(wheel.x, wheel.y);
        expect(Math.abs(wheel.z - ground)).toBeLessThan(contact);
      }
  }
}

function expectStaged(site: Site, terrain: Terrain): void {
  const front = site.stageFront - crowdDepth;
  const back = site.stageFront + stageSize.depth;
  const corners = [front, back].flatMap((y) =>
    [-stageSize.half, stageSize.half].map((x): Corner => [x, y]),
  );
  expectClear(site, terrain, corners);
  const nearest = Math.min(
    ...parcSpots(site).flatMap((spot) =>
      carCorners(site, spot).map(([x]) => Math.abs(x)),
    ),
  );
  expect(nearest - stageSize.half).toBeGreaterThan(3);
}

function pitWallPoints(site: Site, terrain: Terrain, pit: PitWall): Corner[] {
  const length = terrain.trackLength();
  const run = (pit.wallEnd - pit.wallStart + length) % length;
  const lateral = (pit.side ?? 1) * pit.pitWall - pit.shift;
  const toStage = site.toWorld.clone().invert();
  return Array.from({ length: Math.ceil(run) }, (_, metre): Corner => {
    const along = (pit.wallStart + metre) % length;
    const at = new THREE.Vector3(...terrain.trackPoint(along, lateral));
    const { x, y } = at.applyMatrix4(toStage);
    return [x, y];
  });
}

function expectOffPitWall(site: Site, wall: Corner[]): void {
  const boxes = [
    ...parcSpots(site).map((spot) => carCorners(site, spot)),
    [
      [-stageSize.half, site.stageFront - crowdDepth],
      [stageSize.half, site.stageFront + stageSize.depth],
    ] satisfies Corner[],
  ];
  for (const box of boxes) {
    const [xs, ys] = [0, 1].map((axis) =>
      box.map((corner) => corner[axis] ?? 0),
    );
    const struck = wall.filter(
      ([x, y]) =>
        x > Math.min(...(xs ?? [])) - clear &&
        x < Math.max(...(xs ?? [])) + clear &&
        y > Math.min(...(ys ?? [])) - clear &&
        y < Math.max(...(ys ?? [])) + clear,
    );
    expect(struck).toEqual([]);
  }
}

describe("where the winners are shown", () => {
  test.each(races)(
    "%s parks the top three and builds the podium clear of every wall",
    async (track) => {
      const terrain = await terrainOf(track);
      const pit = pitOf(track);
      const site = findSite(terrain, pit);
      expectParked(site, terrain);
      expectStaged(site, terrain);
      expectOffPitWall(site, pitWallPoints(site, terrain, pit));
    },
    120_000,
  );

  test("a circuit with a bent, narrow start line gets a place further along by itself", () => {
    const bend = 120;
    const radius = 90;
    const length = 2000;
    const room = (along: number) => (along < 400 ? 5 : 11);
    const point = (along: number, across: number): [number, number, number] => {
      if (along >= bend) return [along - bend, across, 0];
      const angle = (along - bend) / radius;
      const reach = radius - across;
      return [reach * Math.sin(angle), radius - reach * Math.cos(angle), 0];
    };
    const terrain: Terrain = {
      trackLength: () => length,
      trackPoint: point,
      barriers: (x, y) => {
        const free = room(x + bend);
        return [free - y, 0, 0, 0, free + y, 0, 0, 0];
      },
      groundHeight: () => 0,
    };
    const pit: PitWall = {
      wallStart: 1400,
      wallEnd: 1500,
      pitWall: 9,
      shift: 0,
      boxDistance: 0,
    };
    const site = findSite(terrain, pit);
    expect(site.distance).toBeGreaterThan(400);
    expectParked(site, terrain);
    expectStaged(site, terrain);
  });
});
