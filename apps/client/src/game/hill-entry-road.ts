import * as THREE from "three/webgpu";
import {
  carve,
  type Corner,
  dropFaces,
  emptyGeometry,
  joinPart,
  Ring,
} from "./carved-ground.ts";
import {
  besides,
  eased,
  EntrySite,
  type EntryTrack,
  type Point,
  type Row,
} from "./entry-road-site.ts";
import { entryWalls, wallLines } from "./entry-road-walls.ts";
import { Builder, type Station, up } from "./training-layout.ts";

interface Spot {
  at: Point;
  l: number;
  s: number;
}

type Uv = (spot: Spot) => number[][];
type Section = Spot[];

const asphaltTile = 2;
const spaceReach = 60;
const lineHalf = 0.1;
const dashHalf = 0.125;
const dashLong = 1.1;
const dashEvery = 2;
const redLift = 0.015;
const lineLift = 0.024;
const patchLift = 0.026;
const wordLift = 0.028;
const laneLift = 0.012;
const islandLift = 0.014;
const underWall = 0.1;
const overTrack = 0.02;
const bandWide = 3.1;
const bandStep = 0.1;
const cell = 0.5;
const bandShut = [82, 88, 111, 117] as const;
const freshFrom = 5195;
const darkUntil = 6.2;
const joinWall = 5411.38;
const mouthRun = 50;
const lineJoin = [5474.2, 15.6] as const;
const joinRows = 7;
const midIsland = 0.6;
const goreReach = 3;
const goreInto = 0.2;
const deckEnd = 5494;
const behindWall = 0.4;
const roadOverlap = 0.1;
const crossLines: [number, number, number, number][] = [
  [71.75, 6, 73.15, -2.25],
  [118.5, 2.45, 118.5, -1.45],
  [141.6, 6.8, 141.6, -1.8],
];
const mouthLine: [number, number, number, number] = [0.3, 2.1, -0.6, -16.4];
const wallLine: Point[] = [
  [75, -2.3],
  [80, -1.72],
  [88, -1.3],
  [100, -1.14],
  [110, -1.21],
  [130, -1.54],
  [147, -1.75],
];
const patches: Point[] = [
  [-1.3, -0.1],
  [-54.6, -53.6],
];
const adFrom = 5414;
const adTo = 5452;
const yellow = { from: 5316, to: 5323.5, near: 1.1, far: 2.45 };
const goreWords = [
  { run: 38, across: -15.2, tall: 2.7, wide: 10.5, row: 1, from: 0.173 },
  { run: 31.5, across: -13.4, tall: 1.5, wide: 7.6, row: 4, from: 0.003 },
];
const bandWord = { from: 5416.5, to: 5449.5, low: 1.55, high: 4.3, row: 2 };
const wordRows = 7;
const wordEnds = [0.75, 0.997, 0.997, 0.55, 0.997, 0.7, 0.7];
const wordInset = 0.004;
const paints = { field: 0x8c4468, band: 0xd4462a };
const adStrip = 1.1;
const signs = [
  { from: [5410.4, 9.2], to: [5367.6, 12.6] },
  { from: [5412.45, 9.05], to: [0, 11.6] },
  { from: [5412.45, 18.85], to: [0, 21.4] },
];
const signReach = 0.95;
const carved =
  /^(verges|terrain|pit lane|pit lines|pit red line|runoff words|track marks)$/;

const deckPaint = /^pit (red line|lines)$/;

const paved: Uv = ({ l, s }) => [
  [l / asphaltTile, s / asphaltTile],
  [100, 0],
];
const plain: Uv = ({ at: [x, z] }) => [[x, z]];

function faceDown(sections: Section[]): boolean {
  const [a, b] = sections[0] ?? [];
  const c = sections[1]?.[0];
  if (!a || !b || !c) return false;
  const [ux, uz] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
  const [vx, vz] = [c.at[0] - a.at[0], c.at[1] - a.at[1]];
  return vz * ux - vx * uz < 0;
}

class Drawing {
  readonly layers = new Map<string, Builder>();

