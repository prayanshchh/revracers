import { lightHaze } from "./oasis-stands-kit.ts";
import type { LampSpot } from "./desert-lamps.ts";
import { box, Builder, type Part, up } from "./training-layout.ts";

const poolSteps = 16;
const lotPool = 24;
const roadPool = 18;
const poolLift = 0.07;
const bulbDrop = 0.12;

function pool(mesh: Builder, spot: LampSpot, radius: number, gain: number) {
  const [x = 0, , z = 0] = spot.head;
  const y = (spot.aim[1] ?? 0) + poolLift;
  const first = mesh.count;
  mesh.vertex([x, y, z], up, [
    [0, 0],
    [gain, 0],
  ]);
  for (let k = 0; k < poolSteps; k++) {
    const t = (k / poolSteps) * Math.PI * 2;
    mesh.vertex([x + Math.cos(t) * radius, y, z + Math.sin(t) * radius], up, [
      [Math.cos(t), Math.sin(t)],
      [gain, 0],
    ]);
  }
  for (let k = 0; k < poolSteps; k++)
    mesh.index.push(first, first + 1 + ((k + 1) % poolSteps), first + 1 + k);
}

function bulb(mesh: Builder, spot: LampSpot) {
  const [x = 0, y = 0, z = 0] = spot.head;
  box(
    mesh,
    [x, y - bulbDrop, z],
    [0.32, 0.05, 0.14],
    [[1, 0, 0], up, [0, 0, 1]],
    [
      [0, 0],
      [1, 0],
    ],
  );
}

export function avenueLights(lamps: LampSpot[]): Part {
  const pools = new Builder(2);
  for (const lamp of lamps) pool(pools, lamp, 7.9, 1.8);
  return pools.part("paddock light pools", "track oasis lamp pool");
}

export function oasisLampPools(
  lots: LampSpot[],
  roads: LampSpot[],
  ground: (x: number, z: number) => number,
): Part[] {
  const haze = new Builder(3);
  const glow = (spot: LampSpot, power: number) => {
    const [x = 0, y = 0, z = 0] = spot.head;
    lightHaze(
      haze,
      [x, ground(x, z) + y - (spot.aim[1] ?? 0) - bulbDrop, z],
      4.8,
      power,
      0.037,
    );
  };
  const pools = new Builder(2);
  const bulbs = new Builder(2);
  lots.forEach((spot) => {
    pool(pools, spot, lotPool, 1.47);
    glow(spot, 0.62);
    bulb(bulbs, spot);
  });
  roads.forEach((spot) => {
    pool(pools, spot, roadPool, 1.09);
    glow(spot, 0.49);
    bulb(bulbs, spot);
  });
  return [
    haze.part("oasis street lighting", "track oasis light haze"),
    pools.part("lamp pools", "track oasis lamp pool"),
    bulbs.part("lamp bulbs", "track oasis lamp bulb"),
  ];
}
