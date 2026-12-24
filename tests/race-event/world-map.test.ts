import { describe, expect, test } from "vitest";
import { buildUpVenue } from "../../apps/client/src/game/buildup-venues.ts";
import { tracks } from "../../apps/client/src/game/settings.ts";
import {
  layLabels,
  type MapDot,
  type MapLabel,
} from "../../apps/client/src/game/map-labels.ts";
import { linkTo } from "../../apps/client/src/game/map-link.ts";
import {
  cardBox,
  type Heading,
  mapSize,
  nextTo,
  spotOf,
} from "../../apps/client/src/game/world-map.ts";

const cities: Record<string, readonly [number, number]> = {
  Melbourne: [-37.85, 144.97],
  Shanghai: [31.34, 121.22],
  Suzuka: [34.84, 136.54],
  Sakhir: [26.032, 50.511],
  Jeddah: [21.63, 39.1],
  Miami: [25.96, -80.24],
  Imola: [44.34, 11.72],
  Monaco: [43.73, 7.42],
  Barcelona: [41.57, 2.26],
  Montreal: [45.5, -73.52],
  Spielberg: [47.22, 14.76],
  Silverstone: [52.08, -1.02],
  Spa: [50.44, 5.97],
  Budapest: [47.58, 19.25],
  Zandvoort: [52.39, 4.54],
  Monza: [45.616, 9.281],
  Baku: [40.37, 49.85],
  Singapore: [1.29, 103.86],
  Austin: [30.133, -97.641],
  "Mexico City": [19.4, -99.09],
  "Sao Paulo": [-23.7, -46.7],
  "Las Vegas": [36.115, -115.173],
  Lusail: [25.49, 51.454],
  "Yas Island": [24.47, 54.6],
};

const headings: readonly Heading[] = ["left", "right", "up", "down"];
const stepTabs = { x: 100, y: 60, w: 600, h: 50 };
const keyBar = { x: 1240, y: 980, w: 580, h: 48 };

function dotsOf(places: Record<string, readonly [number, number]>): MapDot[] {
  return Object.entries(places).map(([id, place]) => ({
    id,
    ...spotOf(place),
    width: 66 + id.length * 13,
  }));
}

const maps: readonly [string, MapDot[], number][] = [
  ["24 cities", dotsOf(cities), 44],
  [
    "10 cities",
    dotsOf(Object.fromEntries(Object.entries(cities).slice(0, 10))),
    56,
  ],
  [
    "the circuits in the game",
    dotsOf(
      Object.fromEntries(
        tracks.map(({ id, label }) => [label, buildUpVenue(id).coordinates]),
      ),
    ),
    56,
  ],
];

interface Point {
  x: number;
  y: number;
}

interface Box extends Point {
  w: number;
  h: number;
}

function overlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

function pointsOn(from: Point, to: Point): Point[] {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / Math.max(1, steps),
    y: from.y + ((to.y - from.y) * i) / Math.max(1, steps),
  }));
}

function cross(a: MapLabel, b: MapLabel): boolean {
  const others = pointsOn(b.from, b.to);
  return pointsOn(a.from, a.to).some((p) =>
    others.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.8),
  );
}

function faultsOf(label: MapLabel, dots: readonly MapDot[]): string[] {
  const { id, box } = label;
  const screen = { x: 0, y: 0, ...mapSize };
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y + box.h },
  ];
  return [
    ...corners
      .filter((corner) => !overlap({ ...corner, w: 0, h: 0 }, screen))
      .map(() => `${id} leaves the screen`),
    ...[cardBox, stepTabs, keyBar]
      .filter((panel) => overlap(box, panel))
      .map(() => `${id} covers a panel`),
    ...dots
      .filter((dot) => overlap(box, { ...dot, w: 0, h: 0 }))
      .map((dot) => `${id} covers the dot of ${dot.id}`),
  ];
}

function clashesOf(a: MapLabel, b: MapLabel): string[] {
  const under = pointsOn(a.from, a.to).some((point) =>
    overlap({ ...point, w: 0, h: 0 }, b.box),
  );
  return [
    ...(overlap(a.box, b.box) ? [`${a.id} covers ${b.id}`] : []),
    ...(under ? [`the line of ${a.id} runs under ${b.id}`] : []),
    ...(cross(a, b) ? [`the lines of ${a.id} and ${b.id} cross`] : []),
  ];
}

function linkFaults(id: string, labels: readonly MapLabel[]): string[] {
  const link = linkTo(id, labels);
  const points = link.slice(1).flatMap((to, i) => pointsOn(link[i] ?? to, to));
  const own = labels.find((label) => label.id === id)?.from;
  const near = (point: Point, dot: Point) =>
    Math.hypot(point.x - dot.x, point.y - dot.y) <
    Math.min(6, Math.hypot(dot.x - (own?.x ?? 0), dot.y - (own?.y ?? 0)) / 2);
  const end = link.at(-1);
  if (!own || !end || Math.hypot(end.x - own.x, end.y - own.y) > 1)
    return [`the line misses ${id}`];
  return labels.flatMap((label) => [
    ...(points.some((point) => overlap({ ...point, w: 0, h: 0 }, label.box))
      ? [`the line to ${id} runs under ${label.id}`]
      : []),
    ...(label.id !== id && points.some((point) => near(point, label.from))
      ? [`the line to ${id} runs over the dot of ${label.id}`]
      : []),
  ]);
}

describe.each(maps)("%s on the world map", (_, dots, height) => {
  const labels = layLabels(dots);

  test("every circuit has a label that covers no other label, dot, line or panel", () => {
    const ids = (list: readonly { id: string }[]) =>
      list.map(({ id }) => id).sort();
    expect(ids(labels)).toEqual(ids(dots));
    expect(new Set(labels.map(({ box }) => box.h))).toEqual(new Set([height]));
    expect(
      labels.flatMap((a) => [
        ...faultsOf(a, dots),
        ...labels.flatMap((b) => (a === b ? [] : clashesOf(a, b))),
      ]),
    ).toEqual([]);
  });

  test("the line from the card reaches every circuit without touching another one", () => {
    expect(dots.flatMap(({ id }) => linkFaults(id, labels))).toEqual([]);
  });

  test("the arrow keys lead from every circuit to every other one", () => {
    for (const { id } of dots) {
      const seen = new Set([id]);
      for (const at of seen)
        for (const heading of headings) {
          const next = nextTo(at, heading, dots);
          if (next) seen.add(next);
        }
      expect(seen.size, `circuits reached from ${id}`).toBe(dots.length);
    }
  });
});