  constructor(readonly site: EntrySite) {}

  layer(name: string, uvSets: number): Builder {
    const known = this.layers.get(name);
    if (known) return known;
    const fresh = new Builder(uvSets);
    this.layers.set(name, fresh);
    return fresh;
  }

  sheet(name: string, sections: Section[], lift: number, uv: Uv = plain): void {
    const [first] = sections;
    if (!first || sections.length < 2) return;
    const sample = first[0] ?? { at: [0, 0] as Point, l: 0, s: 0 };
    const builder = this.layer(name, uv(sample).length);
    const start = builder.count;
    for (const section of sections)
      for (const spot of section) {
        const [x, z] = spot.at;
        builder.vertex([x, this.site.height(x, z) + lift, z], up, uv(spot));
      }
    builder.grid(sections.length, first.length, start, faceDown(sections));
  }

  fill(
    name: string,
    ring: Ring,
    holes: Ring[],
    lift: number,
    uv: Uv = plain,
  ): void {
    const { minX, maxX, minZ, maxZ } = ring.box;
    const heights = new Map<string, number>();
    const corner = (i: number, k: number): Corner => {
      const [x, z] = [i * cell, k * cell];
      const key = `${String(i)},${String(k)}`;
      const y = heights.get(key) ?? this.site.height(x, z) + lift;
      heights.set(key, y);
      return [x, y, z];
    };
    const builder = this.layer(name, uv({ at: [0, 0], l: 0, s: 0 }).length);
    const add = (piece: Corner[]) => {
      const first = builder.count;
      for (const [x = 0, y = 0, z = 0] of piece)
        builder.vertex([x, y, z], up, uv({ at: [x, z], l: x, s: z }));
      for (let k = 2; k < piece.length; k++)
        builder.index.push(first, first + k, first + k - 1);
    };
    for (let i = Math.floor(minX / cell); i * cell < maxX; i++)
      for (let k = Math.floor(minZ / cell); k * cell < maxZ; k++) {
        const near = [i * cell, 0, k * cell];
        const far = [(i + 1) * cell, 0, (k + 1) * cell];
        const square = [near, [far[0], 0, near[2]], far, [near[0], 0, far[2]]];
        if (ring.split(square as Corner[]).within.length === 0) continue;
        const [a, b, c, d] = [
          corner(i, k),
          corner(i + 1, k),
          corner(i + 1, k + 1),
          corner(i, k + 1),
        ];
        for (const half of [
          [a, b, c],
          [a, c, d],
        ])
          holes
            .reduce(
              (pieces, hole) => pieces.flatMap((q) => hole.split(q).beyond),
              ring.split(half).within,
            )
            .forEach(add);
      }
  }

  ribbon(name: string, line: Point[], half: number, lift: number): void {
    this.sheet(
      name,
      line.map((at, i) => {
        const [px, pz] = line[i - 1] ?? at;
        const [nx, nz] = line[i + 1] ?? at;
        const size = Math.hypot(nx - px, nz - pz) || 1;
        const [lx, lz] = [(nz - pz) / size, (px - nx) / size];
        return [-half, half].map((l) => ({
          at: [at[0] + lx * l, at[1] + lz * l] as Point,
          l,
          s: i,
        }));
      }),
      lift,
    );
  }
}

function acrossLap(station: Station, laterals: number[]): Section {
  return laterals.map((l) => ({ at: besides(station, l), l, s: station.s }));
}

function acrossRoad(row: Row, offsets: number[], along = row.s): Section {
  return offsets.map((offset) => ({
    at: besides(row, offset),
    l: row.lateral + offset,
    s: along,
  }));
}

function columns(from: number, to: number, count: number): number[] {
  return Array.from(
    { length: count + 1 },
    (_, k) => from + ((to - from) * k) / count,
  );
}

function steps(from: number, to: number, step = 1): number[] {
  return columns(from, to, Math.max(1, Math.round((to - from) / step)));
}

