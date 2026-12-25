import * as THREE from "three/webgpu";
import type { PitLayout } from "./pitstop.ts";

export interface Terrain {
  trackLength: () => number;
  trackPoint: (toStart: number, toMiddle: number) => [number, number, number];
  barriers: (x: number, y: number) => ArrayLike<number>;
  groundHeight: (x: number, y: number) => number;
}

export type PitWall = Pick<
  PitLayout,
  "wallStart" | "wallEnd" | "pitWall" | "shift" | "boxDistance" | "side"
>;

interface Slice {
  distance: number;
  wall: number;
  far: number;
}

export interface Site {
  distance: number;
  forward: number;
  toWorld: THREE.Matrix4;
  slices: Slice[];
  stageFront: number;
  ground: (x: number, y: number) => number;
}

export const carReach = { nose: 3.35, tail: 2.55, half: 1.02 };
const carGap = 4.4;
const parcAhead = -23;
export const stageSize = { half: 8.1, depth: 4.6, behind: 1.1 };
export const crowdDepth = 4.6;

const reach = { back: parcAhead - 9.5, ahead: stageSize.half + 5 };
const sliceEvery = 2.5;
const searchEvery = 5;
const sliceCount = Math.ceil((reach.ahead - reach.back) / sliceEvery);
const sliceAt = Array.from(
  { length: sliceCount + 1 },
  (_, i) => reach.back + ((reach.ahead - reach.back) * i) / sliceCount,
);
const wallThickness = 0.35;
const wallEase = 40;
const wallNose = 6;
const stageDeepest = 4.4;
const roomNeeded = stageSize.depth + stageSize.behind + crowdDepth + 5.5;
const roadNeeded = carGap * 2 + carReach.half * 2 + 1.2;
const steepest = 0.035;
const straightest = 0.35;
const up = new THREE.Vector3(0, 0, 1);

const wrap = (value: number, length: number) =>
  ((value % length) + length) % length;

function besideWall(
  pit: PitWall,
  distance: number,
  length: number,
  inset: number,
): boolean {
  const from = pit.wallStart + inset;
  const span = wrap(pit.wallEnd - pit.wallStart, length) - inset * 2;
  return wrap(distance - from, length) < span;
}

class Straight {
  readonly length: number;
  readonly side: number;

  private readonly terrain: Terrain;
  private readonly pit: PitWall;

  constructor(terrain: Terrain, pit: PitWall) {
    this.terrain = terrain;
    this.pit = pit;
    this.length = terrain.trackLength();
    this.side = pit.side ?? 1;
  }

  middle(distance: number): number {
    return besideWall(this.pit, distance, this.length, wallEase)
      ? -this.pit.shift
      : 0;
  }

  point(distance: number, lateral: number): THREE.Vector3 {
    const at = this.terrain.trackPoint(wrap(distance, this.length), lateral);
    return new THREE.Vector3(...at);
  }

  slice(distance: number): Slice {
    const middle = this.middle(distance);
    const { x, y } = this.point(distance, middle);
    const wall = this.terrain.barriers(x, y);
    const left = wall[0] ?? 0;
    const right = wall[4] ?? 0;
    const beside = besideWall(this.pit, distance, this.length, -wallNose);
    const toWall = this.pit.pitWall - this.side * (this.pit.shift + middle);
    const pitWall = beside ? toWall - wallThickness : Infinity;
    return {
      distance,
      wall: Math.min(this.side > 0 ? left : right, pitWall),
      far: this.side > 0 ? right : left,
    };
  }

  slices(distance: number): Slice[] {
    return sliceAt.map((along) => this.slice(distance + along));
  }

