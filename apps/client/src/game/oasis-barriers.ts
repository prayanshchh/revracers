import { hungPart, loosePart } from "./hung-print.ts";
import { pads } from "./oasis-aprons.ts";
import { craneMeshes, craneSolid } from "./crane-kit.ts";
import { fieldEquipment } from "./oasis-trackside.ts";
import { parkCrane } from "./trackside-props.ts";
import { wallBlocks } from "./barrier-blocks.ts";
import { drifts, footDrift } from "./barrier-drift.ts";
import { marksOf, placeSeed, roll, walker } from "./barrier-kit.ts";
import { type Hit, wallHits } from "./wall-hits.ts";
import { railBeams, type RailParts, railPost } from "./rail-beams.ts";
import { cageFence, type CageParts, newCage } from "./cage-fence.ts";
import plan from "../../../../content/tracks/pearl-oasis/barriers.json";
import layout from "../../../../content/tracks/pearl-oasis/textures/boards/boards.json";
import type { OasisSite } from "./oasis-site.ts";
import {
  beam,
  facing,
  spanRows,
  straights,
  wallAt,
  wordFit,
} from "./street-layout.ts";
import { firstTeamBay, teamOfBay } from "./street-pit.ts";
import {
  box,
  Builder,
  closedRows,
  gantryFrame,
  lamps,
  type Part,
  place,
  roadEdge,
  type Station,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";

type Run = OasisSite["runs"][number];
type Side = "left" | "right";

interface Span {
  from: number;
  to: number;
  design: string;
}

interface Face {
  standoff: number;
  lid: number;
  hidden?: boolean;
}

const boardLength = 8;
const stationGap = 2;
const wordsPerBoard = 2;
const bannerMargin = 0.012;
const shortWords = ["device red", "watch green"];
const boardLow = 0.16;
const boardHigh = 1.16;
const lidLip = 0.022;
const boardStandoff = 0.035;
const wallFace: Face = { standoff: boardStandoff, lid: boardStandoff + 0.02 };
const railCentres = [0.35, 0.68, 1.01];
const railPostEvery = 4;
const fenceBack = 0.42;
const fenceKnee = 3.55;
const fenceTop = 4.3;
const fenceLean = 0.62;
const fenceFoot = 1.05;
const desertRust = 0.16;
const fencePostEvery = 4.6;
const fenceCables = [0.3, 0.72, 1.14, 1.56, 1.98, 2.4];
const arcFoot = 2.5;
const arcRadius = 1.6;
const arcSweep = 1.25;
const arcSteps = 6;
const pitWallThick = 0.6;
const pitWallHigh = 1.1;
const pitWallSeams = [0.36, 0.68];
const gateWide = 1.4;
const gateTall = 2.05;
const bridgeClear = 5.9;
const bridgeBanner = 2.1;
const bridgeDepth = 0.9;
const bridgeReach = 24;
const legSize = 0.62;
const legFoot = 1.8;
const trussTall = 0.62;
const trussPanel = 1.2;
const startBeam = 0.9;
const startClear = 6.2;
const startHousing = [1.36, 0.76, 0.12];
const lampHead = [0.22, 0.16, 0.3];
const signWide = 1.25;
const signLow = 0.4;
const signHigh = 1.12;
const signFlare = 0.26;
const screenLift = 2.6;
const tyreDepth = 1.25;
const tyreRadius = 0.3;
const tyreStack = 1.08;
const tyreSides = 8;
const tyresHigh = 4;
const tyreLoose = 0.034;
const tyreRoom = tyreRadius + tyreLoose * 1.6;
const tyreRows = [0.33, 0.885];
const blockLength = 2;
const hutBack = 2.6;
const gateGap = 3;
const padClear = 14;
const craneBack = 6.5;
const hutHalf = [1.1, 1.2, 1.1];
const lightWide = 1.1;
const lightTall = 0.7;

const panelTall = layout.panel[1] ?? 256;
const rowOf = (name: string) => Math.max(0, layout.rows.indexOf(name));
const atlasV = (row: number, rise: number) =>
  (row * layout.row + layout.gutter + (1 - rise) * panelTall) / layout.height;
const fill = (row: number) => [[0.004, atlasV(row, 0.5)]];

function nearest(list: Station[], at: number[]): Station {
  let best = list[0];
  let distance = Infinity;
  for (const station of list) {
    const d = (station.x - (at[0] ?? 0)) ** 2 + (station.z - (at[1] ?? 0)) ** 2;
    if (d < distance) {
      distance = d;
      best = station;
    }
  }
  if (!best) throw new Error("track has no stations");
  return best;
}

const campaigns = [
  "device red",
  "flag navy",
  "watch green",
  "courier yellow",
  "energy blue",
  "crypto navy",
  "cruise navy",
  "hashtag navy",
];

const pitPanels = [
  plan.pitWall,
  "cruise navy",
  "energy blue",
  "watch green",
  "white name",
  "crypto navy",
  "energy blue",
  "hashtag navy",
  "cruise navy",
  plan.pitWall,
  "watch green",
];

function rotation(span: Span, side: Side, start: number, next: string): Span[] {
  if (span.design === "none" || span.design === "painted blocks") return [span];
  const count = Math.max(
    1,
    Math.round((span.to - span.from) / (side === "left" ? 58 : 47)),
  );
  const spanSize = (span.to - span.from) / count;
  let last = span.design;
  return Array.from({ length: count }, (_, i) => {
    const index =
      (start * 5 + i * 3 + (side === "left" ? 0 : 4)) % campaigns.length;
    if (i) {
      let pick = index;
      while (
        campaigns[pick] === last ||
        (i === count - 1 && campaigns[pick] === next)
      )
        pick = (pick + 1) % campaigns.length;
      last = campaigns[pick] ?? span.design;
    }
    return {
      from: span.from + i * spanSize,
      to: span.from + (i + 1) * spanSize,
      design: last,
    };
  });
}

function sideSpans(site: OasisSite, side: Side): Span[] {
  const anchors = plan.boards
    .filter((anchor) => anchor.side === side)
    .map((anchor) => ({
      s: nearest(site.list, anchor.at).s,
      design: anchor.design,
    }))
    .sort((a, b) => a.s - b.s);
  return anchors.flatMap((anchor, k) => {
    const next = anchors[(k + 1) % anchors.length] ?? anchor;
    const to = next.s > anchor.s ? next.s : next.s + site.length;
    return rotation(
      { from: anchor.s, to, design: anchor.design },
      side,
      k,
      next.design,
    );
  });
}

function designAt(spans: Span[], s: number, length: number): string {
  for (const span of spans)
    for (const offset of [0, length])
      if (s + offset >= span.from && s + offset < span.to) return span.design;
  return "none";
}

function besideRun(site: OasisSite, run: Run, s: number): Station {
  const station = stationAt(site.list, site.length, s);
  return run.line?.at(station) ?? station;
}

function runStations(site: OasisSite, run: Run): Station[] {
  const span = wrap(run.to - run.from, site.length);
  const rows = run.closed
    ? closedRows(site.list, site.length)
    : spanRows(site.list, site.length, run.from, span, stationGap);
  return rows.map((station) => run.line?.at(station) ?? station);
}

function outward(station: Station, sign: number): number[] {
  return [station.lx * sign, 0, station.lz * sign];
}

function runPath(rows: Station[], run: Run, inset: number, rise: number) {
  return rows.map((station) => ({
    foot: place(station, run.sign * (run.lateral(station) + inset), rise),
    out: outward(station, run.sign),
  }));
}

function armco(parts: RailParts, rows: Station[], run: Run, hits: Hit[]): void {
  railBeams(parts, runPath(rows, run, 0, 0), {
    centres: railCentres,
    rust: desertRust,
    hits,
  });
  const { length, at } = walker(runPath(rows, run, 0.13, 0));
  const count = Math.max(1, Math.round(length / railPostEvery));
  for (let k = 0; k <= count; k++)
    railPost(parts.posts, at((k * length) / count), 0.1, 1.2, desertRust);
}

function squared(rows: Station[], run: Run): Station[] {
  const feet = rows.map((station) => {
    const reach = run.sign * run.lateral(station);
    return {
      station,
      reach,
      x: station.x + station.lx * reach,
      z: station.z + station.lz * reach,
    };
  });
  return feet.map((foot, k) => {
    const from = feet[k - 1] ?? foot;
    const to = feet[k + 1] ?? foot;
    const size = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    const lx = (to.z - from.z) / size;
    const lz = (from.x - to.x) / size;
    const { station, reach } = foot;
    return {
      ...station,
      x: foot.x - lx * reach,
      z: foot.z - lz * reach,
      lx,
      lz,
    };
  });
}

function boardPrint(
  builder: Builder,
  rows: Station[],
  run: Run,
  design: string,
  { standoff, hidden }: Face,
): void {
  const { sign } = run;
  const row = rowOf(design);
  const first = builder.count;
  const marks = marksOf(
    runPath(rows, run, -standoff, 0).map(({ foot }) => foot),
  );
  const reach = Math.max(0.01, marks[marks.length - 1] ?? 0);
  const words = shortWords.includes(design) ? 4 : wordsPerBoard;
  const word = boardLength / words;
  const [plain, fitted] = hidden ? [reach, word] : wordFit(reach, word);
  for (const [k, station] of rows.entries()) {
    const wall = run.lateral(station) - standoff;
    const normal = outward(station, -sign);
    const mark = marks[k] ?? 0;
    const u = ((sign > 0 ? mark : reach - mark) - plain) / (fitted * words);
    for (const height of [boardLow, boardHigh])
      builder.vertex(place(station, sign * wall, height), normal, [
        [u, atlasV(row, (height - boardLow) / (boardHigh - boardLow))],
      ]);
  }
  builder.grid(rows.length, 2, first, sign < 0);
}

function boardStrip(
  builder: Builder,
  rows: Station[],
  run: Run,
  design: string,
  face: Face = wallFace,
): void {
  const { sign } = run;
  const { standoff, lid } = face;
  const row = rowOf(design);
  const pieces =
    design === "painted blocks"
      ? [rows]
      : straights(rows, (station) =>
          place(station, sign * (run.lateral(station) - standoff)),
        );
  for (const piece of pieces) boardPrint(builder, piece, run, design, face);
  const top = builder.count;
  for (const station of rows) {
    const wall = run.lateral(station);
    for (const distance of [wall - standoff - lidLip, wall - standoff + lid])
      builder.vertex(place(station, sign * distance, boardHigh), up, fill(row));
  }
  builder.grid(rows.length, 2, top, sign < 0);
}

function backing(steel: Builder, rows: Station[], run: Run) {
  const first = steel.count;
  for (const station of rows) {
    const offset = run.sign * (run.lateral(station) - boardStandoff + 0.022);
    for (const h of [boardLow, boardHigh])
      steel.vertex(place(station, offset, h), outward(station, run.sign), [
        [station.s, h],
      ]);
  }
  steel.grid(rows.length, 2, first, run.sign > 0);
}

function beltOf(site: OasisSite, tyre: (typeof plan.tyres)[number]) {
  const from = nearest(site.list, tyre.from).s;
  return {
    from,
    span: wrap(nearest(site.list, tyre.to).s - from, site.length),
  };
}

function boards(
  builder: Builder,
  steel: Builder,
  site: OasisSite,
  run: Run,
): void {
  const side: Side = run.sign > 0 ? "left" : "right";
  const spans = run.backed ? [] : sideSpans(site, side);
  const rows = runStations(site, run);
  const panelRun = wrap(run.to - run.from, site.length) / pitPanels.length;
  const gates = postsOf(site, run).map((s) => wrap(s + gateGap, site.length));
  const designOf = (station: Station) => {
    if (run.backed) {
      const index = Math.floor((station.s - run.from) / panelRun);
      return pitPanels[Math.min(index, pitPanels.length - 1)] ?? plan.pitWall;
    }
    if (
      gates.some(
        (s) =>
          Math.abs(
            wrap(station.s - s + site.length / 2, site.length) -
              site.length / 2,
          ) < gateWide,
      )
    )
      return "none";
    return designAt(spans, station.s, site.length);
  };
  const belts = plan.tyres
    .filter((tyre) => tyre.side === side && !run.backed)
    .map((tyre) => beltOf(site, tyre));
  const behindBelts = ({ s }: Station) =>
    belts.some(
      ({ from, span }) =>
        wrap(s - from + stationGap, site.length) <= span + stationGap,
    );
  let group: Station[] = [];
  let design = "none";
  let hidden = false;
  const flush = () => {
    if (group.length > 1 && design !== "none") {
      boardStrip(builder, group, run, design, { ...wallFace, hidden });
      backing(steel, group, run);
    }
  };
  for (const station of rows) {
    const current = designOf(station);
    const behind = behindBelts(station);
    group.push(station);
    if (current === design && behind === hidden) continue;
    flush();
    group = [station];
    design = current;
    hidden = behind;
  }
  flush();
}

function fenceProfile(run: Run): [number, number][] {
  if (!run.backed)
    return [
      [0, fenceFoot],
      [0, fenceKnee],
      [-fenceLean, fenceTop],
    ];
  const out: [number, number][] = [[0, fenceFoot]];
  for (let k = 0; k <= arcSteps; k++) {
    const t = (k / arcSteps) * arcSweep;
    out.push([
      arcRadius * (Math.cos(t) - 1),
      arcFoot + arcRadius * Math.sin(t),
    ]);
  }
  return out;
}

function cage(parts: CageParts, rows: Station[], run: Run): void {
  const path = runPath(rows, run, fenceBack, fenceFoot);
  cageFence(
    path,
    {
      profile: fenceProfile(run).map(([lean, high]) => [
        lean,
        high - fenceFoot,
      ]),
      cables: fenceCables,
      every: fencePostEvery,
      drop: run.backed ? fenceFoot - pitWallHigh : fenceFoot,
      rust: desertRust,
      closed: run.closed,
    },
    parts,
  );
}

function legTruss(
  builder: Builder,
  station: Station,
  lateral: number,
  top: number,
) {
  const along = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  const corner = (a: number, b: number, h: number) => {
    const spread = legFoot + (legSize - legFoot) * (h / top);
    return place(station, lateral + a * (legSize / 2), h).map(
      (v, i) => v + (along[i] ?? 0) * b * (spread / 2),
    );
  };
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [a, b] of corners)
    beam(builder, corner(a, b, 0), corner(a, b, top), 0.075);
  for (let h = 0; h < top - 0.4; h += 0.8)
    for (let k = 0; k < 4; k++) {
      const [a, b] = corners[k] ?? [0, 0];
      const [c, d] = corners[(k + 1) % 4] ?? [0, 0];
      beam(builder, corner(a, b, h), corner(c, d, h + 0.8), 0.035);
      beam(builder, corner(a, b, h + 0.8), corner(c, d, h + 0.8), 0.03);
    }
  for (const b of [-1, 1])
    box(
      builder,
      place(station, lateral, 0.08).map(
        (v, i) => v + (along[i] ?? 0) * b * (legFoot / 2),
      ),
      [0.4, 0.08, 0.4],
      [across, up, along],
    );
}

