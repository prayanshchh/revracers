import { laneEdges } from "./desert-pitlane.ts";
import { cornerPaint } from "./monza-corner-paint.ts";
import { type StreetTrack, wallAt } from "./street-layout.ts";
import {
  Builder,
  type Part,
  type Station,
  place,
  stationAt,
  up,
} from "./training-layout.ts";

export type RunoffArt =
  | "rettifilo"
  | "gore sky"
  | "gore title"
  | "parabolica bands"
  | "parabolica badge";

export interface RunoffAd {
  art: RunoffArt;
  from: number;
  to: number;
  side: 1 | -1;
  near: number;
  far: number;
  lift: number;
  angle: number;
  fitted: boolean;
}

export const monzaRunoffAds: RunoffAd[] = [
  {
    art: "gore sky",
    from: 5644,
    to: 5672,
    side: -1,
    near: 0.02,
    far: 8,
    lift: 0.02,
    angle: 180,
    fitted: true,
  },
  {
    art: "gore title",
    from: 5672,
    to: 5706,
    side: -1,
    near: 0.02,
    far: 8,
    lift: 0.02,
    angle: 180,
    fitted: true,
  },
  {
    art: "parabolica bands",
    from: 5232,
    to: 5420,
    side: 1,
    near: 0.3,
    far: 5.6,
    lift: 0.016,
    angle: 0,
    fitted: false,
  },
  {
    art: "parabolica badge",
    from: 5265,
    to: 5290,
    side: 1,
    near: 1.7,
    far: 5.1,
    lift: 0.024,
    angle: 0,
    fitted: false,
  },
];

export const runoffArts: RunoffArt[] = [
  "rettifilo",
  "gore sky",
  "gore title",
  "parabolica bands",
  "parabolica badge",
];
const step = 0.5;
const columns = 6;

type Band = [number, number, number];

function gravelInner(track: StreetTrack, side: number) {
  const bands = (track as StreetTrack & { gravel?: Band[] }).gravel ?? [];
  const inner = new Map<number, number>();
  for (const [s, a, b] of bands) {
    if ((a + b) * side <= 0) continue;
    const near = Math.min(Math.abs(a), Math.abs(b));
    inner.set(Math.round(s), Math.min(inner.get(Math.round(s)) ?? near, near));
  }
  return (s: number) =>
    Math.min(
      ...[-2, -1, 0, 1, 2].map((k) => inner.get(Math.round(s) + k) ?? Infinity),
    );
}

function runoffReach(
  list: Station[],
  track: StreetTrack,
): (ad: RunoffAd, s: number) => [number, number] {
  const lane = laneEdges(list, track);
  const pitSide = track.pitLane.side === "right" ? -1 : 1;
  const gravel = { [1]: gravelInner(track, 1), [-1]: gravelInner(track, -1) };
  return (ad, s) => {
    const station = stationAt(list, track.length, s);
    const edge = lane(s);
    const limits = [
      ad.far,
      wallAt(station, ad.side) - 0.5 - station.half,
      gravel[ad.side](s) - 0.3 - station.half,
      edge && ad.side === pitSide ? edge[0] + 0.05 - station.half : Infinity,
    ];
    const far = Math.min(...limits);
    return [ad.near, Math.max(ad.near, far)];
  };
}

export function runoffPaint(list: Station[], track: StreetTrack): Part {
  const mesh = new Builder(2);
  const reach = runoffReach(list, track);
  for (const ad of monzaRunoffAds) {
    const cell = runoffArts.indexOf(ad.art);
    const rows = Math.max(2, Math.round((ad.to - ad.from) / step) + 1);
    const first = mesh.count;
    for (let r = 0; r < rows; r++) {
      const s = ad.from + ((ad.to - ad.from) * r) / (rows - 1);
      const station = stationAt(list, track.length, s);
      const [near, far] = reach(ad, s);
      const along = r / (rows - 1);
      const u = ad.side < 0 ? along : 1 - along;
      for (let c = 0; c < columns; c++) {
        const d = near + ((far - near) * c) / (columns - 1);
        const v = (d - ad.near) / ((ad.fitted ? far : ad.far) - ad.near || 1);
        mesh.vertex(place(station, ad.side * (station.half + d), ad.lift), up, [
          [u, (cell + v) / runoffArts.length],
          [s, d],
        ]);
      }
    }
    mesh.grid(rows, columns, first, ad.side > 0);
  }
  const corner = runoffArts.indexOf("rettifilo");
  cornerPaint(mesh, list, track, (u, v) => [
    u,
    (corner + v) / runoffArts.length,
  ]);
  return mesh.part("runoff paint", "monza runoff paint");
}

export function clearGore(
  lines: Part,
  list: Station[],
  track: StreetTrack,
): Part {
  const lane = laneEdges(list, track);
  const gore = monzaRunoffAds.filter((ad) => ad.fitted);
  const from = Math.min(...gore.map((ad) => ad.from));
  const rows = list.filter(
    (station) => station.s >= from && station.s <= track.pitLane.wallStart + 2,
  );
  const { position, index } = lines;
  const inside = (vertex: number) => {
    const x = position[vertex * 3] ?? 0,
      z = position[vertex * 3 + 2] ?? 0;
    let station: Station | undefined;
    let gap = 2;
    for (const row of rows) {
      const away = Math.hypot(x - row.x, z - row.z);
      const along = Math.abs((x - row.x) * -row.lz + (z - row.z) * row.lx);
      if (away > 25 || along >= gap) continue;
      gap = along;
      station = row;
    }
    const edge = station && lane(station.s);
    if (!station || !edge) return false;
    const out = Math.abs(
      (x - station.x) * station.lx + (z - station.z) * station.lz,
    );
    return out > station.half + 0.4 && out < edge[0] - 0.2;
  };
  const kept: number[] = [];
  for (let k = 0; k < index.length; k += 3) {
    const face = Array.from(index.slice(k, k + 3));
    if (!face.some(inside)) kept.push(...face);
  }
  return { ...lines, index: new Uint32Array(kept) };
}
