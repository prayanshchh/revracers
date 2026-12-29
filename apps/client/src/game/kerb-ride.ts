import * as THREE from "three/webgpu";
import {
  flatKerb,
  kerbHeight,
  type KerbKind,
  type KerbTrace,
  ribbedKerb,
} from "./kerb-shape.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const cellSize = 4;
const cellMargin = 0.4;
const physicsKerb = 0.02;
const tyreRadius = 0.355;
const patchHalf = 0.02;
const alongSamples = [-0.12, -0.09, -0.06, -0.03, 0, 0.03, 0.06, 0.09, 0.12];
const acrossSamples = [-0.1, 0, 0.1];
const fallRate = 0.3;
const wheelCount = 4;
const edgeSlack = 1e-3;

interface Piece {
  inner0: THREE.Vector2;
  outer0: THREE.Vector2;
  inner1: THREE.Vector2;
  outer1: THREE.Vector2;
  middle: THREE.Vector2;
  spine: THREE.Vector2;
  length2: number;
  taper: [number, number];
  along: [number, number];
  kind: KerbKind;
}

interface Hit {
  rise: number;
  u: number;
  taper: number;
  kind: KerbKind;
}

const flat = (v: THREE.Vector3) => new THREE.Vector2(v.x, v.y);

function pieceOf(
  a: {
    inner: THREE.Vector3;
    outer: THREE.Vector3;
    taper: number;
    along: number;
  },
  b: {
    inner: THREE.Vector3;
    outer: THREE.Vector3;
    taper: number;
    along: number;
  },
  kind: KerbKind,
): Piece | null {
  const inner0 = flat(a.inner);
  const outer0 = flat(a.outer);
  const inner1 = flat(b.inner);
  const outer1 = flat(b.outer);
  const middle = inner0.clone().add(outer0).multiplyScalar(0.5);
  const spine = inner1.clone().add(outer1).multiplyScalar(0.5).sub(middle);
  const length2 = spine.lengthSq();
  if (length2 < 1e-8) return null;
  return {
    inner0,
    outer0,
    inner1,
    outer1,
    middle,
    spine,
    length2,
    taper: [a.taper, b.taper],
    along: [a.along, b.along],
    kind,
  };
}

function drop(along: number): number {
  const reach = Math.max(0, Math.abs(along) - patchHalf);
  return tyreRadius - Math.sqrt(tyreRadius * tyreRadius - reach * reach);
}

export class KerbField {
  private readonly cells = new Map<number, Piece[]>();
  readonly hit: Hit = { rise: 0, u: 0, taper: 0, kind: flatKerb };

  get size(): number {
    return this.cells.size;
  }

  add(trace: KerbTrace, matrix: THREE.Matrix4): void {
    const rows = trace.rows.map((row) => ({
      ...row,
      inner: row.inner.clone().applyMatrix4(matrix),
      outer: row.outer.clone().applyMatrix4(matrix),
    }));
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i];
      const b = rows[i + 1];
      const piece = a && b ? pieceOf(a, b, trace.kind) : null;
      if (piece) this.store(piece);
    }
  }

  private store(piece: Piece): void {
    const corners = [piece.inner0, piece.outer0, piece.inner1, piece.outer1];
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const cell = (v: number) => Math.floor(v / cellSize);
    for (
      let cx = cell(Math.min(...xs) - cellMargin);
      cx <= cell(Math.max(...xs) + cellMargin);
      cx++
    )
      for (
        let cy = cell(Math.min(...ys) - cellMargin);
        cy <= cell(Math.max(...ys) + cellMargin);
        cy++
      ) {
        const key = cx * 100003 + cy;
        const list = this.cells.get(key) ?? [];
        list.push(piece);
        this.cells.set(key, list);
      }
  }

  near(x: number, y: number): Piece[] | undefined {
    return this.cells.get(
      Math.floor(x / cellSize) * 100003 + Math.floor(y / cellSize),
    );
  }

  probe(pieces: Piece[], x: number, y: number): boolean {
    for (const piece of pieces) if (this.inside(piece, x, y)) return true;
    this.hit.rise = 0;
    return false;
  }

  private inside(piece: Piece, x: number, y: number): boolean {
    const t =
      ((x - piece.middle.x) * piece.spine.x +
        (y - piece.middle.y) * piece.spine.y) /
      piece.length2;
    if (t < -edgeSlack || t > 1 + edgeSlack) return false;
    const ix = piece.inner0.x + (piece.inner1.x - piece.inner0.x) * t;
    const iy = piece.inner0.y + (piece.inner1.y - piece.inner0.y) * t;
    const wx = piece.outer0.x + (piece.outer1.x - piece.outer0.x) * t - ix;
    const wy = piece.outer0.y + (piece.outer1.y - piece.outer0.y) * t - iy;
    const u = ((x - ix) * wx + (y - iy) * wy) / (wx * wx + wy * wy);
    if (!(u >= 0 && u <= 1)) return false;
    const taper = piece.taper[0] + (piece.taper[1] - piece.taper[0]) * t;
    const along = piece.along[0] + (piece.along[1] - piece.along[0]) * t;
    this.hit.u = u;
    this.hit.taper = taper;
    this.hit.kind = piece.kind;
    this.hit.rise = kerbHeight(u, along, taper, piece.kind);
    return true;
  }
}

