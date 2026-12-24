import { cornerPaint } from "./monza-corner-paint.ts";
import { monzaPit, paintedLines } from "./monza-pit-lane.ts";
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
    from: 5230,
    to: 5318,
    side: 1,
    near: 0.3,
    far: 7.3,
    lift: 0.016,
    angle: 0,
    fitted: false,
  },
  {
    art: "parabolica badge",
    from: 5237,
    to: 5249,
    side: 1,
    near: 2.6,
    far: 7.1,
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

const lineGap = 0.1;

function runoffReach(
  list: Station[],
  track: StreetTrack,
): (ad: RunoffAd, s: number) => [number, number] {
  const { inner } = paintedLines(track);
  const { pitWall, wallStart } = monzaPit(track);
  const pitSide = track.pitLane.side === "right" ? -1 : 1;
  const laneSide = (s: number) =>
    Math.min(
      (inner(s) ?? Infinity) - lineGap,
      s > wallStart - 1 ? pitWall - lineGap : Infinity,
    );
  const gravel = { [1]: gravelInner(track, 1), [-1]: gravelInner(track, -1) };
  return (ad, s) => {
    const station = stationAt(list, track.length, s);
    const limits = [
      ad.far,
      wallAt(station, ad.side) - 0.5 - station.half,
      gravel[ad.side](s) - 0.3 - station.half,
      ad.side === pitSide ? laneSide(s) - station.half : Infinity,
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
