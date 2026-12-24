import {
  apart,
  type Box,
  boxGap,
  cardBox,
  clamp,
  lineGap,
  lineMeetsBox,
  linesCross,
  mapSize,
  type Spot,
} from "./world-map.ts";

export interface MapDot extends Spot {
  id: string;
  width: number;
}

export interface MapLabel {
  id: string;
  box: Box;
  from: Spot;
  to: Spot;
}

interface SizedDot extends MapDot {
  height: number;
}

interface Option extends MapLabel {
  cost: number;
}

export const smallest = 44;

const heights = [56, 50, smallest];
const roomyLine = 30;

const taken: readonly Box[] = [
  {
    x: cardBox.x - 16,
    y: cardBox.y - 16,
    w: cardBox.w + 32,
    h: cardBox.h + 32,
  },
  { x: 84, y: 44, w: 640, h: 82 },
  { x: 1180, y: 964, w: 740, h: 116 },
];

const margin = 28;
const labelGap = 8;
const dotRoom = 10;
const lineRoom = 7;
const turns = 24;
const reaches = [16, 26, 40, 58, 80, 106, 136, 170, 210, 256, 310];
const crowdReach = 90;
const crowdCost = 26;
const levelCost = 0.6;
const clashCost = 60;
const clashGrowth = 1.6;
const rounds = 40;
const starts = 6;
const passReach = 26;
const passCost = 40;
const columnReach = 90;
const columnGap = 60;

const unplaced = 4000;

function dotGap(box: Box, dot: Spot): number {
  return apart(dot, {
    x: clamp(dot.x, box.x, box.x + box.w),
    y: clamp(dot.y, box.y, box.y + box.h),
  });
}

function joint({ x, y, w, h }: Box, dot: Spot): Spot {
  if (dot.x > x && dot.x < x + w)
    return { x: clamp(dot.x, x + 14, x + w - 14), y: dot.y < y ? y : y + h };
  const level = dot.y > y && dot.y < y + h;
  return {
    x: dot.x < x ? x : x + w,
    y: level ? clamp(dot.y, y + 10, y + h - 10) : y + h / 2,
  };
}

function labelAt(dot: SizedDot, x: number, y: number): MapLabel {
  const box = { x, y, w: dot.width, h: dot.height };
  return { id: dot.id, box, from: { x: dot.x, y: dot.y }, to: joint(box, dot) };
}

function fits(
  { id, box, from, to }: MapLabel,
  dots: readonly SizedDot[],
): boolean {
  if (box.x < margin || box.x + box.w > mapSize.w - margin) return false;
  if (box.y < margin || box.y + box.h > mapSize.h - margin) return false;
  if (taken.some((each) => boxGap(box, each) < 0)) return false;
  return dots.every(
    (dot) =>
      dotGap(box, dot) >= dotRoom &&
      (dot.id === id ||
        lineGap(from, to, dot) >= Math.min(lineRoom, apart(from, dot) * 0.6)),
  );
}

function clash(a: MapLabel, b: MapLabel): boolean {
  return (
    boxGap(a.box, b.box) < labelGap ||
    linesCross(a.from, a.to, b.from, b.to) ||
    lineMeetsBox(a.from, a.to, b.box) ||
    lineMeetsBox(b.from, b.to, a.box)
  );
}

function costOf(label: MapLabel, dots: readonly SizedDot[]): number {
  const length = apart(label.from, label.to);
  const offLevel = Math.abs(label.box.y + label.box.h / 2 - label.from.y);
  let cost = length + offLevel * levelCost;
  for (const dot of dots) {
    if (dot.id === label.id) continue;
    const gap = dotGap(label.box, dot);
    const pass = lineGap(label.from, label.to, dot);
    cost += Math.max(0, 1 - gap / crowdReach) * crowdCost;
    if (length > passReach)
      cost += Math.max(0, 1 - pass / passReach) * passCost;
  }
  return cost;
}

function optionsFor(dot: SizedDot, dots: readonly SizedDot[]): Option[] {
  const options: Option[] = [];
  for (const reach of reaches)
    for (let turn = 0; turn < turns; turn++) {
      const angle = (turn / turns) * Math.PI * 2;
      const label = labelAt(
        dot,
        dot.x + Math.cos(angle) * (reach + dot.width / 2) - dot.width / 2,
        dot.y + Math.sin(angle) * (reach + dot.height / 2) - dot.height / 2,
      );
      if (fits(label, dots))
        options.push({ ...label, cost: costOf(label, dots) });
    }
  return options.sort((a, b) => a.cost - b.cost);
}

