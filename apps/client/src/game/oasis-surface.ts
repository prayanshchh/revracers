import { terrain } from "./desert-layout.ts";
import type { LaneEdges } from "./desert-pitlane.ts";
import { apronLettering, linkRoadLines } from "./oasis-aprons.ts";
import { roadDust } from "./oasis-surface-road.ts";
import { barrierDistance, cornerRise, groundEdge } from "./open-corner.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pitMarkings, pitSign } from "./street-layout.ts";
import {
  Builder,
  closedRows,
  edgeLines,
  kerbParts,
  type Part,
  place,
  rectangle,
  road,
  roadEdge,
  type Station,
  stationAt,
  up,
} from "./training-layout.ts";
import { blockKerbs } from "./kerb-shape.ts";

const columnSpacing = 8;
const timingLineWidth = 0.4;
const poleLine = 246.3;
const poleLineWidth = 0.2;
const edgeLine = 0.25;
const box = {
  half: 1.3,
  leg: 1,
  bar: 0.15,
  nose: 2.6,
  ahead: 0.5,
  yellow: 0.12,
};
const beyondWall = 1.5;
const sink = -0.003;

function acrossBand(near: number, far: number, clear: number, columns: number) {
  const even = far - (far - near) / (columns - 1);
  const foot = clear > near && clear < far ? clear : even;
  return (column: number) =>
    column === columns - 1
      ? far
      : near + ((foot - near) * column) / (columns - 2);
}

function band(
  site: OasisSite,
  mesh: Builder,
  rows: Station[],
  sign: number,
  span: (station: Station) => [number, number],
) {
  const reach = Math.max(...rows.map((row) => span(row)[1] - span(row)[0]));
  const columns = Math.max(3, Math.ceil(reach / columnSpacing) + 1);
  const first = mesh.count;
  const rise = cornerRise(site.track.openCorners);
  const barrier = barrierDistance(site.track);
  for (const station of rows) {
    const [near, far] = span(station);
    const clear = barrier(station, sign);
    const across = acrossBand(near, far, clear, columns);
    for (let k = 0; k < columns; k++) {
      const lateral = sign * across(sign > 0 ? k : columns - 1 - k);
      const p = place(station, lateral, sink + rise(station.s, lateral));
      const wall = clear - Math.abs(lateral);
      if (wall < 0) p[1] = site.ground(p[0] ?? 0, p[2] ?? 0) + sink;
      mesh.vertex(p, up, [
        [(p[0] ?? 0) / 3, (p[2] ?? 0) / 3],
        [lateral, station.s],
        [wall, Math.abs(lateral) - roadEdge(station, sign)],
      ]);
    }
  }
  mesh.grid(rows.length, columns, first);
}

function runoffGround(site: OasisSite, edges: LaneEdges): Part {
  const { list, track } = site;
  const mesh = new Builder(3);
  const rows = closedRows(list, track.length);
  const pit = pitSign(track);
  const edge = groundEdge(track, beyondWall);
  for (const sign of [1, -1]) {
    const kerbside = (station: Station) =>
      roadEdge(station, sign) + track.runoff;
    const far = (station: Station) => edge(station, sign);
    if (sign !== pit) {
      band(site, mesh, rows, sign, (station) => [
        kerbside(station),
        far(station),
      ]);
      continue;
    }
    band(site, mesh, rows, sign, (station) => {
      const cut = edges(station.s);
      const near = kerbside(station);
      return [near, cut ? Math.max(near, cut[0]) : far(station)];
    });
    band(site, mesh, rows, sign, (station) => {
      const cut = edges(station.s);
      const end = far(station);
      return cut ? [Math.min(cut[1], end), Math.max(cut[1], end)] : [end, end];
    });
  }
  return mesh.part("verge", "track oasis apron");
}

type Span = [number, number];

function fullWidth(site: OasisSite, s: number, width: number): [Span, Span] {
  const station = stationAt(site.list, site.track.length, s);
  return [
    [s - width / 2, s + width / 2],
    [edgeLine - roadEdge(station, -1), roadEdge(station, 1) - edgeLine],
  ];
}

