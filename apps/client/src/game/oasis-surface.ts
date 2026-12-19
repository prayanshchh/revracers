import { terrain } from "./desert-layout.ts";
import type { LaneEdges } from "./desert-pitlane.ts";
import { apronLettering } from "./oasis-aprons.ts";
import { roadDust } from "./oasis-surface-road.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pitMarkings, pitSign, wallAt } from "./street-layout.ts";
import {
  Builder,
  closedRows,
  edgeLines,
  kerbParts,
  type Part,
  place,
  rectangle,
  road,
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

function band(
  mesh: Builder,
  rows: Station[],
  sign: number,
  span: (station: Station) => [number, number],
) {
  const reach = Math.max(...rows.map((row) => span(row)[1] - span(row)[0]));
  const columns = Math.max(2, Math.ceil(reach / columnSpacing) + 1);
  const first = mesh.count;
  for (const station of rows) {
    const [near, far] = span(station);
    for (let k = 0; k < columns; k++) {
      const t = sign > 0 ? k / (columns - 1) : 1 - k / (columns - 1);
      const lateral = sign * (near + (far - near) * t);
      const p = place(station, lateral, sink);
      mesh.vertex(p, up, [
        [(p[0] ?? 0) / 3, (p[2] ?? 0) / 3],
        [lateral, station.s],
      ]);
    }
  }
  mesh.grid(rows.length, columns, first);
}

function runoffGround(site: OasisSite, edges: LaneEdges): Part {
  const { list, track } = site;
  const mesh = new Builder(2);
  const rows = closedRows(list, track.length);
  const pit = pitSign(track);
  const kerbside = (station: Station) => station.half + track.runoff;
  for (const sign of [1, -1]) {
    const far = (station: Station) => wallAt(station, sign) + beyondWall;
    if (sign !== pit) {
      band(mesh, rows, sign, (station) => [kerbside(station), far(station)]);
      continue;
    }
    band(mesh, rows, sign, (station) => {
      const cut = edges(station.s);
      const near = kerbside(station);
      return [near, cut ? Math.max(near, cut[0]) : far(station)];
    });
    band(mesh, rows, sign, (station) => {
      const cut = edges(station.s);
      const end = far(station);
      return cut ? [Math.min(cut[1], end), Math.max(cut[1], end)] : [end, end];
    });
  }
  return mesh.part("verge", "track desert sand");
}

type Span = [number, number];

function fullWidth(site: OasisSite, s: number, width: number): [Span, Span] {
  const span = stationAt(site.list, site.track.length, s).half - edgeLine;
  return [
    [s - width / 2, s + width / 2],
    [-span, span],
  ];
}

function gridBoxes(site: OasisSite) {
  const white: [Span, Span][] = [];
  const yellow: [Span, Span][] = [];
  for (const slot of site.track.grid) {
    const front = slot.distance + box.nose;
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

function oasisMarkings(site: OasisSite): Part[] {
  const { white, yellow } = gridBoxes(site);
  return paintParts(site, [
    [
      "markings",
      "track road paint",
      [
        fullWidth(site, 0, timingLineWidth),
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
    road(list, track),
    edgeLines(list, track),
    roadDust(site),
    ...oasisMarkings(site),
    pitMarkings(list, track, false),
    ...kerbParts(list, track, blockKerbs),
    runoffGround(site, edges),
    terrain(list),
    ...apronLettering(site),
  ];
}
