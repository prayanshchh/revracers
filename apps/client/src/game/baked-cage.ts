import * as THREE from "three/webgpu";
import { blockShift } from "./barrier-blocks.ts";
import { type DriftLook, footDrift } from "./barrier-drift.ts";
import { plus, straight, vec, type WallSpot } from "./barrier-kit.ts";
import { cageFence, newCage } from "./cage-fence.ts";
import { Builder, type Part } from "./training-layout.ts";

const segmentCorners = 8;
const knee = 2.3;
const top = 3.2;
const lean = -0.6;
const cables = [0.4, 0.85, 1.3, 1.78, 2.24];
const every = 4.2;
const rust = 0.42;
const joined = 0.02;

function apart(a: number[], b: number[]): number {
  return Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));
}

export function fenceRuns(
  geometry: THREE.BufferGeometry,
  dropAt: (x: number, z: number) => number,
): WallSpot[][] {
  const position = geometry.getAttribute("position");
  const kept = new Set<number>();
  const index = geometry.getIndex();
  for (let i = 0; i < (index?.count ?? 0); i++)
    kept.add(Math.floor((index?.getX(i) ?? 0) / segmentCorners));
  const corner = (i: number) => [
    position.getX(i),
    position.getY(i),
    position.getZ(i),
  ];
  const runs: WallSpot[][] = [];
  let run: WallSpot[] = [];
  for (const segment of [...kept].sort((a, b) => a - b)) {
    const first = segment * segmentCorners;
    const spot = (low: number, high: number): WallSpot => {
      const foot = corner(first + low);
      const tip = corner(first + high);
      const [x = 0, , z = 0] = foot.map((v, i) => v - (tip[i] ?? 0));
      const size = Math.hypot(x, z) || 1;
      return {
        foot,
        out: [x / size, 0, z / size],
        drop: dropAt(foot[0] ?? 0, foot[2] ?? 0),
      };
    };
    const start = spot(0, 7);
    const last = run[run.length - 1];
    if (!last || apart(last.foot, start.foot) > joined) {
      run = [start];
      runs.push(run);
    }
    run.push(spot(1, 6));
  }
  return runs;
}

export function bakedCage(runs: WallSpot[][]): { mesh: Part; steel: Part } {
  const cage = newCage();
  for (const run of runs) {
    const head = run[0];
    const tail = run[run.length - 1];
    if (!head || !tail) continue;
    cageFence(
      run,
      {
        profile: [
          [0, 0],
          [0, knee],
          [lean, top],
        ],
        cables,
        every,
        drop: 0,
        rust,
        closed: run.length > 9 && apart(head.foot, tail.foot) < joined,
      },
      cage,
    );
  }
  return {
    mesh: cage.mesh.part("debris fence", "track debris fence"),
    steel: cage.steel.part("fence steel", "track fence steel"),
  };
}

const wallHigh = 1;
const wallInset = 0.15;
const quadCorners = 4;
const segmentsPerBlock = 4;
const ends = [0, 1, 1, 0];

export function bakedSoil(
  runs: WallSpot[][],
  look: DriftLook,
  railed: (x: number, z: number) => boolean,
): Part {
  const soil = new Builder(3);
  for (const run of runs)
    footDrift(
      soil,
      run.map((spot) => ({
        ...spot,
        foot: plus(
          plus(vec(spot.foot), vec(spot.out), -wallInset),
          straight,
          -wallHigh,
        ),
      })),
      look,
      ([x, , z]) => railed(x, z),
    );
  return soil.part("barrier soil", "track barrier soil");
}

export function settledBlocks(
  geometry: THREE.BufferGeometry,
  climate: number,
): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const place = new Float32Array(position.count * 2);
  const wear = new Float32Array(position.count * 2);
  let segment = -1;
  for (let first = 0; first < position.count; first += quadCorners) {
    const flat = normal.getY(first) > 0.7;
    if (flat) segment++;
    const [, sunk] = blockShift(Math.floor(segment / segmentsPerBlock));
    const heights = ends.map((_, k) => position.getY(first + k));
    const width = Math.hypot(
      position.getX(first + 3) - position.getX(first),
      position.getZ(first + 3) - position.getZ(first),
    );
    ends.forEach((t, k) => {
      const i = first + k;
      const mate = ends.findIndex((other, m) => other === t && m !== k);
      const high = Math.max(heights[k] ?? 0, heights[mate] ?? 0);
      const y = heights[k] ?? 0;
      const back = flat && k > 1 ? 0 : width;
      const rise = flat ? wallHigh : wallHigh + y - high;
      place.set([segment + t, rise], i * 2);
      wear.set([flat ? back : high - y, climate], i * 2);
      if (flat || high - y < 0.01) position.setY(i, y + sunk);
    });
  }
  position.needsUpdate = true;
  geometry.setAttribute("uv1", new THREE.BufferAttribute(place, 2));
  geometry.setAttribute("uv2", new THREE.BufferAttribute(wear, 2));
}
