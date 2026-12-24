import { lane as detail } from "./oasis-pit-kit.ts";
import { finish, plan } from "./oasis-pit-plan.ts";
import type { PitGround } from "./oasis-pit-road.ts";
import { spanRows } from "./street-layout.ts";
import { axesOf, firstTeamBay, type PitSide, teamOfBay } from "./street-pit.ts";
import {
  box,
  Builder,
  type Part,
  place,
  sided,
  type Station,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";

const marks = plan.boxes;
const lift = 0.03;
const stripLift = 0.027;
const { carpet } = detail;

interface Lane {
  at: (s: number) => Station;
  paint: number[][];
  out: Builder;
}

function strip(
  lane: Lane,
  [s0, s1]: [number, number],
  [l0, l1]: [number, number],
) {
  const station = lane.at((s0 + s1) / 2);
  box(
    lane.out,
    place(station, (l0 + l1) / 2, lift),
    [(s1 - s0) / 2, 0.006, Math.abs(l1 - l0) / 2],
    axesOf(station),
    lane.paint,
  );
}

function teamBox(
  lane: Lane,
  centre: number,
  stop: number,
  span: [number, number],
) {
  const { half, width, limit, line } = marks;
  const inner = stop - width;
  const outer = stop + width;
  strip(lane, [centre - half, centre + half], [inner - line, inner]);
  strip(lane, [centre - half, centre + half], [outer, outer + line]);
  for (const end of [centre - half, centre + half])
    strip(lane, [end - line / 2, end + line / 2], [inner, outer]);
  for (const end of [centre - limit, centre + limit])
    strip(lane, [end - line / 2, end + line / 2], span);
}

export function pitBoxes(
  list: Station[],
  length: number,
  side: PitSide,
  [fast, stop]: [number, number],
): Part {
  const lane: Lane = {
    at: (s) => sided(stationAt(list, length, wrap(s, length)), side.sign ?? 1),
    paint: finish("boxLine"),
    out: new Builder(3),
  };
  const span: [number, number] = [
    Math.max(fast + marks.fast, fast + carpet.inset + carpet.width + 0.12),
    side.front - 0.3,
  ];
  const count = Math.round((side.to - side.from) / side.bay);
  for (let bay = firstTeamBay; bay < count; bay += 2)
    if (teamOfBay(bay))
      teamBox(lane, side.from + (bay + 1) * side.bay, stop, span);
  return lane.out.part("pit boxes", "track oasis pit paint");
}

export function pitStrip({ site, sign, lane }: PitGround): Part {
  const mesh = new Builder(1);
  const { afterEntry, end, seam, block, width } = carpet;
  const from = site.track.pitLane.wallStart + afterEntry;
  const first = from + wrap(seam - from, site.length);
  const run = wrap(end - from, site.length);
  const rows = spanRows(site.list, site.length, from, run, 1);
  for (const station of rows) {
    const inner = lane(station.s)?.[1] ?? 0;
    for (const v of sign > 0 ? [0, 1] : [1, 0])
      mesh.vertex(place(station, sign * (inner + v * width), stripLift), up, [
        [(first - station.s) / (2 * block), v],
      ]);
  }
  mesh.grid(rows.length, 2, 0);
  return mesh.part("pit strip", "track oasis band paint");
}
