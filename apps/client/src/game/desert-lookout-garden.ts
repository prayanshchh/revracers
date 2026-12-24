import { Vector2, type Vector3 } from "three";
import {
  basin,
  benches,
  bollards,
  edge,
  groundAt,
  lanterns,
  ovalAt,
  parasols,
  plaza,
  rise,
  sidesOf,
  terrace,
  type Way,
  ways,
} from "./desert-lookout-hill.ts";
import {
  arc,
  at,
  circle,
  dark,
  type Finish,
  kinds,
  type Kit,
  type Lookout,
  pairsOf,
  plain,
  polar,
  rail,
  type Rgb,
  spaced,
  type Spot,
  stepped,
} from "./desert-lookout-kit.ts";
import { parasol } from "./desert-lookout-parasol.ts";
import { along, chance } from "./desert-lookout-plan.ts";

interface Layer {
  lift: number;
  finish: Finish;
}

type Sides = [Vector2, Vector2][];

const pale: Rgb = [0.62, 0.585, 0.51];
const slate: Rgb = [0.29, 0.34, 0.345];
const asphalt: Rgb = [0.085, 0.086, 0.09];
const joint: Rgb = [0.27, 0.26, 0.24];
const ink: Rgb = [0.006, 0.009, 0.03];
const lining: Rgb = [0.24, 0.26, 0.34];
const blue: Rgb = [0.002, 0.008, 0.2];
const candle: Rgb = [1, 0.6, 0.2];
const amber: Rgb = [1, 0.47, 0.08];
const wick: Rgb = [1, 0.82, 0.55];
const stone: Layer = { lift: 0.05, finish: { kind: kinds.paving, tint: pale } };
const tile: Layer = {
  lift: 0.075,
  finish: { kind: kinds.paving, tint: slate },
};
const road: Layer = {
  lift: 0.1,
  finish: { kind: kinds.road, tint: asphalt },
};
const layers: Record<Way["finish"], Layer> = { stone, tile, road };
const wideStep = 2.6;
const kerb = 0.3;
const ovalLift = 0.13;
const ovalSides = 72;
const rimWide = 0.5;
const waterDrop = 0.42;
const wallRows = 112;
const wallStops = 17;
const railFrom = 0.8;
const plazaRings = [3.1, 5.4];
export const post = { tall: 4.3, half: 0.13, tiers: 14, glow: 0.3, lamp: 9 };
export const bollard = { tall: 1.05, half: 0.1, tiers: 4, glow: 0.8, lamp: 14 };

function drape(kit: Kit, sides: Sides, { lift, finish }: Layer) {
  const wide = Math.max(...sides.map(([a, b]) => a.distanceTo(b)));
  const columns = Math.max(1, Math.ceil(wide / wideStep));
  const rows = sides.map(([a, b]) =>
    Array.from({ length: columns + 1 }, (_, k) => {
      const p = a.clone().lerp(b, k / columns);
      return at(p, rise(p.x, p.y) + lift);
    }),
  );
  const sheet = (corners: (Vector3 | undefined)[]) => {
    const [a, b, c, d] = corners;
    if (!a || !b || !c || !d) return;
    kit.quad(
      [a, b, c, d],
      [a, b, c, d].map(({ x, z }): Spot => [x, z]),
      finish,
    );
  };
  const low = (p?: Vector3) => p && at(new Vector2(p.x, p.z), p.y - kerb);
  for (const [near, far] of pairsOf(rows, false)) {
    for (let k = 0; k < columns; k++)
      sheet([near[k], far[k], far[k + 1], near[k + 1]]);
    for (const k of [0, columns])
      sheet([near[k], far[k], low(far[k]), low(near[k])]);
  }
}

function apron(kit: Kit, { centre, radius }: Lookout) {
  const inner = along(arc(centre, radius + 0.08, 0.055, 0.62), 12);
  const outer = along(
    edge.slice(0, 3).map(([x, z]) => new Vector2(x, z)),
    inner.length,
  );
  drape(
    kit,
    inner.map((p, k) => [p, outer[k] ?? p]),
    stone,
  );
}

function circus(kit: Kit) {
  const { x, z, radius } = plaza;
  drape(
    kit,
    Array.from({ length: 13 }, (_, k): [Vector2, Vector2] => {
      const turn = (Math.PI * (k + 0.02)) / 12.04;
      const half = Math.sin(turn) * radius;
      const row = z - Math.cos(turn) * radius;
      return [new Vector2(x - half, row), new Vector2(x + half, row)];
    }),
    { lift: 0.09, finish: tile.finish },
  );
  for (const ring of plazaRings)
    drape(
      kit,
      sidesOf(
        circle(new Vector2(x, z), ring, 40).map((p) => [p.x, p.y, 0.24]),
        9,
      ),
      { lift: 0.105, finish: stone.finish },
    );
}

