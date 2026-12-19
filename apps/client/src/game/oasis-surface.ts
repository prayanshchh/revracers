import { terrain } from "./desert-layout.ts";
import type { LaneEdges } from "./desert-pitlane.ts";
import { apronLettering } from "./oasis-aprons.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pitMarkings, pitSign, wallAt } from "./street-layout.ts";
import {
  Builder,
  closedRows,
  edgeLines,
  kerbs,
  markings,
  type Part,
  place,
  road,
  type Station,
  up,
} from "./training-layout.ts";

const columnSpacing = 8;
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

export function oasisSurfaceParts(site: OasisSite): Part[] {
  const { list, track, edges } = site;
  return [
    road(list, track),
    edgeLines(list, track),
    markings(list, track),
    pitMarkings(list, track, false),
    kerbs(list, track),
    runoffGround(site, edges),
    terrain(list),
    ...apronLettering(site),
  ];
}
