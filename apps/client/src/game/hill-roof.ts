import * as THREE from "three/webgpu";
import { seeded } from "./random.ts";
import { beam } from "./street-layout.ts";
import { geometryOf } from "./training-ground.ts";
import { box, Builder, place, type Station, wrap } from "./training-layout.ts";

type Tone = readonly [number, number, number];
type Span = readonly [from: number, to: number];

const run: Span = [5488, 5800];
const seed = 7741;
const skyward = 60;
const packaged = { every: 15, chance: 0.72, lateral: 35.4 };
const condensers = { every: 11, chance: 0.6, laterals: [32.6, 51.6] };
const vents = { every: 6.5, chance: 0.55, laterals: [42, 44.7] };
const patches = { every: 13, chance: 0.6 };
const cabinet: Tone = [0.4, 0.44, 0.38];
const cream: Tone = [0.62, 0.6, 0.53];
const steel: Tone = [0.44, 0.45, 0.45];
const shadow: Tone = [0.05, 0.052, 0.055];
const kerbTone: Tone = [0.42, 0.4, 0.36];

class Paint {
  readonly shape = new Builder(1);
  private readonly tones: number[] = [];

  lay(tone: Tone, level: number, draw: (shape: Builder) => void): void {
    const from = this.shape.count;
    draw(this.shape);
    for (let i = from; i < this.shape.count; i++)
      this.tones.push(...tone.map((value) => value * level));
  }

  geometry(): THREE.BufferGeometry {
    const made = geometryOf(this.shape.part("roof plant", "track venue plant"));
    made.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(this.tones), 3),
    );
    return made;
  }
}

interface Spot {
  at: (along: number, rise: number, out: number) => number[];
  axes: number[][];
}

type Random = () => number;

function spotOn(
  station: Station,
  lateral: number,
  height: number,
  skew: number,
): Spot {
  const [x = 0, , z = 0] = place(station, lateral);
  const out = [
    station.lx * Math.cos(skew) - station.lz * Math.sin(skew),
    0,
    station.lz * Math.cos(skew) + station.lx * Math.sin(skew),
  ];
  const along = [out[2] ?? 0, 0, -(out[0] ?? 0)];
  return {
    at: (a, rise, o) => [
      x + (along[0] ?? 0) * a + (out[0] ?? 0) * o,
      height + rise,
      z + (along[2] ?? 0) * a + (out[2] ?? 0) * o,
    ],
    axes: [along, [0, 1, 0], out],
  };
}

function slats(
  paint: Paint,
  spot: Spot,
  panel: {
    along: number;
    low: number;
    high: number;
    out: number;
    half: number;
  },
): void {
  const { along, low, high, out, half } = panel;
  const middle = (low + high) / 2;
  paint.lay(shadow, 1, (shape) => {
    box(
      shape,
      spot.at(along, middle, out),
      [half, (high - low) / 2, 0.012],
      spot.axes,
    );
  });
  const count = Math.max(4, Math.round((high - low) / 0.16));
  for (let k = 0; k < count; k++)
    paint.lay(steel, 0.62 + 0.05 * (k % 3), (shape) => {
      box(
        shape,
        spot.at(
          along,
          low + ((k + 0.5) * (high - low)) / count,
          out + Math.sign(out) * 0.02,
        ),
        [half, 0.03, 0.02],
        spot.axes,
      );
    });
}

function packagedUnit(paint: Paint, spot: Spot, next: Random): void {
  const long = 1.5 + 1.5 * next();
  const deep = 0.95 + 0.3 * next();
  const tall = 1.35 + 0.8 * next();
  const level = 0.82 + 0.36 * next();
  const tone = next() < 0.22 ? cream : cabinet;
  const lay = (
    shade: Tone,
    share: number,
    centre: number[],
    half: number[],
  ) => {
    paint.lay(shade, share, (shape) => {
      box(shape, centre, half, spot.axes);
    });
  };
  lay(kerbTone, 1, spot.at(0, 0.16, 0), [long + 0.12, 0.2, deep + 0.12]);
  lay(tone, level, spot.at(0, 0.36 + tall / 2, 0), [long, tall / 2, deep]);
  lay(tone, level * 0.9, spot.at(0, 0.4 + tall, 0), [
    long + 0.05,
    0.035,
    deep + 0.05,
  ]);
  const doors = Math.round(long * 2);
  for (const side of [-1, 1]) {
    slats(paint, spot, {
      along: long * (next() < 0.5 ? -0.55 : 0.55),
      low: 0.55,
      high: 0.2 + tall,
      out: side * (deep + 0.01),
      half: long * 0.36,
    });
    for (let k = 1; k < doors; k++)
      lay(
        shadow,
        1.6,
        spot.at(-long + (2 * long * k) / doors, 0.36 + tall / 2, side * deep),
        [0.008, tall / 2 - 0.05, 0.006],
      );
  }
  if (next() < 0.6) {
    const end = next() < 0.5 ? -1 : 1;
    lay(steel, 0.95, spot.at(end * (long + 0.5), 0.75, 0.1), [0.5, 0.32, 0.42]);
    lay(steel, 0.9, spot.at(end * (long + 1.0), 0.4, 0.1), [0.3, 0.42, 0.42]);
  }
  for (let k = 0; k < 2; k++)
    lay(
      shadow,
      1.4,
      spot.at((k - 0.5) * long * 0.9, 0.45 + tall, 0),
      [0.36, 0.05, 0.36],
    );
}

