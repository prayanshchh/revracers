import { readFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, test } from "vitest";
import {
  kerbBeside,
  type KerbRun,
  kerbRuns,
  kerbSpot,
} from "../../apps/client/src/game/kerb-ends.ts";
import {
  type BankedTrack,
  drapeMarks,
  edgeLineGeometry,
  reliefKerbs,
} from "../../apps/client/src/game/kerb-relief.ts";
import {
  blockKerbs,
  coatedKerbs,
  fieldKerbs,
  flatKerb,
  type KerbMesh,
  type KerbRow,
  type KerbTrace,
  kerbStrip,
  ribbedKerb,
  streetKerbs,
} from "../../apps/client/src/game/kerb-shape.ts";
import { type PitLayout, PitStop } from "../../apps/client/src/game/pitstop.ts";
import {
  edgeAt,
  kerbParts,
  kerbRows,
  roadEdge,
  type Station,
  stations,
  type TrainingTrack,
  wrap,
} from "../../apps/client/src/game/training-layout.ts";
import { readModel } from "../support/gltf.ts";
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

const hillRoad = "content/tracks/hill-country/road.glb";
const hillPaving = ["a", "b", "c"].map(
  (name) => `content/tracks/hill-country/textures/baked/apron_${name}.png`,
);
const physicsKerb = 0.02;
const physicsRoughness = 0.004;
const wallsAtTheRoad = new Set(["neon-boulevard"]);
const feltWallGap = (id: string) => (wallsAtTheRoad.has(id) ? 0.1 : 0.5);
const leastFelt = 0.1;
const feltFromPaintedEdge = new Set(["hill-country"]);
const up = new THREE.Vector3(0, 1, 0);

function trackOf(id: string): TrainingTrack {
  return JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "track.json"),
      "utf8",
    ),
  ) as TrainingTrack;
}

function pitShiftOf(id: string): (s: number) => number {
  const { pit } = JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "sd-frame.json"),
      "utf8",
    ),
  ) as { pit: PitLayout | null };
  if (!pit) return () => 0;
  const stop = new PitStop(pit, false);
  return (s) => stop.shiftAt(s);
}

interface Placed {
  position: ArrayLike<number>;
  uv: ArrayLike<number>;
  shape: ArrayLike<number>;
}

function placedOf(geometry: THREE.BufferGeometry): Placed {
  return {
    position: geometry.getAttribute("position").array,
    uv: geometry.getAttribute("uv").array,
    shape: geometry.getAttribute("uv1").array,
  };
}

function nearestStation(list: Station[], s: number, length: number): Station {
  const spacing = length / list.length;
  const at = Math.round(wrap(s, length) / spacing) % list.length;
  return list[at] ?? list[0] ?? ({} as Station);
}

function reachOf(
  list: Station[],
  length: number,
  station: Station,
  sign: number,
  point: THREE.Vector3,
): number {
  const lateral = sign * lateralAt(station, point);
  if (roadEdge(station, sign) === station.half) return lateral;
  const line = (ahead: number) =>
    edgeAt(
      list,
      length,
      station.s + ahead,
      (at) => sign * roadEdge(at, sign),
    ).setY(point.y);
  let near = 0;
  let gap = Infinity;
  for (let ahead = -8; ahead <= 8; ahead += 0.1) {
    const away = line(ahead).distanceTo(point);
    if (away < gap) [near, gap] = [ahead, away];
  }
  const walk = line(near + 0.1).sub(line(near - 0.1));
  const past = point.clone().sub(line(near));
  const turned = Math.sign(walk.x * station.lz - walk.z * station.lx);
  const outward = sign * turned * (walk.x * past.z - walk.z * past.x);
  return station.half + Math.sign(outward) * gap;
}