  unfit(distance: number, limit: number): number {
    const ends = [reach.back, 0, reach.ahead].map((along) => {
      const d = distance + along;
      return this.point(d, this.middle(d));
    });
    const [a, b, c] = ends;
    if (!a || !b || !c) return Infinity;
    const chord = c.clone().sub(a);
    const run = Math.hypot(chord.x, chord.y);
    const off = Math.abs((b.x - a.x) * chord.y - (b.y - a.y) * chord.x) / run;
    const grade = Math.abs(chord.z) / run;
    const bend = Math.max(0, off - straightest) * 4;
    const slope = Math.max(0, grade - steepest) * 200;
    let wall = Infinity;
    let far = Infinity;
    let unfit = bend + slope;
    for (const along of sliceAt) {
      if (unfit >= limit) return Infinity;
      const slice = this.slice(distance + along);
      wall = Math.min(wall, slice.wall);
      far = Math.min(far, slice.far);
      unfit =
        Math.max(0, roomNeeded - wall - far) +
        Math.max(0, roadNeeded / 2 - Math.min(wall, far)) +
        bend +
        slope;
    }
    return unfit;
  }
}

function bestPlace(straight: Straight, near: number): number {
  let best = near;
  let least = Infinity;
  const tries = Math.floor(straight.length / 2 / searchEvery);
  for (let i = 0; i <= tries * 2; i++) {
    const away = Math.ceil(i / 2) * searchEvery;
    const distance = near + (i % 2 === 0 ? away : -away);
    const unfit = straight.unfit(distance, least);
    if (unfit <= 0) return wrap(distance, straight.length);
    if (unfit < least) {
      least = unfit;
      best = distance;
    }
  }
  return wrap(best, straight.length);
}

export function findSite(terrain: Terrain, pit: PitWall): Site {
  const straight = new Straight(terrain, pit);
  const distance = bestPlace(straight, pit.boxDistance);
  const { side } = straight;
  const at = (along: number) => {
    const d = distance + along;
    return straight.point(d, straight.middle(d));
  };
  const origin = at(0);
  const forward = at(reach.ahead).sub(at(reach.back)).setZ(0).normalize();
  const across = forward.clone().multiplyScalar(side);
  const toWall = new THREE.Vector3().crossVectors(up, across);
  origin.z = terrain.groundHeight(origin.x, origin.y);
  const toWorld = new THREE.Matrix4()
    .makeBasis(across, toWall, up)
    .setPosition(origin);
  const slices = straight.slices(distance);
  const wall = Math.min(...slices.map((slice) => slice.wall));
  const spot = new THREE.Vector3();
  return {
    distance,
    forward: side,
    toWorld,
    slices,
    stageFront: Math.min(
      wall - stageSize.behind - stageSize.depth,
      stageDeepest,
    ),
    ground: (x, y) => {
      spot.set(x, y, 0).applyMatrix4(toWorld);
      return terrain.groundHeight(spot.x, spot.y) - origin.z;
    },
  };
}

const axles = [1.49, -2.011] as const;
const track = 0.74;

export function parkedPose(
  site: Site,
  spot: [number, number],
  lift: number,
): THREE.Matrix4 {
  const [x, y] = spot;
  const ahead = site.forward;
  const heights = axles.map((axle) =>
    [track, -track].map((side) =>
      site.ground(x + axle * ahead, y + side * ahead),
    ),
  );
  const mean = (list: (number | undefined)[]) =>
    list.reduce<number>((sum, value) => sum + (value ?? 0), 0) / list.length;
  const front = mean(heights[0] ?? []);
  const rear = mean(heights[1] ?? []);
  const left = mean(heights.map((pair) => pair[0]));
  const right = mean(heights.map((pair) => pair[1]));
  const forward = new THREE.Vector3(
    ahead,
    0,
    (front - rear) / (axles[0] - axles[1]),
  ).normalize();
  const toLeft = new THREE.Vector3(0, ahead, (left - right) / (track * 2));
  const upward = new THREE.Vector3().crossVectors(forward, toLeft).normalize();
  toLeft.crossVectors(upward, forward);
  const share = -axles[1] / (axles[0] - axles[1]);
  const at = new THREE.Vector3(x, y, rear + (front - rear) * share);
  return new THREE.Matrix4()
    .makeBasis(forward, toLeft, upward)
    .setPosition(at.addScaledVector(upward, lift))
    .premultiply(site.toWorld);
}

export function parcSpots(site: Site): [number, number][] {
  const x = parcAhead * site.forward;
  return [
    [x, 0],
    [x, carGap],
    [x, -carGap],
  ];
}
