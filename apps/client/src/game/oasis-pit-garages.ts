import { lampGains, type LampSpot } from "./desert-lamps.ts";
import {
  boardTile,
  numberRect,
  seatOfBay,
  boardRect,
  seats,
} from "./garage-tiles.ts";
import { lightHaze } from "./oasis-stands-kit.ts";
import { moduleSpans } from "./oasis-pit-building.ts";
import {
  type Block,
  kinds,
  type PitPlan,
  plan,
  type Span,
} from "./oasis-pit-plan.ts";
import { workshop } from "./oasis-pit-workshop.ts";
import { fasciaPrint } from "./oasis-pit-signs.ts";
import { type PitSide, teamColour } from "./street-pit.ts";
import { frontFace, frontKinds, garageBay } from "./street-venue.ts";
import {
  Builder,
  place,
  sided,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";

const { storeys: level, facade } = plan;
const pitLightEvery = 7;
const pitLightReach = 26;

interface Opening extends Span {
  bay: number | null;
}

export function garageSide(pit: PitPlan): PitSide & {
  end: number;
  depth: number;
  height: number;
} {
  const lane = pit.site.track.pitLane;
  const from = lane.garageStart;
  const bay = lane.baySpacing;
  const to = from + (pit.bays.length || 1) * bay;
  return {
    sign: pit.sign,
    from,
    to,
    front: pit.front,
    bay,
    wall: lane.pitWall,
    end: to,
    depth: plan.depth,
    height: level.rear,
  };
}

function openings(pit: PitPlan): Opening[] {
  const out: Opening[] = pit.bays.map((bay) => ({ ...bay, bay: bay.index }));
  for (const span of moduleSpans(pit)) {
    const taken = out
      .filter((o) => o.u1 > span.u0 && o.u0 < span.u1)
      .sort((a, b) => a.u0 - b.u0);
    const gaps: Span[] = [];
    let from = span.u0;
    for (const o of taken) {
      if (o.u0 > from + 1) gaps.push({ u0: from, u1: o.u0 });
      from = Math.max(from, o.u1);
    }
    if (span.u1 > from + 1) gaps.push({ u0: from, u1: span.u1 });
    for (const gap of gaps) {
      const count = Math.round((gap.u1 - gap.u0) / facade.door);
      if (count < 1) {
        out.push({ ...gap, bay: -1 });
        continue;
      }
      for (let k = 0; k < count; k++)
        out.push({
          u0: gap.u0 + ((gap.u1 - gap.u0) * k) / count,
          u1: gap.u0 + ((gap.u1 - gap.u0) * (k + 1)) / count,
          bay: null,
        });
    }
  }
  return out.sort((a, b) => a.u0 - b.u0);
}

function column(block: Block, u: number) {
  const half = facade.column / 2;
  block.box(
    [u - half, u + half],
    [0, facade.column],
    [0, level.door],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [u - half - 0.08, u + half + 0.08],
    [-0.08, facade.column + 0.08],
    [level.door - 0.4, level.door - 0.05],
    "capRed",
  );
  block.box(
    [u - half - 0.05, u + half + 0.05],
    [-0.05, facade.column + 0.05],
    [0, 0.25],
    "sandstoneShade",
    kinds.stone,
  );
  block.box(
    [u - 0.95, u + 0.95],
    [facade.column, 12.0],
    [0, 6.4],
    "sandstoneShade",
    kinds.stone,
  );
}

function shutter(block: Block, { u0, u1 }: Span) {
  const a = u0 + facade.column / 2;
  const b = u1 - facade.column / 2;
  block.box([a, b], [0.42, 0.5], [0, level.door], "shutter", kinds.metal);
  for (let h = 0.35; h < level.door - 0.2; h += 0.42)
    block.box([a, b], [0.38, 0.42], [h, h + 0.04], "steel", kinds.metal);
  for (let u = a + 0.5; u + 0.6 < b; u += 0.85)
    block.box(
      [u, u + 0.55],
      [0.36, 0.4],
      [2.6, 2.9],
      "shutterWindow",
      kinds.glass,
    );
  block.box(
    [a, b],
    [0.3, 0.52],
    [level.door - 0.55, level.door],
    "steel",
    kinds.metal,
  );
}

function fascia(block: Block, span: Span, haze: Builder) {
  const { u0, u1 } = span;
  block.box(
    [u0, u1],
    [-0.28, facade.column + 0.1],
    [level.door, level.fascia],
    "cream",
    kinds.stone,
  );
  block.box(
    [u0, u1],
    [-0.34, -0.26],
    [level.door + 0.08, level.door + 0.2],
    "capRed",
  );
  block.box(
    [u0, u1],
    [-0.36, -0.26],
    [level.fascia - 0.12, level.fascia],
    "white",
  );
  for (let u = u0 + facade.lamp / 2; u < u1; u += facade.lamp) {
    lightHaze(haze, block.at(u, -1.02, level.fascia - 0.527), 2.36, 0.44, 0.62);
    block.beam(
      [u, -0.28, level.fascia - 0.55],
      [u, -1.0, level.fascia - 0.3],
      0.08,
      "steel",
      kinds.metal,
    );
    block.box(
      [u - 0.24, u + 0.24],
      [-1.22, -0.82],
      [level.fascia - 0.48, level.fascia - 0.26],
      "steel",
      kinds.metal,
    );
    block.box(
      [u - 0.2, u + 0.2],
      [-1.18, -0.86],
      [level.fascia - 0.52, level.fascia - 0.47],
      "lamp",
    );
  }
}

function plainDoor(block: Block, o: Opening) {
  if (o.bay === -1) {
    block.box(
      [o.u0, o.u1],
      [0, 0.9],
      [0, level.door],
      "sandstone",
      kinds.stone,
    );
    return;
  }
  shutter(block, o);
  const middle = (o.u0 + o.u1) / 2;
  block.box(
    [middle - 0.4, middle + 0.4],
    [-0.33, -0.28],
    [level.door + 0.1, level.cap + 0.13],
    "plaque",
  );
}

function timingRack(block: Block, u: number, z: number) {
  for (const side of [-1, 1]) {
    const x = u + side * 0.57;
    block.beam([x, z, 5.85], [x, z, 3.68], 0.048, "steel", kinds.metal);
    block.box(
      [x - 0.55, x + 0.55],
      [z - 0.06, z + 0.08],
      [3.13, 3.8],
      "doorDark",
      kinds.metal,
    );
    block.box(
      [x - 0.515, x + 0.515],
      [z - 0.072, z - 0.06],
      [3.17, 3.76],
      "screen",
    );
    for (let i = 0; i < 5; i++) {
      const y = 3.24 + i * 0.1;
      const s = Math.sin(u * 7 + i * 3 + side);
      block.box(
        [x - 0.44, x + 0.12 + s * 0.27],
        [z - 0.079, z - 0.07],
        [y, y + 0.03],
        i === 4 ? "lamp" : "white",
      );
      block.box(
        [x + 0.33, x + 0.48],
        [z - 0.079, z - 0.07],
        [y, y + 0.03],
        s > 0 ? "pitGreen" : "capRed",
      );
    }
  }
  for (const x of [u - 0.22, u + 0.22])
    block.beam([x, z, 5.82], [x, 9.1, 5.82], 0.09, "steel", kinds.metal);
  for (let w = z; w <= 9.1; w += 0.63)
    block.beam(
      [u - 0.21, w, 5.78],
      [u + 0.21, w, 5.78],
      0.042,
      "rail",
      kinds.metal,
    );
  for (const x of [u - 0.1, u + 0.12])
    block.beam([x, z, 5.81], [x, 9.1, 5.81], 0.049, "doorDark");
}

function bayFittings(block: Block, { u0, u1 }: Span) {
  const wall = u0 + 1.15;
  timingRack(block, wall + 1.71, 3.2);
  for (const u of [wall, u1 - 1.15])
    block.box(
      [u - 0.05, u + 0.05],
      [0.18, 0.29],
      [0.14, level.door - 0.45],
      "rail",
      kinds.metal,
    );
  block.box(
    [wall, u1 - 1.15],
    [0.32, 0.71],
    [level.door - 0.42, level.door - 0.29],
    "shutter",
    kinds.metal,
  );
  for (const u of [wall + 0.48, u1 - 1.63]) {
    block.beam([u, 0.8, 5.7], [u, 11.65, 5.7], 0.12, "rail", kinds.metal);
    for (const depth of [2.3, 8.3])
      block.beam([u, depth, 5.7], [u, depth, 6.37], 0.05, "steel", kinds.metal);
  }
  for (const depth of [3.2, 9.1])
    block.beam(
      [wall + 0.22, depth, 5.84],
      [u1 - 1.37, depth, 5.84],
      0.1,
      "rail",
      kinds.metal,
    );
  block.box(
    [wall + 0.05, wall + 0.78],
    [8.6, 10.18],
    [0.12, 1.02],
    "doorDark",
    kinds.metal,
  );
  block.box(
    [wall + 0.03, wall + 0.83],
    [8.54, 10.24],
    [1.01, 1.08],
    "steel",
    kinds.metal,
  );
  for (const h of [0.32, 0.55, 0.77])
    block.box(
      [wall + 0.78, wall + 0.82],
      [8.81, 9.97],
      [h, h + 0.045],
      "rail",
      kinds.metal,
    );
}

function teamDoor(
  pit: PitPlan,
  bay: number,
  parts: { garage: Builder; interior: Builder },
) {
  const { site } = pit;
  const side = garageSide(pit);
  const at = (s: number) =>
    sided(stationAt(site.list, site.length, wrap(s, site.length)), pit.sign);
  const s0 = side.from + bay * side.bay;
  const s1 = s0 + side.bay;
  garageBay(site.list, site.length, side, bay, parts, false);
  const middle = (s0 + s1) / 2;
  frontFace(parts.garage, at, {
    from: middle - 0.4,
    to: middle + 0.4,
    lateral: pit.front - 0.31,
    low: level.door + 0.1,
    high: level.cap + 0.13,
    kind: frontKinds.number,
    rect: numberRect(bay + 1),
  });
  const seat = seatOfBay(bay);
  if (!seat) return;
  const [wide, tall] = boardTile;
  const high = level.door - 0.08;
  const low = high - ((side.bay - 2.6) * tall) / wide;
  const span = { from: s0 + 1.3, to: s1 - 1.3, lateral: pit.front - 0.12 };
  frontFace(parts.garage, at, {
    ...span,
    low,
    high,
    kind: frontKinds.board,
    rect: boardRect(seat.team.index * seats + seat.seat),
  });
  frontFace(parts.garage, at, {
    ...span,
    low: low - 0.1,
    high: low,
    kind: frontKinds.team,
    colour: teamColour(bay),
  });
}

function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.u0 - b.u0)) {
    const last = out[out.length - 1];
    if (last && span.u0 <= last.u1 + 0.01) last.u1 = Math.max(last.u1, span.u1);
    else out.push({ u0: span.u0, u1: span.u1 });
  }
  return out;
}