function condenserRow(paint: Paint, spot: Spot, next: Random): void {
  const count = 2 + Math.floor(next() * 4);
  const pitch = 1.12 + 0.16 * next();
  for (let k = 0; k < count; k++) {
    if (next() < 0.14) continue;
    const along = (k - count / 2) * pitch + (next() - 0.5) * 0.09;
    const out = (next() - 0.5) * 0.12;
    const tall = 0.4 + 0.12 * next();
    const level = 0.78 + 0.4 * next();
    paint.lay(kerbTone, 0.8, (shape) => {
      box(shape, spot.at(along, 0.06, out), [0.4, 0.06, 0.42], spot.axes);
    });
    paint.lay(cabinet, level, (shape) => {
      box(
        shape,
        spot.at(along, 0.14 + tall, out),
        [0.42, tall, 0.4],
        spot.axes,
      );
    });
    slats(paint, spot, {
      along,
      low: 0.22,
      high: 0.05 + tall * 2,
      out: out - 0.41,
      half: 0.35,
    });
    paint.lay(shadow, 1.3, (shape) => {
      box(
        shape,
        spot.at(along, 0.16 + tall * 2, out),
        [0.29, 0.02, 0.29],
        spot.axes,
      );
    });
  }
  paint.lay(steel, 1.05, (shape) => {
    beam(
      shape,
      spot.at((-count / 2) * pitch - 0.4, 0.1, 0.62),
      spot.at((count / 2) * pitch + 1.5 * next(), 0.1, 0.66),
      0.07,
    );
  });
}

function vent(paint: Paint, spot: Spot, next: Random): void {
  const tall = 0.35 + 0.9 * next() ** 2;
  const wide = 0.11 + 0.14 * next();
  const level = 0.75 + 0.45 * next();
  paint.lay(kerbTone, 0.9, (shape) => {
    box(shape, spot.at(0, 0.08, 0), [wide + 0.12, 0.1, wide + 0.12], spot.axes);
  });
  paint.lay(steel, level, (shape) => {
    beam(shape, spot.at(0, 0, 0), spot.at(0.02, tall, 0.01), wide * 1.7);
    box(
      shape,
      spot.at(0.02, tall + 0.07, 0.01),
      [wide + 0.1, 0.07, wide + 0.1],
      spot.axes,
    );
  });
}

function patch(paint: Paint, spot: Spot, next: Random): void {
  const level = 1.1 + 0.55 * next();
  paint.lay(kerbTone, level, (shape) => {
    box(
      shape,
      spot.at(0, 0.004, 0),
      [0.6 + 1.9 * next(), 0.008, 0.5 + 0.9 * next()],
      spot.axes,
    );
  });
}

export function roofPlant(
  roof: THREE.Mesh | undefined,
  list: Station[],
  length: number,
): THREE.BufferGeometry | null {
  if (!roof) return null;
  const next = seeded(seed);
  const paint = new Paint();
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const spacing = length / list.length;
  const spot = (s: number, lateral: number): Spot | null => {
    const station = list[Math.floor(wrap(s, length) / spacing)];
    if (!station) return null;
    const [x = 0, , z = 0] = place(station, lateral);
    ray.set(new THREE.Vector3(x, skyward, z), down);
    const hit = ray.intersectObject(roof, false)[0];
    return hit
      ? spotOn(station, lateral, hit.point.y, (next() - 0.5) * 0.03)
      : null;
  };
  const spread = (
    { every, chance }: { every: number; chance: number },
    lateral: () => number,
    build: (paint: Paint, spot: Spot, next: Random) => void,
  ) => {
    for (let s = run[0]; s < run[1]; s += every * (0.55 + 0.9 * next())) {
      const across = lateral();
      if (next() > chance) continue;
      const found = spot(s, across);
      if (found) build(paint, found, next);
    }
  };
  spread(packaged, () => packaged.lateral + (next() - 0.5) * 0.9, packagedUnit);
  for (const lateral of condensers.laterals)
    spread(condensers, () => lateral, condenserRow);
  for (const lateral of vents.laterals)
    spread(vents, () => lateral + (next() - 0.5) * 0.7, vent);
  spread(patches, () => 32 + 20 * next(), patch);
  return paint.shape.count > 0 ? paint.geometry() : null;
}
