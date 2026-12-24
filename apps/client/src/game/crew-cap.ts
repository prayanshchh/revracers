import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const capCentre = [0, 1.674, 0.01] as const;
const capRadii = [0.095, 0.124, 0.113] as const;
const peakFrom = 0.085;
const peakReach = 0.085;
const peakHalf = 0.078;
const peakRise = 0.014;
const peakRows = 4;
const peakColumns = 8;
const cupAt = [0.104, 1.645, 0.006] as const;
const cupRadii = [0.027, 0.05, 0.042] as const;
const plateOut = 0.02;
const plateRadii = [0.013, 0.037, 0.03] as const;
const bandHalf = 0.114;
const bandTop = 0.166;
const bandWide = 0.017;
const bandSteps = 20;
const boom = [
  [0.112, 1.615, 0.02],
  [0.092, 1.57, 0.105],
  [0.03, 1.556, 0.145],
] as const;
const boomThick = 0.005;
const tipRadius = 0.012;
const waist = 0.96;
const wrist = 0.745;
const armFrom = 0.4;
const cheek = [0.633, 0.461] as const;
const carried = ["uv", "uv1", "skinIndex", "skinWeight"];

type Shape = THREE.BufferGeometry;
type Spot3 = readonly [number, number, number];

function plain(positions: number[], indices: number[]): Shape {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function ellipsoid(centre: Spot3, radii: Spot3, top = Math.PI): Shape {
  return new THREE.SphereGeometry(1, 20, 10, 0, 2 * Math.PI, 0, top)
    .deleteAttribute("uv")
    .scale(...radii)
    .translate(...centre);
}

function sheet(
  rows: number,
  columns: number,
  point: (row: number, column: number) => [number, number, number],
): Shape {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c <= columns; c++) {
      positions.push(...point(r / rows, c / columns));
      if (r === rows || c === columns) continue;
      const a = r * (columns + 1) + c;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return plain(positions, indices);
}

function capShape(): Shape {
  const [, low] = capCentre;
  const peak = sheet(peakRows, peakColumns, (out, over) => {
    const side = 2 * over - 1;
    const round = Math.sqrt(1 - 0.55 * side * side);
    return [
      side * peakHalf,
      low + 0.012 - peakRise * side * side - 0.02 * out,
      peakFrom * round + peakReach * round * out,
    ];
  });
  const [out, height, forward] = cupAt;
  return mergeGeometries([
    ellipsoid(capCentre, capRadii, Math.PI / 2),
    peak,
    ...[-1, 1].map((side) =>
      ellipsoid([side * (out + plateOut), height, forward], plateRadii),
    ),
  ]);
}

function rod(from: Spot3, to: Spot3): Shape {
  const start = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(start);
  const turn = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    along.clone().normalize(),
  );
  return new THREE.CylinderGeometry(boomThick, boomThick, along.length(), 5, 1)
    .deleteAttribute("uv")
    .applyQuaternion(turn)
    .translate(...start.addScaledVector(along, 0.5).toArray());
}

function headset(): Shape {
  const [side, height, forward] = cupAt;
  const band = sheet(1, bandSteps, (edge, along) => {
    const turn = along * Math.PI;
    return [
      bandHalf * Math.cos(turn),
      height + bandTop * Math.sin(turn),
      forward + (2 * edge - 1) * bandWide,
    ];
  });
  return mergeGeometries([
    ellipsoid([side, height, forward], cupRadii),
    ellipsoid([-side, height, forward], cupRadii),
    band,
    rod(boom[0], boom[1]),
    rod(boom[1], boom[2]),
    ellipsoid(boom[2], [tipRadius, tipRadius, tipRadius]),
  ]);
}

function nearest(position: THREE.BufferAttribute, at: THREE.Vector3): number {
  const point = new THREE.Vector3();
  let best = 0;
  let gap = Infinity;
  for (let i = 0; i < position.count; i++) {
    const distance = point
      .fromBufferAttribute(position, i)
      .distanceToSquared(at);
    if (distance >= gap) continue;
    gap = distance;
    best = i;
  }
  return best;
}

