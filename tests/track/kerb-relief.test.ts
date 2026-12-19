import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, test } from "vitest";
import {
  builtPoint,
  kerbRows,
  readRows,
  reliefKerbs,
} from "../../apps/client/src/game/kerb-relief.ts";
import {
  flatKerb,
  type KerbMesh,
  type KerbRow,
  kerbStrip,
  ribbedKerb,
} from "../../apps/client/src/game/kerb-shape.ts";
import {
  kerbParts,
  type Station,
  stations,
  type TrainingTrack,
  wrap,
} from "../../apps/client/src/game/training-layout.ts";
import { readModel } from "../support/gltf.ts";
import { repoRoot } from "../support/repo.ts";

const roadFile = path.join(repoRoot, "content/tracks/hill-country/road.glb");
const lfsPointer = readFileSync(roadFile)
  .subarray(0, 40)
  .toString("latin1")
  .startsWith("version https://git-lfs");
const physicsKerb = 0.02;
const physicsRoughness = 0.004;
const up = new THREE.Vector3(0, 1, 0);

function trackOf(id: string): TrainingTrack {
  return JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "track.json"),
      "utf8",
    ),
  ) as TrainingTrack;
}

async function shippedKerbs(): Promise<THREE.BufferGeometry> {
  const document = await readModel(roadFile);
  const primitive = document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .find((p) => p.getMaterial()?.getName() === "track road kerb");
  const position = primitive?.getAttribute("POSITION")?.getArray();
  const uv = primitive?.getAttribute("TEXCOORD_0")?.getArray();
  const index = primitive?.getIndices()?.getArray();
  if (!position || !uv || !index) throw new Error("road.glb has no kerbs");
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(Float32Array.from(position), 3),
  );
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(Float32Array.from(uv), 2),
  );
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
  return geometry;
}

interface Placed {
  position: ArrayLike<number>;
  uv: ArrayLike<number>;
  shape: ArrayLike<number>;
}

const gltfFlip = 5;

function placedOf(geometry: THREE.BufferGeometry): Placed {
  const shape = geometry.getAttribute("uv1").array;
  return {
    position: geometry.getAttribute("position").array,
    uv: geometry.getAttribute("uv").array,
    shape: Array.from(shape, (value, i) => (i % 2 ? gltfFlip - value : value)),
  };
}

function nearestStation(list: Station[], s: number, length: number): Station {
  const spacing = length / list.length;
  const at = Math.round(wrap(s, length) / spacing) % list.length;
  return list[at] ?? list[0] ?? ({} as Station);
}

function offSpan(track: TrainingTrack, parts: Placed[], slack: number) {
  const list = stations(track, null);
  const spans = track.surfaces.filter((span) => span.kind === "kerb");
  let worst = 0;
  let checked = 0;
  for (const part of parts)
    for (let v = 0; v < part.position.length / 3; v++) {
      const s = wrap(part.shape[v * 2 + 1] ?? 0, track.length);
      const station = nearestStation(list, s, track.length);
      const dx = (part.position[v * 3] ?? 0) - station.x;
      const dz = (part.position[v * 3 + 2] ?? 0) - station.z;
      const lateral = dx * station.lx + dz * station.lz;
      const miss = Math.min(
        ...spans.map((span) => {
          const sign = span.side === "left" ? 1 : -1;
          const inside = wrap(s - span.from, track.length);
          const length = wrap(span.to - span.from, track.length);
          const alongMiss =
            inside <= length
              ? 0
              : Math.min(inside - length, track.length - inside);
          const reach = sign * lateral;
          const acrossMiss = Math.max(
            0,
            station.half - reach,
            reach - station.half - span.width,
          );
          return Math.max(alongMiss, acrossMiss);
        }),
      );
      worst = Math.max(worst, miss - slack);
      checked++;
    }
  return { worst, checked };
}

function flatRows(length: number): KerbRow[] {
  return Array.from({ length: length + 1 }, (_, k) => ({
    inner: new THREE.Vector3(k, 0, 0),
    outer: new THREE.Vector3(k, 0, 1.5),
    taper: 1,
    along: k,
  }));
}

function heights(mesh: KerbMesh, across: (u: number) => boolean): number[] {
  const out: number[] = [];
  for (let v = 0; v < mesh.position.length / 3; v++)
    if (across(mesh.uv[v * 2] ?? 0)) out.push(mesh.position[v * 3 + 1] ?? 0);
  return out;
}

