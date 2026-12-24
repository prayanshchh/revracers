import { ShapeUtils } from "three";
import type { LampSpot } from "./desert-lamps.ts";
import { type Footprint, ringOf, wallLights } from "./desert-buildings.ts";
import { lampKit, lampParts } from "./lamp-kit.ts";
import { oasisBuildings, type Suburb } from "./oasis-surrounds-buildings.ts";
import type { Part } from "./training-layout.ts";

const parapet = 0.9;
const overDoors = 1.9;

const brianza: Suburb = {
  walls: [
    [0.6, 0.49, 0.3],
    [0.63, 0.57, 0.45],
    [0.55, 0.52, 0.46],
    [0.62, 0.45, 0.31],
    [0.58, 0.55, 0.48],
    [0.52, 0.42, 0.29],
  ],
  cladding: [
    [0.47, 0.49, 0.48],
    [0.53, 0.52, 0.48],
    [0.36, 0.4, 0.38],
  ],
  roof: [0.27, 0.265, 0.25],
  merlons: 0,
  archedFrom: Infinity,
  hallFrom: 900,
  pipes: 0.3,
  coolers: 0.04,
  lamps: false,
  tiled: 19,
  worked: true,
};

export function parkBuildings(
  buildings: Footprint[],
  ground: (x: number, z: number) => number,
  spots: LampSpot[],
): Part[] {
  const lamps = { spots, lamps: lampKit("damp") };
  for (const { ring, height } of buildings) {
    const corners = ringOf(ring);
    const base = Math.min(...corners.map(({ x, y }) => ground(x, y)));
    const area = Math.abs(ShapeUtils.area(corners));
    const raised = area > brianza.hallFrom && height > 6 ? overDoors : 0;
    wallLights(lamps, corners, base + raised, height - raised);
  }
  const [walls, trim] = oasisBuildings(
    buildings.map((lot) => ({ ...lot, height: lot.height + parapet })),
    ground,
    brianza,
  );
  return [
    ...(walls ? [{ ...walls, name: "scenery walls" }] : []),
    ...(trim ? [{ ...trim, name: "scenery trim" }] : []),
    ...lampParts(lamps.lamps, "scenery lamp"),
  ];
}
