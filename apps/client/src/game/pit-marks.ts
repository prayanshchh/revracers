import { type PitLayout, type TeamBox, tiles } from "./pit-layout.ts";
import { type Station, wrap } from "./training-layout.ts";

interface Field {
  from: number;
  to: number;
  side: 1 | -1;
  tile: number;
  reach: number;
  plate?: { lateral: number; width: number };
}

export const fields: Field[] = [
  { from: 276, to: 432, side: -1, tile: tiles.fabulous, reach: 18.4 },
  {
    from: 2079.3,
    to: 2096.7,
    side: -1,
    tile: tiles.badge,
    reach: 21.8,
    plate: { lateral: -14.5, width: 13.4 },
  },
];

export function runoffArt(g: PitLayout) {
  for (const { from, to, side, tile, reach, plate } of fields) {
    if (plate) {
      g.plate(tile, from, to, plate.lateral, plate.width);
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
    g.band(tiles.box, s - 4.8, s + 4.8, boxLateral - 2.3, boxLateral + 2.3);
    g.band(
      tiles.chevron,
      s - spacing,
      s - spacing + 0.105,
      18.45,
      garageFront - 0.3,
    );
    for (let i = -1; i < 1; i++) {
      const start = s + spacing * i;
      g.band(tiles.strip, start + 0.04, start + spacing - 0.04, 17.15, 18.25);
    }
  }
  for (const side of [-1, 1]) {
    const l = boxLateral + side * 1.58;
    const x = s - 6.7;
    g.band(tiles.chevron, x, x + 2.45, l, l + 0.084);
  }
  g.band(tiles.arrow, s - 10, s - 7.7, boxLateral - 0.68, boxLateral + 0.68);
}

function vegasEntry(g: PitLayout) {
  const { entry, wallStart, pitWall, wallEnd, garageStart, garageFront } =
    g.lane;
  const span = wallStart - entry;
  const edge = (at: Station) => at.half + 0.08;
  const limit = (at: Station, t: number) =>
    at.half + 0.1 + (pitWall - at.half - 0.2) * t;
  g.band(tiles.merge, entry, entry + span, edge, limit);
  g.band(
    tiles.chevron,
    wallStart,
    wallStart + 0.43,
    pitWall + 0.6,
    garageFront - 0.25,
  );
  g.band(
    tiles.chevron,
    wallEnd - 0.43,
    wallEnd,
    pitWall + 0.6,
    garageFront - 0.25,
  );
  g.band(tiles.limit, wallStart + 4, wallStart + 8, 13.6, 16.4);
  g.band(tiles.arrow, garageStart + 3, garageStart + 8, 14.1, 15.9);
  if (g.lane.rejoin) {
    const from = wallEnd + 18;
    const guide = (at: Station) => {
      const t = Math.min(1, (at.s - from) / 45);
      return at.half - 3.95 * t * t * (3 - 2 * t);
    };
    g.band(tiles.chevron, from, g.lane.rejoin, guide, (at) => guide(at) + 0.16);
  }
  const finish = wallEnd + g.track.length;
  for (let start = wallStart + 1; start < finish - 3; start += 8) {
    g.band(tiles.chevron, start, start + 2.8, 12.85, 12.96);
  }
}

function vegasExit(g: PitLayout) {
  const { wallEnd, exit, pitWall } = g.lane;
  const end = wallEnd + wrap(exit - wallEnd, g.track.length);
  const edge = (at: Station) => at.half + 0.06;
  const taper = (at: Station, t: number) =>
    at.half + 0.09 + (pitWall - at.half - 0.18) * (1 - t);
  g.band(tiles.merge, wallEnd, end, edge, taper, true);
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const s = wallEnd + (end - wallEnd) * t;
    const lateral = (at: Station) =>
      at.half + (pitWall - at.half) * (1 - t) + 0.15;
    g.band(tiles.chevron, s, s + 3, lateral, (a) => lateral(a) + 0.15);
  }
}

export function pitApproach(g: PitLayout) {
  const { entry, wallEnd, wallStart, pitWall, fastLane } = g.lane;
  if (g.vegas) {
    vegasEntry(g);
    vegasExit(g);
  } else {
    g.band(tiles.arrow, wallStart - 21, wallStart - 16, 12, 14);
    g.band(tiles.chevron, wallStart, wallStart + 0.34, pitWall + 0.48, 17.9);
    g.band(tiles.chevron, wallEnd - 0.34, wallEnd, pitWall + 0.48, 17.9);
  }
  for (const s of [wallEnd - 32, wallEnd - 24])
    g.band(tiles.arrow, s, s + 4, fastLane - 0.8, fastLane + 0.8);
  const before = g.at(entry - 9);
  g.band(
    tiles.arrow,
    entry - 10,
    entry - 5,
    before.half - 2.2,
    before.half - 0.6,
  );
}