function trackUv(site: EntrySite): Uv {
  return ({ l, s }) => {
    const station = site.station(s);
    return [
      [l / asphaltTile, s / asphaltTile],
      [l - station.line, station.rubber],
      [(l + spaceReach) / (2 * spaceReach), 1 - s / site.track.length],
    ];
  };
}

interface Lines {
  left: Point[];
  right: Point[];
  gore: Point[];
  band: Point[];
  island: Ring;
}

function intoNose(line: Point[], island: Ring): Point[] {
  const [[x, z] = [0, 0], [fromX, fromZ] = [0, 0]] = [...line].reverse();
  const size = Math.hypot(x - fromX, z - fromZ);
  const on = (run: number): Point => [
    x + ((x - fromX) / size) * run,
    z + ((z - fromZ) / size) * run,
  ];
  const meets = steps(0, goreReach, 0.1).find((run) =>
    island.contains(...on(run)),
  );
  return [...line, on((meets ?? goreReach) + goreInto)];
}

function linesOf(site: EntrySite): Lines {
  const { lines, lineGap } = site.road;
  const { lane, nose, track } = wallLines(site);
  const right = eased(
    [
      ...lines.rightLine.slice(0, -1),
      ...wallLine.map(([run, offset]) =>
        besides(site.rowAt(run, "run"), offset),
      ),
      ...[site.end, 5484, 5494].map((s, k) =>
        besides(site.station(s), [11.9, 11.95, 12.1][k] ?? 0),
      ),
    ],
    1,
  );
  const island = new Ring([
    ...lane,
    ...nose.slice(1),
    ...track.slice(1),
    ...steps(joinWall + 1, deckEnd).map((s) =>
      besides(site.station(s), site.wallAt(s) + behindWall),
    ),
  ]);
  const tip = lines.goreLine[0] ?? [0, 0];
  const band = [tip];
  for (const s of steps(site.lap(...tip).s + 0.5, joinWall, 0.5)) {
    const at = site.station(s);
    const spot = besides(at, at.half + bandWide);
    const [x, z] = band[band.length - 1] ?? tip;
    const onward = (spot[1] - z) * at.lx - (spot[0] - x) * at.lz;
    if (onward > bandStep) band.push(spot);
    if (island.contains(...spot)) break;
  }
  return {
    left: eased(
      [
        ...lines.leadLine,
        ...lines.leftLine.slice(1, -joinRows),
        besides(site.station(lineJoin[0]), lineJoin[1]),
      ],
      1,
    ),
    right: right.slice(right.findIndex((at) => site.lap(...at).s > lineGap[1])),
    gore: intoNose(eased(lines.goreLine, 1), island),
    band,
    island,
  };
}

function bandEdge(site: EntrySite, row: Row, lines: Lines): number {
  const line = Math.min(row.left, site.strike(row, lines.left));
  const [a, b, c, d] = bandShut;
  const run = row.run + mouthRun;
  const shut = Math.max(
    0,
    Math.min(1, (run - a) / (b - a), (d - run) / (d - c)),
  );
  return line + (row.left - line) * shut * shut * (3 - 2 * shut);
}

function approach(draw: Drawing, lines: Lines): void {
  const { site } = draw;
  const [from] = site.road.lineGap;
  const first = site.rows[0];
  if (!first) return;
  const edge = (station: Station) =>
    station.s <= from
      ? station.half
      : Math.max(station.half, site.strike(station, lines.left));
  const stations = steps(freshFrom, first.s - 1).map((s) => site.station(s));
  const mouth = site.strike(first, lines.left);
  draw.sheet(
    "road",
    [
      ...stations.map((at) =>
        acrossLap(at, columns(at.half - overTrack, edge(at), 1)),
      ),
      acrossRoad(first, [first.right, mouth]),
    ],
    0,
    trackUv(site),
  );
  draw.sheet(
    "pit red line",
    [
      ...stations.map((at) =>
        acrossLap(at, [edge(at), site.wallAt(at.s) + underWall]),
      ),
      acrossRoad(first, [mouth, first.left + underWall]),
    ],
    redLift,
  );
}