describe("kerbs on every circuit", () => {
  test.each(["training-ground", "neon-boulevard", "dune-bay", "pearl-oasis"])(
    "%s kerb mesh stays on the kerb spans of its own side",
    (id) => {
      const track = trackOf(id);
      const parts = kerbParts(stations(track, null), track).map((part) => ({
        position: part.position,
        uv: part.uvs[0] ?? [],
        shape: part.uvs[1] ?? [],
      }));
      const { worst, checked } = offSpan(track, parts, 0.06);
      expect(checked).toBeGreaterThan(1000);
      expect(worst).toBeLessThanOrEqual(0);
    },
  );

  test("the kerb top never rises past the kerb the physics drives on, and its outer face reaches under the run-off", () => {
    for (const kind of [flatKerb, ribbedKerb] as const) {
      const mesh = kerbStrip(flatRows(30), kind);
      const top = heights(mesh, (u) => u <= 1);
      const face = heights(mesh, (u) => u > 1);
      expect(Math.max(...top)).toBeLessThanOrEqual(
        physicsKerb + physicsRoughness + 0.0045,
      );
      expect(Math.min(...top)).toBeGreaterThanOrEqual(0);
      expect(Math.min(...face)).toBeLessThan(0);
    }
  });

  test("ribbed kerbs carry real ridges the wheel can feel; flat kerbs are smooth along the track", () => {
    const along = (kind: typeof flatKerb | typeof ribbedKerb) => {
      const mesh = kerbStrip(flatRows(20), kind);
      return heights(mesh, (u) => Math.abs(u - 0.5) < 1e-6);
    };
    const ribbed = along(ribbedKerb);
    const flat = along(flatKerb);
    expect(Math.max(...ribbed) - Math.min(...ribbed)).toBeGreaterThan(0.012);
    expect(ribbed.length).toBeGreaterThan(flat.length * 8);
    expect(Math.max(...flat) - Math.min(...flat)).toBeLessThan(0.001);
  });
});

describe.skipIf(lfsPointer)("Hill Country kerbs", () => {
  let built: THREE.BufferGeometry;
  let relief: THREE.BufferGeometry[];

  beforeAll(async () => {
    built = await shippedKerbs();
    relief = reliefKerbs(built);
  });

  test("every shipped kerb vertex is understood, so no kerb goes missing", () => {
    const { rowOf } = readRows(built);
    expect(rowOf.every((row) => row >= 0)).toBe(true);
    const { rows, built: points, pairs } = kerbRows(built);
    expect(pairs.length).toBeGreaterThan(rows.length * 0.95);
    let worst = 0;
    rows.forEach((row, r) => {
      points[r]?.points.forEach((p, column) => {
        if (p) worst = Math.max(worst, builtPoint(row, column).distanceTo(p));
      });
    });
    expect(worst).toBeLessThan(0.001);
  });

  test("the rebuilt kerb stays on the kerb spans of its own side", () => {
    const track = trackOf("hill-country");
    const { worst, checked } = offSpan(track, relief.map(placedOf), 0.45);
    expect(relief.length).toBeGreaterThan(40);
    expect(checked).toBeGreaterThan(50_000);
    expect(worst).toBeLessThanOrEqual(0);
  });

  test("lit faces point the right way: top up, edge outward", () => {
    const wrong = { top: 0, face: 0 };
    const n = new THREE.Vector3();
    const lateral = new THREE.Vector3();
    for (const geometry of relief) {
      const normal = geometry.getAttribute("normal");
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      const rows = normal.count / 14;
      const faces = rows * 12;
      for (let i = 0; i < normal.count; i++) {
        const across = uv.getX(i);
        n.fromBufferAttribute(normal, i);
        if (i >= faces) {
          const row = Math.floor((i - faces) / 2);
          lateral
            .set(
              position.getX(row * 12 + 11) - position.getX(row * 12),
              0,
              position.getZ(row * 12 + 11) - position.getZ(row * 12),
            )
            .normalize();
          if (n.dot(lateral) < 0.5) wrong.face++;
        } else if (across > 0.1 && across < 0.9 && n.dot(up) < 0.3) wrong.top++;
      }
    }
    expect(wrong).toEqual({ top: 0, face: 0 });
  });
});
