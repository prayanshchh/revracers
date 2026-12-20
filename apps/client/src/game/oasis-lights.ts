import * as THREE from "three/webgpu";
import {
  exp,
  modelViewMatrix,
  normalView,
  positionLocal,
  positionViewDirection,
  smoothstep,
  transpose,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import plan from "../../../../content/tracks/pearl-oasis/lights.json";
import pit from "../../../../content/tracks/pearl-oasis/pit.json";
import { lampGains } from "./desert-lamps.ts";
import type { MastStyle, Pole, TrackPoint } from "./floodlights.ts";
import type { OasisSite } from "./oasis-site.ts";
import { height } from "./oasis-terrain.ts";
import type { Part, Station } from "./training-layout.ts";

interface Mast {
  x: number;
  z: number;
  h: number;
  base?: number;
  reach?: number;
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
  return pit.cores.map((core) => {
    const t = (core.z - nz) / (sz - nz);
    const x = nx + (sx - nx) * t + bx * coreInset;
    const z = core.z + bz * coreInset;
    return { x, z, h: coreMast, base: pit.storeys.tower };
  });
}

const masts: Mast[] = [...plan.masts, ...onCores()];
const aimBeyond = 2.5;
const cone: [number, number] = [
  Math.cos((25 * Math.PI) / 180),
  Math.cos((43 * Math.PI) / 180),
];
const plinth = 0.4;
const throwNear = 1;
const throwFar = 1.3;
const tiers = 4;
const tierGap = 1.05;
const perTier = 5;
const lampPitch = (34 * Math.PI) / 180;
const pitch = 0.62;
const armWidth = perTier * pitch + 0.3;
const bodyWidth = 0.5;
const bodyHeight = 0.4;
const bodyDepth = 0.32;
const armOut = 0.42;

function nearestOn(points: TrackPoint[], x: number, z: number): TrackPoint {
  let best = points[0] as TrackPoint;
  let gap = Infinity;
  for (const p of points) {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < gap) {
      gap = d;
      best = p;
    }
  }
  return best;
}

function aimOf(mast: Mast, road: TrackPoint): THREE.Vector3 {
  const dx = road.x - mast.x;
  const dz = road.z - mast.z;
  const reach = Math.hypot(dx, dz) || 1;
  const out = Math.min(reach + aimBeyond, mast.reach ?? Infinity);
  const x = mast.x + (dx / reach) * out;
  const z = mast.z + (dz / reach) * out;
  return new THREE.Vector3(x, out > reach ? road.y : height(x, z), z);
}

function placeMasts(points: TrackPoint[]): Pole[] {
  return masts.map((mast) => {
    const ground = height(mast.x, mast.z) + (mast.base ?? 0);
    const foot = mast.base === undefined ? ground - plinth : ground;
    const head = new THREE.Vector3(mast.x, ground + mast.h, mast.z);
    const aim = aimOf(mast, nearestOn(points, mast.x, mast.z));
    return {
      base: new THREE.Vector3(mast.x, foot, mast.z),
      head,
      aim,
      power: head.distanceToSquared(aim),
      cone,
      fade: [head.distanceTo(aim) * throwNear, head.distanceTo(aim) * throwFar],
    };
  });
}

function poleShape(): THREE.BufferGeometry {
  const profile = [
    [0.7, 0],
    [0.7, 0.018],
    [0.34, 0.019],
    [0.34, 0.03],
    [0.31, 0.33],
    [0.35, 0.331],
    [0.35, 0.338],
    [0.29, 0.339],
    [0.24, 0.66],
    [0.28, 0.661],
    [0.28, 0.668],
    [0.23, 0.669],
    [0.17, 0.99],
    [0.21, 0.991],
    [0.21, 1],
    [0, 1],
  ];
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    12,
  );
}

interface Cluster {
  tiers: number;
  across: number;
}

const upper: Cluster = { tiers, across: perTier };
const lower: Cluster = { tiers: 2, across: 3 };

function slots({ tiers: rows, across }: Cluster): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let tier = 0; tier < rows; tier++)
    for (let k = 0; k < across; k++)
      out.push({ x: (k - (across - 1) / 2) * pitch, y: tier * tierGap });
  return out;
}

function tilted(
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
): THREE.BufferGeometry {
  return geometry
    .rotateX(lampPitch)
    .translate(x, y - 0.12, armOut + bodyDepth / 2);
}