function pavedRoad(draw: Drawing, lines: Lines): void {
  const { site } = draw;
  const { rows } = site;
  const last = rows[rows.length - 1];
  if (!last) return;
  const limit = site.rowAt(site.track.pitLane.limitStart ?? last.s);
  const across = (row: Row, left: number, along?: number) => {
    const line = -site.strike(row, lines.right, -1);
    const right = Number.isFinite(line) ? Math.max(row.right, line) : row.right;
    return acrossRoad(row, columns(right, left, 6), along);
  };
  const split = rows.findIndex(({ run }) => run > darkUntil - 1);
  draw.sheet(
    "road",
    rows
      .slice(0, split + 1)
      .map((row) => across(row, bandEdge(site, row, lines))),
    0,
    trackUv(site),
  );
  const beyond = {
    ...last,
    x: last.x - last.lz * roadOverlap,
    z: last.z + last.lx * roadOverlap,
    run: last.run + roadOverlap,
  };
  const along = (row: Row) => last.s - (last.run - row.run);
  draw.sheet(
    "pit lane",
    [...rows.slice(split).filter(({ s }) => s < limit.s - 0.05), limit].map(
      (row) => across(row, bandEdge(site, row, lines), along(row)),
    ),
    laneLift,
    paved,
  );
  draw.sheet(
    "pit lane",
    [limit, ...rows.filter(({ s }) => s > limit.s + 0.05), beyond].map((row) =>
      across(row, row.left + underWall, along(row)),
    ),
    laneLift,
    paved,
  );
}

function leftBand(draw: Drawing, lines: Lines): void {
  const { site } = draw;
  const end = site.track.pitLane.limitStart ?? site.end;
  const strip = (rows: Row[], name: string, near: number, far = Infinity) => {
    draw.sheet(
      name,
      rows.map((row) => {
        const edge = bandEdge(site, row, lines);
        return acrossRoad(row, [
          edge + near,
          Math.min(row.left + underWall, edge + far),
        ]);
      }),
      redLift,
    );
  };
  const between = (from: number, to: number) => [
    site.rowAt(from),
    ...site.rows.filter(({ s }) => s > from + 0.05 && s < to - 0.05),
    site.rowAt(to),
  ];
  const first = site.rows[0]?.s ?? 0;
  strip(between(first, adFrom), "pit red line", 0);
  strip(between(adFrom, adTo), "pit red line", 0, adStrip);
  strip(between(adFrom, adTo), "band", adStrip);
  strip(between(adTo, end), "pit red line", 0);
}

function gore(draw: Drawing, lines: Lines): void {
  const { site } = draw;
  const { band, island, right } = lines;
  const field = new Ring([...lines.gore, ...[...band].reverse()]);
  const join = site.station(joinWall);
  const walled = site.rows.filter((row) => row.walled);
  const [lane] = walled;
  if (!lane) return;
  const white = (row: Row) => Math.max(row.right, -site.strike(row, right, -1));
  const until = right.findIndex(
    (at) => (site.beside(...at)?.row.run ?? 0) >= lane.run,
  );
  const shut =
    site.road.lapWall.find(([s]) => s > site.corner.to - 1)?.[0] ?? 0;
  const red = new Ring([
    ...right.slice(0, until),
    besides(lane, white(lane)),
    besides(lane, lane.right - underWall),
    ...steps(shut, joinWall).map((s) =>
      besides(site.station(s), site.wallAt(s) + midIsland),
    ),
    besides(join, join.half - overTrack),
    ...steps(site.road.lineGap[1], joinWall, 0.5)
      .reverse()
      .slice(1)
      .map((s) => {
        const at = site.station(s);
        return besides(at, at.half - overTrack);
      }),
  ]);
  draw.fill("field", field, [island], redLift);
  draw.fill("pit red line", red, [field, island], redLift);
  draw.fill("pit apron", island, [], islandLift, ({ l, s }) => [
    [l / asphaltTile, s / asphaltTile],
    [100, 0],
  ]);
  draw.sheet(
    "pit red line",
    walled.map((row) => acrossRoad(row, [row.right, white(row)])),
    redLift,
  );
}

