import * as THREE from "three/webgpu";
import { Vector2 } from "three";
import {
  edge,
  hedge,
  rise,
  sidesOf,
  toPaving,
  verge,
} from "./desert-lookout-hill.ts";
import { arc } from "./desert-lookout-kit.ts";
import {
  along,
  bankOf,
  bankRise,
  bedArc,
  bedWide,
  chance,
  type LookoutSpot,
} from "./desert-lookout-plan.ts";

type Clump = [number, number, number, number];

const bankColumns = 22;
const bedColumns = 4;
const shrubs = 0.85;
const hillColumns = 26;
const terraceRows = 14;
const tailRows = 7;
const tail: [number, number] = [-93, -248];
const margin = 0.45;
const sunk = 0.2;
const pit = 0.6;
const hedgeColumns = 4;
const hedgeTall = 1.05;

class Planting {
  private readonly position: number[] = [];
  private readonly clump: number[] = [];
  private readonly index: number[] = [];

  strip(rows: Clump[][], tall: number) {
    rows.forEach((row, i) => {
      const first = this.position.length / 3;
      row.forEach(([x, y, z, share], k) => {
        const lift = chance(x * 1.7 + z * 3.1) ** 1.3 * share;
        this.position.push(x, y + lift * tall, z);
        this.clump.push(lift, share);
        if (i === 0 || k === 0) return;
        const a = first + k;
        const b = a - row.length;
        this.index.push(b - 1, b, a - 1, b, a, a - 1);
      });
    });
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.position, 3),
    );
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(this.clump, 2),
    );
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function bank(garden: Planting, plan: LookoutSpot) {
  const { foot, crest } = bankOf(plan);
  garden.strip(
    foot.map((from, i) => {
      const to = crest[i] ?? from;
      const share = i / (foot.length - 1);
      const slope = Array.from({ length: bankColumns + 1 }, (_, k): Clump => {
        const across = k / bankColumns;
        const p = from.clone().lerp(to, across);
        return [p.x, bankRise(share, across), p.y, k > 0 ? 1 : 0];
      });
      return [[from.x, -0.3, from.y, 0], ...slope];
    }),
    shrubs,
  );
}

function bed(garden: Planting, { plinth: [x, z, radius] }: LookoutSpot) {
  const centre = new Vector2(x, z);
  const rings = Array.from({ length: bedColumns + 1 }, (_, k) =>
    arc(centre, radius + (bedWide * k) / bedColumns, ...bedArc),
  );
  garden.strip(
    (rings[0] ?? []).map((_, i) =>
      rings.map((ring, k) => {
        const p = ring[i] ?? centre;
        const outer = k === 0 || k === bedColumns;
        return [p.x, 0.22 - (0.26 * k) / bedColumns, p.y, outer ? 0 : 1];
      }),
    ),
    0.42,
  );
}

function ground({ x, y }: Vector2): Clump {
  const gap = toPaving(x, y);
  const drop = gap > margin ? 0 : sunk + (gap < -4 ? pit : 0);
  const share = Math.min(1, Math.max(0, (gap - margin) / (verge - margin)));
  return [x, rise(x, y) - drop, y, share];
}

function hill(garden: Planting, plan: LookoutSpot) {
  const { crest } = bankOf(plan);
  const [x, z, radius] = plan.plinth;
  const front = arc(new Vector2(x, z), radius, 0.055, 1.03);
  const west = [
    ...along(front, terraceRows),
    ...crest,
    ...along(
      [crest.at(-1) ?? front[0] ?? new Vector2(), new Vector2(...tail)],
      tailRows,
    ),
  ];
  const east = along(
    edge.map(([px, pz]) => new Vector2(px, pz)),
    west.length,
  );
  garden.strip(
    west.map((from, i) => {
      const to = east[i] ?? from;
      const row = Array.from({ length: hillColumns + 1 }, (_, k) =>
        ground(from.clone().lerp(to, k / hillColumns)),
      );
      const share = (i - terraceRows) / (crest.length - 1);
      if (share >= 0 && share <= 1)
        row[0] = [from.x, bankRise(share, 1), from.y, 1];
      return row;
    }),
    shrubs,
  );
}

function hedges(garden: Planting) {
  garden.strip(
    sidesOf(hedge, 1.6).map(([left, right]) =>
      Array.from({ length: hedgeColumns + 1 }, (_, k): Clump => {
        const p = left.clone().lerp(right, k / hedgeColumns);
        const outer = k === 0 || k === hedgeColumns;
        return [p.x, rise(p.x, p.y) - (outer ? 0.1 : 0), p.y, outer ? 0 : 1];
      }),
    ),
    hedgeTall,
  );
}

export function planting(plan: LookoutSpot): THREE.BufferGeometry {
  const garden = new Planting();
  bank(garden, plan);
  bed(garden, plan);
  hill(garden, plan);
  hedges(garden);
  return garden.geometry();
}
