import type { LampSpot } from "./desert-lamps.ts";
import { oasisBarrierParts } from "./oasis-barriers.ts";
import { oasisLightParts } from "./oasis-lights.ts";
import { oasisPitCrew, oasisPitParts } from "./oasis-pit.ts";
import { oasisSite, type OasisTrack, type OasisVenue } from "./oasis-site.ts";
import { oasisStandParts } from "./oasis-stands.ts";
import { fanZones } from "./oasis-fanzones.ts";
import { oasisSurfaceParts } from "./oasis-surface.ts";
import { oasisSurroundParts } from "./oasis-surrounds.ts";
import { drape } from "./oasis-terrain.ts";
import { oasisTowerParts } from "./oasis-tower.ts";
import type { CrewSpot, GarageCar } from "./street-pit.ts";
import type { LinePath, Part } from "./training-layout.ts";

export function oasisParts(
  track: OasisTrack,
  line: LinePath | null,
  venue: OasisVenue,
): {
  parts: Part[];
  crew: CrewSpot[];
  cars: GarageCar[];
  lamps: LampSpot[];
} {
  const site = oasisSite(track, line, venue);
  const parts = [
    ...oasisSurfaceParts(site),
    ...oasisPitParts(site),
    ...oasisBarrierParts(site),
    ...oasisLightParts(site),
    ...oasisStandParts(site),
    ...fanZones(site),
    ...oasisTowerParts(site),
    ...oasisSurroundParts(site),
  ];
  return {
    parts: drape(parts.filter((part) => part.index.length > 0)),
    ...oasisPitCrew(site),
    lamps: site.spots,
  };
}