function framed(row: Row, run: number, offset: number): Point {
  const [x, z] = besides(row, offset);
  return [x - row.lz * run, z + row.lx * run];
}

function straightLine(from: Point, to: Point): Point[] {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return steps(0, 1, 1 / Math.max(2, Math.ceil(long))).map((t) => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
  ]);
}

function whiteLines(draw: Drawing, lines: Lines): void {
  const { site } = draw;
  const first = site.rows[0];
  if (!first) return;
  const paint = (line: Point[], half = lineHalf, lift = lineLift) => {
    draw.ribbon("pit lines", line, half, lift);
  };
  paint(lines.left);
  paint(lines.right);
  paint(lines.gore);
  paint(lines.band);
  const [r0, o0, r1, o1] = mouthLine;
  paint(straightLine(framed(first, r0, o0), framed(first, r1, o1)));
  for (const [a, from, b, to] of crossLines)
    paint(
      straightLine(
        besides(site.rowAt(a, "run"), from),
        besides(site.rowAt(b, "run"), to),
      ),
    );
  const dashes = eased(site.road.lines.dashes, 0.1);
  const long = Math.round(dashLong * 10);
  for (let k = 0; k + long < dashes.length; k += dashEvery * 10)
    paint([dashes[k], dashes[k + long]] as Point[], dashHalf);
  for (const [from, to] of patches)
    draw.sheet(
      "pit lines",
      steps(from, to).map((run) => {
        const s = first.s + run;
        const at = site.station(s);
        const edge =
          s < site.road.lineGap[0] ? at.half : site.strike(at, lines.left);
        return acrossLap(at, [edge, site.wallAt(s)]);
      }),
      patchLift,
    );
}

function yellowPatch(draw: Drawing): void {
  const { from, to, near, far } = yellow;
  draw.sheet(
    "pit box lines",
    steps(from, to).map((s) => {
      const at = draw.site.station(s);
      return acrossLap(at, [at.half + near, at.half + far]);
    }),
    patchLift,
  );
}

function word(
  draw: Drawing,
  at: (across: number, rise: number) => Point,
  row: number,
  from = wordInset,
): void {
  const top = row / wordRows + wordInset;
  const bottom = (row + 1) / wordRows - wordInset;
  const end = wordEnds[row] ?? 1;
  draw.sheet(
    "runoff words",
    columns(0, 1, 24).map((share) =>
      columns(1, 0, 6).map((rise) => ({
        at: at(share, rise),
        l: from + (end - from) * share,
        s: bottom + (top - bottom) * rise,
      })),
    ),
    wordLift,
    ({ l, s }) => [[l, s]],
  );
}

function lettering(draw: Drawing, { left }: Lines): void {
  const { site } = draw;
  for (const { run, across, tall, wide, row, from } of goreWords) {
    const at = site.rowAt(run, "run");
    word(
      draw,
      (share, rise) => framed(at, rise * tall, across + (0.5 - share) * wide),
      row,
      from,
    );
  }
  const { from, to, low, high, row } = bandWord;
  word(
    draw,
    (share, rise) => {
      const at = site.rowAt(from + (to - from) * share);
      return besides(at, site.strike(at, left) + low + (high - low) * rise);
    },
    row,
  );
}

function ringOf(site: EntrySite): Point[] {
  const last = site.rows[site.rows.length - 1];
  const track = steps(freshFrom, joinWall).map((s) => {
    const at = site.station(s);
    return besides(at, at.half);
  });
  const wall = steps(joinWall, site.end).map((s) =>
    besides(site.station(s), site.wallAt(s) + 0.4),
  );
  const left = [...site.rows]
    .reverse()
    .map((row) => besides(row, row.left + 0.25));
  const back = steps(freshFrom, (site.rows[0]?.s ?? 0) - 0.5)
    .reverse()
    .map((s) => besides(site.station(s), site.wallAt(s) + 0.25));
  if (!last) return [];
  return [...track, ...wall, ...left, ...back];
}

