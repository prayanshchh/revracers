import {
  besides,
  eased,
  type EntrySite,
  type Point,
} from "./entry-road-site.ts";
import { Builder, up } from "./training-layout.ts";

interface Face {
  corners: number;
  at: (x: number, z: number) => boolean;
}

interface EntryWalls {
  layers: Map<string, Builder>;
  gone: Record<string, Face>;
}

interface Post {
  at: Point;
  floor: number;
  out: Point;
  along: number;
}

const tall = 1;
const thick = 0.3;
const bury = 2.5;
const panel = 8;
const inset = 0.15;
const knee = 3.3;
const crest = 4.2;
const lean = 0.6;
const wire = 0.15;
const belt = 0.95;
const platformEnd = 5494;
const deckFace = 11.6;
const outerFrom = 9.2;
const oldFrom = 11;
const farthest = 26;

const minus = (at: Point, out: Point, by: number): Point => [
  at[0] - out[0] * by,
  at[1] - out[1] * by,
];

function posts(site: EntrySite, line: Point[]): Post[] {
  let along = 0;
  return line.map((at, i) => {
    const before = line[i - 1] ?? at;
    const after = line[i + 1] ?? at;
    along += Math.hypot(at[0] - before[0], at[1] - before[1]);
    const [dx, dz] = [after[0] - before[0], after[1] - before[1]];
    const size = Math.hypot(dx, dz) || 1;
    const out: Point = [-dz / size, dx / size];
    const [x, z] = minus(at, out, -0.05);
    return { at, floor: site.height(x, z), out, along };
  });
}

class Walls {
  readonly boards = new Builder(1);
  readonly concrete = new Builder(1);
  readonly fence = new Builder(1);

  private quad(
    builder: Builder,
    corners: [Point, number][],
    normal: number[],
    uv: number[][],
    flip = false,
  ): void {
    const first = builder.count;
    corners.forEach(([[x, z], y], k) => {
      builder.vertex([x, y, z], normal, [uv[k] ?? [0, 0]]);
    });
    if (flip) builder.quad(first, first + 3, first + 2, first + 1);
    else builder.quad(first, first + 1, first + 2, first + 3);
  }

  private board(a: Post, b: Post, normal: number[]): void {
    const [from, to] = [a.along / panel, b.along / panel];
    this.quad(
      this.boards,
      [
        [a.at, a.floor],
        [b.at, b.floor],
        [b.at, b.floor + tall],
        [a.at, a.floor + tall],
      ],
      normal,
      [
        [from, 0],
        [to, 0],
        [to, 1],
        [from, 1],
      ],
    );
  }

  private block(a: Post, b: Post, normal: number[], deep: number): void {
    const [ra, rb] = [minus(a.at, a.out, deep), minus(b.at, b.out, deep)];
    const [ta, tb] = [a.floor + tall, b.floor + tall];
    const [la, lb] = [a.floor - bury, b.floor - bury];
    const uv = (high: number) => [
      [a.along, 0],
      [b.along, 0],
      [b.along, high],
      [a.along, high],
    ];
    this.quad(
      this.concrete,
      [
        [a.at, ta],
        [b.at, tb],
        [rb, tb],
        [ra, ta],
      ],
      up,
      uv(deep),
    );
    this.quad(
      this.concrete,
      [
        [ra, la],
        [rb, lb],
        [rb, tb],
        [ra, ta],
      ],
      normal.map((v) => -v),
      uv(1),
      true,
    );
    this.quad(
      this.concrete,
      [
        [a.at, la],
        [b.at, lb],
        [b.at, b.floor],
        [a.at, a.floor],
      ],
      normal,
      uv(1),
    );
  }