function forecourt(kit: Kit) {
  const middle = new Vector2(basin.x, basin.z);
  const ring = (radius: number) => circle(middle, radius, ovalSides);
  const around = Array.from({ length: ovalSides }, (_, k) =>
    ovalAt((-2 * Math.PI * k) / ovalSides),
  );
  const border = around.map((p) => {
    const out = p.clone().sub(middle);
    return out.setLength(out.length() + 0.22).add(middle);
  });
  const top = terrace + ovalLift;
  const water = terrace - waterDrop;
  kit.lip(around, ring(basin.radius + rimWide), top, stone.finish);
  kit.lip(border, around, top, plain(joint));
  kit.wall(border, [terrace - kerb, top], plain(joint));
  kit.lip(
    ring(basin.radius + rimWide),
    ring(basin.radius),
    top + 0.02,
    plain(lining),
  );
  kit.wall(ring(basin.radius), [water - 0.1, top + 0.02], plain(lining));
  kit.wall(ring(basin.radius - 0.03), [top - 0.3, top - 0.05], plain(blue, 3));
  kit.flat(ring(basin.radius), water, 1, {
    kind: kinds.water,
    tint: ink,
    glow: 0.8,
  });
}

function bounds(kit: Kit) {
  const line = along(
    edge.slice(0, wallStops).map(([x, z]) => new Vector2(x, z)),
    wallRows,
  ).reverse();
  stepped(
    kit,
    line,
    line.map(({ x, y }) => rise(x, y) + 0.15),
  );
  const feet = spaced(line, 1.52, false)
    .map((p) => at(p, rise(p.x, p.y) + 0.15))
    .filter(({ y }) => y > railFrom);
  rail(kit, feet, false);
}

export function light(kit: Kit, [x, z]: Spot, make: typeof post) {
  const { tall, half, tiers, glow, lamp } = make;
  const spot = new Vector2(x, z);
  const ground = groundAt(x, z);
  const turn = chance(x * 1.3) * 1.5;
  kit.block(
    at(spot, ground - 0.2),
    [half, half],
    turn,
    tall + 0.2,
    plain(dark),
  );
  kit.block(
    at(spot, ground + tall),
    [0.05, 0.05],
    turn,
    0.06,
    plain(wick, lamp),
  );
  const pitch = (tall * 0.68) / tiers;
  for (let k = 0; k < tiers * 4; k++) {
    const seed = k * 3.1 + x;
    if (chance(seed) < 0.12) continue;
    const angle = turn + (k % 4) * (Math.PI / 2);
    const face = polar(spot, half + 0.012, angle);
    const across = polar(new Vector2(), half, angle + Math.PI / 2);
    const foot = ground + tall * 0.24 + Math.floor(k / 4) * pitch;
    const middle = (chance(seed + 0.7) - 0.5) * 0.8;
    const cuts = [1, -1, -1, 1].map((side, c) => {
      const reach = middle + side * (0.18 + chance(seed + c * 1.9) * 0.3);
      const high = (c > 1 ? 0.7 : 0.1) + chance(seed + c * 2.7) * 0.3;
      return at(
        face.clone().addScaledVector(across, reach),
        foot + pitch * high,
      );
    });
    kit.quad(cuts, [], plain(candle, glow));
  }
}

function bench(kit: Kit, [x, z, turn]: [number, number, number]) {
  const spot = new Vector2(x, z);
  const y = groundAt(x, z);
  kit.block(at(spot, y), [2.3, 0.26], turn, 0.46, stone.finish);
  kit.block(at(spot, y + 0.12), [2.31, 0.27], turn, 0.07, plain(amber, 1.5));
}

export function garden(kit: Kit, spot: Lookout) {
  for (const { finish, line } of ways)
    drape(kit, sidesOf(line, wideStep), layers[finish]);
  apron(kit, spot);
  circus(kit);
  forecourt(kit);
  bounds(kit);
  for (const place of lanterns) light(kit, place, post);
  for (const place of bollards) light(kit, place, bollard);
  for (const place of benches) bench(kit, place);
  parasols.forEach(([x, z, under], k) => {
    parasol(kit, {
      centre: new Vector2(x, z),
      under,
      ground: groundAt(x, z),
      seed: 19 + k * 7,
    });
  });
}