export function garageParts(
  pit: PitPlan,
  mesh: Builder,
  parts: {
    garage: Builder;
    interior: Builder;
    signage: Builder;
    haze: Builder;
  },
) {
  const block = pit.block(mesh);
  const all = openings(pit);
  const edges = new Set<number>();
  for (const o of all) {
    edges.add(Math.round(o.u0 * 100) / 100);
    edges.add(Math.round(o.u1 * 100) / 100);
  }
  for (const u of edges) column(block, u);
  const signs = pit.block(parts.signage);
  for (const span of merged([...moduleSpans(pit), ...all])) {
    fascia(block, span, parts.haze);
    fasciaPrint(signs, span);
  }
  for (const o of all) {
    if (o.bay === null || o.bay < 0) {
      plainDoor(block, o);
      continue;
    }
    if (!seatOfBay(o.bay)) shutter(block, o);
    else {
      bayFittings(block, o);
      workshop(block, signs, (o.u0 + o.u1) / 2, o.bay);
    }
    teamDoor(pit, o.bay, parts);
  }
}

export function pitLamps(pit: PitPlan): LampSpot[] {
  const { site } = pit;
  const spans = moduleSpans(pit);
  const first = spans[0]?.u0 ?? 0;
  const last = spans[spans.length - 1]?.u1 ?? 0;
  const block = pit.block(new Builder(1));
  const out: LampSpot[] = [];
  for (let u = first + 3; u < last; u += pitLightEvery) {
    const head = block.at(u, -1.0, level.fascia - 0.5);
    const station = nearestStation(site.list, head);
    if (!station) continue;
    out.push({
      head,
      aim: place(station, pit.sign * site.track.pitLane.fastLane, 0),
      gain: lampGains.pit,
      reach: pitLightReach,
    });
  }
  return out;
}

function nearestStation(list: Station[], p: number[]): Station | undefined {
  let best: Station | undefined;
  let gap = Infinity;
  for (const station of list) {
    const d = Math.hypot(station.x - (p[0] ?? 0), station.z - (p[2] ?? 0));
    if (d < gap) {
      gap = d;
      best = station;
    }
  }
  return best;
}
