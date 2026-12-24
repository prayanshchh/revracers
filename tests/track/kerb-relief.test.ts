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
  blockKerbs,
  fieldKerbs,
  flatKerb,
  type KerbMesh,
  type KerbRow,
  kerbStrip,
  ribbedKerb,
  streetKerbs,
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

function offSpan(
  track: TrainingTrack,
  parts: Placed[],
  slack: number,
  skirt: number,
) {
  const list = stations(track, null);
  const spans = track.surfaces.filter((span) => span.kind === "kerb");
  let worst = 0;
  let checked = 0;
  for (const part of parts)
    for (let v = 0; v < part.position.length / 3; v++) {
      const s = wrap(part.shape[v * 2 + 1] ?? 0, track.length);
      const behind = (part.uv[v * 2] ?? 0) > 1;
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
          const outer = station.half + span.width;
          const acrossMiss = behind
            ? Math.max(0, outer - reach, reach - outer - skirt)
            : Math.max(0, station.half - reach, reach - outer);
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

function outwardRows(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  const starts: number[] = [];
  let kerb = 0;
  for (let i = 0; i < uv.count; i++) {
    if (uv.getX(i) === 0) starts.push(i);
    if (uv.getX(i) <= 1) kerb++;
  }
  const columns = (kerb - starts.length) / starts.length;
  const rows = starts.map((first) => ({
    along: uv.getY(first),
    outward: new THREE.Vector3(
      position.getX(first + columns - 1) - position.getX(first),
      0,
      position.getZ(first + columns - 1) - position.getZ(first),
    ).normalize(),
  }));
  return { rows, faces: starts.length * columns };
}

function nearestOutward(
  rows: { along: number; outward: THREE.Vector3 }[],
  along: number,
): THREE.Vector3 {
  let best = rows[0];
  for (const row of rows)
    if (best && Math.abs(row.along - along) < Math.abs(best.along - along))
      best = row;
  return best?.outward ?? up;
}

type Part = "top" | "face" | "sand";

const leastDot: Record<Part, number> = { top: 0.3, face: 0.5, sand: 0.5 };

function partOf(i: number, faces: number, across: number): Part | null {
  if (i >= faces && across >= 1 && across < 1.04) return "face";
  if (across > 0.1 && across < 0.9) return "top";
  if (across > 1.1 && across < 1.6) return "sand";
  return null;
}

function wrongFaces(geometry: THREE.BufferGeometry) {
  const wrong: Record<Part, number> = { top: 0, face: 0, sand: 0 };
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const { rows, faces } = outwardRows(geometry);
  const n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    const part = partOf(i, faces, uv.getX(i));
    if (!part) continue;
    n.fromBufferAttribute(normal, i);
    const toward = part === "face" ? nearestOutward(rows, uv.getY(i)) : up;
    if (n.dot(toward) < leastDot[part]) wrong[part]++;
  }
  return wrong;
}

interface PhysicsSegment {
  middle: number;
  left: string;
  right: string;
}

function physicsSegments(id: string): PhysicsSegment[] {
  const xml = readFileSync(
    path.join(repoRoot, "content/tracks", id, `${id}.xml`),
    "utf8",
  );
  const value = (line: string, pattern: RegExp) =>
    Number(pattern.exec(line)?.[1] ?? 0);
  const surface = (line: string, side: string) =>
    new RegExp(
      `name="${side} Border">(?:(?!</section>).)*?name="surface" val="([^"]+)"`,
    ).exec(line)?.[1] ?? "";
  let travelled = 0;
  return xml
    .split("\n")
    .filter((line) => /^<section name="s\d+">/.test(line))
    .map((line) => {
      const length = line.includes('val="str"')
        ? value(line, /name="lg" unit="m" val="([\d.]+)"/)
        : value(line, /name="radius" unit="m" val="([\d.]+)"/) *
          ((value(line, /name="arc" unit="deg" val="([\d.]+)"/) * Math.PI) /
            180);
      const middle = travelled + length / 2;
      travelled += length;
      return {
        middle,
        left: surface(line, "Left"),
        right: surface(line, "Right"),
      };
    });
}

describe("kerbs on every circuit", () => {
  test.each([
    ["hill-country", fieldKerbs],
    ["training-ground", fieldKerbs],
    ["neon-boulevard", streetKerbs],
    ["dune-bay", fieldKerbs],
    ["pearl-oasis", blockKerbs],
    ["monza", fieldKerbs],
  ] as const)(
    "%s physics kerbs have ribs exactly where ribs are drawn",
    (id, style) => {
      const track = trackOf(id);
      const spans = track.surfaces.filter((span) => span.kind === "kerb");
      const kinds = kerbParts(stations(track, null), track, style).map(
        (part) => part.uvs[1]?.[0] ?? flatKerb,
      );
      const segments = physicsSegments(id);
      const wrong: string[] = [];
      let ribbed = 0;
      spans.forEach((span, k) => {
        const drawn = kinds[k] === ribbedKerb;
        if (drawn) ribbed++;
        const length = wrap(span.to - span.from, track.length);
        for (const segment of segments) {
          const inside = wrap(segment.middle - span.from, track.length);
          if (inside < 3 || inside > length - 3) continue;
          const felt = segment[span.side === "left" ? "left" : "right"];
          if (felt.includes("rib-") !== drawn)
            wrong.push(`${span.side} ${span.from.toFixed(0)}: ${felt}`);
        }
      });
      expect(wrong).toEqual([]);
      if (style.ribbed) expect(ribbed).toBeGreaterThan(2);
    },
  );

  test.each([
    ["training-ground", fieldKerbs],
    ["neon-boulevard", streetKerbs],
    ["dune-bay", fieldKerbs],
    ["pearl-oasis", blockKerbs],
    ["monza", fieldKerbs],
  ] as const)(
    "%s kerb mesh stays on the kerb spans of its own side",
    (id, style) => {
      const track = trackOf(id);
      const parts = kerbParts(stations(track, null), track, style).map(
        (part) => ({
          position: part.position,
          uv: part.uvs[0] ?? [],
          shape: part.uvs[1] ?? [],
        }),
      );
      const { worst, checked } = offSpan(track, parts, 0.08, style.skirt);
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
    const { worst, checked } = offSpan(
      track,
      relief.map(placedOf),
      0.45,
      fieldKerbs.skirt,
    );
    expect(relief.length).toBeGreaterThan(40);
    expect(checked).toBeGreaterThan(50_000);
    expect(worst).toBeLessThanOrEqual(0);
  });

  test("lit faces point the right way: top up, edge outward, sand behind up", () => {
    const wrong = { top: 0, face: 0, sand: 0 };
    for (const geometry of relief) {
      const found = wrongFaces(geometry);
      wrong.top += found.top;
      wrong.face += found.face;
      wrong.sand += found.sand;
    }
    expect(wrong).toEqual({ top: 0, face: 0, sand: 0 });
  });
});