function racingSurface(site: OasisSite): Part {
  const mesh = road(site.list, site.track);
  const rows = closedRows(site.list, site.length);
  const profile = new Float32Array((mesh.position.length / 3) * 2);
  const columns = profile.length / 2 / rows.length;
  const stops = [743, 1534, 2276, 2747, 3479, 4144, 4938];
  rows.forEach((p, i) => {
    const before = site.at(p.s - 42).y - p.y;
    const after = site.at(p.s + 42).y - p.y;
    const hollow = Math.max(0, Math.min(1, (before + after) * 2.5));
    const slope = Math.min(1, Math.abs(after - before) * 0.85);
    const hold =
      1.02 - slope * 0.27 + hollow * 0.4 + Math.max(0, 1 - p.y / 2) * 0.14;
    const brake = Math.max(
      ...stops.map((apex) => {
        const to = apex - p.s;
        return Math.min(
          1,
          Math.max(0, (to + 28) / 56),
          Math.max(0, (160 - to) / 74),
        );
      }),
    );
    for (let k = 0; k < columns; k++) {
      const j = (i * columns + k) * 2;
      profile[j] = brake;
      profile[j + 1] = hold;
    }
  });
  mesh.uvs.push(profile);
  return mesh;
}

type Stencil = [Span, Span];

function gridNumber(
  marks: Stencil[],
  index: number,
  s: number,
  centre: number,
) {
  const digits = String(index);
  const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  for (let i = 0; i < digits.length; i++) {
    const bits = masks[Number(digits[i])] ?? 0;
    const x = centre + ((digits.length - 1) / 2 - i) * 0.4;
    const stroke = (
      bit: number,
      y: number,
      l: number,
      dy: number,
      dx: number,
    ) => {
      if (bits & bit)
        marks.push([
          [s + y - dy, s + y + dy],
          [x + l - dx, x + l + dx],
        ]);
    };
    stroke(1, 0.29, 0, 0.032, 0.155);
    stroke(2, 0.145, -0.13, 0.12, 0.03);
    stroke(4, -0.145, -0.13, 0.12, 0.03);
    stroke(8, -0.29, 0, 0.032, 0.155);
    stroke(16, -0.145, 0.13, 0.12, 0.03);
    stroke(32, 0.145, 0.13, 0.12, 0.03);
    stroke(64, 0, 0, 0.03, 0.155);
  }
}

function gridBoxes(site: OasisSite) {
  const white: [Span, Span][] = [];
  const yellow: [Span, Span][] = [];
  for (const [i, slot] of site.track.grid.entries()) {
    const front = slot.distance + box.nose;
    gridNumber(
      white,
      i + 1,
      front - 0.5,
      slot.offset + Math.sign(slot.offset) * 1.84,
    );
    const [l, r] = [slot.offset - box.half, slot.offset + box.half];
    white.push([
      [front - box.bar, front],
      [l, r],
    ]);
    for (const side of [l, r - box.bar])
      white.push([
        [front - box.leg, front - box.bar],
        [side, side + box.bar],
      ]);
    const line = front + box.ahead;
    yellow.push([
      [line, line + box.yellow],
      [l, r],
    ]);
  }
  return { white, yellow };
}

function paintParts(
  site: OasisSite,
  sets: [string, string, [Span, Span][]][],
): Part[] {
  return sets.map(([name, material, list]) => {
    const builder = new Builder(1);
    for (const [along, across] of list)
      rectangle(builder, site.list, site.track.length, along, across);
    return builder.part(name, material);
  });
}

function laneLimits(site: OasisSite): Part {
  const lane = site.track.pitLane;
  const b = new Builder(1);
  for (const s of [lane.wallStart, lane.wallEnd - 0.5]) {
    const span = site.edges(s);
    if (!span) continue;
    const first = b.count;
    for (const d of [s, s + 0.5])
      for (const l of [-span[1], -span[0]])
        b.vertex(place(site.at(d), l, 0.018), up, [[l, d]]);
    b.quad(first, first + 2, first + 3, first + 1);
  }
  return b.part("speed lines", "track grid pit yellow");
}

function oasisMarkings(site: OasisSite): Part[] {
  const { white, yellow } = gridBoxes(site);
  return paintParts(site, [
    [
      "markings",
      "track road paint",
      [
        fullWidth(site, 0, timingLineWidth),
        fullWidth(site, site.track.pitLane.entry, 0.14),
        fullWidth(site, site.track.pitLane.exit, 0.14),
        fullWidth(site, poleLine, poleLineWidth),
        ...white,
      ],
    ],
    ["grid lines", "track grid pit yellow", yellow],
  ]);
}

export function oasisSurfaceParts(site: OasisSite): Part[] {
  const { list, track, edges } = site;
  return [
    racingSurface(site),
    laneLimits(site),
    edgeLines(list, track),
    roadDust(site),
    ...oasisMarkings(site),
    pitMarkings(list, track, false),
    ...kerbParts(list, track, blockKerbs),
    runoffGround(site, edges),
    linkRoadLines(site),
    terrain(list),
    ...apronLettering(site),
  ];
}
