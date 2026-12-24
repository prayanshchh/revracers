import type { StandParts } from "./grandstand.ts";
import { castBeam, type Rake, rakerTop, teeth } from "./stand-soffit.ts";
import { type Foot, planted, type Structure } from "./stand-footing.ts";
import {
  finishKind,
  member,
  offset,
  type Outline,
  rolled,
  seedAt,
  tube,
} from "./stand-members.ts";

export interface Section {
  at: (depth: number, height: number) => number[];
  grade: (depth: number, along?: number) => number;
  side: number[];
  out: number[];
}

export interface Canopy {
  edge: number;
  rear: number;
  low: number;
  pitch: number;
}

const castSites = new Set(["damp", "sand"]);
const rakerDepth = { cast: 0.56, steel: 0.46 };
const castHead = 0.17;

export function frameCount(span: number) {
  return Math.max(1, Math.round(span / 8.4));
}

export function footAt({ at, grade, side, out }: Section, d: number): Foot {
  return {
    along: side,
    out,
    at: (along, depth, height) =>
      offset(at(d + depth, height), [[side, along]]),
    grade: (along, depth) => grade(d + depth, along),
  };
}

function postSize(
  width: number,
  main: boolean,
  cast: boolean,
  street: boolean,
): [number, number] {
  if (main) return cast ? [width, width * 1.12] : [width * 0.62, width * 0.72];
  const slim = street ? 0.44 : 0.56;
  return cast ? [width * 0.95, width] : [width * slim, width * slim * 1.08];
}

export function pier(
  parts: Structure,
  section: Section,
  d: number,
  height: number,
  width: number,
  main = false,
  { cast = main && castSites.has(parts.site), fine = main, seat = 0 } = {},
) {
  planted(parts, footAt(section, d), {
    size: postSize(width, main, cast, parts.site === "street"),
    top: height,
    cast,
    main,
    fine,
    head: main ? 0 : castHead,
    seat,
  });
}

function strut(
  parts: Structure,
  from: number[],
  to: number[],
  outline: Outline,
) {
  member(parts.steel, from, to, outline, {
    site: parts.site,
    seed: seedAt(from),
    kind: finishKind.section,
  });
}

export function girder(
  parts: Structure,
  from: number[],
  to: number[],
  depth: number,
) {
  strut(parts, from, to, rolled(depth * 0.52, depth));
}

function brace(parts: Structure, from: number[], to: number[], size: number) {
  strut(parts, from, to, tube(size));
}

interface Frame {
  section: Section;
  next: Section | undefined;
  index: number;
}

function raker(
  parts: StandParts,
  { at, side }: Section,
  rake: Rake,
  rear: number,
  tail: number,
) {
  const top = (d: number) => rakerTop(rake, Math.min(rear, d));
  const points = [0.1, rake.start, rear, tail].map((d) => ({ d, h: top(d) }));
  points.slice(1).forEach(({ d, h }, i) => {
    const before = points[i];
    if (!before || d <= before.d) return;
    if (rake.cast)
      castBeam(parts, at(before.d, before.h), at(d, h), side, rakerDepth.cast);
    else
      girder(
        parts,
        at(before.d, before.h - rakerDepth.steel / 2),
        at(d, h - rakerDepth.steel / 2),
        rakerDepth.steel,
      );
  });
}

function ties(
  parts: StandParts,
  { section, next }: Frame,
  d: number,
  h: number,
  cast: boolean,
) {
  if (!next) return;
  if (cast) castBeam(parts, section.at(d, h), next.at(d, h), section.out, 0.42);
  else girder(parts, section.at(d, h - 0.13), next.at(d, h - 0.13), 0.34);
}

export function rakers(
  parts: StandParts,
  sections: Section[],
  rake: Rake,
  roof?: Canopy,
) {
  const { start, cast } = rake;
  const rear = start + rake.rows * rake.depth;
  const n = Math.max(1, Math.round((rear - start) / 6.5));
  const tail = roof ? roof.rear - 0.5 : rear - 0.46;
  const drop = cast ? rakerDepth.cast : rakerDepth.steel;
  sections.forEach((section, index) => {
    const frame: Frame = { section, next: sections[index + 1], index };
    raker(parts, section, rake, rear, Math.max(rear, tail));
    teeth(parts, section, rake);
    for (let j = 0; j <= n; j++) {
      const d = start + ((tail - start) * j) / n;
      const h = rakerTop(rake, Math.min(rear, d)) - drop;
      if (j === n && roof)
        pier(parts, section, d, roof.low - 0.1, 0.62, true, { seat: h });
      else
        pier(parts, section, d, h + 0.05, 0.36, false, {
          cast,
          fine: j === n,
        });
      if (!cast || j === n) ties(parts, frame, d, h, cast);
    }
    if (!cast) sway(parts, frame, tail, rakerTop(rake, rear) - drop);
    if (roof) truss(parts, section.at, roof);
  });
}

function sway(
  parts: StandParts,
  { section, next, index }: Frame,
  d: number,
  h: number,
) {
  if (!next || index % 5 !== 0) return;
  const low = Math.min(h - 0.4, section.grade(d) + 0.5);
  brace(parts, section.at(d, low), next.at(d, h), 0.14);
}

export function sheetHeight(roof: Canopy, d: number) {
  return roof.low + roof.pitch * (roof.rear - d);
}

export function panelCount(roof: Canopy) {
  return Math.max(3, Math.ceil((roof.rear - 0.5 - roof.edge) / 3.8));
}

const haunchDrop = 1.15;

const trussDepth = (span: number) => Math.min(2.35, 0.52 + span * 0.062);

export function trussFoot(roof: Canopy, d: number): number {
  const span = roof.rear - 0.5 - roof.edge;
  const t = Math.min(1, Math.max(0, (d - roof.edge) / span));
  const corner = Math.max(0, 1 - (1 - t) * panelCount(roof)) * haunchDrop;
  return sheetHeight(roof, d) - 0.75 - (trussDepth(span) - 0.42) * t - corner;
}

function truss(parts: Structure, at: Section["at"], roof: Canopy) {
  const root = roof.rear - 0.5;
  const span = root - roof.edge;
  const panels = panelCount(roof);
  const depth = trussDepth(span);
  const node = (j: number, bottom: boolean) => {
    const t = j / panels;
    const d = roof.edge + t * span;
    const drop = bottom ? 0.42 + (depth - 0.42) * t : 0;
    return at(d, sheetHeight(roof, d) - 0.23 - drop);
  };
  brace(parts, node(0, false), node(panels, false), 0.21);
  brace(parts, node(0, true), node(panels, true), 0.19);
  brace(parts, node(0, false), node(0, true), 0.12);
  for (let j = 0; j < panels; j++) {
    brace(parts, node(j, false), node(j + 0.5, true), 0.105);
    brace(parts, node(j + 0.5, true), node(j + 1, false), 0.105);
  }
  brace(
    parts,
    at(root, roof.low - depth - haunchDrop),
    node(panels - 1, true),
    0.27,
  );
}