  private mesh(a: Post, b: Post, normal: number[]): void {
    const [ma, mb] = [minus(a.at, a.out, inset), minus(b.at, b.out, inset)];
    const [la, lb] = [minus(ma, a.out, -lean), minus(mb, b.out, -lean)];
    const [from, to] = [a.along / wire, b.along / wire];
    const rises = [tall, knee, knee + Math.hypot(lean, crest - knee)];
    const uv = (low: number, high: number) => [
      [from, (rises[low] ?? 0) / wire],
      [to, (rises[low] ?? 0) / wire],
      [to, (rises[high] ?? 0) / wire],
      [from, (rises[high] ?? 0) / wire],
    ];
    this.quad(
      this.fence,
      [
        [ma, a.floor + tall],
        [mb, b.floor + tall],
        [mb, b.floor + knee],
        [ma, a.floor + knee],
      ],
      normal,
      uv(0, 1),
    );
    this.quad(
      this.fence,
      [
        [ma, a.floor + knee],
        [mb, b.floor + knee],
        [lb, b.floor + crest],
        [la, a.floor + crest],
      ],
      normal,
      uv(1, 2),
    );
  }

  run(list: Post[], shape: { fence: boolean; deep: number }): void {
    list.slice(1).forEach((b, i) => {
      const a = list[i] ?? b;
      const [x, z] = [a.out[0] + b.out[0], a.out[1] + b.out[1]];
      const size = Math.hypot(x, z) || 1;
      const normal = [x / size, 0, z / size];
      this.board(a, b, normal);
      this.block(a, b, normal, shape.deep);
      if (shape.fence) this.mesh(a, b, normal);
    });
  }
}

function outerWall(site: EntrySite): Point[] {
  const first = site.rows[0]?.s ?? 0;
  return [
    ...site.road.lapWall
      .filter(([s]) => s < first - 0.3)
      .map(([s, lateral]) => besides(site.station(s), lateral)),
    ...eased(
      site.rows.map((row) => besides(row, row.left)),
      1,
    ),
  ];
}

function laneWall(site: EntrySite): Point[] {
  const last = site.end;
  const platform = Array.from(
    { length: Math.ceil(platformEnd - last) },
    (_, k) => besides(site.station(platformEnd - k), deckFace),
  );
  const { nose, pitWall } = site.road.lines;
  const from = site.beside(...(pitWall[1] ?? nose[0] ?? [0, 0]))?.row.run ?? 0;
  const face = site.rows
    .filter(({ run }) => run > from - 0.5)
    .map((row) => besides(row, row.right));
  return [...platform, ...eased([...face.reverse(), ...nose.slice(0, 1)], 1)];
}

function trackSide(site: EntrySite): Point[] {
  const { nose } = site.road.lines;
  const tail = nose[nose.length - 1] ?? [0, 0];
  const from = site.lap(...tail).s + 0.6;
  return [
    tail,
    ...site.road.lapWall
      .filter(([s]) => s > from)
      .map(([s, lateral]) => besides(site.station(s), lateral)),
    besides(
      site.station(site.track.pitLane.wallStart),
      site.track.pitLane.pitWall,
    ),
  ];
}

export function wallLines(site: EntrySite) {
  return {
    outer: outerWall(site),
    lane: laneWall(site),
    nose: eased(site.road.lines.nose, 0.5),
    track: trackSide(site),
  };
}

export function entryWalls(site: EntrySite): EntryWalls {
  const walls = new Walls();
  const { outer, lane, nose, track } = wallLines(site);
  walls.run(posts(site, outer), { fence: true, deep: thick });
  walls.run(posts(site, lane), { fence: true, deep: thick });
  walls.run(posts(site, nose), { fence: false, deep: belt });
  walls.run(posts(site, track), { fence: true, deep: thick });
  const begin = site.road.lapWall[0]?.[0] ?? 0;
  const old = (from: number) => (x: number, z: number) => {
    if (!site.reaches(x, z)) return false;
    const { s, lateral } = site.lap(x, z);
    return s > begin && s < site.end && lateral > from && lateral < farthest;
  };
  return {
    layers: new Map([
      ["wall boards", walls.boards],
      ["wall concrete", walls.concrete],
      ["debris fence", walls.fence],
    ]),
    gone: {
      "wall boards": { corners: 4, at: old(outerFrom) },
      "wall concrete": { corners: 4, at: old(oldFrom) },
      "debris fence": { corners: 8, at: old(oldFrom) },
    },
  };
}