function boxTruss(
  builder: Builder,
  station: Station,
  span: [number, number],
  low: number,
  size: [number, number],
): void {
  const along = [-station.lz, 0, station.lx];
  const [from, to] = span;
  const [deep, tall] = size;
  const at = (lateral: number, b: number, h: number) =>
    place(station, lateral, low + h * tall).map(
      (v, i) => v + (along[i] ?? 0) * b * (deep / 2),
    );
  const chords: [number, number][] = [
    [-1, 0],
    [1, 0],
    [1, 1],
    [-1, 1],
  ];
  for (const [b, h] of chords)
    beam(builder, at(from, b, h), at(to, b, h), 0.05);
  const panels = Math.max(1, Math.round(Math.abs(to - from) / trussPanel));
  for (let k = 0; k <= panels; k++) {
    const l = from + ((to - from) * k) / panels;
    const next = from + ((to - from) * (k + 1)) / panels;
    for (let c = 0; c < 4; c++) {
      const [b0, h0] = chords[c] ?? [0, 0];
      const [b1, h1] = chords[(c + 1) % 4] ?? [0, 0];
      beam(builder, at(l, b0, h0), at(l, b1, h1), 0.025);
      if (k < panels) beam(builder, at(l, b0, h0), at(next, b1, h1), 0.022);
    }
  }
}

