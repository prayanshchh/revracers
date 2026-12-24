import type { MapLabel } from "./map-labels.ts";
import {
  apart,
  type Box,
  cardBox,
  clamp,
  lineGap,
  lineMeetsBox,
  linesCross,
  mapSize,
  type Spot,
} from "./world-map.ts";

interface Way {
  path: Spot[];
  cost: number;
}

const startStep = 40;
const startInset = 40;
const splits = [1, 0, 0.5];
const exits = 48;
const exitReaches = [16, 26, 40, 56, 74, 94, 118, 146, 180, 220, 270];
const clear = 2;
const dotClear = 7;
const labelCost = 5000;
const dotCost = 4000;
const wireCost = 150;
const bendCost = 40;
const cornerCost = 140;
const hookCost = 900;

function startsOn(exit: Spot): Spot[] {
  const { x, y, w, h } = cardBox;
  const starts: Spot[] = [
    { x: clamp(exit.x, x + startInset, x + w - startInset), y },
    { x: x + w, y: clamp(exit.y, y + startInset, y + h - startInset) },
  ];
  for (let at = startInset; at <= w - startInset; at += startStep)
    starts.push({ x: x + at, y });
  for (let at = startInset; at <= h - startInset; at += startStep)
    starts.push({ x: x + w, y: y + at });
  return starts;
}

function grown({ x, y, w, h }: Box, by: number): Box {
  return { x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 };
}

function leaves([from, to]: readonly Spot[]): boolean {
  if (!from || !to) return false;
  return from.y === cardBox.y ? to.y < from.y : to.x > from.x;
}

function routes(from: Spot, to: Spot): Spot[][] {
  const across = to.x - from.x;
  const down = to.y - from.y;
  const slant = Math.min(Math.abs(across), Math.abs(down));
  const rest = {
    x: across - slant * Math.sign(across),
    y: down - slant * Math.sign(down),
  };
  const slanted = splits.map((split) => [
    from,
    { x: from.x + rest.x * split, y: from.y + rest.y * split },
    { x: to.x - rest.x * (1 - split), y: to.y - rest.y * (1 - split) },
    to,
  ]);
  const square = [
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
  ];
  return [...slanted, ...square]
    .map((path) =>
      path.filter(
        (spot, i) => i === 0 || apart(spot, path[i - 1] ?? spot) > 0.5,
      ),
    )
    .filter(leaves);
}

function legCost(
  from: Spot,
  to: Spot,
  { id, from: dot }: MapLabel,
  labels: readonly MapLabel[],
): number {
  const { x, y } = to;
  const outside = x < 0 || y < 0 || x > mapSize.w || y > mapSize.h;
  let cost = apart(from, to) + (outside ? labelCost : 0);
  for (const label of labels) {
    if (lineMeetsBox(from, to, grown(label.box, clear))) cost += labelCost;
    if (label.id === id) continue;
    const room = Math.min(dotClear, apart(dot, label.from) * 0.6);
    if (lineGap(from, to, label.from) < room) cost += dotCost;
    if (linesCross(from, to, label.from, label.to)) cost += wireCost;
  }
  return cost;
}

function bendAt(before: Spot, at: Spot, after: Spot): number {
  const into = { x: at.x - before.x, y: at.y - before.y };
  const out = { x: after.x - at.x, y: after.y - at.y };
  const along =
    (into.x * out.x + into.y * out.y) /
    Math.max(1, apart(before, at) * apart(at, after));
  if (along < 0) return hookCost;
  return along < 0.6 ? cornerCost : bendCost;
}

function costOf(
  path: readonly Spot[],
  own: MapLabel,
  labels: readonly MapLabel[],
  limit: number,
): number {
  let cost = 0;
  path.forEach((at, i) => {
    const before = path[i - 1];
    const after = path[i + 1];
    if (before && after) cost += bendAt(before, at, after);
  });
  for (let i = path.length - 1; i > 0 && cost < limit; i--) {
    const from = path[i - 1];
    const to = path[i];
    if (from && to) cost += legCost(from, to, own, labels);
  }
  return cost;
}

function exitsOf(own: MapLabel, labels: readonly MapLabel[]): Spot[] {
  const dot = own.from;
  const found: Spot[] = [];
  for (let turn = 0; turn < exits; turn++) {
    const angle = (turn / exits) * Math.PI * 2;
    for (const reach of exitReaches) {
      const spot = {
        x: dot.x + Math.cos(angle) * reach,
        y: dot.y + Math.sin(angle) * reach,
      };
      if (legCost(dot, spot, own, labels) >= dotCost) break;
      found.push(spot);
    }
  }
  return found;
}

function bestWay(
  exit: Spot,
  own: MapLabel,
  labels: readonly MapLabel[],
  known: Way,
): Way {
  const dot = own.from;
  let best = known;
  for (const start of startsOn(exit)) {
    if (apart(start, exit) + apart(exit, dot) >= best.cost) continue;
    for (const way of routes(start, exit)) {
      const path = exit === dot ? way : [...way, dot];
      const cost = costOf(path, own, labels, best.cost);
      if (cost < best.cost) best = { path, cost };
    }
  }
  return best;
}

export function linkTo(id: string, labels: readonly MapLabel[]): Spot[] {
  const own = labels.find((label) => label.id === id);
  if (!own) return [];
  let best = bestWay(own.from, own, labels, { path: [], cost: Infinity });
  if (best.cost < dotCost) return best.path;
  for (const exit of exitsOf(own, labels))
    best = bestWay(exit, own, labels, best);
  return best.path;
}