function rackShape(cluster: Cluster = upper): THREE.BufferGeometry {
  const top = (cluster.tiers - 1) * tierGap;
  const width = cluster.across * pitch + 0.3;
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(width + 0.25, 0.09, 0.92).translate(0, -0.5, -0.28),
    new THREE.BoxGeometry(width, 0.055, 0.055).translate(0, 0.48, -0.73),
    ...[-1, 1].flatMap((sign) => [
      new THREE.BoxGeometry(0.06, top + 0.65, 0.06).translate(
        sign * (width / 2 - 0.18),
        top / 2,
        armOut - 0.12,
      ),
      new THREE.BoxGeometry(0.06, 1, 0.06).translate(
        (sign * width) / 2,
        0,
        -0.73,
      ),
      new THREE.BoxGeometry(0.085, 1.35, 0.08)
        .rotateZ(-sign * 0.79)
        .translate(sign * 0.44, -0.98, -0.12),
    ]),
    new THREE.BoxGeometry(0.26, top + 1.1, 0.26).translate(0, top / 2, 0),
    new THREE.CylinderGeometry(0.09, 0.09, 0.5, 8).translate(0, top + 0.8, 0),
  ];
  for (let tier = 0; tier < cluster.tiers; tier++) {
    const y = tier * tierGap;
    parts.push(
      new THREE.BoxGeometry(width, 0.1, 0.12).translate(0, y, armOut - 0.05),
      new THREE.BoxGeometry(0.1, 0.1, armOut).translate(0, y, armOut / 2),
      new THREE.BoxGeometry(width * 0.55, 0.08, 0.1).translate(0, y, -0.32),
    );
    for (const side of [-1, 1])
      parts.push(
        new THREE.BoxGeometry(bodyWidth * 0.9, bodyHeight * 0.9, bodyDepth)
          .rotateX(-lampPitch)
          .translate(side * 0.55, y - 0.1, -0.32 - bodyDepth / 2),
      );
  }
  for (const { x, y } of slots(cluster)) {
    parts.push(
      tilted(new THREE.BoxGeometry(bodyWidth, bodyHeight, bodyDepth), x, y),
      tilted(
        new THREE.BoxGeometry(
          bodyWidth + 0.06,
          0.02,
          bodyDepth + 0.16,
        ).translate(0, bodyHeight / 2 + 0.01, 0.08),
        x,
        y,
      ),
      tilted(
        new THREE.BoxGeometry(0.06, 0.22, 0.06).translate(0, 0.2, -0.12),
        x,
        y,
      ),
    );
  }
  return mergeGeometries(parts.map((part) => part.toNonIndexed()));
}

function lampShape(cluster: Cluster = upper): THREE.BufferGeometry {
  return mergeGeometries(
    slots(cluster).map(({ x, y }) =>
      tilted(
        new THREE.PlaneGeometry(bodyWidth - 0.06, bodyHeight - 0.06).translate(
          0,
          0,
          bodyDepth / 2 + 0.005,
        ),
        x,
        y,
      ),
    ),
  );
}

const lampTint: [number, number, number] = [0.66, 0.78, 1];
const haloRadius = 7.17;
const haloOffset = new THREE.Matrix4().makeTranslation(0, 1.5, 0.9);
const beaconOffset = new THREE.Matrix4().makeTranslation(
  0,
  (tiers - 1) * tierGap + 1.2,
  0,
);
const lowerShare = 0.45;
const lowerAt = 0.62;
const lowerFrom = 26;

function lowerCluster(pole: Pole, look: THREE.Matrix4): THREE.Matrix4 | null {
  const tall = pole.head.y - pole.base.y;
  const seed = Math.abs(Math.sin(pole.head.x * 12.9898 + pole.head.z * 78.233));
  if (tall < lowerFrom || (seed * 43758.5453) % 1 > lowerShare) return null;
  const at = look.clone();
  at.elements[13] = pole.base.y + tall * lowerAt;
  return at;
}

function metalMaterial(): THREE.Material {
  return new THREE.MeshStandardNodeMaterial({
    color: 0x7d8186,
    roughness: 0.55,
    metalness: 0.7,
  });
}

function lampMaterial(glow: THREE.Node<"float">): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = vec3(...lampTint).mul(glow.mul(lowerPeak).add(0.04));
  return material;
}

function haloShape(): THREE.BufferGeometry {
  const mesh = new THREE.PlaneGeometry(0, 0).rotateX(lampPitch);
  mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(),
    Math.hypot(haloRadius, haloRadius, 0.36),
  );
  return mesh;
}

function haloMaterial(glow: THREE.Node<"float">): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const disc = uv().mul(2).sub(1);
  const offset = vec4(disc.mul(haloRadius), 0.36, 0);
  material.positionNode = positionLocal.add(
    transpose(modelViewMatrix).mul(offset).xyz,
  );
  const aim = normalView.dot(positionViewDirection);
  const strength = smoothstep(-0.12, 0.68, aim);
  const r2 = disc.dot(disc);
  const core = exp(r2.mul(-41)).mul(0.87);
  const veil = exp(r2.mul(-6.64)).mul(0.216);
  material.colorNode = vec3(...haloTint).mul(
    glow.mul(strength).mul(core.add(veil)),
  );
  return material;
}

function beaconMaterial(glow: THREE.Node<"float">): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = vec3(1, 0.06, 0.03).mul(glow.mul(beaconPeak).add(0.25));
  return material;
}

const lowerPeak = 30;
const haloTint: [number, number, number] = [0.54, 0.64, 1];
const beaconPeak = 10;

export const oasisMasts: MastStyle = {
  spacing: 46,
  clearance: 4,
  farthest: 60,
  baseHeight: 28,
  heightPerMetre: 0,
  tallest: 34,
  brightest: 1.6,
  headWidth: armWidth,
  headHeight: tiers * tierGap,
  lampColumns: perTier,
  lampRows: tiers,
  lampSize: bodyWidth,
  lampPeak: 60,
  metal: 0x7d8186,
  spill: 0.03,
  floor: 0.002,
  wash: 0.68,
  washNear: 19,
  washFar: 59,
  place: placeMasts,
  shape: {
    pole: () => poleShape(),
    rack: () => rackShape(),
    lamps: () => lampShape(),
    dress: [
      {
        geometry: () => rackShape(lower),
        material: () => metalMaterial(),
        place: lowerCluster,
      },
      {
        geometry: () => lampShape(lower),
        material: (glow) => lampMaterial(glow),
        place: lowerCluster,
      },
      {
        geometry: haloShape,
        material: (glow) => haloMaterial(glow),
        place: (_, look) => look.clone().multiply(haloOffset),
      },
      {
        geometry: () => new THREE.SphereGeometry(0.16, 10, 6),
        material: (glow) => beaconMaterial(glow),
        place: (_, look) => look.clone().multiply(beaconOffset),
      },
    ],
  },
  lamp: lampTint,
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
