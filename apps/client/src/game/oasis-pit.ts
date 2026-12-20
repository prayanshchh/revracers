import { pitLaneParts } from "./desert-pitlane.ts";
import { buildingParts } from "./oasis-pit-building.ts";
import { garageParts, garageSide, pitLamps } from "./oasis-pit-garages.ts";
import { lightHaze } from "./oasis-stands-kit.ts";
import { avenueLights } from "./oasis-surrounds-lamps.ts";
import { pitGates, speedBoardArt } from "./oasis-pit-gates.ts";
import { pitBoxes, pitCarpet } from "./oasis-pit-lane.ts";
import { visitors } from "./oasis-pit-reception.ts";
import { pitRigs } from "./oasis-pit-rigs.ts";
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
  garageParts(pit, body, { garage, interior, signage });
  paddockParts(pit, body, ground, fronds, signage);
  pitCarpet(site, pit.sign, signage);
  const gates = pitGates(site.list, site.track, site.edges, signage);
  const side = garageSide(pit);
  const rigs = pitRigs(
    site.list,
    site.length,
    side,
    site.track.pitLane.boxLateral,
    rigLabels,
  );
  const avenue = paddockLamps(pit);
  const lamps = pitLamps(pit);
  const haze = new Builder(3);
  for (const row of [lamps, avenue])
    for (const {
      head: [x = 0, y = 0, z = 0],
    } of row)
      lightHaze(
        haze,
        [x, y, z],
        row === avenue ? 2.18 : 2.51,
        row === avenue ? 0.65 : 0.57,
        row === avenue ? 0.08 : 0.62,
      );
  site.spots.push(...lamps, ...avenue);
  return [
    ...pitLaneParts(site.list, site.track, site.edges),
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
    ...pitKit(site.list, site.length, side, site.track.pitLane, {
      stands: true,
      booms: true,
    }).map(speedBoardArt),
    pitWallStands(site.list, site.length, side),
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
    crew: [...crewSpots(site.list, site.length, side), ...visitors(pit)],
    cars: garageCars(side, site.length),
  };
}