function bannerLights(
  builder: Builder,
  station: Station,
  reach: number,
  high: number,
): void {
  const along = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  const count = Math.max(2, Math.round(reach / 6));
  for (let k = 0; k < count; k++) {
    const lateral = -reach + ((k + 0.5) * 2 * reach) / count;
    for (const b of [-1, 1]) {
      const at = place(station, lateral, high + 0.12).map(
        (v, i) => v + (along[i] ?? 0) * b * (bridgeDepth / 2 + 0.3),
      );
      box(builder, at, lampHead, [across, up, along]);
      beam(
        builder,
        at,
        place(station, lateral, high + trussTall * 0.5).map(
          (v, i) => v + (along[i] ?? 0) * b * (bridgeDepth / 2),
        ),
        0.03,
      );
    }
  }
}

function legClad(
  builder: Builder,
  station: Station,
  lateral: number,
  top: number,
  row: number,
) {
  const along = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  box(
    builder,
    place(station, lateral, top / 2),
    [0.45, top / 2, 0.45],
    [across, up, along],
    fill(row),
  );
}

function bannerBox(
  builder: Builder,
  station: Station,
  reach: number,
  low: number,
  high: number,
  row: number,
): void {
  const along = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  const centre = place(station, 0, (low + high) / 2);
  box(
    builder,
    centre,
    [reach, (high - low) / 2, bridgeDepth / 2],
    [across, up, along],
    fill(row),
  );
  const word = (boardLength * (high - low)) / wordsPerBoard;
  const words = Math.floor((2 * reach) / word);
  const printed = (words * word) / 2;
  const end = words / wordsPerBoard;
  const plain = end - bannerMargin;
  const panels: [number, number, number, number][] = [
    [-reach, -printed, bannerMargin, bannerMargin],
    [-printed, printed, 0, end],
    [printed, reach, plain, plain],
  ];
  for (const face of [-1, 1])
    for (const [from, to, start, stop] of panels) {
      const normal = along.map((v) => v * face);
      const first = builder.count;
      for (const [lateral, u] of [
        [from, start],
        [to, stop],
      ] as const)
        for (const h of [low, high]) {
          const p = place(station, face * lateral, h).map(
            (v, i) => v + (normal[i] ?? 0) * (bridgeDepth / 2 + 0.012),
          );
          builder.vertex(p, normal, [
            [u, atlasV(row, (h - low) / (high - low))],
          ]);
        }
      builder.grid(2, 2, first);
    }
}

