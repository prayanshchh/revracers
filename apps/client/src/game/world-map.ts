export interface Spot {
  x: number;
  y: number;
}

export interface Box extends Spot {
  w: number;
  h: number;
}

export type Heading = "left" | "right" | "up" | "down";

export const mapSize = { w: 1920, h: 1080 };
export const cardBox: Box = { x: 100, y: 503, w: 680, h: 482 };

const origin = { x: 1104, y: 540 };
const perDegree = 5.07;
const perRadian = 290.49;

const headings: Record<Heading, Spot> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};
const sideways = 2;
const outsideCone = 4000;

export function spotOf([lat, lon]: readonly [number, number]): Spot {
  const north = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return { x: origin.x + perDegree * lon, y: origin.y - perRadian * north };
}

export function nextTo(
  id: string,
  heading: Heading,
  dots: readonly (Spot & { id: string })[],
): string | null {
  const from = dots.find((dot) => dot.id === id);
  if (!from) return null;
  const { x, y } = headings[heading];
  let best: string | null = null;
  let shortest = Infinity;
  for (const dot of dots) {
    const along = (dot.x - from.x) * x + (dot.y - from.y) * y;
    if (along <= 0) continue;
    const across = Math.abs((dot.x - from.x) * y + (dot.y - from.y) * x);
    const far = across > along * sideways ? outsideCone : 0;
    const length = along + across * sideways + far;
    if (length >= shortest) continue;
    best = dot.id;
    shortest = length;
  }
  return best;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function apart(a: Spot, b: Spot): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function boxGap(a: Box, b: Box): number {
  return Math.max(
    a.x - b.x - b.w,
    b.x - a.x - a.w,
    a.y - b.y - b.h,
    b.y - a.y - a.h,
  );
}

function turnOf(a: Spot, b: Spot, c: Spot): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

export function linesCross(a: Spot, b: Spot, c: Spot, d: Spot): boolean {
  return (
    turnOf(a, b, c) * turnOf(a, b, d) < 0 &&
    turnOf(c, d, a) * turnOf(c, d, b) < 0
  );
}

export function lineMeetsBox(from: Spot, to: Spot, box: Box): boolean {
  const { x, y, w, h } = box;
  const point = { x: to.x, y: to.y, w: 0, h: 0 };
  return (
    boxGap(point, box) < 0 ||
    boxGap({ ...point, x: from.x, y: from.y }, box) < 0 ||
    linesCross(from, to, { x, y }, { x: x + w, y: y + h }) ||
    linesCross(from, to, { x: x + w, y }, { x, y: y + h })
  );
}

export function lineGap(from: Spot, to: Spot, spot: Spot): number {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const along =
    ((spot.x - from.x) * x + (spot.y - from.y) * y) /
    Math.max(1, x * x + y * y);
  const t = clamp(along, 0, 1);
  return apart(spot, { x: from.x + x * t, y: from.y + y * t });
}