function sharedEdges({ length, centerline }: TrainingTrack, s: number) {
  const row = Math.floor((s / length) * centerline.length);
  return (["left", "right"] as const).filter((side) =>
    [-1, 0, 1, 2].every(
      (k) => !centerline.at((row + k) % centerline.length)?.[side],
    ),
  );
}

function closestStation(list: Station[], point: THREE.Vector3): Station {
  const away = (at: Station) => (at.x - point.x) ** 2 + (at.z - point.z) ** 2;
  return list.reduce((best, at) => (away(at) < away(best) ? at : best));
}

function lateralAt(station: Station, point: THREE.Vector3): number {
  return (
    (point.x - station.x) * station.lx + (point.z - station.z) * station.lz
  );
}

function strokesOf(marks: THREE.BufferGeometry): THREE.Vector3[][] {
  const position = marks.getAttribute("position");
  const index = Array.from(marks.getIndex()?.array ?? []);
  const corners = (quad: number) =>
    new Map(
      index.slice(quad, quad + 6).map((v) => {
        const at = new THREE.Vector3().fromBufferAttribute(position, v);
        return [at.toArray().join(), at] as const;
      }),
    );
  const strokes: THREE.Vector3[][] = [[]];
  let before = corners(0);
  for (let quad = 6; quad < index.length; quad += 6) {
    const quadCorners = corners(quad);
    const shared = [...quadCorners].filter(([key]) => before.has(key));
    if (shared.length === 0) strokes.push([]);
    else
      strokes
        .at(-1)
        ?.push(
          shared
            .reduce((sum, [, at]) => sum.add(at), new THREE.Vector3())
            .divideScalar(shared.length),
        );
    before = quadCorners;
  }
  return strokes;
}

