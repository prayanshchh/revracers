import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  type Coated,
  faceted,
  MastBuilder,
  ringBand,
  type Triple,
} from "./mast-parts.ts";
import { chance } from "./stand-members.ts";

type LampKind = "flood" | "bowl";

export interface HeadSpec {
  tiers: number[];
  gap: number;
  between: number;
  pitch: number;
  splay: number;
  kind: LampKind;
  pole: number;
  seed: number;
  platform?: boolean;
  rail?: number;
}

export interface Head {
  frame: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
}

const degree = Math.PI / 180;
const floodWide = 0.76;
const floodHigh = 0.4;
const visorOut = 0.5;
const bowlWide = 0.31;
const hang = 0.37;
const armSize = 0.09;
const shell: Coated = { finish: "alloy", batch: 0 };
const inside: Coated = { finish: "alloy", batch: 3, lit: 0.95, fades: 1.3 };

function pairOf(corners: Triple[]): [number[], number[]] {
  const [a, b, c, d] = corners as [Triple, Triple, Triple, Triple];
  return [
    [...a, ...b, ...c, ...a, ...c, ...d],
    [...a, ...c, ...b, ...a, ...d, ...c],
  ];
}

function flood(mesh: MastBuilder): void {
  const w = floodWide / 2;
  const h = floodHigh / 2;
  const body = new THREE.BoxGeometry(floodWide, floodHigh, 0.24).translate(
    0,
    0,
    -0.12,
  );
  const at = body.getAttribute("position");
  for (let i = 0; i < at.count; i++)
    if (at.getZ(i) < -0.2) at.setXY(i, at.getX(i) * 0.7, at.getY(i) * 0.55);
  body.computeVertexNormals();
  mesh.add(body, shell);
  mesh.box([0.3, 0.17, 0.14], [0, 0.02, -0.3], { finish: "dark" });
  const front = w * 1.1;
  const drop = h - 0.05;
  const [over, under] = pairOf([
    [-w, h, 0],
    [-front, drop, visorOut],
    [front, drop, visorOut],
    [w, h, 0],
  ]);
  mesh.add(faceted(over), shell);
  mesh.add(faceted(under), inside);
  for (const side of [-1, 1]) {
    const a: Triple = [side * w, h, 0];
    const b: Triple = [side * w, -h, 0];
    const c: Triple = [side * front, drop, visorOut];
    const [first, second] = side > 0 ? [b, c] : [c, b];
    mesh.add(faceted([...a, ...first, ...second]), {
      ...shell,
      lit: 0.25,
    });
    mesh.add(faceted([...a, ...second, ...first]), inside);
  }
}

function bowl(mesh: MastBuilder): void {
  const upright = (geometry: THREE.BufferGeometry) =>
    geometry.rotateX(Math.PI / 2);
  mesh.add(
    upright(ringBand({ r: 0.1, y: -0.3 }, { r: bowlWide, y: 0 }, 10, false)),
    shell,
  );
  mesh.box([0.17, 0.17, 0.2], [0, 0, -0.38], { finish: "dark" });
  const outer: number[] = [];
  const inner: number[] = [];
  const steps = 6;
  const rim = (k: number, z: number): Triple => {
    const angle = (-12 + (204 * k) / steps) * degree;
    const wide = bowlWide * (1 + z * 0.12);
    return [Math.cos(angle) * wide, Math.sin(angle) * wide, z];
  };
  for (let k = 0; k < steps; k++) {
    const long = (j: number) =>
      0.14 + 0.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, j / steps)));
    const [out, back] = pairOf([
      rim(k, 0),
      rim(k, long(k)),
      rim(k + 1, long(k + 1)),
      rim(k + 1, 0),
    ]);
    outer.push(...out);
    inner.push(...back);
  }
  mesh.add(faceted(outer), shell);
  mesh.add(faceted(inner), inside);
}

function lensOf(kind: LampKind, id: number): THREE.BufferGeometry {
  const face =
    kind === "flood"
      ? new THREE.PlaneGeometry(floodWide * 0.92, floodHigh * 0.88)
      : new THREE.CircleGeometry(bowlWide * 0.96, 10);
  const lens = face.toNonIndexed().translate(0, 0, 0.004);
  const count = lens.getAttribute("position").count;
  const lamp = new Float32Array(count * 2);
  for (let i = 0; i < count; i++)
    lamp.set([id, kind === "flood" ? 0 : 1], i * 2);
  lens.setAttribute("lamp", new THREE.BufferAttribute(lamp, 2));
  return lens;
}

