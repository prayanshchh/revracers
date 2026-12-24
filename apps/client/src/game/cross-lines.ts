import {
  Builder,
  type Part,
  place,
  type Station,
  stationAt,
  up,
} from "./training-layout.ts";

export interface CrossLine {
  left: number;
  right: number;
  width: number;
}

const lift = 0.016;
const pieces = 10;

export function crossLines(
  list: Station[],
  length: number,
  lines: CrossLine[],
): Part {
  const paint = new Builder(1);
  for (const { left, right, width } of lines) {
    const first = paint.count;
    for (let k = 0; k <= pieces; k++) {
      const share = k / pieces;
      const s = right + (left - right) * share;
      for (const edge of [0, width]) {
        const station = stationAt(list, length, s + edge);
        const lateral = (2 * share - 1) * station.half;
        paint.vertex(place(station, lateral, lift), up, [[lateral, s + edge]]);
      }
    }
    paint.grid(pieces + 1, 2, first, true);
  }
  return paint.part("speed lines", "track yellow road paint");
}
