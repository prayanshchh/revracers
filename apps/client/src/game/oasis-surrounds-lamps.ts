import type { LampSpot } from "./desert-lamps.ts";
import { box, Builder, type Part, up } from "./training-layout.ts";

const lotEvery = 2;
const roadEvery = 3;
const poolSteps = 16;
const lotPool = 15;
const roadPool = 11;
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

export function oasisLampPools(lots: LampSpot[], roads: LampSpot[]): Part[] {
  const pools = new Builder(2);
  const bulbs = new Builder(2);
  lots.forEach((spot, index) => {
    if (index % lotEvery !== 0) return;
    pool(pools, spot, lotPool, 1);
    bulb(bulbs, spot);
  });
  roads.forEach((spot, index) => {
    if (index % roadEvery !== 0) return;
    pool(pools, spot, roadPool, 0.8);
    bulb(bulbs, spot);
  });
  return [
    pools.part("lamp pools", "track oasis lamp pool"),
    bulbs.part("lamp bulbs", "track oasis lamp bulb"),
  ];
}
