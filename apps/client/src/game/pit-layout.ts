import {
  Builder,
  place,
  type Station,
  stationAt,
  type TrainingTrack,
  up,
  wrap,
} from "./training-layout.ts";
import { cornerRise, type OpenCorner } from "./open-corner.ts";
import type { LanePaintData } from "./pit-lane-paint.ts";
import type { PlatformData } from "./pit-wall-stand.ts";
import { type Team, teams } from "./weekend.ts";
import { firstTeamBay, type CrewSpot } from "./street-pit.ts";

export interface PitTrack extends TrainingTrack {
  id: string;
  openCorners?: OpenCorner[];
  centerline: (TrainingTrack["centerline"][number] & { camber: number })[];
  pitLane: PlatformData &
    LanePaintData & {
      garageFront: number;
      baySpacing?: number;
      entry: number;
      exit: number;
      rejoin?: number;
      centerline: { x: number; z: number }[];
      wallStart: number;
      wallEnd: number;
      entryRoad?: { nose: [number, number, number] };
      fastLane: number;
      boxLateral: number;
      speedLimit: number;
    };
}

export interface TeamBox {
  team: Team;
  s: number;
  spacing: number;
}

export function teamBoxes(track: PitTrack): TeamBox[] {
  const p = track.pitLane;
  const span = wrap(p.garageEnd - p.garageStart, track.length);
  const count = Math.floor(span / 14);
  const spacing = p.baySpacing ?? span / count;
  const start = p.baySpacing
    ? firstTeamBay
    : Math.floor((count - teams.length * 2) / 2);
  return teams.map((team) => ({
    team,
    spacing,
    s: wrap(
      p.garageStart + (start + 2 * team.garage + 1) * spacing,
      track.length,
    ),
  }));
}

type Edge = number | ((at: Station, t: number) => number);
const bound = (f: Edge, at: Station, t: number) =>
  typeof f === "number" ? f : f(at, t);

export const tiles = {
  timing: 0,
  scope: 1,
  systems: 2,
  tyres: 3,
  numbers: 4,
  graph: 5,
  sector: 6,
  strategy: 7,
  arrow: 8,
  stop: 9,
  release: 10,
  entry: 11,
  garage: 32,
  fabulous: 16,
  badge: 20,
  welcome: 22,
  box: 24,
  strip: 26,
  limit: 29,
  chevron: 31,
};

const plateReach = 40;

export class PitLayout {
  readonly lane: PitTrack["pitLane"];
  readonly vegas: boolean;
  readonly signs = new Builder(2);
  readonly paint = new Builder(1);
  readonly steel = new Builder(3);
  readonly crew: CrewSpot[] = [];
  constructor(
    readonly list: Station[],
    readonly track: PitTrack,
  ) {
    this.lane = track.pitLane;
    this.vegas = track.id === "neon-boulevard";
  }
  at(s: number) {
    return stationAt(this.list, this.track.length, s);
  }
  point(at: Station, l: number, h: number) {
    if (this.vegas) return place(at, l, h);
    const { centerline, length } = this.track;
    const i = (wrap(at.s, length) * centerline.length) / length;
    const k = Math.floor(i);
    const slope = centerline[k]?.camber ?? 0;
    const next = centerline[(k + 1) % centerline.length]?.camber ?? slope;
    return place(at, l, h + l * (slope + (next - slope) * (i - k)));
  }
  band(
    tile: number,
    start: number,
    end: number,
    near: Edge,
    far: Edge,
    flip = false,
  ) {
    const rows = Math.ceil(Math.abs(end - start) / 0.65);
    const first = this.paint.count;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const at = this.at(start + (end - start) * t);
      for (const j of [0, 1]) {
        const offset = bound(j === 0 ? near : far, at, t);
        const uv = tileUv(tile, flip ? 1 - t : t, flip ? j : 1 - j);
        this.paint.vertex(
          this.point(at, offset, this.vegas ? 0.009 : 0.032),
          up,
          [uv],
        );
      }
    }
    this.paint.grid(rows + 1, 2, first);
  }
  private floor(middle: number) {
    const rise = cornerRise(this.track.openCorners);
    const near = Array.from({ length: 2 * plateReach + 1 }, (_, k) =>
      this.at(middle + k - plateReach),
    );
    return (x: number, z: number) => {
      const lateral = (at: Station) => (x - at.x) * at.lx + (z - at.z) * at.lz;
      const apart = (at: Station) => Math.hypot(x - at.x, z - at.z);
      const at = near.reduce((a, b) => (apart(b) < apart(a) ? b : a));
      return at.y + rise(at.s, lateral(at));
    };
  }
  plate(
    tile: number,
    start: number,
    end: number,
    { lateral, width, turn }: { lateral: number; width: number; turn: number },
  ) {
    const middle = (start + end) / 2;
    const at = this.at(middle);
    const [x = 0, , z = 0] = this.point(at, lateral, 0);
    const fx = -at.lz * Math.cos(turn) - at.lx * Math.sin(turn);
    const fz = at.lx * Math.cos(turn) - at.lz * Math.sin(turn);
    const floor = this.floor(middle);
    const rows = Math.ceil((end - start) / 0.65);
    const columns = Math.ceil(width / 0.65);
    const first = this.paint.count;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const u = (end - start) * (t - 0.5);
      for (let k = 0; k <= columns; k++) {
        const j = k / columns;
        const v = width * (0.5 - j);
        const px = x + fx * u - fz * v;
        const pz = z + fz * u + fx * v;
        this.paint.vertex([px, floor(px, pz) + 0.009, pz], up, [
          tileUv(tile, t, 1 - j),
        ]);
      }
    }
    this.paint.grid(rows + 1, columns + 1, first);
  }
  panel(
    tile: number,
    s: number,
    l: number,
    low: number,
    w: number,
    h: number,
    wall = false,
    phase = 0,
  ) {
    const first = this.signs.count;
    const dir = wall ? -1 : 1;
    for (const [x, y] of [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ] as const) {
      const at = this.at(s + dir * (x - 0.5) * w);
      this.signs.vertex(
        this.point(at, l, low + (1 - y) * h),
        [-dir * at.lx, 0, -dir * at.lz],
        [tileUv(tile, x, y), [x, phase]],
      );
    }
    this.signs.quad(first, first + 1, first + 2, first + 3);
  }
}

export function tileUv(tile: number, x: number, y: number) {
  if (tile >= tiles.garage) {
    const row = tile - tiles.garage;
    return [(5 + x * 502) / 2048, (3 * 256 + row * 23 + 2 + y * 19) / 2048];
  }
  const columns =
    tile === tiles.fabulous
      ? 4
      : [tiles.badge, tiles.welcome, tiles.box, tiles.strip].includes(tile)
        ? 2
        : 1;
  return [
    ((tile % 4) * 512 + 3 + (512 * columns - 6) * x) / 2048,
    (Math.floor(tile / 4) * 256 + 3 + 250 * y) / 2048,
  ];
}
