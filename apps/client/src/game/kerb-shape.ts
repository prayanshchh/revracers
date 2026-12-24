import * as THREE from "three/webgpu";

export const flatKerb = 0;
export const ribbedKerb = 1;
export type KerbKind = typeof flatKerb | typeof ribbedKerb;

export interface KerbStyle {
  ribbed: boolean;
  skirt: number;
}

export const fieldKerbs: KerbStyle = { ribbed: true, skirt: 0.45 };
export const streetKerbs: KerbStyle = { ribbed: false, skirt: 0 };
export const blockKerbs: KerbStyle = { ribbed: false, skirt: 0.1 };
export const coatedKerbs: KerbStyle = { ribbed: true, skirt: 0.1 };

const kerbBlockLength = 2.5;
export const ribPitch = kerbBlockLength / 11;
export const grooveShare = 0.44;
export const ribFrom = 0.2;
export const ribTo = 0.27;
export const faceEnd = 1.05;
const kerbFloor = 0.004;
const faceDepth = 0.03;
const lipFoot = 0.002;
const faceFoot = -0.012;
const footStep = 0.0015;
const faceShare = 0.08;
const grooveFloor = 0.42;
const ribCap = 0.002;
const ribSlope = 0.82;
const ribbedTurn = 0.12;
const crown: [number, number][] = [
  [0, 0.006],
  [0.012, 0.009],
  [0.035, 0.014],
  [0.08, 0.019],
  [0.2, 0.022],
  [0.35, 0.0235],
  [0.5, 0.0245],
  [0.65, 0.0255],
  [0.8, 0.026],
  [0.92, 0.0245],
  [0.97, 0.02],
  [1, 0.013],
];
const skirtProfile: [number, number][] = [
  [0, 0.0065],
  [0.15, 0.0075],
  [0.55, 0.006],
  [0.8, 0.0025],
  [1, -0.02],
];
const skirtRough = [0, 0.001, 0.003, 0.004, 0];
const skirtStep = 0.3;
const skirtGrown = 0.06;
const skirtLeast = 0.01;
const ribPhases = [0, grooveShare, grooveShare + faceShare, 1 - faceShare];

export interface KerbRow {
  inner: THREE.Vector3;
  outer: THREE.Vector3;
  taper: number;
  along: number;
  past?: number;
  block?: number;
  lined?: number;
  pattern?: number;
}

export interface KerbTrace {
  rows: KerbRow[];
  kind: KerbKind;
}

export interface KerbMesh {
  trace: KerbTrace;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  shape: Float32Array;
  end: Float32Array;
  design: Float32Array;
  index: Uint32Array;
}

function smooth(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function table(points: [number, number][], at: number): number {
  const u = THREE.MathUtils.clamp(at, 0, 1);
  for (let i = 1; i < points.length; i++) {
    const [u1, h1] = points[i] ?? [1, 0];
    if (u <= u1) {
      const [u0, h0] = points[i - 1] ?? [0, 0];
      return h0 + (h1 - h0) * smooth((u - u0) / Math.max(u1 - u0, 1e-6));
    }
  }
  return points.at(-1)?.[1] ?? 0;
}

function ribLift(along: number): number {
  const phase = along / ribPitch - Math.floor(along / ribPitch);
  if (phase < grooveShare) return 0;
  if (phase < grooveShare + faceShare)
    return smooth((phase - grooveShare) / faceShare) * ribSlope;
  if (phase < 1 - faceShare)
    return (
      ribSlope +
      ((1 - ribSlope) * (phase - grooveShare - faceShare)) /
        (1 - grooveShare - 2 * faceShare)
    );
  return 1 - smooth((phase - 1 + faceShare) / faceShare);
}

export function kerbHeight(
  across: number,
  along: number,
  taper: number,
  kind: KerbKind,
): number {
  if (across <= 0) return lipFoot;
  const top = table(crown, across);
  const ribs =
    kind === ribbedKerb ? smooth((across - ribFrom) / (ribTo - ribFrom)) : 0;
  const ribbed =
    top * grooveFloor + (top * (1 - grooveFloor) + ribCap) * ribLift(along);
  const shape = top + (ribbed - top) * ribs;
  return kerbFloor + (shape - kerbFloor) * THREE.MathUtils.clamp(taper, 0, 1);
}

const coarse = new Set([0.35, 0.65]);
const columns = [
  ...crown.map(([u]) => u).filter((u) => !coarse.has(u)),
  ribTo,
].sort((a, b) => a - b);

function turnOf(rows: KerbRow[]): number {
  let turn = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 1; i + 1 < rows.length; i++) {
    const [p, q, r] = [rows[i - 1], rows[i], rows[i + 1]];
    if (!p || !q || !r) continue;
    a.subVectors(q.inner, p.inner).setY(0);
    b.subVectors(r.inner, q.inner).setY(0);
    if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) continue;
    side.subVectors(q.outer, q.inner).setY(0).normalize();
    const bend = Math.atan2(a.x * b.z - a.z * b.x, a.dot(b));
    const toward = Math.sign(a.x * side.z - a.z * side.x);
    turn += bend * toward;
  }
  return turn;
}