function legReach(station: Station, sign: number): number {
  return Math.min(
    wallAt(station, sign) + 1.4,
    roadEdge(station, sign) + bridgeReach,
  );
}

function bridges(site: OasisSite, steel: Builder, printed: Builder) {
  const platforms: [Station, number][] = [];
  for (const bridge of plan.bridges) {
    const station = nearest(site.list, bridge.at);
    const row = rowOf(bridge.banner);
    const left = legReach(station, 1);
    const right = legReach(station, -1);
    if (left >= station.wallLeft + 1) platforms.push([station, left]);
    else if (right >= station.wallRight + 1) platforms.push([station, -right]);
    const top = bridgeClear + bridgeBanner;
    for (const lateral of [left, -right]) {
      if (bridge.legs === "clad")
        legClad(printed, station, lateral, top + trussTall, row);
      else legTruss(steel, station, lateral, top + trussTall);
    }
    boxTruss(steel, station, [left, -right], top, [bridgeDepth, trussTall]);
    const centred = { ...station, ...shifted(station, (left - right) / 2) };
    bannerLights(steel, centred, (left + right) / 2 - 1.5, top);
    bannerBox(
      printed,
      centred,
      (left + right) / 2 - 0.45,
      bridgeClear,
      top,
      row,
    );
  }
  return platforms;
}

function shifted(station: Station, lateral: number) {
  return {
    x: station.x + station.lx * lateral,
    z: station.z + station.lz * lateral,
  };
}

function startBridge(
  site: OasisSite,
  steel: Builder,
  printed: Builder,
  housing: Builder,
) {
  const frame = gantryFrame(site.list, site.track);
  const { station, axes, forward, reach } = frame;
  const row = rowOf(plan.startBanner);
  const low = startClear + startBeam / 2;
  const high = low + 2.35;
  bannerBox(printed, station, reach, low, high, row);
  boxTruss(steel, station, [reach, -reach], startClear - startBeam / 2, [
    startBeam,
    startBeam,
  ]);
  boxTruss(steel, station, [reach, -reach], high, [bridgeDepth, trussTall]);
  for (const sign of [1, -1])
    legTruss(steel, station, sign * (reach + legSize / 2), high + trussTall);
  box(
    housing,
    place(station, 0, startClear - 0.68).map(
      (v, i) => v - ((forward[i] ?? 0) * startBeam) / 2,
    ),
    startHousing,
    axes,
  );
}

