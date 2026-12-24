import { hungPart } from "./hung-print.ts";
import { structureParts } from "./stand-footing.ts";
import plan from "../../../../content/tracks/pearl-oasis/stands.json";
import { arcade, mainEnds } from "./oasis-stands-ends.ts";
import { fanDressing } from "./oasis-stands-fans.ts";
import { Kit } from "./oasis-stands-kit.ts";
import { screen, type ScreenSpec } from "./oasis-stands-screens.ts";
import {
  type LightSpec,
  lightRoof,
  lightShape,
  lightStand,
  seatPalette,
  walkwayFloor,
} from "./oasis-stands-light.ts";
import {
  levels,
  type MainSpec,
  mainRoof,
  mainShape,
  mainStand,
  seatPlan,
  seats,
  seatSpots,
} from "./oasis-stands-main.ts";
import type { StandPlan } from "./grandstand.ts";
import type { OasisSite } from "./oasis-site.ts";
import { bleachers } from "./oasis-fanzones.ts";
import { height } from "./oasis-terrain.ts";
import { Builder, type Part } from "./training-layout.ts";

type Ground = (x: number, z: number) => number;

function shapes(ground: Ground) {
  return {
    main: mainShape(plan.main as MainSpec, ground),
    light: [...(plan.light as LightSpec[]), ...bleachers].map((spec, i) =>
      lightShape(spec, i, ground),
    ),
  };
}

export function oasisStandParts(site: OasisSite): Part[] {
  const { main, light } = shapes(site.ground);
  const bulbs = new Builder(3);
  const kit = new Kit(new Builder(3), bulbs);
  const chairs = new Kit(new Builder(3));
  const displays = new Builder(1);
  mainStand(kit, main);
  mainEnds(kit, main);
  arcade(kit, main);
  seats(chairs, main.rows);
  for (const spec of plan.screens as ScreenSpec[])
    screen(kit, spec, site.ground, displays);
  for (const shape of light) {
    lightStand(kit, shape);
    seats(chairs, shape.rows, seatPalette);
  }
  const print = new Builder(1);
  fanDressing(chairs, main, light, print);
  return [
    hungPart(print.part("oasis stand banners", "track oasis pit print"), {
      sheet: 0.5,
      cloth: true,
    }),
    bulbs.part("oasis stand lighting", "track oasis light haze"),
    displays.part("grandstand displays", "track oasis venue display"),
    kit.mesh.part("grandstands", "track oasis stands"),
    chairs.mesh.part("grandstand seats", "track oasis stands"),
    ...structureParts(kit.structure),
  ];
}

export function oasisSeats(ground: Ground = height): number[] {
  const { main, light } = shapes(ground);
  const spots: number[] = [];
  seatSpots(main.rows, spots, 0.2);
  for (const shape of light) seatSpots(shape.rows, spots, 0.9);
  return spots;
}

export function oasisStandPlans(ground: Ground = height): StandPlan[] {
  const { main, light } = shapes(ground);
  const lower = main.rows.filter((row) => row.d < levels.walkFront);
  const upper = main.rows.filter((row) => row.d > levels.walkFront);
  const roof = mainRoof(main);
  return [
    seatPlan(
      lower,
      main.length,
      { lateral: 0, height: levels.lowerLift, top: 1.25, back: 0.78 },
      roof,
    ),
    seatPlan(
      upper,
      main.length,
      { lateral: levels.walkFront - 0.05, height: levels.walkLift, top: 0.95 },
      roof,
    ),
    ...light.map((shape) =>
      seatPlan(
        shape.rows,
        shape.length,
        {
          lateral: 0,
          height: shape.lift,
          top: 1.05,
          floor: walkwayFloor(shape),
        },
        lightRoof(shape),
      ),
    ),
  ].filter((plan) => plan !== null);
}
