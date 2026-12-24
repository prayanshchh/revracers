import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { chance } from "./stand-members.ts";

const finishes = ["zinc", "concrete", "dark", "cable", "alloy"] as const;

type Finish = (typeof finishes)[number];

export interface Coated {
  finish: Finish;
  batch?: number;
  wear?: number;
  lit?: number;
  fades?: number;
  grown?: boolean;
}

const aloft = 40;
const deepest = -0.9;

export type Triple = [number, number, number];

export class MastBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, coat: Coated): void {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    const at = part.getAttribute("position");
    const kind = finishes.indexOf(coat.finish) + (coat.batch ?? 0) * 0.1 + 0.05;
    const mast = new Float32Array(at.count * 4);
    for (let i = 0; i < at.count; i++) {
      const rise = at.getY(i);
      const lit = (coat.lit ?? 0) * (1 - (coat.fades ?? 0) * at.getZ(i));
      mast.set(
        [
          kind,
          coat.grown ? -1 - rise : Math.max(deepest, rise),
          coat.wear ?? 0,
          lit,
        ],
        i * 4,
      );
    }
    part.setAttribute("mast", new THREE.BufferAttribute(mast, 4));
    this.parts.push(part);
  }

  box(size: Triple, at: Triple, coat: Coated, turn: Triple = [0, 0, 0]): void {
    const [w, h, d] = size;
    this.add(
      new THREE.BoxGeometry(w, h, d)
        .rotateX(turn[0])
        .rotateY(turn[1])
        .rotateZ(turn[2])
        .translate(...at),
      coat,
    );
  }

  rod(from: Triple, to: Triple, radius: number, coat: Coated, sides = 4): void {
    const a = new THREE.Vector3(...from);
    const along = new THREE.Vector3(...to).sub(a);
    const length = along.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      along.clone().divideScalar(length),
    );
    this.add(
      new THREE.CylinderGeometry(radius, radius, length, sides, 1, true)
        .translate(0, length / 2, 0)
        .applyQuaternion(turn)
        .translate(...from),
      coat,
    );
  }

  tilted(
    make: (mesh: MastBuilder) => void,
    turn: THREE.Euler,
    at: Triple,
  ): void {
    const inner = new MastBuilder();
    make(inner);
    const place = new THREE.Matrix4()
      .makeRotationFromEuler(turn)
      .setPosition(...at);
    for (const part of inner.parts) {
      const mast = part.getAttribute("mast");
      for (let i = 0; i < mast.count; i++) mast.setY(i, aloft);
      this.parts.push(part.applyMatrix4(place));
    }
  }

  upright(): this {
    for (const part of this.parts) {
      part.rotateX(-Math.PI / 2);
      const at = part.getAttribute("position");
      const mast = part.getAttribute("mast");
      for (let i = 0; i < at.count; i++) mast.setY(i, at.getY(i));
    }
    return this;
  }

  aloft(): THREE.BufferGeometry {
    for (const part of this.parts) {
      const mast = part.getAttribute("mast");
      for (let i = 0; i < mast.count; i++) mast.setY(i, aloft);
    }
    return this.done();
  }

  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

interface Ring {
  r: number;
  y: number;
}