function signFace(
  builder: Builder,
  station: Station,
  lateral: number,
  label: number,
  sign: number,
) {
  const forward = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  const facing = [0, 1, 2].map(
    (i) => -(forward[i] ?? 0) + (across[i] ?? 0) * -sign * signFlare,
  );
  const size = Math.hypot(...facing);
  const normal = facing.map((v) => v / size);
  const right = [normal[2] ?? 0, 0, -(normal[0] ?? 0)];
  const row = rowOf("distance");
  const cell = [200, 150, 100, 50].indexOf(label);
  const base = place(station, lateral, 0);
  const at = (a: number, h: number) =>
    base.map(
      (v, i) =>
        v + (right[i] ?? 0) * a + (i === 1 ? h : 0) + (normal[i] ?? 0) * 0.03,
    );
  const first = builder.count;
  for (const [a, h] of [
    [-1, signLow],
    [1, signLow],
    [1, signHigh],
    [-1, signHigh],
  ] as const)
    builder.vertex(at((a * signWide) / 2, h), normal, [
      [
        (cell + (a + 1) / 2) / 4,
        atlasV(row, (h - signLow) / (signHigh - signLow)),
      ],
    ]);
  builder.quad(first, first + 1, first + 2, first + 3);
  const axes = [right, up, normal];
  box(
    builder,
    base.map((v, i) => v + (i === 1 ? (signLow + signHigh) / 2 : 0)),
    [signWide / 2 + 0.03, (signHigh - signLow) / 2 + 0.03, 0.025],
    axes,
    fill(row),
  );
  for (const a of [-0.38, 0.38])
    box(
      builder,
      base.map(
        (v, i) =>
          v +
          (right[i] ?? 0) * a +
          (i === 1 ? signLow / 2 : 0) -
          (normal[i] ?? 0) * 0.04,
      ),
      [0.035, signLow / 2, 0.035],
      axes,
      fill(row),
    );
}

function distanceBoards(site: OasisSite, builder: Builder): void {
  for (const zone of plan.distance) {
    const zero = nearest(site.list, zone.at);
    for (const side of zone.sides) {
      const sign = side === "left" ? 1 : -1;
      for (const metres of [200, 150, 100, 50]) {
        const station = stationAt(site.list, site.length, zero.s - metres);
        const lateral =
          sign *
          Math.min(wallAt(station, sign) - 1.1, roadEdge(station, sign) + 4);
        signFace(builder, station, lateral, metres, sign);
      }
    }
  }
}

function screenMounts(
  steel: Builder,
  centre: number[],
  along: number[],
  normal: number[],
  width: number,
  h: number,
) {
  const at = (a: number, y: number, d: number) =>
    centre.map(
      (v, i) =>
        v + (along[i] ?? 0) * a + (i === 1 ? y : 0) - (normal[i] ?? 0) * d,
    );
  for (const sign of [-1, 1]) {
    beam(steel, at(-width, h * sign, 0.8), at(width, h * sign, 0.8), 0.12);
    beam(steel, at(-width, h * sign, 0.86), at(width, -h * sign, 0.86), 0.084);
  }
  for (let a = -width; a <= width; a += 1.7)
    beam(steel, at(a, -h, 0.74), at(a, h, 0.74), 0.064);
}
function screens(site: OasisSite, steel: Builder, glow: Builder): void {
  const row = rowOf("screen");
  for (const screen of plan.screens) {
    const [x = 0, z = 0] = screen.at;
    const station = nearest(site.list, screen.at);
    const reach = Math.hypot(station.x - x, station.z - z) || 1;
    const normal = [(station.x - x) / reach, 0, (station.z - z) / reach];
    const along = [normal[2] ?? 0, 0, -(normal[0] ?? 0)];
    const base = site.ground(x, z);
    const half = screen.wide / 2;
    const centre = [x, base + screenLift + screen.tall / 2, z];
    box(
      steel,
      centre.map((v, i) => v - (normal[i] ?? 0) * 0.35),
      [half + 0.2, screen.tall / 2 + 0.2, 0.3],
      [along, up, normal],
    );
    for (const a of [-screen.wide / 3, screen.wide / 3])
      box(
        steel,
        [x, base + screenLift / 2, z].map(
          (v, i) => v + (along[i] ?? 0) * a - (normal[i] ?? 0) * 0.5,
        ),
        [0.18, screenLift / 2, 0.18],
        [along, up, normal],
      );
    screenMounts(steel, centre, along, normal, half, screen.tall * 0.5);
    const first = glow.count;
    const spread = Math.min(1, screen.wide / screen.tall / 2) * 0.125;
    for (const [a, h] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ] as const) {
      const p = centre.map(
        (v, i) =>
          v +
          (along[i] ?? 0) * a * half +
          (i === 1 ? (h - 0.5) * screen.tall : 0) +
          (normal[i] ?? 0) * 0.06,
      );
      glow.vertex(p, normal, [[0.5 + a * spread, atlasV(row, h)]]);
    }
    glow.quad(first, first + 1, first + 2, first + 3);
  }
}