export function kerbKindOf(
  rows: KerbRow[],
  style = fieldKerbs,
  known: boolean | null = null,
): KerbKind {
  const ribbed = known ?? turnOf(rows) < -ribbedTurn;
  return style.ribbed && ribbed ? ribbedKerb : flatKerb;
}

function rowBetween(a: KerbRow, b: KerbRow, t: number): KerbRow {
  const mix = (p: number, q: number) => p + (q - p) * t;
  return {
    inner: a.inner.clone().lerp(b.inner, t),
    outer: a.outer.clone().lerp(b.outer, t),
    taper: mix(a.taper, b.taper),
    along: mix(a.along, b.along),
    past: mix(a.past ?? -1, b.past ?? -1),
    block: mix(a.block ?? 0, b.block ?? 0),
    lined: mix(a.lined ?? 0, b.lined ?? 0),
    pattern: mix(a.pattern ?? 0, b.pattern ?? 0),
  };
}

function ribRows(a: KerbRow, b: KerbRow): KerbRow[] {
  const out: KerbRow[] = [];
  const span = b.along - a.along;
  if (!(span > 0) || span > 12) return out;
  const first = Math.floor(a.along / ribPitch);
  const last = Math.ceil(b.along / ribPitch);
  for (let k = first; k <= last; k++)
    for (const phase of ribPhases) {
      const s = (k + phase) * ribPitch;
      if (s <= a.along + 1e-4 || s >= b.along - 1e-4) continue;
      out.push(rowBetween(a, b, (s - a.along) / span));
    }
  return out;
}

function denseRows(rows: KerbRow[], kind: KerbKind): KerbRow[] {
  if (kind !== ribbedKerb) return rows;
  const out: KerbRow[] = [];
  rows.forEach((row, i) => {
    out.push(row);
    const next = rows[i + 1];
    if (next) out.push(...ribRows(row, next));
  });
  return out;
}

