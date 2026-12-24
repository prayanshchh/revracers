import * as THREE from "three/webgpu";
import plan from "../../../../content/tracks/pearl-oasis/lights.json";
import pit from "../../../../content/tracks/pearl-oasis/pit.json";
import { lampGains } from "./desert-lamps.ts";
import type { MastStyle, Pole, TrackPoint } from "./floodlights.ts";
import type { OasisSite } from "./oasis-site.ts";
import { bahrainMast } from "./mast-families.ts";
import { drawnGround, height } from "./oasis-terrain.ts";
import type { Part, Station } from "./training-layout.ts";

interface Mast {
  x: number;
  z: number;
  h: number;
  base?: number;
  reach?: number;
  throw?: number[];
}

const coreInset = 27.5;
const coreMast = 2.6;

function onCores(): Mast[] {
  const [nx = 0, nz = 0] = pit.front.north;
  const [sx = 0, sz = 0] = pit.front.south;
  const along = Math.hypot(sx - nx, sz - nz);
  const ux = (sx - nx) / along;
  const uz = (sz - nz) / along;
  const bx = uz;
  const bz = -ux;
  return pit.cores.map((core, i) => {
    const t = (core.z - nz) / (sz - nz);
    const x = nx + (sx - nx) * t + bx * coreInset;
    const z = core.z + bz * coreInset;
    return { x, z, h: coreMast, base: pit.storeys.tower, ...plan.cores[i] };
  });
}

const masts: Mast[] = [...plan.masts, ...onCores()];
const aimBeyond = 2.5;
const pointEvery = 2;
const fullBeam = [25, 42];
const lastBeam = [43, 66];
const throwNear = 1;
const throwFar = 1.3;

function coneOf(fan = 0): [number, number] {
  const [inner, outer] = [fullBeam, lastBeam].map(([narrow = 0, wide = 0]) =>
    Math.cos(((narrow + (wide - narrow) * fan) * Math.PI) / 180),
  );
  return [inner ?? 1, outer ?? 0];
}

function nearestOn(points: TrackPoint[], x: number, z: number): number {
  let best = 0;
  let gap = Infinity;
  points.forEach((p, i) => {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < gap) [best, gap] = [i, d];
  });
  return best;
}

function facedBy(points: TrackPoint[], mast: Mast): TrackPoint {
  const { x, z, throw: [, turn = 0] = [] } = mast;
  const count = points.length;
  const at = nearestOn(points, x, z) + turn / pointEvery + count;
  const share = at - Math.floor(at);
  const from = points[Math.floor(at) % count] as TrackPoint;
  const to = points[(Math.floor(at) + 1) % count] as TrackPoint;
  const mix = (a: number, b: number) => a + (b - a) * share;
  return {
    ...from,
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    z: mix(from.z, to.z),
  };
}

function aimOf(mast: Mast, road: TrackPoint): THREE.Vector3 {
  const dx = road.x - mast.x;
  const dz = road.z - mast.z;
  const reach = Math.hypot(dx, dz) || 1;
  const beyond = mast.throw?.[2] ?? aimBeyond;
  const out = Math.min(reach + beyond, mast.reach ?? Infinity);
  const x = mast.x + (dx / reach) * out;
  const z = mast.z + (dz / reach) * out;
  return new THREE.Vector3(x, out >= reach ? road.y : height(x, z), z);
}

function placeMasts(points: TrackPoint[]): Pole[] {
  return masts.map((mast) => {
    const ground = height(mast.x, mast.z) + (mast.base ?? 0);
    const foot = mast.base === undefined ? drawnGround(mast.x, mast.z) : ground;
    const head = new THREE.Vector3(mast.x, ground + mast.h, mast.z);
    const aim = aimOf(mast, facedBy(points, mast));
    return {
      base: new THREE.Vector3(mast.x, foot, mast.z),
      head,
      aim,
      power: head.distanceToSquared(aim),
      cone: coneOf(mast.throw?.[3]),
      gain: mast.throw?.[0] ?? 1,
      fade: [head.distanceTo(aim) * throwNear, head.distanceTo(aim) * throwFar],
    };
  });
}

export const oasisMasts: MastStyle = {
  spacing: 46,
  clearance: 4,
  farthest: 60,
  baseHeight: 28,
  heightPerMetre: 0,
  tallest: 34,
  brightest: 1.6,
  spill: 0.03,
  floor: 0.002,
  wash: 0.68,
  washNear: 19,
  washFar: 59,
  place: placeMasts,
  family: bahrainMast,
};

type Gain = keyof typeof lampGains;

function stationNear(site: OasisSite, x: number, z: number): Station {
  let best = site.list[0] as Station;
  let gap = Infinity;
  for (const station of site.list) {
    const d = (station.x - x) ** 2 + (station.z - z) ** 2;
    if (d < gap) {
      gap = d;
      best = station;
    }
  }
  return best;
}

function placedRows(site: OasisSite): void {
  for (const row of plan.rows) {
    const [ax = 0, az = 0] = row.from;
    const [bx = 0, bz = 0] = row.to;
    const [dx = 0, dz = 0] = row.aim;
    const steps = Math.round(Math.hypot(bx - ax, bz - az) / row.spacing);
    for (let k = 0; k <= steps; k++) {
      const x = ax + ((bx - ax) * k) / steps;
      const z = az + ((bz - az) * k) / steps;
      const ground = stationNear(site, x, z).y;
      site.spots.push({
        head: [x, ground + row.high, z],
        aim: [x + dx, ground, z + dz],
        gain: lampGains[row.gain as Gain],
        reach: row.reach,
      });
    }
  }
}

function gardens(site: OasisSite): void {
  for (const garden of plan.gardens) {
    const ground = height(garden.x, garden.z);
    for (let k = 0; k < garden.count; k++) {
      const turn = (k / garden.count) * Math.PI * 2;
      const x = garden.x + Math.cos(turn) * garden.r;
      const z = garden.z + Math.sin(turn) * garden.r;
      site.spots.push({
        head: [x, ground + garden.high, z],
        aim: [x + (garden.x - x) * 0.3, ground, z + (garden.z - z) * 0.3],
        gain: lampGains[garden.gain as Gain],
        reach: garden.reach,
      });
    }
  }
}

export const oasisLightParts: (site: OasisSite) => Part[] = (site) => {
  placedRows(site);
  gardens(site);
  return [];
};