function tyreEnd(
  builder: Builder,
  station: Station,
  run: Run,
  ahead: number,
  row: number,
) {
  const wall = run.lateral(station);
  const forward = [-station.lz * ahead, 0, station.lx * ahead];
  facing(
    builder,
    [
      place(station, run.sign * (wall - tyreDepth), 0),
      place(station, run.sign * wall, 0),
      place(station, run.sign * wall, boardHigh),
      place(station, run.sign * (wall - tyreDepth), boardHigh),
    ],
    forward,
    [fill(row), fill(row), fill(row), fill(row)],
  );
}

function tyreColumn(
  builder: Builder,
  [cx = 0, cy = 0, cz = 0]: number[],
): void {
  const seed = placeSeed([cx, cy, cz]);
  const each = tyreStack / tyresHigh;
  const turn = roll(seed, 1) * Math.PI;
  const lean = (salt: number) => (roll(seed, salt) - 0.5) * tyreLoose;
  for (let layer = 0; layer < tyresHigh; layer++) {
    const wear = 0.75 + 0.6 * roll(seed, 20 + layer);
    const x = cx + lean(2) * layer * 0.4 + lean(4 + layer);
    const z = cz + lean(3) * layer * 0.4 + lean(9 + layer);
    const size = tyreRadius * (0.94 + 0.05 * roll(seed, 14 + layer));
    const floor = cy + layer * each;
    const ring = (radius: number, height: number, k: number) => {
      const angle = turn + (k / tyreSides) * Math.PI * 2;
      return [
        x + Math.cos(angle) * radius,
        floor + height,
        z + Math.sin(angle) * radius,
      ];
    };
    const paint = [0, 1, 2, 3].map(() => [[wear, 0]]);
    const crown = layer === tyresHigh - 1;
    const bands: [number, number, number, number, number][] = [
      [size, 0, size, each * (crown ? 0.72 : 1), 0],
    ];
    if (crown)
      bands.push(
        [size, each * 0.72, size * 0.88, each, 0.6],
        [size * 0.88, each, size * 0.55, each * 0.96, 9],
        [size * 0.55, each * 0.96, size * 0.6, -each, -9],
      );
    for (let k = 0; k < tyreSides; k++) {
      const mid = turn + ((k + 0.5) / tyreSides) * Math.PI * 2;
      for (const [r0, h0, r1, h1, rise] of bands) {
        const inward = rise < 0 ? -1 : 1;
        const steep = Math.max(0, rise);
        const flat = Math.hypot(1, steep);
        facing(
          builder,
          [
            ring(r0, h0, k),
            ring(r0, h0, k + 1),
            ring(r1, h1, k + 1),
            ring(r1, h1, k),
          ],
          [
            (Math.cos(mid) * inward) / flat,
            steep / flat,
            (Math.sin(mid) * inward) / flat,
          ],
          paint,
        );
      }
    }
  }
}

function behindBelt(belt: number[][], sign: number, spot: number[]): number {
  const [x = 0, , z = 0] = spot;
  let nearest = Infinity;
  let behind = 0;
  belt.slice(1).forEach(([bx = 0, , bz = 0], k) => {
    const [ax = 0, , az = 0] = belt[k] ?? [];
    const size = Math.hypot(bx - ax, bz - az) || 1;
    const [tx, tz] = [(bx - ax) / size, (bz - az) / size];
    const reach = (x - ax) * tx + (z - az) * tz;
    const over = reach - Math.min(size, Math.max(0, reach));
    const out = ((x - ax) * tz - (z - az) * tx) * sign;
    const gap = Math.hypot(over, out);
    if (gap >= nearest) return;
    nearest = gap;
    behind = out;
  });
  return behind;
}

function tyreLine(
  builder: Builder,
  rows: Station[],
  run: Run,
  back: number,
): void {
  const { length, at } = walker(runPath(rows, run, -back, 0));
  const belt = runPath(rows, run, -tyreDepth, 0).map(({ foot }) => foot);
  const last = length - tyreRoom;
  for (let mark = tyreRoom; mark <= last; mark += tyreRadius * 2.05) {
    const { foot } = at(mark);
    if (behindBelt(belt, run.sign, foot) > tyreRoom) tyreColumn(builder, foot);
  }
}

function tyres(builder: Builder, rubber: Builder, site: OasisSite): void {
  for (const tyre of plan.tyres) {
    const sign = tyre.side === "left" ? 1 : -1;
    const run = site.runs.find((r) => r.sign === sign && !r.backed);
    if (!run) continue;
    const { from, span } = beltOf(site, tyre);
    const rows = squared(spanRows(site.list, site.length, from, span, 1), run);
    const row = rowOf(tyre.design);
    boardStrip(builder, rows, run, tyre.design, {
      standoff: tyreDepth,
      lid: 0.12,
    });
    const head = rows[0];
    const tail = rows[rows.length - 1];
    if (head) tyreEnd(builder, head, run, -1, row);
    if (tail) tyreEnd(builder, tail, run, 1, row);
    for (const back of tyreRows) tyreLine(rubber, rows, run, back);
  }
}

