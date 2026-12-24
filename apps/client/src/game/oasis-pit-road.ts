import { lane } from "./oasis-pit-kit.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pitSign, spanRows } from "./street-layout.ts";
import {
  Builder,
  type Part,
  place,
  type Station,
  up,
  wrap,
} from "./training-layout.ts";

const { road, platform } = lane;
export const groundKinds = {
  asphalt: 0,
  concrete: 1,
  drain: 2,
  white: 3,
  red: 4,
  hatch: 5,
  patch: 6,
  yellow: 7,
};
const lift = 0.021;
const lineLift = 0.0245;
const gapLift = 0.009;
const startLift = 0.026;
const tile = 2;
const step = 1;
const wallThin = 0.4;
const wallBody = 0.45;
const edgeLap = 0.02;
const seamLap = 0.06;
const seamReach = 0.2;
const dotLap = 0.03;

type Span = [number, number] | null;
type Edges = (s: number) => Span;

export interface PitGround {
  site: OasisSite;
  sign: number;
  lane: Edges;
  deck: (s: number) => number;
  within: (s: number, from: number, to: number) => boolean;
  floor: (
    from: number,
    to: number,
    span: Edges,
    kind: number,
    height?: number,
  ) => void;
}

interface SolidStrip {
  pitWallDeck: number;
  deckStart: number;
  deckEnd: number;
  deckRamp: number;
}