function hashed(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function wobble(x: number): number {
  const i = Math.floor(x);
  return hashed(i) + (hashed(i + 1) - hashed(i)) * smooth(x - i);
}

export function skirtReach(row: KerbRow, skirt: number): number {
  const taper = THREE.MathUtils.clamp(row.taper, 0, 1);
  const wave =
    (0.8 + 0.2 * wobble(row.along * 0.55 + 3)) *
    (0.86 + 0.14 * wobble(row.along * 0.17 + 9));
  const reach = skirt * wave * taper ** 1.5;
  return reach < skirtLeast ? 0 : reach;
}

function skirtHeight(
  row: KerbRow,
  column: number,
  lift: number,
  foot: number,
  reach: number,
): number {
  if (column === 0) return foot;
  const rough = skirtRough[column] ?? 0;
  const bump = (wobble(row.along * 2.7 + column * 13) - 0.5) * 2 * rough;
  const grown = Math.min(reach / skirtGrown, 1);
  return foot + ((lift + bump) * skirtLift(row) - foot) * grown;
}

function fineRows(rows: KerbRow[], step: number): KerbRow[] {
  const out: KerbRow[] = [];
  rows.forEach((row, i) => {
    out.push(row);
    const next = rows[i + 1];
    if (!next) return;
    const pieces = Math.ceil(Math.abs(next.along - row.along) / step);
    for (let k = 1; k < pieces; k++)
      out.push(rowBetween(row, next, k / pieces));
  });
  return out;
}

function skirtLift(row: KerbRow): number {
  return THREE.MathUtils.clamp(row.taper * 2, 0.25, 1);
}

const up = new THREE.Vector3(0, 1, 0);

class Strips {
  readonly position: number[] = [];
  readonly uv: number[] = [];
  readonly shape: number[] = [];
  readonly end: number[] = [];
  readonly design: number[] = [];
  readonly index: number[] = [];
  private readonly at = new THREE.Vector3();

  point(row: KerbRow, u: number, lift: number, across: number, kind: number) {
    this.at
      .copy(row.inner)
      .lerp(row.outer, Math.max(u, 0))
      .addScaledVector(up, lift);
    this.position.push(this.at.x, this.at.y, this.at.z);
    this.uv.push(across, row.along / (kerbBlockLength * 2));
    this.shape.push(kind, row.along);
    this.end.push(row.past ?? -1, row.block ?? 0);
    this.design.push(row.lined ?? 0, row.pattern ?? 0);
  }

  grid(first: number, rows: number, width: number, flip: boolean): void {
    for (let r = 0; r + 1 < rows; r++)
      for (let c = 0; c + 1 < width; c++) {
        const a = first + r * width + c;
        const b = a + width;
        if (flip) this.index.push(a, a + 1, b, b, a + 1, b + 1);
        else this.index.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }
}

function windsDown(rows: KerbRow[]): boolean {
  const [a, b] = rows;
  if (!a || !b) return false;
  const along = new THREE.Vector3().subVectors(b.inner, a.inner);
  const across = new THREE.Vector3().subVectors(a.outer, a.inner);
  return along.cross(across).y < 0;
}

export function kerbStrip(
  rows: KerbRow[],
  kind: KerbKind,
  skirt = fieldKerbs.skirt,
): KerbMesh {
  const dense = denseRows(rows, kind);
  const strips = new Strips();
  const flip = windsDown(dense);
  const top = strips.position.length / 3;
  for (const row of dense)
    columns.forEach((u) => {
      strips.point(row, u, kerbHeight(u, row.along, row.taper, kind), u, kind);
    });
  strips.grid(top, dense.length, columns.length, flip);
  const edge = skirt > 0 ? fineRows(dense, skirtStep) : dense;
  const face = strips.position.length / 3;
  const feet = edge.map((row) => {
    const top = kerbHeight(1, row.along, row.taper, kind);
    const sand = (skirtProfile[0]?.[1] ?? 0) * skirtLift(row);
    return skirt > 0 ? Math.min(sand, top - footStep) : faceFoot;
  });
  edge.forEach((row, r) => {
    strips.point(row, 1, kerbHeight(1, row.along, row.taper, kind), 1, kind);
    strips.point(row, 1, feet[r] ?? faceFoot, 1 + faceDepth, kind);
  });
  strips.grid(face, edge.length, 2, flip);
  if (skirt > 0) {
    const sand = strips.position.length / 3;
    edge.forEach((row, r) => {
      const width = Math.max(row.inner.distanceTo(row.outer), 1e-3);
      const reach = skirtReach(row, skirt);
      skirtProfile.forEach(([t, lift], c) => {
        strips.point(
          row,
          1 + (t * reach) / width,
          skirtHeight(row, c, lift, feet[r] ?? 0, reach),
          faceEnd + (2 - faceEnd) * t,
          kind,
        );
      });
    });
    strips.grid(sand, edge.length, skirtProfile.length, flip);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(strips.position, 3),
  );
  geometry.setIndex(strips.index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
  return {
    trace: { rows, kind },
    position: new Float32Array(strips.position),
    normal: Float32Array.from(normal.array as Float32Array),
    uv: new Float32Array(strips.uv),
    shape: new Float32Array(strips.shape),
    end: new Float32Array(strips.end),
    design: new Float32Array(strips.design),
    index: new Uint32Array(strips.index),
  };
}

export function kerbGeometry(mesh: KerbMesh): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(mesh.position, 3),
  );
  geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normal, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uv, 2));
  geometry.setAttribute("uv1", new THREE.BufferAttribute(mesh.shape, 2));
  geometry.setAttribute("uv2", new THREE.BufferAttribute(mesh.end, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  geometry.computeBoundingSphere();
  geometry.userData["kerb"] = mesh.trace;
  return geometry;
}
