import { buildingParts } from "./oasis-pit-building.ts";
import { garageParts, garageSide, pitLamps } from "./oasis-pit-garages.ts";
import { lightHaze } from "./oasis-stands-kit.ts";
import { avenueLights } from "./oasis-surrounds-lamps.ts";
import { pitGates, speedBoardArt } from "./oasis-pit-gates.ts";
import { pitBoxes, pitStrip } from "./oasis-pit-lane.ts";
import { pitPlatform } from "./oasis-pit-platform.ts";
import { visitors } from "./oasis-pit-reception.ts";
import { pitRigs } from "./oasis-pit-rigs.ts";
import {
  edgePaint,
  pitGround,
  pitRoad,
  pitRoadPart,
} from "./oasis-pit-road.ts";
import { pitWallStands } from "./oasis-pit-wall.ts";
import { paddockLamps, paddockParts } from "./oasis-pit-paddock.ts";
import { pitPlan } from "./oasis-pit-plan.ts";
import type { OasisSite } from "./oasis-site.ts";
import {
  type CrewSpot,
  crewSpots,
  type GarageCar,
  garageCars,
  pitKit,
} from "./street-pit.ts";
import { Builder, type Part } from "./training-layout.ts";

const signBack = 0.7;

export function oasisPitParts(site: OasisSite): Part[] {
  const pit = pitPlan(site);
  const body = new Builder(3);
  const fabric = new Builder(1);
  const ground = new Builder(3);
  const garage = new Builder(3);
  const interior = new Builder(3);
  const signage = new Builder(1);
  const fronds = new Builder(2);
  const rigLabels = new Builder(3);
  buildingParts(pit, body, fabric, signage);
  const haze = new Builder(3);
  garageParts(pit, body, { garage, interior, signage, haze });
  paddockParts(pit, body, ground, fronds, signage);
  const gates = pitGates(site.list, site.track, site.edges, signage);
  const side = garageSide(pit);
  const rigs = pitRigs(
    site.list,
    site.length,
    side,
    site.track.pitLane.boxLateral,
    rigLabels,
  );
  const road = new Builder(2);
  const lane = pitGround(site, road);
  pitRoad(lane);
  const platform = pitPlatform(lane);
  const avenue = paddockLamps(pit);
  for (const {
    head: [x = 0, y = 0, z = 0],
  } of avenue)
    lightHaze(haze, [x, y, z], 2.18, 0.65, 0.08);
  site.spots.push(...pitLamps(pit), ...avenue);
  return [
    pitRoadPart(road),
    pitStrip(lane),
    edgePaint(site),
    platform,
    avenueLights(avenue),
    haze.part("oasis pit lighting", "track oasis light haze"),
    body.part("pit building", "track oasis pit paint"),
    fabric.part("pit membranes", "track oasis pit membrane"),
    signage.part("pit signage", "track oasis pit print"),
    ground.part("paddock paving", "track oasis pit paint"),
    fronds.part("pit palms", "track oasis pit leaves"),
    garage.part("garage front", "track garage front"),
    rigLabels.part("pit rig labels", "track garage front"),
    interior.part("garage interior", "track garage interior"),
    ...pitKit(
      site.list,
      site.length,
      { ...side, wall: side.wall - signBack },
      site.track.pitLane,
      {
        stands: true,
        booms: true,
      },
    ).map(speedBoardArt),
    ...pitWallStands(site.list, site.length, side),
    gates,
    rigs,
    pitBoxes(site.list, site.length, side, [
      site.track.pitLane.fastLane,
      site.track.pitLane.boxLateral,
    ]),
  ];
}

export function oasisPitCrew(site: OasisSite): {
  crew: CrewSpot[];
  cars: GarageCar[];
} {
  const pit = pitPlan(site);
  const side = garageSide(pit);
  return {
    crew: [
      ...crewSpots(site.list, site.length, side).filter((spot) => spot.garage),
      ...visitors(pit),
    ],
    cars: garageCars(side, site.length),
  };
}