function blockJoints(builder: Builder, site: OasisSite, run: Run): void {
  if (run.backed) return;
  const side: Side = run.sign > 0 ? "left" : "right";
  const row = rowOf("distance");
  for (const span of sideSpans(site, side)) {
    if (span.design !== "painted blocks") continue;
    for (let s = span.from + blockLength; s < span.to; s += blockLength) {
      const station = besideRun(site, run, s);
      const axes = [
        [station.lx, 0, station.lz],
        up,
        [-station.lz, 0, station.lx],
      ];
      const wall = run.lateral(station) - boardStandoff - 0.03;
      box(
        builder,
        place(station, run.sign * wall, (boardLow + boardHigh) / 2),
        [0.03, (boardHigh - boardLow) / 2 + 0.02, 0.025],
        axes,
        fill(row),
      );
    }
  }
}

function marshalHut(
  builder: Builder,
  site: OasisSite,
  station: Station,
  run: Run,
): void {
  const axes = [[station.lx, 0, station.lz], up, [-station.lz, 0, station.lx]];
  const at = place(station, run.sign * (run.lateral(station) + hutBack), 0);
  const base = site.ground(at[0] ?? 0, at[2] ?? 0);
  const [wide = 1, tall = 1, deep = 1] = hutHalf;
  const centre = (h: number) => [at[0] ?? 0, base + h, at[2] ?? 0];
  box(
    builder,
    centre(tall),
    [wide, tall, deep],
    axes,
    fill(rowOf("white name")),
  );
  box(
    builder,
    centre(tall * 2 + 0.09),
    [wide + 0.25, 0.09, deep + 0.25],
    axes,
    fill(rowOf("device red")),
  );
  box(
    builder,
    place(
      station,
      run.sign * (run.lateral(station) + hutBack - deep - 0.01),
      0,
    ).map((v, i) => (i === 1 ? base + tall * 1.35 : v)),
    [0.02, tall * 0.3, wide * 0.8],
    axes,
    fill(rowOf("distance")),
  );
}

function panelFace(
  builder: Builder,
  station: Station,
  sign: number,
  wall: number,
) {
  const forward = [-station.lz, 0, station.lx];
  const across = [station.lx, 0, station.lz];
  const axes = [across, up, forward];
  const row = rowOf("distance");
  const at = place(station, sign * (wall + fenceBack - 0.3), fenceKnee - 0.55);
  box(builder, at, [lightWide / 2, lightTall / 2, 0.09], axes, fill(row));
  box(
    builder,
    at.map(
      (v, i) =>
        v + (forward[i] ?? 0) * 0.13 + (i === 1 ? lightTall / 2 + 0.05 : 0),
    ),
    [lightWide / 2 + 0.06, 0.03, 0.08],
    axes,
    fill(row),
  );
  box(
    builder,
    place(station, sign * (wall + fenceBack - 0.12), fenceKnee - 0.55),
    [0.16, 0.05, 0.05],
    axes,
    fill(row),
  );
}

function cranes(frame: Builder, site: OasisSite): Part[] {
  const kit = craneMeshes();
  for (const spot of plan.cranes) {
    const sign = spot.side === "left" ? 1 : -1;
    const run = site.runs.find((r) => r.sign === sign && !r.backed);
    if (!run) continue;
    const station = nearest(site.list, spot.at);
    const across = run.sign * (run.lateral(station) + craneBack);
    parkCrane(kit, station, across, (x, z) => site.ground(x, z));
    for (const a of [-gateWide / 2, gateWide / 2])
      gateFrame(frame, besideRun(site, run, station.s + 7 + a), run);
  }
  return craneSolid(kit);
}

function clearOfPads(site: OasisSite, side: number, s: number): number {
  const at = wrap(s, site.length);
  for (const pad of pads) {
    const from = pad.from - padClear;
    const to = pad.to + padClear;
    if (pad.side === side && at > from && at < to)
      return at - from < to - at ? from : to;
  }
  return at;
}

function postsOf(site: OasisSite, run: Run): number[] {
  if (run.backed) return [];
  const rows = runStations(site, run);
  const from = rows[0]?.s ?? 0;
  const span = (rows[rows.length - 1]?.s ?? 0) - from;
  const offset = run.sign > 0 ? 0 : plan.panels.every / 2;
  const out: number[] = [];
  for (let along = offset + 40; along < span - 20; along += plan.panels.every)
    out.push(clearOfPads(site, run.sign, from + along));
  return out;
}

function panels(
  builder: Builder,
  printed: Builder,
  frame: Builder,
  site: OasisSite,
) {
  const equipment: [Station, number][] = [];
  for (const run of site.runs)
    for (const s of postsOf(site, run)) {
      const station = besideRun(site, run, s);
      panelFace(builder, station, run.sign, run.lateral(station));
      marshalHut(printed, site, station, run);
      equipment.push([station, run.sign * (run.lateral(station) + hutBack)]);
      gateFrame(frame, besideRun(site, run, s + gateGap), run);
    }
  return equipment;
}

function pitFace(
  builder: Builder,
  rows: Station[],
  run: Run,
  faces: [number, number, number, number][],
): void {
  const { sign } = run;
  for (const [near, far, low, high] of faces) {
    const first = builder.count;
    const flat = low === high;
    for (const station of rows) {
      const wall = run.lateral(station) + pitWallThick;
      const normal = flat
        ? [0, Math.sign(near - far) || 1, 0]
        : outward(station, sign);
      for (const [lateral, height] of [
        [wall + near, low],
        [wall + far, high],
      ] as const)
        builder.vertex(place(station, sign * lateral, height), normal, [
          [station.s / 2, height],
        ]);
    }
    builder.grid(
      rows.length,
      2,
      first,
      flat ? near > far === sign < 0 : sign > 0,
    );
  }
}