function offSpan(
  track: TrainingTrack,
  parts: Placed[],
  slack: number,
  skirt: number,
) {
  const list = stations(track, null);
  const runs = kerbRuns(track);
  let worst = 0;
  let checked = 0;
  for (const part of parts)
    for (let v = 0; v < part.position.length / 3; v++) {
      const s = wrap(part.shape[v * 2 + 1] ?? 0, track.length);
      const behind = (part.uv[v * 2] ?? 0) > 1;
      const station = nearestStation(list, s, track.length);
      const point = new THREE.Vector3().fromArray(part.position, v * 3);
      const reaches = [1, -1].map((sign) =>
        reachOf(list, track.length, station, sign, point),
      );
      const miss = Math.min(
        ...runs.map((run) => {
          const sign = run.side === "left" ? 1 : -1;
          const inside = wrap(s - run.from + 1, track.length) - 1;
          const { length } = run;
          const alongMiss =
            inside <= length
              ? Math.max(0, -inside)
              : Math.min(inside - length, track.length - inside);
          const reach = reaches[sign > 0 ? 0 : 1] ?? 0;
          const shares = [-0.6, 0.6].map(
            (away) =>
              kerbSpot(run, Math.min(Math.max(inside + away, 0), length)).share,
          );
          const outer = station.half + run.width * Math.max(...shares);
          const back = station.half + run.width * Math.min(...shares);
          const acrossMiss = behind
            ? Math.max(0, back - reach, reach - outer - skirt)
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
    if (n.lengthSq() === 0) continue;
    const toward = part === "face" ? nearestOutward(rows, uv.getY(i)) : up;
    if (n.dot(toward) < leastDot[part]) wrong[part]++;
  }
  return wrong;
}

interface FeltKerb {
  surface: string;
  from: number;
  to: number;
  paved: number;
}

interface PhysicsSegment {
  middle: number;
  left: FeltKerb;
  right: FeltKerb;
}

function feltKerb(line: string, side: string, road: number): FeltKerb {
  const border =
    new RegExp(`name="${side} Border">(.*?)</section>`).exec(line)?.[1] ?? "";
  const metres = (name: string, otherwise = 0) =>
    Number(
      new RegExp(`name="${name}" unit="m" val="([\\d.]+)"`).exec(border)?.[1] ??
        otherwise,
    );
  const surface = /name="surface" val="([^"]+)"/.exec(border)?.[1] ?? "";
  const paved = road + metres("width");
  if (!border.includes('val="curb"')) return { surface, from: 0, to: 0, paved };
  const inside = metres("kerb inside");
  const start = road + (inside > 0 ? 0 : metres("kerb start"));
  const width = metres("kerb width", metres("width"));
  return { surface, from: start - inside, to: start + width, paved };
}

function physicsSegments(
  id: string,
  lap: number,
): { road: number; segments: PhysicsSegment[] } {
  const xml = readFileSync(
    path.join(repoRoot, "content/tracks", id, `${id}.xml`),
    "utf8",
  );
  const road =
    Number(
      /name="Main Track">[^]*?name="width" unit="m" val="([\d.]+)"/.exec(
        xml,
      )?.[1],
    ) / 2;
  const lines = xml
    .split("\n")
    .filter((line) => /^<section name="s\d+">/.test(line));
  return {
    road,
    segments: lines.map((line, i) => ({
      middle: ((i + 0.5) * lap) / lines.length,
      left: feltKerb(line, "Left", road),
      right: feltKerb(line, "Right", road),
    })),
  };
}

function pavingOf(id: string, lap: number) {
  const baked = path.join(repoRoot, "content/tracks", id, "textures/baked");
  const read = (name: string) =>
    PNG.sync.read(readFileSync(path.join(baked, `apron_${name}.png`)));
  const [a, b, c] = [read("a"), read("b"), read("c")];
  const marks: [PNG, number][] = [
    [a, 0],
    [a, 1],
    [a, 2],
    [a, 3],
    [b, 0],
    [b, 1],
    [c, 0],
    [c, 2],
  ];
  return (s: number, lateral: number) => {
    const row = Math.floor((wrap(s, lap) / lap) * a.height);
    const column = Math.round((lateral / 120 + 0.5) * (a.width - 1));
    const texel = (row * a.width + column) * 4;
    return marks.some(
      ([image, channel]) => (image.data[texel + channel] ?? 0) > 127,
    );
  };
}

describe("kerbs on every circuit", () => {
  test.each([
    ["hill-country", fieldKerbs],
    ["training-ground", fieldKerbs],
    ["neon-boulevard", streetKerbs],
    ["dune-bay", coatedKerbs],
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
      const { segments } = physicsSegments(id, track.length);
      const wrong: string[] = [];
      let ribbed = 0;
      spans.forEach((span, k) => {
        const drawn = kinds[k] === ribbedKerb;
        if (drawn) ribbed++;
        const length = wrap(span.to - span.from, track.length);
        for (const segment of segments) {
          const inside = wrap(segment.middle - span.from, track.length);
          const felt = segment[span.side === "left" ? "left" : "right"];
          if (inside > length || felt.to === felt.from) continue;
          if (felt.surface.includes("rib-") !== drawn)
            wrong.push(`${span.side} ${span.from.toFixed(0)}: ${felt.surface}`);
        }
      });
      expect(wrong).toEqual([]);
      if (style.ribbed) expect(ribbed).toBeGreaterThan(2);
    },
  );

  test.each([
    ["training-ground", fieldKerbs],
    ["neon-boulevard", streetKerbs],
    ["dune-bay", coatedKerbs],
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
      const { worst, checked } = offSpan(track, parts, 0.09, style.skirt);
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

const circuits = [
  ["hill-country", fieldKerbs],
  ["training-ground", fieldKerbs],
  ["neon-boulevard", streetKerbs],
  ["dune-bay", coatedKerbs],
  ["pearl-oasis", blockKerbs],
  ["monza", fieldKerbs],
] as const;

const faceWidth = (row: KerbRow) => row.inner.distanceTo(row.outer);

describe("kerb ends", () => {
  test.each(circuits)(
    "%s kerbs start and stop at the ground, and only street kerbs keep a wide end",
    (id, style) => {
      const track = trackOf(id);
      const wrong: string[] = [];
      for (const part of kerbParts(stations(track, null), track, style)) {
        const rows = part.kerb?.rows ?? [];
        for (const end of [rows[0], rows.at(-1)]) {
          if (!end) continue;
          const blunt = style !== streetKerbs && faceWidth(end) > 0.4;
          if (end.taper > 0.05 || blunt)
            wrong.push(
              `${end.along.toFixed(0)}: ${faceWidth(end).toFixed(2)} m wide`,
            );
        }
      }
      expect(wrong).toEqual([]);
    },
  );

  test.each(circuits)(
    "%s wheels feel a kerb where one is drawn, as wide as it is drawn, and nowhere else",
    (id) => {
      const track = trackOf(id);
      const list = stations(track, null);
      const runs = kerbRuns(track);
      const { road, segments } = physicsSegments(id, track.length);
      const shift = pitShiftOf(id);
      const wholeKerb = feltFromPaintedEdge.has(id);
      const roadEdge = (side: "left" | "right", s: number) =>
        road + (side === "left" ? shift(s) : -shift(s));
      const drawnAt = (side: "left" | "right", s: number) => {
        const { half, wallLeft, wallRight } = nearestStation(
          list,
          s,
          track.length,
        );
        const run = runs.find(
          (one) =>
            one.side === side &&
            wrap(s - one.from, track.length) <
              wrap(one.to - one.from, track.length),
        );
        if (!run) return { start: half, wide: 0 };
        const place = kerbBeside(run, wrap(s - run.from, track.length));
        const { share } = kerbSpot(run, place.done);
        const wall = side === "left" ? wallLeft : wallRight;
        const inner = half + place.away;
        const outer = inner + (run.width * share) / Math.cos(place.lean);
        const edge = roadEdge(side, s);
        const start = wholeKerb ? inner : Math.max(inner, edge);
        const end = Math.min(outer, wall - feltWallGap(id));
        const none = wholeKerb && end - edge < leastFelt;
        return { start, wide: none ? 0 : Math.max(0, end - start) };
      };
      const wrong: string[] = [];
      let felt = 0;
      for (const segment of segments)
        for (const side of sharedEdges(track, segment.middle)) {
          const { surface, from, to } = segment[side];
          if (surface === "barrier") continue;
          const drawn = [-1.5, 0, 1.5].map((ahead) =>
            drawnAt(side, segment.middle + ahead),
          );
          const near = drawn.map((kerb) => kerb.wide);
          const inner = Math.min(...drawn.map((kerb) => kerb.start));
          const wide = to - from;
          if (wide > 0) felt++;
          const edge = roadEdge(side, segment.middle);
          const start = from - road + edge;
          const early =
            wide > 0 && start < Math.max(inner, wholeKerb ? 0 : edge) - 0.15;
          if (
            early ||
            wide < Math.min(...near) - 0.05 ||
            wide > Math.max(...near) + 0.05
          )
            wrong.push(
              `${side} ${segment.middle.toFixed(0)}: felt ${from.toFixed(2)} to ${to.toFixed(2)} m, drawn ${near.map((d) => d.toFixed(2)).join()} m wide from ${inner.toFixed(2)}`,
            );
        }
      expect(wrong).toEqual([]);
      expect(felt).toBeGreaterThan(400);
    },
  );

  test.skipIf(lfsMissing(...hillPaving))(
    "wheels that leave an Austin kerb roll onto asphalt as far as paving is drawn behind it, and onto grass where grass is drawn",
    () => {
      const track = trackOf("hill-country");
      const shiftAt = pitShiftOf("hill-country");
      const paved = pavingOf("hill-country", track.length);
      const list = stations(track, null);
      const { road, segments } = physicsSegments("hill-country", track.length);
      const furthest = (side: "left" | "right", s: number) => {
        const at = nearestStation(list, s, track.length);
        const [sign, wall] =
          side === "left" ? [1, at.wallLeft] : [-1, at.wallRight];
        const edge = Math.max(at.half, road + sign * shiftAt(s));
        return Math.min(edge + 2.85, wall - 1);
      };
      const kerbs = segments.flatMap(({ middle, left, right }) => [
        { side: "left" as const, sign: 1, middle, kerb: left },
        { side: "right" as const, sign: -1, middle, kerb: right },
      ]);
      const wrong: string[] = [];
      let felt = 0;
      let short = 0;
      for (const { side, sign, middle, kerb } of kerbs) {
        if (kerb.to === 0) continue;
        felt++;
        const end = kerb.paved + sign * shiftAt(middle);
        const drawn = (past: number) =>
          [-1, 0, 1].map((ahead) => paved(middle + ahead, sign * (end + past)));
        const early = end <= furthest(side, middle);
        if (early) short++;
        if (!drawn(-0.4).includes(true) || (early && drawn(0.4).every(Boolean)))
          wrong.push(`${side} ${middle.toFixed(0)}: ${end.toFixed(2)}`);
      }
      expect(felt).toBeGreaterThan(400);
      expect(short).toBeGreaterThan(100);
      expect(wrong.length, wrong.join("\n")).toBeLessThan(felt / 100);
    },
  );

  test.each(circuits)(
    "%s kerbs open and close with whole blocks, red beside a white end and white beside a red one",
    (id) => {
      for (const run of kerbRuns(trackOf(id))) {
        const first = kerbSpot(run, run.start.cap).block;
        const last = kerbSpot(run, run.length - run.end.cap).block;
        expect(first).toBeCloseTo(run.start.red ? 1 : 0, 6);
        expect(last).toBeCloseTo(Math.round(last), 6);
        expect(Math.round(last) % 2).toBe(run.end.red ? 0 : 1);
        expect(run.start.cap + run.end.cap).toBeLessThan(run.length);
      }
    },
  );
});

function blockLengths(
  list: Station[],
  track: TrainingTrack,
  run: KerbRun,
): { along: number; metres: number }[] {
  const middles = kerbRows(list, track.length, run)
    .filter(
      ({ along }) =>
        along - run.from >= run.start.cap &&
        run.from + run.length - along >= run.end.cap,
    )
    .map(({ inner, outer, along, block = 0 }) => ({
      along,
      block,
      at: inner.clone().lerp(outer, 0.5),
    }));
  const lengths: { along: number; metres: number }[] = [];
  let walked = 0;
  let from = middles[0]?.block ?? 0;
  for (const [k, { along, block, at }] of middles.entries()) {
    walked += at.distanceTo(middles[k - 1]?.at ?? at);
    if (block - from < 2) continue;
    lengths.push({ along, metres: walked / (block - from) });
    walked = 0;
    from = block;
  }
  return lengths;
}

describe("kerb blocks round a tight corner", () => {
  test.each([
    ["hill-country", 2.4, 0.25],
    ["pearl-oasis", 2.4, 0.25],
    ["monza", 2.43, 0.25],
    ["dune-bay", 2.43, 0.04],
    ["neon-boulevard", 2.05, 0.25],
  ])("%s paints them as long as on a straight", (id, usual, spread) => {
    const track = trackOf(id);
    const list = stations(track, null);
    const lengths = kerbRuns(track).flatMap((run) =>
      blockLengths(list, track, run),
    );
    const wrong = lengths
      .filter(({ metres }) => Math.abs(metres / usual - 1) > spread)
      .map(({ along, metres }) => `${along.toFixed(0)}: ${metres.toFixed(2)}`);
    expect(lengths.length).toBeGreaterThan(50);
    expect(wrong).toEqual([]);
  });
});

test("Qatar's narrow kerbs are ribbed, its wide exit kerbs smooth, and a coloured line covers every whole block or none", () => {
  const wrong = kerbRuns(trackOf("dune-bay")).flatMap((run) => {
    const { start, end, length, from, side, width } = run;
    const [first, last] = [start.cap + 0.1, length - end.cap - 0.1];
    const lines = [first, (first + last) / 2, last].map(
      (done) => kerbSpot(run, done).lined,
    );
    const wedges = [start.cap / 2, length - end.cap / 2].map(
      (done) => kerbSpot(run, done).lined,
    );
    const right =
      run.ribbed === width <= 1 &&
      new Set(lines).size === 1 &&
      wedges.every((line) => line === 0) &&
      (width > 1 || lines[0] === 0);
    return right
      ? []
      : [`${side} ${from.toFixed(0)}: ${JSON.stringify({ lines, wedges })}`];
  });
  expect(wrong).toEqual([]);
});

describe("Hill Country kerbs", () => {
  let list: Station[];
  let track: BankedTrack & TrainingTrack;
  let relief: THREE.BufferGeometry[];

  beforeAll(() => {
    track = trackOf("hill-country") as BankedTrack & TrainingTrack;
    list = stations(track, null);
    relief = reliefKerbs(list, track);
  });

  test.each([
    ["1", 619.3, 11],
    ["11", 2545.2, 13],
    ["12", 3745.8, 5],
    ["15", 4190, 31],
  ])(
    "the point of Turn %s has as many whole blocks as the real one",
    (_, from, blocks) => {
      const run = kerbRuns(track).find(
        (kerb) => kerb.side === "left" && Math.abs(kerb.from - from) < 1,
      );
      expect(run?.blocks).toBe(blocks);
    },
  );

  test("the banked kerbs stay on the kerb spans of their own side", () => {
    const beside = kerbRuns(track).map((run) => !run.away);
    const { worst, checked } = offSpan(
      track,
      relief.filter((_, k) => beside[k]).map(placedOf),
      0.45,
      fieldKerbs.skirt,
    );
    expect(relief.length).toBeGreaterThan(30);
    expect(checked).toBeGreaterThan(50_000);
    expect(worst).toBeLessThanOrEqual(0);
  });

  test("the banked kerbs lie on the road camber, not above or below it", () => {
    let worst = 0;
    for (const { userData } of relief) {
      const { rows } = userData["kerb"] as KerbTrace;
      for (const row of rows) {
        const station = closestStation(list, row.outer);
        const fall = (station.camber ?? 0) * lateralAt(station, row.outer);
        worst = Math.max(worst, Math.abs(row.outer.y - station.y - fall));
      }
    }
    expect(worst).toBeLessThan(0.12);
  });

  test("a kerb that turns into a side road bends smoothly, keeps its width and runs up to the barrier", () => {
    const turning = kerbRuns(track).flatMap((run, k) =>
      run.away ? [(relief[k]?.userData["kerb"] as KerbTrace).rows] : [],
    );
    expect(turning.length).toBeGreaterThan(0);
    for (const rows of turning) {
      const whole = rows.filter((row) => row.taper > 0.99);
      const steps = whole
        .slice(1)
        .map((row, i) => row.inner.clone().sub(whole[i]?.inner ?? row.inner));
      const widths = steps.map((step, i) => {
        const { inner, outer } = whole[i] ?? { inner: step, outer: step };
        return outer.clone().sub(inner).cross(step).length() / step.length();
      });
      expect(Math.min(...widths)).toBeGreaterThan(0.9);
      expect(Math.max(...widths)).toBeLessThan(1.2);
      const bends = steps
        .slice(1)
        .map((step, i) => step.angleTo(steps[i] ?? step));
      expect(Math.max(...bends)).toBeLessThan(0.2);
      const beyond = rows.map((row) => {
        const station = closestStation(list, row.inner);
        const lateral = Math.abs(lateralAt(station, row.inner));
        return {
          edge: lateral - station.half,
          wall: station.wallLeft - lateral,
        };
      });
      expect(Math.abs(beyond[0]?.edge ?? 1)).toBeLessThan(0.02);
      expect(beyond.at(-1)?.wall).toBeLessThan(1.5);
    }
  });

  test("the white edge line runs the whole lap on both sides, open only across the pit mouth", () => {
    const geometry = edgeLineGeometry(list, track);
    const uv = geometry.getAttribute("uv");
    const index = geometry.getIndex()?.array ?? [];
    const [from = 0, to = 0] = track.pitLane.entryRoad?.lineGap ?? [];
    const drawn = { left: new Set<number>(), right: new Set<number>() };
    for (const v of index)
      drawn[uv.getX(v) > 0 ? "left" : "right"].add(
        Math.round(((1 - uv.getY(v)) * list.length) / track.length),
      );
    const missing = (seen: Set<number>) => list.filter((_, k) => !seen.has(k));
    expect(missing(drawn.right)).toEqual([]);
    const open = missing(drawn.left);
    expect(open.length).toBeGreaterThan(20);
    expect(open.every(({ s }) => s >= from && s <= to)).toBe(true);
  });

  async function tyreMarks(): Promise<THREE.BufferGeometry> {
    const model = await readModel(path.join(repoRoot, hillRoad));
    const strips = model
      .getRoot()
      .listMeshes()
      .find((mesh) => mesh.getName() === "track marks")
      ?.listPrimitives()[0];
    const marks = new THREE.BufferGeometry();
    marks.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        strips?.getAttribute("POSITION")?.getArray() ?? [],
        3,
      ),
    );
    marks.setIndex(Array.from(strips?.getIndices()?.getArray() ?? []));
    return marks;
  }

  test.skipIf(lfsMissing(hillRoad))(
    "tyre marks run on without jumping sideways where a kerb starts or ends",
    async () => {
      const strokes = strokesOf(await tyreMarks());
      expect(strokes.length).toBeGreaterThan(500);
      const jumps = strokes.flatMap((centres) => {
        const steps = centres.slice(1).map((centre, i) => {
          const before = centres[i] ?? centre;
          return (
            lateralAt(closestStation(list, before), centre) -
            lateralAt(closestStation(list, before), before)
          );
        });
        const jump = steps.slice(1, -1).findIndex((step, i) => {
          const around = ((steps[i] ?? 0) + (steps[i + 2] ?? 0)) / 2;
          return Math.abs(step - around) > 0.2;
        });
        const at = centres[jump + 1];
        return jump < 0 || !at ? [] : [Math.round(closestStation(list, at).s)];
      });
      expect(jumps).toEqual([]);
    },
  );

  test.skipIf(lfsMissing(hillRoad))(
    "tyre marks beside the road lie on the drawn kerbs, not inside or above them",
    async () => {
      const marks = await tyreMarks();
      drapeMarks(marks, list, track);
      const kerbs = relief
        .filter(
          ({ userData }) => (userData["kerb"] as KerbTrace).kind === flatKerb,
        )
        .map((geometry) => new THREE.Mesh(geometry));
      const ray = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      const from = new THREE.Vector3();
      const gaps: number[] = [];
      const position = marks.getAttribute("position");
      for (let v = 0; v < position.count; v += 7) {
        from.fromBufferAttribute(position, v).setY(from.y + 1);
        ray.set(from, down);
        const hit = ray.intersectObjects(kerbs)[0];
        if (hit && (hit.uv?.x ?? 2) < 0.95) gaps.push(hit.distance - 1);
      }
      expect(gaps.length).toBeGreaterThan(200);
      expect(Math.min(...gaps)).toBeGreaterThan(0);
      expect(Math.max(...gaps)).toBeLessThan(0.015);
    },
    60_000,
  );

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