function movedSigns(site: EntrySite, geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const limit = site.track.pitLane.limitStart ?? joinWall;
  for (const { from, to } of signs) {
    const [s = 0, lateral = 0] = from;
    const [end = 0, across = 0] = to;
    const old = site.station(s);
    const fresh = site.station(end > 0 ? end : limit);
    const [x, z] = besides(old, lateral);
    const [nx, nz] = besides(fresh, across);
    const drop = (at: Station, l: number) => at.y + (at.camber ?? 0) * l;
    for (let v = 0; v < position.count; v++) {
      const [dx, dz] = [position.getX(v) - x, position.getZ(v) - z];
      if (Math.hypot(dx, dz) > signReach) continue;
      const out = dx * old.lx + dz * old.lz;
      const on = dz * old.lx - dx * old.lz;
      position.setXYZ(
        v,
        nx + fresh.lx * out - fresh.lz * on,
        position.getY(v) + drop(fresh, across) - drop(old, lateral),
        nz + fresh.lz * out + fresh.lx * on,
      );
    }
  }
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
}

function fieldPaint(name: string, colour: number, map: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    name: "track field road paint",
    color: new THREE.Color(colour),
    map,
    roughness: 0.82,
  });
  material.userData["layer"] = name;
  return material;
}

function usedPaint(): THREE.Texture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const soft =
        Math.sin((x / size) * Math.PI * 4) * Math.sin((y / size) * Math.PI * 2);
      const grain = hash(x, y);
      const tone = 0.93 + soft * 0.025 + (grain - 0.5) * 0.09;
      const chip = grain > 0.985 ? 0.78 : 1;
      const value = Math.round(Math.min(1, tone * chip) * 255);
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

const paintTile = 2.5;

function painted(scene: THREE.Object3D, draw: Drawing): void {
  const map = usedPaint();
  for (const name of ["field", "band"] as const) {
    const part = draw.layers.get(name)?.part(`entry ${name}`, name);
    if (!part) continue;
    const [set] = part.uvs;
    set?.forEach((v, i) => {
      set[i] = v / paintTile;
    });
    const geometry = emptyGeometry();
    joinPart(geometry, part);
    const mesh = new THREE.Mesh(geometry, fieldPaint(name, paints[name], map));
    mesh.name = `entry_${name}`;
    scene.add(mesh);
    draw.layers.delete(name);
  }
}

export function drawEntryRoad(
  scene: THREE.Object3D,
  list: Station[],
  track: EntryTrack,
): void {
  const road = track.pitLane.entryRoad;
  if (!road) return;
  const site = new EntrySite(road, track, list);
  const draw = new Drawing(site);
  const lines = linesOf(site);
  approach(draw, lines);
  pavedRoad(draw, lines);
  leftBand(draw, lines);
  gore(draw, lines);
  whiteLines(draw, lines);
  yellowPatch(draw);
  lettering(draw, lines);
  const walls = entryWalls(site);
  const ring = new Ring(ringOf(site));
  const meshes = new Map<string, THREE.Mesh>();
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh)
      meshes.set(object.name.replaceAll("_", " "), object as THREE.Mesh);
  });
  for (const [name, mesh] of meshes) {
    if (carved.test(name)) carve(mesh.geometry, ring);
    if (deckPaint.test(name)) carve(mesh.geometry, lines.island);
    const gone = walls.gone[name];
    if (gone) dropFaces(mesh.geometry, gone.corners, gone.at);
    if (/^paddock (signs|steel|white)$/.test(name))
      movedSigns(site, mesh.geometry);
  }
  meshes.get("pit decals")?.removeFromParent();
  painted(scene, draw);
  for (const [name, builder] of [...draw.layers, ...walls.layers]) {
    const mesh = meshes.get(name);
    if (!mesh) throw new Error(`the road model has no ${name}`);
    joinPart(mesh.geometry, builder.part(name, name));
  }
}