export function panelLamp(): Head {
  const mesh = new MastBuilder();
  const [wide, high] = [0.6, 0.46];
  const clamp: Coated = { finish: "dark", batch: 1 };
  const bracket: Coated = { finish: "zinc", batch: 1, lit: 0.12 };
  const drop = -0.42;
  mesh.box([0.11, 0.16, 0.11], [0, drop, 0], clamp);
  mesh.rod([0, drop, 0], [0, -0.29, 0], 0.02, bracket, 5);
  mesh.box([wide + 0.09, 0.03, 0.05], [0, -0.29, 0], bracket);
  for (const side of [-1, 1])
    mesh.box(
      [0.02, 0.33, 0.05],
      [side * (wide / 2 + 0.035), -0.14, 0],
      bracket,
    );
  const turn = new THREE.Euler(44 * degree, 0, 0);
  mesh.tilted(
    (inner) => {
      inner.box([wide, high, 0.06], [0, 0, 0], { ...shell, lit: 0.1 });
      for (let k = 0; k < 5; k++)
        inner.box([0.016, high * 0.86, 0.075], [(k - 2) * 0.12, 0, -0.065], {
          ...shell,
          batch: 2,
        });
      inner.box([0.34, 0.13, 0.09], [0, 0.03, -0.14], { finish: "dark" });
      inner.box([wide + 0.02, 0.018, 0.1], [0, high / 2 + 0.008, 0.05], {
        ...shell,
        lit: 0.35,
      });
    },
    turn,
    [0, 0, 0],
  );
  mesh.rod([0.1, 0.05, -0.16], [0.16, -0.34, -0.12], 0.011, {
    finish: "cable",
  });
  const lens = new THREE.PlaneGeometry(wide * 0.93, high * 0.91)
    .toNonIndexed()
    .translate(0, 0, 0.034)
    .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn));
  const count = lens.getAttribute("position").count;
  lens.setAttribute(
    "lamp",
    new THREE.BufferAttribute(new Float32Array(count * 2), 2),
  );
  return { frame: mesh.done(), lens };
}

function mounting(mesh: MastBuilder, x: number, y: number, z: number): void {
  const strap: Coated = { finish: "zinc", batch: 2, wear: 0.4 };
  mesh.box([0.13, 0.05, 0.13], [x, y - 0.06, z], strap);
  mesh.box([0.07, 0.24, 0.025], [x, y - 0.18, z - 0.04], strap);
}

function cable(
  mesh: MastBuilder,
  x: number,
  y: number,
  z: number,
  roll: number,
): void {
  const sag = 0.1 + 0.1 * roll;
  const side = roll > 0.5 ? 0.16 : -0.16;
  const coat: Coated = { finish: "cable" };
  mesh.rod(
    [x + side, y - 0.02, z - 0.05],
    [x + side * 0.7, y - sag - 0.12, z - 0.3],
    0.011,
    coat,
    3,
  );
  mesh.rod(
    [x + side * 0.7, y - sag - 0.12, z - 0.3],
    [x + side * 0.2, y - hang, z - 0.34],
    0.011,
    coat,
    3,
  );
}

export function headOf(spec: HeadSpec): Head {
  const mesh = new MastBuilder();
  const lenses: THREE.BufferGeometry[] = [];
  const { tiers, gap, between, pole, seed, kind } = spec;
  const front = pole + 0.11;
  let id = 0;
  tiers.forEach((count, tier) => {
    const y = -0.12 - tier * gap;
    const half = ((count - 1) / 2) * between;
    const droop = (chance(seed + tier * 3.1) - 0.5) * 0.02;
    const arm: Coated = { finish: "zinc", batch: tier % 3, wear: 0.2 };
    mesh.box([half * 2 + 0.44, armSize, armSize], [0, y, front], arm, [
      0,
      0,
      droop,
    ]);
    if (!spec.rail) strapped(mesh, pole, y);
    for (let k = 0; k < count; k++) {
      const roll = chance(seed * 7.1 + id * 1.37);
      const other = chance(seed * 3.7 + id * 2.11);
      const x = (k - (count - 1) / 2) * between + (roll - 0.5) * 0.05;
      const lean = half > 0 ? x / half : 0;
      const lift = y + droop * x;
      const turn = new THREE.Euler(
        (spec.pitch - tier * 2 + (roll - 0.5) * 5) * degree,
        (spec.splay * lean + (other - 0.5) * 7) * degree,
        (other - 0.5) * 2.4 * degree,
        "YXZ",
      );
      const place: Triple = [x, lift - hang, front + 0.02];
      mounting(mesh, x, lift, front);
      cable(mesh, x, lift, front, other);
      mesh.tilted(kind === "flood" ? flood : bowl, turn, place);
      lenses.push(
        lensOf(kind, id * 0.137 + 0.03).applyMatrix4(
          new THREE.Matrix4().makeRotationFromEuler(turn).setPosition(...place),
        ),
      );
      id += 1;
    }
  });
  if (spec.rail) catwalk(mesh, spec.rail, front);
  else dress(mesh, spec);
  return { frame: mesh.done(), lens: mergeGeometries(lenses) };
}