function wornLike(
  shape: THREE.BufferGeometry,
  worn: THREE.BufferGeometry,
): Shape {
  const position = shape.getAttribute("position") as THREE.BufferAttribute;
  const from = worn.getAttribute("position") as THREE.BufferAttribute;
  const point = new THREE.Vector3();
  const source = Array.from({ length: position.count }, (_, i) =>
    nearest(from, point.fromBufferAttribute(position, i)),
  );
  for (const name of carried) {
    const values = worn.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!values) continue;
    const size = values.itemSize;
    shape.setAttribute(
      name,
      new THREE.Float32BufferAttribute(
        source.flatMap((i) =>
          Array.from({ length: size }, (_, c) => values.getComponent(i, c)),
        ),
        size,
      ),
    );
  }
  return shape;
}

function piece(
  suit: Shape,
  wanted: (x: number, y: number) => boolean,
): number[] {
  const position = suit.getAttribute("position");
  const corners = suit.index?.array ?? [];
  const kept: number[] = [];
  for (let i = 0; i + 2 < corners.length; i += 3) {
    const triangle = [0, 1, 2].map((k) => corners[i + k] ?? 0);
    const middle = (axis: number) =>
      triangle.reduce((sum, k) => sum + position.getComponent(k, axis), 0) / 3;
    if (wanted(Math.abs(middle(0)), middle(1))) kept.push(...triangle);
  }
  return kept;
}

function cut(
  from: Shape,
  corners: number[],
  names: string[],
  patch?: readonly number[],
): Shape {
  const used = [...new Set(corners)];
  const at = new Map(used.map((old, to) => [old, to]));
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const values = from.getAttribute(name);
    const size = values.itemSize;
    const fixed = name === "uv1" ? patch : undefined;
    const row = (i: number) =>
      fixed ??
      Array.from({ length: size }, (_, c) => values.getComponent(i, c));
    out.setAttribute(
      name,
      new THREE.Float32BufferAttribute(used.flatMap(row), size),
    );
  }
  return out.setIndex(corners.map((i) => at.get(i) ?? 0));
}

const isArm = (x: number) => x > armFrom;
const isHand = (x: number) => x > wrist;
const isLeg = (x: number, y: number) => !isArm(x) && y < waist;

function wornMeshes(rig: THREE.Object3D): Map<string, THREE.Mesh> {
  const found = new Map<string, THREE.Mesh>();
  rig.traverse((object) => {
    if (object instanceof THREE.Mesh)
      found.set((object.material as THREE.Material).name, object as THREE.Mesh);
  });
  return found;
}

export function wearCap(rig: THREE.Object3D): void {
  const worn = wornMeshes(rig);
  const [suit, skin, shell, visor] = ["suit", "skin", "shell", "visor"].map(
    (name) => worn.get(`crew ${name}`),
  );
  if (!suit || !skin || !shell || !visor) return;
  const cap = (shell.material as THREE.MeshStandardMaterial).clone();
  cap.name = "crew cap";
  cap.roughness = 0.92;
  shell.geometry = wornLike(capShape(), shell.geometry);
  shell.material = cap;
  const black = new THREE.MeshStandardMaterial({
    name: "crew black",
    color: new THREE.Color(0.019, 0.02, 0.023),
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const phones = wornLike(headset(), visor.geometry);
  const whole = suit.geometry;
  visor.geometry = mergeGeometries([
    phones,
    cut(whole, piece(whole, isLeg), Object.keys(phones.attributes)),
  ]);
  visor.material = black;
  const head = skin.geometry;
  const names = Object.keys(head.attributes);
  skin.geometry = mergeGeometries([
    cut(head, [...(head.index?.array ?? [])], names),
    cut(whole, piece(whole, isHand), names, cheek),
  ]);
  suit.geometry = whole
    .clone()
    .setIndex(piece(whole, (x, y) => !isHand(x) && !isLeg(x, y)));
}
