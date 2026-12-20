import { fieldEquipment } from "./oasis-trackside.ts";
import plan from "../../../../content/tracks/pearl-oasis/barriers.json";
import layout from "../../../../content/tracks/pearl-oasis/textures/boards/boards.json";
import type { OasisSite } from "./oasis-site.ts";
import {
  barrierBody,
  beam,
  facing,
  spanRows,
  wallAt,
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

const boardLength = 8;
const boardLow = 0.16;
const boardHigh = 1.16;
const boardStandoff = 0.035;
const railCentres = [0.35, 0.68, 1.01];
const railProfile: [number, number][] = [
  [-0.155, 0.085],
  [-0.118, 0.022],
  [-0.078, 0],
  [-0.036, 0.03],
  [0, 0.05],
  [0.036, 0.03],
  [0.078, 0],
  [0.118, 0.022],
  [0.155, 0.085],
];
const railPostEvery = 4;
const fenceBack = 0.42;
const fenceKnee = 3.55;
const fenceTop = 4.3;
const fenceLean = 0.62;
const fenceFoot = 1.05;
const fenceTile = 0.24;
const fencePostEvery = 4.6;
const fenceCables = [1.55, 2.3, 3.05];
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
const tyreRows = [0.33, 0.93];
const blockLength = 2;
const hutBack = 2.6;
const gateGap = 3;
const craneBack = 6.5;
const craneBoom = 9;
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

function runStations(site: OasisSite, run: Run): Station[] {
  if (run.closed) return closedRows(site.list, site.length);
  const span = wrap(run.to - run.from, site.length);
  return spanRows(site.list, site.length, run.from, span, 2);
}

function outward(station: Station, sign: number): number[] {
  return [station.lx * sign, 0, station.lz * sign];
}

function armco(builder: Builder, rows: Station[], run: Run): void {
  const { sign } = run;
  for (const centre of railCentres) {
    const first = builder.count;
    for (const station of rows) {
      const dent = Math.max(
        0,
        Math.sin(station.s * 0.36 + centre) * Math.cos(station.s * 0.14) - 0.68,
      );
      const wall = run.lateral(station) + dent * (0.18 + station.rubber * 0.17);
      const out = outward(station, sign);
      railProfile.forEach(([h, depth], k) => {
        const before = railProfile[Math.max(0, k - 1)] ?? [h, depth];
        const after = railProfile[Math.min(railProfile.length - 1, k + 1)] ?? [
          h,
          depth,
        ];
        const dh = after[0] - before[0];
        const dd = after[1] - before[1];
        const size = Math.hypot(dh, dd) || 1;
        const normal = [0, 1, 2].map(
          (i) => ((out[i] ?? 0) * -dh) / size + ((up[i] ?? 0) * dd) / size,
        );
        builder.vertex(
          place(station, sign * (wall + depth), centre + h),
          normal,
          [[station.s, centre + h]],
        );
      });
    }
    builder.grid(rows.length, railProfile.length, first, sign < 0);
  }
}

function railPosts(builder: Builder, site: OasisSite, run: Run): void {
  const rows = runStations(site, run);
  const span = (rows[rows.length - 1]?.s ?? 0) - (rows[0]?.s ?? 0);
  const count = Math.max(1, Math.round(span / railPostEvery));
  for (let k = 0; k <= count; k++) {
    const station = stationAt(
      site.list,
      site.length,
      (rows[0]?.s ?? 0) + (k * span) / count,
    );
    const wall = run.lateral(station) + 0.16;
    const across = [station.lx, 0, station.lz];
    const axes = [across, up, [-station.lz, 0, station.lx]];
    box(
      builder,
      place(station, run.sign * wall, 0.6),
      [0.05, 0.6, 0.075],
      axes,
    );
  }
}

function boardStrip(
  builder: Builder,
  rows: Station[],
  run: Run,
  design: string,
  start: number,
  end: number,
  standoff = boardStandoff,
  lid = standoff + 0.02,
): void {
  const { sign } = run;
  const row = rowOf(design);
  const first = builder.count;
  const reach = Math.max(0.01, end - start);
  const tiles = Math.max(1, Math.round(reach / boardLength));
  for (const station of rows) {
    const wall = run.lateral(station) - standoff;
    const normal = outward(station, -sign);
    const u =
      ((sign > 0 ? station.s - start : end - station.s) * tiles) / reach;
    for (const height of [boardLow, boardHigh])
      builder.vertex(place(station, sign * wall, height), normal, [
        [u, atlasV(row, (height - boardLow) / (boardHigh - boardLow))],
      ]);
  }
  builder.grid(rows.length, 2, first, sign < 0);
  const top = builder.count;
  for (const station of rows) {
    const wall = run.lateral(station);
    for (const distance of [wall - standoff, wall - standoff + lid])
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
  let group: Station[] = [];
  let design = "none";
  const flush = () => {
    const head = group[0];
    const tail = group[group.length - 1];
    if (head && tail && group.length > 1 && design !== "none") {
      boardStrip(builder, group, run, design, head.s, tail.s);
      backing(steel, group, run);
    }
  };
  for (const station of rows) {
    const current = designOf(station);
    group.push(station);
    if (current === design) continue;
    flush();
    group = [station];
    design = current;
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

function profileAt(profile: [number, number][], height: number): number {
  let lean = 0;
  profile.forEach(([a1, h1], k) => {
    const [a0, h0] = profile[k - 1] ?? [a1, h1];
    if (height > h0 && h1 > h0)
      lean = a0 + (a1 - a0) * Math.min(1, (height - h0) / (h1 - h0));
  });
  return lean;
}

function fenceSheet(builder: Builder, rows: Station[], run: Run): void {
  const { sign } = run;
  const profile = fenceProfile(run);
  const first = builder.count;
  for (const station of rows) {
    const wall = run.lateral(station) + fenceBack;
    const normal = outward(station, -sign);
    let along = fenceFoot;
    profile.forEach(([lean, height], k) => {
      const [lastLean, lastHeight] = profile[k - 1] ?? [lean, height];
      along += Math.hypot(lean - lastLean, height - lastHeight);
      builder.vertex(place(station, sign * (wall + lean), height), normal, [
        [station.s / fenceTile, along / fenceTile],
      ]);
    });
  }
  builder.grid(rows.length, profile.length, first, sign < 0);
}

function fencePost(builder: Builder, station: Station, run: Run): number[] {
  const { sign } = run;
  const profile = fenceProfile(run);
  const wall = run.lateral(station) + fenceBack + 0.05;
  let previous = place(station, sign * wall, 0);
  for (const [lean, height] of profile.slice(1)) {
    const next = place(station, sign * (wall + lean), height);
    beam(builder, previous, next, height > fenceKnee ? 0.085 : 0.1);
    previous = next;
  }
  const axes = [[station.lx, 0, station.lz], up, [-station.lz, 0, station.lx]];
  box(builder, place(station, sign * wall, 0.03), [0.16, 0.03, 0.16], axes);
  for (const height of fenceCables)
    box(
      builder,
      place(station, sign * (wall + profileAt(profile, height) - 0.06), height),
      [0.03, 0.05, 0.06],
      axes,
    );
  return previous;
}

function fenceCable(builder: Builder, rows: Station[], run: Run): void {
  const { sign } = run;
  const profile = fenceProfile(run);
  for (const height of fenceCables) {
    const lean = profileAt(profile, height);
    const first = builder.count;
    for (const station of rows) {
      const wall = run.lateral(station) + fenceBack + lean - 0.08;
      for (const h of [height - 0.014, height + 0.014])
        builder.vertex(
          place(station, sign * wall, h),
          outward(station, -sign),
          [[0, 0]],
        );
    }
    builder.grid(rows.length, 2, first, sign < 0);
  }
}

function fenceFrame(builder: Builder, site: OasisSite, run: Run): void {
  const rows = runStations(site, run);
  const from = rows[0]?.s ?? 0;
  const span = (rows[rows.length - 1]?.s ?? 0) - from;
  const count = Math.max(1, Math.round(span / fencePostEvery));
  const last = run.closed ? count - 1 : count;
  let previous: number[] | null = null;
  for (let k = 0; k <= last; k++) {
    const station = stationAt(
      site.list,
      site.length,
      from + (k * span) / count,
    );
    const tip = fencePost(builder, station, run);
    if (previous) beam(builder, previous, tip, 0.05);
    previous = tip;
  }
  fenceCable(builder, rows, run);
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
  const length = boardLength * (high - low);
  for (const face of [-1, 1]) {
    const normal = along.map((v) => v * face);
    const first = builder.count;
    for (const lateral of [-reach, reach])
      for (const h of [low, high]) {
        const p = place(station, lateral, h).map(
          (v, i) => v + (normal[i] ?? 0) * (bridgeDepth / 2 + 0.012),
        );
        const u = ((face > 0 ? lateral : -lateral) + reach) / length;
        builder.vertex(p, normal, [[u, atlasV(row, (h - low) / (high - low))]]);
      }
    if (face > 0) builder.quad(first, first + 2, first + 3, first + 1);
    else builder.quad(first, first + 1, first + 3, first + 2);
  }
}

function legReach(station: Station, sign: number): number {
  return Math.min(wallAt(station, sign) + 1.4, station.half + bridgeReach);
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
          sign * Math.min(wallAt(station, sign) - 1.1, station.half + 4);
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

function tyreColumn(builder: Builder, centre: number[]): void {
  const ring = (radius: number, height: number, k: number) => {
    const angle = (k / tyreSides) * Math.PI * 2;
    return [
      (centre[0] ?? 0) + Math.cos(angle) * radius,
      (centre[1] ?? 0) + height,
      (centre[2] ?? 0) + Math.sin(angle) * radius,
    ];
  };
  const inner = tyreRadius * 0.55;
  for (let k = 0; k < tyreSides; k++) {
    const mid = ((k + 0.5) / tyreSides) * Math.PI * 2;
    const radial = [Math.cos(mid), 0, Math.sin(mid)];
    facing(
      builder,
      [
        ring(tyreRadius, 0, k),
        ring(tyreRadius, 0, k + 1),
        ring(tyreRadius, tyreStack, k + 1),
        ring(tyreRadius, tyreStack, k),
      ],
      radial,
    );
    facing(
      builder,
      [
        ring(inner, tyreStack, k),
        ring(inner, tyreStack, k + 1),
        ring(tyreRadius, tyreStack, k + 1),
        ring(tyreRadius, tyreStack, k),
      ],
      up,
    );
    facing(
      builder,
      [
        ring(inner, tyreStack - 0.3, k),
        ring(inner, tyreStack - 0.3, k + 1),
        ring(inner, tyreStack, k + 1),
        ring(inner, tyreStack, k),
      ],
      radial.map((v) => -v),
    );
  }
}

function tyreLine(
  builder: Builder,
  rows: Station[],
  run: Run,
  back: number,
): void {
  const points = rows.map((station) =>
    place(station, run.sign * (run.lateral(station) - back), 0),
  );
  let carry = tyreRadius;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] ?? [];
    const b = points[k] ?? [];
    const length = Math.hypot(
      (b[0] ?? 0) - (a[0] ?? 0),
      (b[2] ?? 0) - (a[2] ?? 0),
    );
    for (; carry < length; carry += tyreRadius * 2.05) {
      const t = carry / length;
      tyreColumn(
        builder,
        a.map((v, i) => v + ((b[i] ?? 0) - v) * t),
      );
    }
    carry -= length;
  }
}

function tyres(builder: Builder, rubber: Builder, site: OasisSite): void {
  for (const tyre of plan.tyres) {
    const sign = tyre.side === "left" ? 1 : -1;
    const run = site.runs.find((r) => r.sign === sign && !r.backed);
    if (!run) continue;
    const from = nearest(site.list, tyre.from).s;
    const span = wrap(nearest(site.list, tyre.to).s - from, site.length);
    const rows = spanRows(site.list, site.length, from, span, 1);
    const row = rowOf(tyre.design);
    boardStrip(
      builder,
      rows,
      run,
      tyre.design,
      from,
      from + span,
      tyreDepth,
      0.12,
    );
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
      const station = stationAt(site.list, site.length, s);
      const axes = [
        [station.lx, 0, station.lz],
        up,
        [-station.lz, 0, station.lx],
      ];
      const wall = run.lateral(station) - boardStandoff - 0.02;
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

function craneHook(
  builder: Builder,
  rubber: Builder,
  foot: number[],
  tip: number[],
  base: number,
  axes: number[][],
): void {
  const [across = [1, 0, 0], , along = [0, 0, 1]] = axes;
  const reach = tip.map((v, i) => v - (foot[i] ?? 0));
  const length = Math.hypot(...reach) || 1;
  const boom = reach.map((v) => v / length);
  const rise = [0, 1, 2].map(
    (i) =>
      (up[i] ?? 0) * Math.hypot(boom[0] ?? 0, boom[2] ?? 0) -
      (along[i] ?? 0) * (boom[1] ?? 0),
  );
  box(
    builder,
    foot.map((v, i) => v + (reach[i] ?? 0) / 2),
    [0.32, 0.36, length / 2],
    [across, rise, boom],
    fill(rowOf("courier yellow")),
  );
  const [x = 0, , z = 0] = tip;
  const top = tip[1] ?? 0;
  box(
    rubber,
    [x, (top + base + 3.2) / 2, z],
    [0.03, (top - base - 3.2) / 2, 0.03],
    axes,
  );
  box(rubber, [x, base + 3.1, z], [0.2, 0.25, 0.2], axes);
}

function crane(
  builder: Builder,
  rubber: Builder,
  site: OasisSite,
  station: Station,
  run: Run,
): void {
  const along = [-station.lz, 0, station.lx];
  const across = outward(station, run.sign);
  const axes = [across, up, along];
  const at = place(station, run.sign * (run.lateral(station) + craneBack), 0);
  const base = site.ground(at[0] ?? 0, at[2] ?? 0);
  const point = (a: number, h: number, c = 0) =>
    [0, 1, 2].map(
      (i) =>
        (at[i] ?? 0) * (i === 1 ? 0 : 1) +
        (i === 1 ? base + h : 0) +
        (along[i] ?? 0) * a +
        (across[i] ?? 0) * c,
    );
  const yellow = fill(rowOf("courier yellow"));
  box(builder, point(0, 1.15), [1.25, 0.35, 4.2], axes, yellow);
  box(builder, point(3.3, 2.05), [1.2, 0.6, 0.9], axes, yellow);
  box(rubber, point(4.21, 2.25), [1.05, 0.32, 0.02], axes);
  for (const a of [-3.1, -1.7, 1.2, 3.3])
    for (const c of [-1, 1])
      box(rubber, point(a, 0.55, c * 1.1), [0.22, 0.55, 0.55], axes);
  box(builder, point(-1.2, 1.9, 0), [1, 0.45, 1.3], axes, yellow);
  const foot = point(-1.2, 2.3);
  const tip = point(-1.2 + craneBoom * 0.55, 2.3 + craneBoom * 0.83);
  craneHook(builder, rubber, foot, tip, base, axes);
  for (const a of [-3.6, 3.6])
    for (const c of [-1, 1])
      box(rubber, point(a, 0.15, c * 2.1), [0.25, 0.15, 0.25], axes);
}

function cranes(
  builder: Builder,
  rubber: Builder,
  frame: Builder,
  site: OasisSite,
): void {
  for (const spot of plan.cranes) {
    const sign = spot.side === "left" ? 1 : -1;
    const run = site.runs.find((r) => r.sign === sign && !r.backed);
    if (!run) continue;
    const station = nearest(site.list, spot.at);
    crane(builder, rubber, site, station, run);
    for (const a of [-gateWide / 2, gateWide / 2])
      gateFrame(
        frame,
        stationAt(site.list, site.length, station.s + 7 + a),
        run,
      );
  }
}

function postsOf(site: OasisSite, run: Run): number[] {
  if (run.backed) return [];
  const rows = runStations(site, run);
  const from = rows[0]?.s ?? 0;
  const span = (rows[rows.length - 1]?.s ?? 0) - from;
  const offset = run.sign > 0 ? 0 : plan.panels.every / 2;
  const out: number[] = [];
  for (let along = offset + 40; along < span - 20; along += plan.panels.every)
    out.push(from + along);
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
      const station = stationAt(site.list, site.length, s);
      panelFace(builder, station, run.sign, run.lateral(station));
      marshalHut(printed, site, station, run);
      equipment.push([station, run.sign * (run.lateral(station) + hutBack)]);
      gateFrame(frame, stationAt(site.list, site.length, s + gateGap), run);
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

export function oasisBarrierParts(site: OasisSite): Part[] {
  const rails = new Builder(1);
  const posts = new Builder(1);
  const printed = new Builder(1);
  const mesh = new Builder(1);
  const frame = new Builder(1);
  const steel = new Builder(1);
  const signs = new Builder(1);
  const glow = new Builder(1);
  const skin = new Builder(1);
  for (const run of site.runs) {
    const rows = runStations(site, run);
    if (!run.backed) {
      armco(rails, rows, run);
      railPosts(posts, site, run);
    } else {
      pitWallSkin(skin, rows, run);
      pitWallGates(frame, site, run);
    }
    boards(printed, posts, site, run);
    blockJoints(signs, site, run);
    fenceSheet(mesh, rows, run);
    fenceFrame(frame, site, run);
  }
  const platforms = bridges(site, steel, printed);
  const housing = new Builder(1);
  startBridge(site, steel, printed, housing);
  distanceBoards(site, signs);
  const rubber = new Builder(1);
  tyres(printed, rubber, site);
  const equipment = panels(signs, printed, frame, site);
  cranes(printed, rubber, frame, site);
  screens(site, steel, glow);
  return [
    ...fieldEquipment(site, platforms, equipment),
    printed.part("oasis boards", "track oasis boards"),
    signs.part("oasis distance boards", "track oasis boards"),
    rails.part("oasis armco", "track oasis armco steel"),
    posts.part("oasis armco posts", "track oasis post steel"),
    barrierBody(
      site.list,
      site.track,
      site.runs.filter((run) => run.backed),
    ),
    rubber.part("oasis tyre walls", "track oasis tyre rubber"),
    skin.part("oasis pit wall skin", "track oasis pit wall skin"),
    mesh.part("oasis debris fence", "track mesh fence"),
    frame.part("oasis fence steel", "track oasis fence steel"),
    steel.part("oasis gantry steel", "track oasis gantry steel"),
    glow.part("oasis screens", "track oasis screen"),
    housing.part("start light housing", "track oasis gantry steel"),
    lamps(site.list, site.track),
  ];
}