function strapped(mesh: MastBuilder, pole: number, y: number): void {
  const wide = pole * 2 + 0.16;
  mesh.box([wide, 0.2, 0.05], [0, y, pole + 0.04], { finish: "dark" });
  mesh.box([wide, 0.16, 0.05], [0, y, -pole - 0.03], { finish: "dark" });
  for (const side of [-1, 1])
    mesh.rod(
      [side * (pole + 0.055), y, pole + 0.06],
      [side * (pole + 0.055), y, -pole - 0.09],
      0.013,
      { finish: "zinc", wear: 0.7 },
      3,
    );
}

function catwalk(mesh: MastBuilder, long: number, front: number): void {
  const steel: Coated = { finish: "dark", batch: 1 };
  const zinc: Coated = { finish: "zinc", batch: 2, wear: 0.3 };
  const back = front - 0.62;
  for (const z of [front, back])
    mesh.box([long, 0.11, 0.07], [0, -0.02, z], steel);
  mesh.box([long, 0.02, 0.5], [0, 0.05, (front + back) / 2], zinc);
  for (const lift of [0.55, 1.02])
    mesh.rod([-long / 2, lift, front], [long / 2, lift, front], 0.021, zinc, 5);
  const bays = Math.round(long / 2.2);
  for (let k = 0; k < bays; k++) {
    const x = ((k + 0.5) / bays - 0.5) * long;
    mesh.rod([x, 0, front], [x, 1.02, front], 0.021, zinc, 5);
    mesh.box([0.07, 0.09, 1.25], [x, -0.08, back - 0.3], steel);
  }
  mesh.box([0.62, 0.36, 0.2], [long * 0.27, 0.24, back + 0.12], {
    finish: "alloy",
    batch: 2,
  });
}

function dress(mesh: MastBuilder, spec: HeadSpec): void {
  const { tiers, gap, between, pole, seed } = spec;
  const front = pole + 0.11;
  const low = -0.12 - (tiers.length - 1) * gap;
  const narrow = Math.min(...tiers);
  if (tiers.length > 1)
    for (const side of [-1, 1])
      for (const reach of narrow > 4 ? [0.3, 0.42] : [0.36])
        mesh.rod(
          [side * reach * narrow * between, 0.02, front - 0.06],
          [side * reach * narrow * between, low, front - 0.06],
          0.014,
          { finish: "zinc", batch: 1 },
          3,
        );
  const box = low - 0.75 - 0.3 * chance(seed);
  mesh.box([0.3, 0.38, 0.2], [pole + 0.11, box, -0.02], {
    finish: "alloy",
    batch: 2,
  });
  mesh.rod([pole + 0.1, box + 0.19, 0], [pole + 0.06, low, 0.05], 0.02, {
    finish: "cable",
  });
  for (const y of [box - 0.45, box - 1.5])
    for (const face of [-1, 1])
      mesh.box([pole * 2 + 0.2, 0.17, 0.035], [0, y, face * (pole + 0.02)], {
        finish: "zinc",
        batch: 2,
        wear: 0.5,
      });
  if (spec.platform) platform(mesh, pole, low - 0.85);
}

function platform(mesh: MastBuilder, pole: number, y: number): void {
  const w = 1.15;
  const back = -pole - 0.12;
  const deep = 0.85;
  const rail: Coated = { finish: "zinc", batch: 2, wear: 0.3 };
  for (const side of [-1, 1]) {
    mesh.box([0.06, 0.1, deep], [side * w, y, back - deep / 2], rail);
    mesh.box([0.06, 0.1, deep], [side * 0.3, y, back - deep / 2], rail);
  }
  for (const z of [back, back - deep])
    mesh.box([w * 2, 0.1, 0.06], [0, y, z], rail);
  for (let k = 0; k < 9; k++)
    mesh.box(
      [w * 2 - 0.08, 0.03, 0.035],
      [0, y + 0.05, back - 0.06 - (k * (deep - 0.12)) / 8],
      { finish: "zinc", batch: 1 },
    );
  const corners: [number, number][] = [
    [-w, back],
    [-w, back - deep],
    [0, back - deep],
    [w, back - deep],
    [w, back],
  ];
  for (const [x, z] of corners)
    mesh.rod([x, y, z], [x, y + 1.05, z], 0.022, rail);
  for (const lift of [0.55, 1.05])
    corners.forEach(([x, z], i) => {
      const [nx, nz] = corners[i + 1] ?? [x, z];
      if (i + 1 < corners.length)
        mesh.rod([x, y + lift, z], [nx, y + lift, nz], 0.02, rail);
    });
  for (const side of [-1, 1])
    mesh.rod(
      [side * pole, y - 0.9, -pole],
      [side * 0.3, y - 0.05, back - deep * 0.8],
      0.03,
      rail,
    );
}