export function ringBand(
  low: Ring,
  high: Ring,
  sides: number,
  flat: boolean,
): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const slope = (low.r - high.r) / Math.max(1e-4, Math.abs(high.y - low.y));
  const facing = high.r === low.r || high.y !== low.y ? 0 : 1;
  const step = (Math.PI * 2) / sides;
  const corner = (k: number, ring: Ring, face: number) => {
    const angle = k * step;
    const lean = flat ? (face + 0.5) * step : angle;
    position.push(Math.cos(angle) * ring.r, ring.y, Math.sin(angle) * ring.r);
    if (facing) normal.push(0, low.r > high.r ? 1 : -1, 0);
    else {
      const n = new THREE.Vector3(
        Math.cos(lean),
        Math.min(4, Math.max(-4, slope)),
        Math.sin(lean),
      ).normalize();
      normal.push(n.x, n.y, n.z);
    }
    uv.push(angle * Math.max(low.r, high.r), ring.y);
  };
  for (let k = 0; k < sides; k++) {
    corner(k, low, k);
    corner(k, high, k);
    corner(k + 1, high, k);
    corner(k, low, k);
    corner(k + 1, high, k);
    corner(k + 1, low, k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

export interface ShaftSpec {
  sides: number;
  foot: number;
  top: number;
  joints: number[];
  finishes: Finish[];
  rungs?: boolean;
  flange?: boolean;
}

export function shaft(spec: ShaftSpec): THREE.BufferGeometry {
  const { sides, foot, top, joints } = spec;
  const mesh = new MastBuilder();
  const flat = sides < 14;
  const radius = (y: number) => foot + (top - foot) * y;
  const ends = [0, ...joints, 1];
  joints.concat(1).forEach((to, i) => {
    const from = ends[i] ?? 0;
    const finish = spec.finishes[i] ?? "zinc";
    const coat = { finish, batch: i % 4, grown: true };
    const sleeve = i > 0 && !spec.flange ? 0.014 : 0;
    const low = { r: radius(from) + sleeve, y: from };
    const high = { r: radius(to), y: to };
    mesh.add(ringBand(low, high, sides, flat), coat);
    if (sleeve > 0)
      mesh.add(ringBand({ r: low.r - 0.03, y: from }, low, sides, flat), {
        ...coat,
        wear: 0.5,
      });
    if (i > 0 && spec.flange) flange(mesh, radius(from), from, sides);
  });
  mesh.add(ringBand({ r: top, y: 1 }, { r: 0.001, y: 1.0004 }, sides, flat), {
    finish: "zinc",
    grown: true,
  });
  if (spec.rungs) climb(mesh, radius);
  return mesh.done();
}

const perMetre = 1 / 28;

function flange(mesh: MastBuilder, r: number, y: number, sides: number): void {
  const wide = r + 0.075;
  const half = 0.028 * perMetre;
  const coat: Coated = { finish: "zinc", batch: 3, wear: 0.4, grown: true };
  mesh.add(
    ringBand({ r: wide, y: y - half }, { r: wide, y: y + half }, sides, false),
    coat,
  );
  mesh.add(
    ringBand({ r: wide, y: y + half }, { r, y: y + half + 1e-4 }, sides, false),
    coat,
  );
  mesh.add(
    ringBand({ r, y: y - half - 1e-4 }, { r: wide, y: y - half }, sides, false),
    coat,
  );
  for (let k = 0; k < 8; k++) {
    const angle = ((k + 0.5) / 8) * Math.PI * 2;
    mesh.box(
      [0.036, 0.13 * perMetre, 0.036],
      [Math.cos(angle) * (r + 0.045), y, Math.sin(angle) * (r + 0.045)],
      { finish: "zinc", wear: 0.8, grown: true },
      [0, angle, 0],
    );
  }
}

function climb(mesh: MastBuilder, radius: (y: number) => number): void {
  const step = 0.42 * perMetre;
  let side = 1;
  for (let y = 0.13; y < 0.9; y += step) {
    side = -side;
    const r = radius(y);
    mesh.add(
      new THREE.CylinderGeometry(0.013, 0.013, 0.17, 3, 1, true)
        .rotateZ(Math.PI / 2)
        .scale(1, perMetre, 1)
        .translate(-r - 0.07, y, side * 0.09),
      { finish: "zinc", batch: 2, grown: true },
    );
  }
}

export interface FootSpec {
  radius: number;
  sides: number;
  plinth: [number, number, number];
  collar: boolean;
  seed: number;
  cabinets: 1 | 2;
}

export const footRise = 0.34;
const sunk = 1.4;

export function foot(spec: FootSpec): THREE.BufferGeometry {
  const mesh = new MastBuilder();
  const { radius, seed } = spec;
  if (spec.collar) collar(mesh, spec);
  else {
    plinth(mesh, spec);
    anchors(mesh, radius);
  }
  hatch(mesh, radius);
  cabinets(mesh, radius, spec.cabinets, seed);
  bands(mesh, radius, seed);
  return mesh.done();
}

const quarters: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function plinth(mesh: MastBuilder, { plinth: size, seed }: FootSpec): void {
  const [w, high, d] = size;
  const roll = (k: number) => chance(seed * 13.7 + k * 1.91);
  const outline = quarters.flatMap(([sx, sz], c) => {
    const cut = [0.03 + 0.05 * roll(c) ** 3, 0.03 + 0.06 * roll(c + 7) ** 3];
    const near = [sx * (w / 2), sz * (d / 2 - (cut[1] ?? 0))];
    const far = [sx * (w / 2 - (cut[0] ?? 0)), sz * (d / 2)];
    return c % 2 === 0 ? [near, far] : [far, near];
  });
  const ring = (inset: number, y: number, wave: number) =>
    outline.map(([x = 0, z = 0], i): Triple => [
      x * (1 - inset / (w / 2)),
      y - wave * roll(i + 20) ** 2,
      z * (1 - inset / (d / 2)),
    ]);
  const rings = [
    ring(-0.03, -sunk, 0),
    ring(0, high - 0.035, 0),
    ring(0.03, high, 0.02),
  ];
  const position: number[] = [];
  const quad = (a: Triple, b: Triple, c: Triple, e: Triple) =>
    position.push(...a, ...b, ...c, ...a, ...c, ...e);
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      const [low = [], up = []] = [rings[r], rings[r + 1]];
      quad(at(low, i), at(up, i), at(up, j), at(low, j));
    }
  const lid = rings[2] ?? [];
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    position.push(0, high - 0.004, 0, ...at(lid, j), ...at(lid, i));
  }
  mesh.add(faceted(position), { finish: "concrete" });
  mesh.add(
    ringBand(
      { r: 0.4, y: high - 0.01 },
      { r: 0.35, y: high + 0.035 },
      10,
      false,
    ),
    { finish: "concrete", batch: 2 },
  );
}

