import { paddockFloor, pitLights } from "./desert-layout.ts";
import { pitLaneParts } from "./desert-pitlane.ts";
import { galleryParts } from "./oasis-galleries.ts";
import type { OasisSite } from "./oasis-site.ts";
import {
  type CrewSpot,
  crewSpots,
  type GarageCar,
  garageCars,
} from "./street-pit.ts";
import { venueParts } from "./street-venue.ts";
import type { Part } from "./training-layout.ts";

export function oasisPitParts(site: OasisSite): Part[] {
  const { list, track, edges, paddock, spots } = site;
  if (paddock) pitLights(list, track, paddock, spots);
  return [
    ...(paddock ? [paddockFloor(list, track, paddock)] : []),
    ...pitLaneParts(list, track, edges),
    ...galleryParts(site),
    ...venueParts(list, track, { stands: [], paddock }, track.pitLane),
  ];
}

export function oasisPitCrew(site: OasisSite): {
  crew: CrewSpot[];
  cars: GarageCar[];
} {
  const { paddock, track, list, length } = site;
  const side = paddock ? { ...paddock, wall: track.pitLane.pitWall } : null;
  return {
    crew: side ? crewSpots(list, length, side) : [],
    cars: side ? garageCars(side, length) : [],
  };
}