export interface WheelSpot {
  x: number;
  y: number;
  forward: [number, number];
  right: [number, number];
}

export class KerbRide {
  private readonly drawn: Float64Array;
  private readonly ribs: Uint8Array;
  private readonly lifts: Float64Array;
  private rises: ArrayLike<number> | null = null;

  constructor(
    private readonly field: KerbField,
    cars: number,
  ) {
    this.drawn = new Float64Array(cars * wheelCount);
    this.ribs = new Uint8Array(cars * wheelCount);
    this.lifts = new Float64Array(cars * wheelCount);
  }

  useRises(rises: ArrayLike<number> | null): void {
    this.rises = rises;
  }

  ribbed(car: number, wheel: number): boolean {
    return this.ribs[car * wheelCount + wheel] === 1;
  }

  onKerb(car: number, wheel: number): boolean {
    return this.ribs[car * wheelCount + wheel] !== 0;
  }

  lifted(car: number, wheel: number): number {
    return this.lifts[car * wheelCount + wheel] ?? 0;
  }

  lift(car: number, wheel: number, spot: WheelSpot, seconds: number): number {
    const k = car * wheelCount + wheel;
    if (k >= this.drawn.length) return 0;
    const before = this.drawn[k] ?? 0;
    this.ribs[k] = 0;
    const pieces = this.field.near(spot.x, spot.y);
    const physics = pieces ? this.felt(pieces, spot, k) : 0;
    const target = pieces ? this.envelope(pieces, spot) : 0;
    const next =
      target >= before
        ? target
        : Math.max(target, before - fallRate * Math.max(0, seconds));
    this.drawn[k] = next;
    this.lifts[k] = next - physics;
    return next - physics;
  }

  private felt(pieces: Piece[], spot: WheelSpot, k: number): number {
    const field = this.field;
    const centre = field.probe(pieces, spot.x, spot.y);
    const { u, taper, kind } = field.hit;
    this.ribs[k] = centre ? (kind === ribbedKerb ? 1 : 2) : 0;
    const estimate = centre ? physicsKerb * taper * Math.min(u, 1) : 0;
    return this.rises?.[k] ?? estimate;
  }

  private envelope(pieces: Piece[], spot: WheelSpot): number {
    const field = this.field;
    let sum = 0;
    for (const across of acrossSamples) {
      let best = 0;
      for (const along of alongSamples) {
        field.probe(
          pieces,
          spot.x + spot.forward[0] * along + spot.right[0] * across,
          spot.y + spot.forward[1] * along + spot.right[1] * across,
        );
        best = Math.max(best, field.hit.rise - drop(along));
      }
      sum += best;
    }
    return sum / acrossSamples.length;
  }

  remember(): Restore {
    const { drawn, ribs, lifts, rises } = this;
    return rememberFields(this, { drawn, ribs, lifts, rises });
  }
}

export function wheelSpot(
  matrix: ArrayLike<number>,
  at: number,
  x: number,
  y: number,
  out: WheelSpot,
): WheelSpot {
  const m = (i: number) => matrix[at + i] ?? 0;
  const forward = Math.hypot(m(0), m(1)) || 1;
  const right = Math.hypot(m(4), m(5)) || 1;
  out.x = m(0) * x + m(4) * y + m(12);
  out.y = m(1) * x + m(5) * y + m(13);
  out.forward[0] = m(0) / forward;
  out.forward[1] = m(1) / forward;
  out.right[0] = m(4) / right;
  out.right[1] = m(5) / right;
  return out;
}

export function kerbField(root: THREE.Object3D): KerbField {
  const field = new KerbField();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const trace = (object.geometry as THREE.BufferGeometry).userData["kerb"] as
      KerbTrace | undefined;
    if (trace) field.add(trace, object.matrixWorld);
  });
  return field;
}