function pitWallSkin(builder: Builder, rows: Station[], run: Run): void {
  const lip = 0.05;
  const seam = 0.015;
  pitFace(builder, rows, run, [
    [0, 0, 0, pitWallHigh - 0.12],
    [lip, lip, pitWallHigh - 0.12, pitWallHigh],
    [0, lip, pitWallHigh - 0.12, pitWallHigh - 0.12],
    [lip, 0, pitWallHigh, pitWallHigh],
    ...pitWallSeams.map((h): [number, number, number, number] => [
      seam,
      seam,
      h,
      h + 0.03,
    ]),
  ]);
}

function gateFrame(builder: Builder, station: Station, run: Run): void {
  const { sign } = run;
  const along = [-station.lz, 0, station.lx];
  const wall = run.lateral(station) + fenceBack + 0.09;
  const at = (a: number, h: number) =>
    place(station, sign * wall, h).map(
      (v, i) => v + (along[i] ?? 0) * a * (gateWide / 2),
    );
  const top = fenceFoot + gateTall;
  for (const a of [-1, 1]) beam(builder, at(a, fenceFoot), at(a, top), 0.06);
  beam(builder, at(-1, top), at(1, top), 0.05);
  beam(builder, at(-1, fenceFoot + 0.04), at(1, fenceFoot + 0.04), 0.05);
  beam(
    builder,
    at(-1, fenceFoot + gateTall / 2),
    at(1, fenceFoot + gateTall / 2),
    0.035,
  );
  beam(builder, at(-1, fenceFoot), at(1, top), 0.03);
  box(
    builder,
    at(0.86, fenceFoot + 1.05),
    [0.05, 0.09, 0.05],
    [[station.lx, 0, station.lz], up, along],
  );
}

function pitWallGates(builder: Builder, site: OasisSite, run: Run): void {
  const lane = site.track.pitLane;
  const span = wrap(lane.garageEnd - lane.garageStart, site.length);
  for (let bay = firstTeamBay; (bay + 2) * lane.baySpacing < span; bay += 2)
    if (teamOfBay(bay) && teamOfBay(bay + 2))
      gateFrame(
        builder,
        stationAt(
          site.list,
          site.length,
          lane.garageStart + (bay + 2) * lane.baySpacing,
        ),
        run,
      );
}

function pitWallBody(site: OasisSite): Part {
  const blocks = new Builder(3);
  for (const run of site.runs)
    if (run.backed)
      wallBlocks(blocks, runPath(runStations(site, run), run, 0, 0), {
        thick: pitWallThick,
        high: pitWallHigh,
        back: false,
        climate: -0.7,
      });
  return blocks.part("wall concrete", "track wall concrete");
}

export function oasisBarrierParts(site: OasisSite): Part[] {
  const hits = wallHits(site.list);
  const rails = new Builder(3);
  const posts = new Builder(1);
  const soil = new Builder(3);
  const printed = new Builder(1);
  const fence = newCage();
  const frame = new Builder(1);
  const steel = new Builder(1);
  const signs = new Builder(1);
  const glow = new Builder(1);
  const skin = new Builder(1);
  for (const run of site.runs) {
    const rows = runStations(site, run);
    if (!run.backed) {
      armco({ rails, posts: fence.steel }, rows, run, hits);
    } else {
      pitWallSkin(skin, rows, run);
      pitWallGates(frame, site, run);
    }
    boards(printed, posts, site, run);
    blockJoints(signs, site, run);
    cage(fence, rows, run);
    footDrift(
      soil,
      runPath(rows, run, run.backed ? 0 : 0.18, 0),
      drifts.sand,
      () => !run.backed,
    );
  }
  const until = printed.index.length;
  const platforms = bridges(site, steel, printed);
  const housing = new Builder(1);
  startBridge(site, steel, printed, housing);
  distanceBoards(site, signs);
  const rubber = new Builder(1);
  tyres(printed, rubber, site);
  const equipment = panels(signs, printed, frame, site);
  const recovery = cranes(frame, site);
  screens(site, steel, glow);
  return [
    ...fieldEquipment(site, platforms, equipment),
    ...recovery,
    hungPart(printed.part("oasis boards", "track oasis boards"), {
      list: site.list,
      sheet: 1,
      until,
    }),
    loosePart(signs.part("oasis distance boards", "track oasis boards")),
    rails.part("oasis armco", "track oasis armco steel"),
    posts.part("oasis armco posts", "track oasis post steel"),
    soil.part("barrier soil", "track barrier soil"),
    pitWallBody(site),
    rubber.part("oasis tyre walls", "track oasis tyre rubber"),
    skin.part("oasis pit wall skin", "track oasis pit wall skin"),
    fence.mesh.part("oasis debris fence", "track mesh fence"),
    fence.steel.part("oasis fence steel", "track oasis fence steel"),
    frame.part("oasis gate steel", "track oasis gate steel"),
    steel.part("oasis gantry steel", "track oasis gantry steel"),
    glow.part("oasis screens", "track oasis screen"),
    housing.part("start light housing", "track oasis gantry steel"),
    lamps(site.list, site.track),
  ];
}
