import * as THREE from "three/webgpu";

export const flatKerb = 0;
export const ribbedKerb = 1;
export type KerbKind = typeof flatKerb | typeof ribbedKerb;

const kerbBlockLength = 2.5;
export const ribPitch = kerbBlockLength / 7;
const kerbFloor = 0.004;

const faceDepth = 0.03;

const lipFoot = 0.002;
const faceFoot = -0.012;
const grooveShare = 0.36;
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
const ribPhases = [0, grooveShare, grooveShare + faceShare, 1 - faceShare];

export interface KerbRow {
  inner: THREE.Vector3;
  outer: THREE.Vector3;
  taper: number;
  along: number;
}

export interface KerbMesh {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  shape: Float32Array;
  index: Uint32Array;
}

function smooth(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function crownHeight(across: number): number {
  const u = THREE.MathUtils.clamp(across, 0, 1);
  for (let i = 1; i < crown.length; i++) {
    const [u1, h1] = crown[i] ?? [1, 0];
    if (u <= u1) {
      const [u0, h0] = crown[i - 1] ?? [0, 0];
      return h0 + (h1 - h0) * smooth((u - u0) / Math.max(u1 - u0, 1e-6));
    }
  }
  return crown.at(-1)?.[1] ?? 0;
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

function kerbHeight(
  across: number,
  along: number,
  taper: number,
  kind: KerbKind,
): number {
  if (across <= 0) return lipFoot;
  const top = crownHeight(across);
  const ribbed =
    kind === ribbedKerb
      ? top * grooveFloor + (top * (1 - grooveFloor) + ribCap) * ribLift(along)
      : top;
  return kerbFloor + (ribbed - kerbFloor) * THREE.MathUtils.clamp(taper, 0, 1);
}

const columns = crown.map(([u]) => u);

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

export function kerbKindOf(rows: KerbRow[]): KerbKind {
  return turnOf(rows) < -ribbedTurn ? ribbedKerb : flatKerb;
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
      const t = (s - a.along) / span;
      out.push({
        inner: a.inner.clone().lerp(b.inner, t),
        outer: a.outer.clone().lerp(b.outer, t),
        taper: a.taper + (b.taper - a.taper) * t,
        along: s,
      });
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

const up = new THREE.Vector3(0, 1, 0);

class Strips {
  readonly position: number[] = [];
  readonly uv: number[] = [];
  readonly shape: number[] = [];
  readonly index: number[] = [];
  private readonly at = new THREE.Vector3();

  point(row: KerbRow, u: number, lift: number, across: number, kind: number) {
    this.at
      .copy(row.inner)
      .lerp(row.outer, THREE.MathUtils.clamp(u, 0, 1))
      .addScaledVector(up, lift);
    this.position.push(this.at.x, this.at.y, this.at.z);
    this.uv.push(across, row.along / (kerbBlockLength * 2));
    this.shape.push(kind, row.along);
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

export function kerbStrip(rows: KerbRow[], kind: KerbKind): KerbMesh {
  const dense = denseRows(rows, kind);
  const strips = new Strips();
  const flip = windsDown(dense);
  const top = strips.position.length / 3;
  for (const row of dense)
    columns.forEach((u) => {
      strips.point(row, u, kerbHeight(u, row.along, row.taper, kind), u, kind);
    });
  strips.grid(top, dense.length, columns.length, flip);
  const face = strips.position.length / 3;
  for (const row of dense) {
    strips.point(row, 1, kerbHeight(1, row.along, row.taper, kind), 1, kind);
    strips.point(row, 1, faceFoot, 1 + faceDepth, kind);
  }
  strips.grid(face, dense.length, 2, flip);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(strips.position, 3),
  );
  geometry.setIndex(strips.index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
  return {
    position: new Float32Array(strips.position),
    normal: Float32Array.from(normal.array as Float32Array),
    uv: new Float32Array(strips.uv),
    shape: new Float32Array(strips.shape),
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
  geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