function at(ring: Triple[], i: number): Triple {
  return ring[i] ?? [0, 0, 0];
}

export function faceted(position: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal");
  const uv = new Float32Array(normal.count * 2);
  for (let i = 0; i < normal.count; i++) {
    const [x = 0, y = 0, z = 0] = position.slice(i * 3, i * 3 + 3);
    const lid = normal.getY(i) > 0.7;
    const across = Math.abs(normal.getX(i)) > 0.7 ? z : x;
    uv.set([lid ? x : across, lid ? z : y], i * 2);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

function anchors(mesh: MastBuilder, radius: number): void {
  const wide = radius + 0.16;
  const base = footRise + 0.03;
  const plate: Coated = { finish: "zinc", batch: 1, wear: 0.35 };
  mesh.add(
    ringBand(
      { r: wide, y: base - 0.015 },
      { r: wide, y: base + 0.025 },
      14,
      false,
    ),
    plate,
  );
  mesh.add(
    ringBand(
      { r: wide, y: base + 0.025 },
      { r: radius, y: base + 0.0255 },
      14,
      false,
    ),
    plate,
  );
  for (let k = 0; k < 8; k++) {
    const angle = (k / 8) * Math.PI * 2;
    const x = Math.cos(angle) * (radius + 0.1);
    const z = Math.sin(angle) * (radius + 0.1);
    const turned = 0.7 * chance(k * 3.1);
    mesh.add(
      new THREE.CylinderGeometry(0.036, 0.036, 0.036, 6)
        .rotateY(turned)
        .translate(x, base + 0.043, z),
      { finish: "zinc", wear: 0.7 },
    );
    mesh.rod(
      [x, base + 0.05, z],
      [x, base + 0.1 + 0.035 * chance(k * 1.7), z],
      0.018,
      { finish: "zinc", wear: 0.9 },
      5,
    );
    const half = angle + Math.PI / 8;
    mesh.add(gusset(radius, base + 0.02).rotateY(-half), plate);
  }
}

function gusset(radius: number, base: number): THREE.BufferGeometry {
  const reach = radius + 0.14;
  const inner = radius - 0.01;
  const side = (z: number, flip: boolean): number[] => {
    const a = [inner, base, z];
    const b = [reach, base, z];
    const c = [inner, base + 0.24, z];
    return flip ? [...a, ...c, ...b] : [...a, ...b, ...c];
  };
  return faceted([...side(0.007, false), ...side(-0.007, true)]);
}

function collar(mesh: MastBuilder, { radius, seed }: FootSpec): void {
  const high = footRise + 0.55 + 0.2 * chance(seed * 5.3);
  mesh.add(
    ringBand(
      { r: radius + 0.09, y: -sunk },
      { r: radius + 0.05, y: high - 0.04 },
      16,
      false,
    ),
    { finish: "concrete" },
  );
  mesh.add(
    ringBand(
      { r: radius + 0.05, y: high - 0.04 },
      { r: radius - 0.02, y: high },
      16,
      false,
    ),
    { finish: "concrete", batch: 1 },
  );
}

function hatch(mesh: MastBuilder, radius: number): void {
  const z = radius * 0.985;
  const y = footRise + 1.05;
  mesh.box([0.21, 0.56, 0.05], [0, y, z - 0.02], {
    finish: "zinc",
    batch: 2,
    wear: 0.25,
  });
  mesh.box([0.16, 0.5, 0.02], [0, y, z + 0.012], { finish: "zinc", batch: 1 });
  for (const end of [-1, 1])
    mesh.box([0.03, 0.03, 0.02], [0, y + end * 0.2, z + 0.028], {
      finish: "zinc",
      wear: 0.9,
    });
}

function cabinets(
  mesh: MastBuilder,
  radius: number,
  count: 1 | 2,
  seed: number,
): void {
  const low = 3.1 + 0.5 * chance(seed * 3.3);
  const coat: Coated = { finish: "alloy", batch: 1 };
  const sides = count === 2 ? [-1, 1] : [1];
  for (const side of sides) {
    const x = side * (radius + 0.27);
    for (const level of [0, 1]) {
      const y = low + 0.68 + level * 1.4;
      mesh.box([0.52, 1.34, 0.3], [x, y, 0], { ...coat, batch: level + 1 });
      mesh.box([0.56, 0.03, 0.36], [x, y + 0.68, 0.01], coat);
      mesh.box([0.02, 0.13, 0.03], [x - side * 0.2, y, 0.165], {
        finish: "dark",
      });
    }
    for (const y of [low + 0.3, low + 1.7, low + 2.5])
      mesh.box([0.16, 0.06, 0.12], [side * (radius + 0.02), y, 0], {
        finish: "zinc",
        wear: 0.5,
      });
    mesh.rod(
      [x - side * 0.12, low, 0.04],
      [side * (radius + 0.035), low - 0.4, 0.04],
      0.022,
      { finish: "cable" },
      5,
    );
    mesh.rod(
      [side * (radius + 0.035), low - 0.4, 0.04],
      [side * (radius + 0.05), footRise + 0.05, 0.04],
      0.022,
      { finish: "zinc", batch: 2 },
      5,
    );
  }
}

function bands(mesh: MastBuilder, radius: number, seed: number): void {
  for (const y of [2.05, 2.75 + 0.4 * chance(seed)]) {
    const r = radius + 0.012;
    mesh.add(ringBand({ r, y }, { r, y: y + 0.035 }, 12, false), {
      finish: "zinc",
      batch: 3,
      wear: 0.3,
    });
  }
}
