import { laneSpan } from "./pit-lane-paint.ts";
import { type PitLayout, type TeamBox, tiles } from "./pit-layout.ts";
import type { Station } from "./training-layout.ts";

interface Field {
  from: number;
  to: number;
  side: 1 | -1;
  tile: number;
  reach: number;
  plate?: { lateral: number; width: number; turn: number };
}

export const fields: Field[] = [
  { from: 276, to: 432, side: -1, tile: tiles.fabulous, reach: 18.4 },
  {
    from: 2109.8,
    to: 2122.2,
    side: -1,
    tile: tiles.badge,
    reach: 21.8,
    plate: { lateral: -21.5, width: 18.5, turn: 0.32 },
  },
];

export function runoffArt(g: PitLayout) {
  for (const { from, to, side, tile, reach, plate } of fields) {
    if (plate) {
      g.plate(tile, from, to, plate);
      continue;
    }
    const kerbs = g.track.surfaces.filter(
      (span) =>
        span.kind === "kerb" &&
        span.side === (side === 1 ? "left" : "right") &&
        span.from < to + 3 &&
        span.to > from - 3,
    );
    const shoulder =
      Math.max(g.track.runoff, ...kerbs.map((k) => k.width)) + 0.09;
    const edge = (at: Station) => side * (at.half + shoulder);
    const wall = (at: Station) =>
      side *
      Math.max(
        at.half + shoulder,
        Math.min(reach, (side === 1 ? at.wallLeft : at.wallRight) - 0.18),
      );
    if (side === 1) g.band(tile, from, to, edge, wall, true);
    else g.band(tile, from, to, wall, edge);
  }
}

export function boxPaint(g: PitLayout, { s, spacing }: TeamBox) {
  const { boxLateral, garageFront } = g.lane;
  if (g.vegas) {
    const { outer, band } = laneSpan(g.lane);
    g.band(tiles.box, s - 4.8, s + 4.8, boxLateral - 2.3, boxLateral + 2.3);
    g.band(
      tiles.chevron,
      s - spacing,
      s - spacing + 0.105,
      band + 0.2,
      garageFront - 0.3,
    );
    for (let i = -1; i < 1; i++) {
      const start = s + spacing * i;
      g.band(tiles.strip, start + 0.04, start + spacing - 0.04, outer, band);
    }
  }
  for (const side of [-1, 1]) {
    const l = boxLateral + side * 1.58;
    const x = s - 6.7;
    g.band(tiles.chevron, x, x + 2.45, l, l + 0.084);
  }
  g.band(tiles.arrow, s - 10, s - 7.7, boxLateral - 0.68, boxLateral + 0.68);
}

export function pitApproach(g: PitLayout) {
  const { entry, wallEnd, wallStart, pitWall, fastLane, garageStart } = g.lane;
  const lane = (tile: number, from: number, long: number, half: number) => {
    g.band(tile, from, from + long, fastLane - half, fastLane + half);
  };
  if (g.vegas) {
    lane(tiles.limit, garageStart + 12, 4, 1.4);
    lane(tiles.arrow, garageStart + 20, 5, 0.9);
  } else if (!g.lane.entryRoad) {
    g.band(tiles.arrow, wallStart - 21, wallStart - 16, 12, 14);
    g.band(tiles.chevron, wallStart, wallStart + 0.34, pitWall + 0.48, 17.9);
  }
  for (const s of [wallEnd - 32, wallEnd - 24]) lane(tiles.arrow, s, 4, 0.8);
  if (g.lane.entryRoad) return;
  const before = g.at(entry - 9);
  g.band(
    tiles.arrow,
    entry - 10,
    entry - 5,
    before.half - 2.2,
    before.half - 0.6,
  );
}
