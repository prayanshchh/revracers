import { finish, plan } from "./oasis-pit-plan.ts";
import { axesOf, firstTeamBay, type PitSide, teamOfBay } from "./street-pit.ts";
import {
  box,
  Builder,
  type Part,
  place,
  sided,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";

const marks = plan.boxes;
const lift = 0.03;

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
  const span: [number, number] = [fast + marks.fast, side.front - 0.3];
  const count = Math.round((side.to - side.from) / side.bay);
  for (let bay = firstTeamBay; bay < count; bay += 2)
    if (teamOfBay(bay))
      teamBox(lane, side.from + (bay + 1) * side.bay, stop, span);
  return lane.out.part("pit boxes", "track oasis pit paint");
}
