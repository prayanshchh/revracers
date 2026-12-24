import { type LaneEdges, pitLaneParts } from "./desert-pitlane.ts";
import { type StreetTrack, spanRows } from "./street-layout.ts";
import {
  Builder,
  type Part,
  type Station,
  place,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";

type Mark = [number, number];

export interface MonzaPit {
  entry: number;
  wallStart: number;
  wallEnd: number;
  exit: number;
  garageStart: number;
  garageEnd: number;
  garageFront: number;
  pitWall: number;
  pitWallDeck: number;
  deckStart: number;
  deckEnd: number;
  deckRamp: number;
  pitLaneSign: number;
  boxLateral: number;
  fastLane: number;
  baySpacing: number;
  innerLine: Mark[];
  outerLine: Mark[];
}

export const monzaPit = (track: StreetTrack) =>
  track.pitLane as StreetTrack["pitLane"] & MonzaPit;

const floorLift = 0.012;
const lineLift = 0.018;
const lineWidth = 0.2;
const shoulder = 0.6;
const step = 1;
const dash = 2.3;
const dashPitch = 4.6;
const wallBack = 0.35;
const overlap = 0.3;
const besideMargin = 8;
const openGround = 80;
export const apronRim = 0.3;
const apronShape: Mark[] = [
  [5686, 18.5],
  [5692, 19.6],
  [5716, 22.4],
  [5730, 23.9],
  [5750, 25.1],
  [5770, 26.3],
  [5784, 26.9],
];
export const apron = { from: 5686, to: 5784 };

const mix = (a: number, b: number, t: number) =>
  a + (b - a) * Math.min(1, Math.max(0, t));

function lineAt(marks: Mark[], length: number) {
  const origin = marks[0]?.[0] ?? 0;
  const along = marks.map(([s]) => wrap(s - origin, length));
  const last = along.at(-1) ?? 0;
  return (s: number) => {
    const u = wrap(s - origin, length);
    if (u > last) return null;
    const k = Math.max(
      1,
      along.findIndex((a) => a >= u),
    );
    const a = along[k - 1] ?? 0,
      b = along[k] ?? a;
    return mix(
      marks[k - 1]?.[1] ?? 0,
      marks[k]?.[1] ?? 0,
      b > a ? (u - a) / (b - a) : 0,
    );
  };
}

export function paintedLines(track: StreetTrack) {
  const pit = monzaPit(track);
  return {
    inner: lineAt(pit.innerLine, track.length),
    outer: lineAt(pit.outerLine, track.length),
  };
}

const apronEdge = lineAt(apronShape, apron.to * 2);

export function floorEdges(list: Station[], track: StreetTrack): LaneEdges {
  const pit = monzaPit(track);
  const { outer } = paintedLines(track);
  const ahead = (from: number, s: number) => wrap(s - from, track.length);
  const walled = ahead(pit.wallStart, pit.wallEnd);
  return (at) => {
    const s = wrap(at, track.length);
    const line = outer(s);
    if (line === null) return null;
    const near = stationAt(list, track.length, s).half + 0.05;
    const beside = ahead(pit.wallStart, s) <= walled;
    let far = line + shoulder;
    far = Math.max(far, (apronEdge(s) ?? 0) + apronRim);
    if (s > apron.to)
      far = mix(
        (apronShape.at(-1)?.[1] ?? 0) + apronRim,
        pit.garageFront,
        (s - apron.to) / (track.length - apron.to),
      );
    if (s <= pit.wallEnd) far = pit.garageFront;
    else if (s < pit.exit)
      far = mix(pit.garageFront, far, (s - pit.wallEnd) / 14);
    return [beside ? pit.pitWall + wallBack : near, Math.max(near, far)];
  };
}

export function pitPaving(
  list: Station[],
  track: StreetTrack,
): [number, number, number][] {
  const pit = monzaPit(track);
  const { length } = track;
  const edges = floorEdges(list, track);
  const from = Math.floor(pit.wallStart - besideMargin);
  const span = Math.ceil(wrap(pit.wallEnd + besideMargin - from, length));
  return Array.from({ length: span + 1 }, (_, k) => {
    const s = wrap(from + k, length);
    const beside = s <= apron.to && s >= from;
    const far =
      beside || s > pit.wallEnd ? (edges(s)?.[1] ?? openGround) : openGround;
    return [s, 0, -far];
  });
}

function ribbon(
  mesh: Builder,
  rows: Station[],
  edges: (row: Station) => [number, number] | null,
  lift: number,
) {
  let first = mesh.count;
  const close = () => {
    const kept = (mesh.count - first) / 2;
    if (kept > 1) mesh.grid(kept, 2, first);
    first = mesh.count;
  };
  for (const row of rows) {
    const found = edges(row);
    if (!found) {
      close();
      continue;
    }
    for (const right of [found[1], found[0]])
      mesh.vertex(place(row, -right, lift), up, [
        [-right / 2, row.s / 2],
        [found[1], 0],
      ]);
  }
  close();
}

function across(
  mesh: Builder,
  list: Station[],
  length: number,
  [s, wide]: [number, number],
  [near, far]: [number, number],
) {
  const rows = [s, s + wide].map((at) => stationAt(list, length, at));
  ribbon(mesh, rows, () => [near, far], lineLift);
}

const ends = (marks: Mark[]) =>
  [marks[0]?.[0] ?? 0, marks.at(-1)?.[0] ?? 0] as const;

function longLine(
  list: Station[],
  length: number,
  marks: Mark[],
  meshes: { outside: Builder; onTrack?: Builder },
) {
  const [from, to] = ends(marks);
  const at = lineAt(marks, length);
  const rows = spanRows(list, length, from, wrap(to - from, length), step);
  const drawn = (outside: boolean) => (row: Station) => {
    const middle = at(row.s) ?? 0;
    const near = middle - lineWidth / 2;
    const crossing = outside ? near > row.half : near < row.half + overlap;
    return middle > 0 && crossing
      ? ([near, near + lineWidth] as [number, number])
      : null;
  };
  ribbon(meshes.outside, rows, drawn(true), lineLift);
  if (meshes.onTrack) ribbon(meshes.onTrack, rows, drawn(false), lineLift);
}

function lines(list: Station[], track: StreetTrack) {
  const pit = monzaPit(track);
  const { length } = track;
  const { inner, outer } = paintedLines(track);
  const mesh = new Builder(1);
  const merge = new Builder(1);
  longLine(list, length, pit.innerLine, { outside: mesh, onTrack: merge });
  longLine(list, length, pit.outerLine, { outside: mesh });
  for (const s of [pit.wallStart, pit.wallEnd - 0.4])
    across(
      mesh,
      list,
      length,
      [s, 0.4],
      [inner(s) ?? pit.pitWall, outer(s) ?? pit.garageFront],
    );
  across(
    mesh,
    list,
    length,
    [0, 0.6],
    [pit.pitWall + pit.pitWallDeck + 0.05, pit.garageFront - 0.4],
  );
  return [
    mesh.part("pit lane lines", "track road paint"),
    merge.part("pit merge line", "track road paint"),
  ];
}

export function monzaPitLane(list: Station[], track: StreetTrack): Part[] {
  const pit = monzaPit(track);
  const { length } = track;
  const edges = floorEdges(list, track);
  const [from, to] = ends(pit.outerLine);
  const floor = new Builder(2);
  const rows = spanRows(list, length, from, wrap(to - from, length), step);
  ribbon(floor, rows, (row) => edges(row.s), floorLift);
  const cushions = pitLaneParts(list, track, edges).filter((part) =>
    part.name.startsWith("pit cushions"),
  );
  return [
    floor.part("pit lane", "track runoff asphalt"),
    ...lines(list, track),
    ...cushions,
  ];
}

export function dashedMouths(
  lines: Part,
  list: Station[],
  track: StreetTrack,
): Part {
  const pit = monzaPit(track);
  const { length } = track;
  const left = lines.position.length / 6;
  const spans = [
    [ends(pit.outerLine)[0], ends(pit.innerLine)[0]],
    [pit.exit, ends(pit.outerLine)[1]],
  ] as const;
  const open = (vertex: number) => {
    if (vertex < left) return false;
    const row = Math.floor((vertex - left) / 2);
    const s = list[row % list.length]?.s ?? 0;
    return spans.some(
      ([from, to]) =>
        wrap(s - from, length) < wrap(to - from, length) &&
        wrap(s - from, length) % dashPitch > dash,
    );
  };
  const kept: number[] = [];
  for (let k = 0; k < lines.index.length; k += 3) {
    const face = Array.from(lines.index.slice(k, k + 3));
    if (!face.some(open)) kept.push(...face);
  }
  return { ...lines, index: new Uint32Array(kept) };
}

export function signEnds(track: StreetTrack) {
  const pit = monzaPit(track);
  return {
    entry: pit.entry,
    wallStart: pit.deckStart + pit.deckRamp,
    wallEnd: pit.deckEnd - pit.deckRamp + 1,
  };
}

export function fencedRuns<T extends { backed: boolean; to: number }>(
  runs: T[],
  track: StreetTrack,
): T[] {
  return runs.map((run) =>
    run.backed ? { ...run, to: monzaPit(track).garageStart } : run,
  );
}