function ease(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function follow(site: OasisSite, rows: number[][]): (s: number) => number[] {
  const start = rows[0]?.[0] ?? 0;
  const from = (s: number) => wrap(s - start, site.length);
  return (s) => {
    const u = from(s);
    const next = rows.findIndex(([at = 0]) => from(at) > u);
    if (next < 1) return [];
    const [s0 = 0, ...a] = rows[next - 1] ?? [];
    const [s1 = 0, ...b] = rows[next] ?? [];
    const t = (u - from(s0)) / (from(s1) - from(s0));
    return a.map((v, k) => v + ((b[k] ?? v) - v) * t);
  };
}

function roadEdges(site: OasisSite): Edges {
  const at = follow(site, road.edges);
  return (s) => {
    const [left, right] = at(s);
    return left === undefined || right === undefined ? null : [left, right];
  };
}

function solidEdge(site: OasisSite): (s: number) => number {
  const pit = site.track.pitLane as typeof site.track.pitLane & SolidStrip;
  const { length } = site;
  const thin = pit.pitWall + wallThin;
  return (s) => {
    const into = wrap(s - pit.deckStart, length);
    const left = wrap(pit.deckEnd - s, length);
    if (into > wrap(pit.deckEnd - pit.deckStart, length)) return thin;
    const grown = ease(Math.min(into, left) / pit.deckRamp);
    return thin + (pit.pitWallDeck - wallThin) * grown;
  };
}

export function pitGround(site: OasisSite, mesh: Builder): PitGround {
  const sign = pitSign(site.track);
  const flush = (
    rows: [Station, number, number][],
    kind: number,
    h: number,
  ) => {
    if (rows.length < 2) return;
    const first = mesh.count;
    for (const [station, a, b] of rows)
      for (const l of sign > 0 ? [a, b] : [b, a])
        mesh.vertex(place(station, sign * l, h), up, [
          [l / tile, station.s / tile],
          [kind, 0],
        ]);
    mesh.grid(rows.length, 2, first);
  };
  return {
    site,
    sign,
    lane: roadEdges(site),
    deck: solidEdge(site),
    within: (s, from, to) =>
      wrap(s - from, site.length) <= wrap(to - from, site.length),
    floor(from, to, span, kind, height = lift) {
      const run = wrap(to - from, site.length);
      let rows: [Station, number, number][] = [];
      for (const station of spanRows(site.list, site.length, from, run, step)) {
        const found = span(station.s);
        if (found && found[1] - found[0] > 0.01) {
          rows.push([station, ...found]);
          continue;
        }
        flush(rows, kind, height);
        rows = [];
      }
      flush(rows, kind, height);
    },
  };
}

function surfaces(ground: PitGround) {
  const { site, lane: edges, deck, floor } = ground;
  const pit = site.track.pitLane;
  const [from, to] = road.concrete as [number, number];
  const cut = (s: number) => site.edges(s);
  const left: Edges = (s) => {
    const all = cut(s);
    const own = edges(s);
    return all && own ? [all[0], Math.max(all[0], own[0])] : null;
  };
  const barrier = follow(site, road.barrier);
  const [tip = pit.exit] = road.apex.at(-1) ?? [];
  const right: Edges = (s) => {
    const all = cut(s);
    const own = edges(s);
    if (!all || !own) return null;
    const far = ground.within(s, pit.wallEnd, tip)
      ? (barrier(s)[0] ?? all[1])
      : all[1];
    return [Math.min(own[1], far), far];
  };
  const middle: Edges = (s) => {
    const all = cut(s);
    const own = edges(s);
    return all && own
      ? [Math.max(all[0], own[0]), Math.min(own[1], all[1])]
      : null;
  };
  const { asphalt, concrete, drain } = groundKinds;
  floor(pit.entry, pit.exit, middle, asphalt);
  floor(pit.entry, pit.wallStart, left, asphalt);
  floor(pit.wallStart, pit.wallEnd, left, concrete);
  floor(pit.wallEnd, pit.exit, left, asphalt);
  floor(pit.entry, from, right, asphalt);
  floor(from, to, right, concrete);
  floor(tip, pit.exit, right, asphalt);
  apex(ground);
  const [near, far] = platform.drain as [number, number];
  floor(
    platform.from,
    platform.to,
    (s) => [deck(s) + near, deck(s) + far],
    drain,
    lineLift,
  );
}

function apex(ground: PitGround) {
  const { site, lane: edges, floor } = ground;
  const { asphalt, patch, white } = groundKinds;
  const rim = follow(site, road.apex);
  const barrier = follow(site, road.barrier);
  const [first = [], corner = []] = road.apex;
  const last = road.apex.at(-1) ?? [];
  const [from = 0, turn = 0, to = 0] = [first[0], corner[0], last[0]];
  const inside: Edges = (s) => {
    const own = edges(s);
    const [far] = rim(s);
    return own && far !== undefined
      ? [own[1] + road.line, far - road.line]
      : null;
  };
  const edge: Edges = (s) => {
    const own = edges(s);
    const [far] = rim(s);
    return own && far !== undefined
      ? [Math.max(own[1], far - road.line), far]
      : null;
  };
  const beyond: Edges = (s) => {
    const own = edges(s);
    const [far] = barrier(s);
    return own && far !== undefined ? [rim(s)[0] ?? own[1], far] : null;
  };
  floor(from, to, inside, patch, lineLift);
  floor(from, to, edge, white, lineLift);
  floor(turn, to, beyond, asphalt);
}

function wedge(ground: PitGround) {
  const { site, lane: edges, floor, within } = ground;
  const pit = site.track.pitLane;
  const { white, red } = groundKinds;
  const { from, to, tip, stripes } = road.wedge;
  const rims = [0, ...stripes, Infinity];
  const frame = (s: number) => {
    const own = edges(s);
    if (!own) return null;
    const track = site.at(s).half + edgeLap;
    const middle = (track + own[0]) / 2;
    const walled = within(s, pit.wallStart, pit.wallEnd);
    return {
      track,
      lane: own[0],
      near: walled ? Math.min(middle, pit.pitWall) : middle,
      far: walled ? pit.pitWall + wallBody : middle,
    };
  };
  for (let k = 0; k + 1 < rims.length; k++) {
    const [low = 0, high = 0] = [rims[k], rims[k + 1]];
    const beside: Edges = (s) => {
      const f = frame(s);
      return f
        ? [
            f.track + low,
            Math.max(f.track + low, Math.min(f.track + high, f.near)),
          ]
        : null;
    };
    const along: Edges = (s) => {
      const f = frame(s);
      if (!f) return null;
      const end = f.lane - Math.max(low, road.line);
      return [Math.min(end, Math.max(f.lane - high, f.far)), end];
    };
    const kind = k % 2 === 0 ? white : red;
    const parts: [number, number, Edges][] = [
      [from, tip, beside],
      [from, platform.from, along],
      [platform.to, tip, along],
    ];
    for (const [start, end, span] of parts)
      floor(start, end, span, kind, lineLift);
  }
  floor(
    tip,
    to,
    (s) => {
      const f = frame(s);
      return f ? [f.track, f.lane - road.line] : null;
    },
    white,
    lineLift,
  );
}

function practiceStarts({ site, floor }: PitGround) {
  const { rows, bar, leg, warn, warnFrom, warnWide } = road.starts;
  const { white, yellow } = groundKinds;
  const barrier = follow(site, road.barrier);
  for (const [s = 0, near = 0, far = 0] of rows) {
    floor(s - bar, s, () => [near, far], white, lineLift);
    floor(s - bar - leg, s - bar, () => [far - bar, far], white, lineLift);
    floor(
      s + warn - warnWide,
      s + warn,
      (at) => [warnFrom, barrier(at)[0] ?? warnFrom],
      yellow,
      startLift,
    );
  }
}

function lines(ground: PitGround) {
  const { site, lane: edges, floor } = ground;
  const pit = site.track.pitLane;
  const { white } = groundKinds;
  const [from] = road.concrete as [number, number];
  const inner: Edges = (s) => {
    const own = edges(s);
    const edge = site.at(s).half + edgeLap;
    return own && own[0] - road.line > edge
      ? [own[0] - road.line, own[0]]
      : null;
  };
  const outer: Edges = (s) => {
    const own = edges(s);
    return own && own[1] - own[0] > 1 ? [own[1], own[1] + road.line] : null;
  };
  floor(pit.entry, pit.exit, inner, white, lineLift);
  floor(pit.entry, from, outer, white, lineLift);
  floor(lane.carpet.end, pit.exit, outer, white, lineLift);
  const front = (pit as typeof pit & { garageFront: number }).garageFront;
  floor(
    pit.garageStart - road.garageRun,
    pit.garageEnd + road.garageRun,
    () => [front - road.garageLine, front - road.garageLine + road.dash],
    white,
    lineLift,
  );
  for (const [at = 0, wide = 0] of road.across)
    floor(at, at + wide, edges, white, lineLift);
}

export function pitRoad(ground: PitGround) {
  surfaces(ground);
  wedge(ground);
  lines(ground);
  practiceStarts(ground);
}

function exitLine({ site, floor }: PitGround) {
  const at = follow(site, road.blend);
  const [from = 0] = road.blend[0] ?? [];
  const [merge = 0, wide = 0] = road.merge;
  const { white } = groundKinds;
  const half = road.line / 2;
  floor(
    from,
    merge,
    (s) => {
      const [l] = at(s);
      return l === undefined ? null : [l - half, l + half];
    },
    white,
    gapLift,
  );
  floor(
    merge,
    merge + wide,
    (s) => [-site.at(s).half, site.at(s).half],
    white,
    gapLift,
  );
}

export function edgePaint(site: OasisSite): Part {
  const mesh = new Builder(2);
  const ground = pitGround(site, mesh);
  const { floor } = ground;
  exitLine(ground);
  floor(
    road.wedge.from,
    road.wedge.to,
    (s) => {
      const { half } = site.at(s);
      return [half - seamLap, half + seamReach];
    },
    groundKinds.white,
    gapLift,
  );
  for (const [start = 0, end = 0] of road.dots)
    for (let u = 0; u < wrap(end - start, site.length); u += road.dotEvery)
      floor(
        start + u + road.dotRun,
        start + u + road.dotEvery,
        (s) => {
          const { half } = site.at(s);
          return [half - road.dotCover, half + dotLap];
        },
        groundKinds.asphalt,
        gapLift,
      );
  return mesh.part("pit edge paint", "track oasis lane asphalt");
}

export function pitRoadPart(mesh: Builder): Part {
  return mesh.part("pit lane", "track oasis lane asphalt");
}