function cheapest(
  options: readonly Option[],
  others: readonly (Option | undefined)[],
  self: number,
  heat: readonly number[],
): Option | undefined {
  let best: Option | undefined;
  let lowest = Infinity;
  for (const option of options) {
    if (option.cost >= lowest) break;
    let cost = option.cost;
    others.forEach((other, i) => {
      if (i !== self && other && cost < lowest && clash(option, other))
        cost += clashCost * (heat[i] ?? 1);
    });
    if (cost >= lowest) continue;
    best = option;
    lowest = cost;
  }
  return best;
}

function warmClashes(
  chosen: readonly (Option | undefined)[],
  heat: number[][],
): boolean {
  let any = false;
  chosen.forEach((a, i) => {
    chosen.forEach((b, j) => {
      const row = heat[i];
      if (i === j || !a || !b || !row || !clash(a, b)) return;
      any = true;
      row[j] = (row[j] ?? 1) * clashGrowth;
    });
  });
  return any;
}

function innerEdge({ box, from }: MapLabel): { side: number; x: number } {
  if (box.x >= from.x) return { side: 1, x: box.x };
  if (box.x + box.w <= from.x) return { side: -1, x: box.x + box.w };
  return { side: 0, x: 0 };
}

function shiftToward(label: MapLabel, beside: MapLabel): number {
  const own = innerEdge(label);
  const theirs = innerEdge(beside);
  const shift = (theirs.x - own.x) * own.side;
  const near = Math.abs(label.box.y - beside.box.y) <= label.box.h + columnGap;
  if (own.side !== theirs.side || !near) return 0;
  return shift > 0 && shift <= columnReach ? shift * own.side : 0;
}

function inColumn(
  at: number,
  placed: readonly MapLabel[],
  dots: readonly SizedDot[],
): MapLabel | null {
  const label = placed[at];
  const dot = dots.find((each) => each.id === label?.id);
  if (!label || !dot) return null;
  for (const beside of placed) {
    const shift = shiftToward(label, beside);
    if (shift === 0) continue;
    const moved = labelAt(dot, label.box.x + shift, label.box.y);
    const free = placed.every((each, i) => i === at || !clash(moved, each));
    if (free && fits(moved, dots)) return moved;
  }
  return null;
}

function columns(labels: MapLabel[], dots: readonly SizedDot[]): MapLabel[] {
  const placed = [...labels].sort((a, b) => a.box.y - b.box.y);
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let at = 0; at < placed.length; at++) {
      const next = inColumn(at, placed, dots);
      if (!next) continue;
      placed[at] = next;
      moved = true;
    }
    if (!moved) break;
  }
  return placed;
}

function settle(
  options: readonly Option[][],
  start: number,
): (Option | undefined)[] {
  const heat = options.map(() => options.map(() => 1));
  const chosen: (Option | undefined)[] = options.map(() => undefined);
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let step = 0; step < options.length; step++) {
      const i = (start + step) % options.length;
      const next = cheapest(options[i] ?? [], chosen, i, heat[i] ?? []);
      moved ||= next !== chosen[i];
      chosen[i] = next;
    }
    if (!warmClashes(chosen, heat) && !moved) break;
  }
  return chosen;
}

function totalOf(chosen: readonly (Option | undefined)[]): number {
  let total = 0;
  chosen.forEach((a, i) => {
    total += a?.cost ?? unplaced;
    chosen.forEach((b, j) => {
      if (j > i && a && b && clash(a, b)) total += unplaced;
    });
  });
  return total;
}

function layAt(dots: readonly SizedDot[], tries: number): MapLabel[] {
  const options = dots.map((dot) => optionsFor(dot, dots));
  let best = settle(options, 0);
  for (let start = 1; start < Math.min(tries, dots.length); start++) {
    const tried = settle(options, start);
    if (totalOf(tried) < totalOf(best)) best = tried;
  }
  return columns(
    best.filter((each) => each !== undefined),
    dots,
  );
}

function roomy(labels: readonly MapLabel[], dots: readonly MapDot[]): boolean {
  const reach = labels.reduce((sum, { from, to }) => sum + apart(from, to), 0);
  return (
    labels.length === dots.length &&
    reach <= roomyLine * dots.length &&
    labels.every((a, i) => labels.every((b, j) => i === j || !clash(a, b)))
  );
}

export function layLabels(dots: readonly MapDot[]): MapLabel[] {
  let labels: MapLabel[] = [];
  for (const height of heights) {
    labels = layAt(
      dots.map((dot) => ({
        ...dot,
        width: (dot.width * height) / smallest,
        height,
      })),
      height === smallest ? starts : 1,
    );
    if (roomy(labels, dots)) break;
  }
  return labels;
}
