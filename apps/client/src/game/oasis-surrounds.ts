import type { LampSpot } from "./desert-lamps.ts";
import { lotParts } from "./desert-lots.ts";
import { pavingParts } from "./desert-paving.ts";
import { oasisHorizon, type Relief } from "./oasis-horizon.ts";
import type { OasisSite } from "./oasis-site.ts";
import { oasisBuildings } from "./oasis-surrounds-buildings.ts";
import { oasisRaceways, type Raceway } from "./oasis-surrounds-raceways.ts";
import { oasisGroundDetail } from "./oasis-surrounds-ground.ts";
import { oasisSupport, type Support } from "./oasis-surrounds-support.ts";
import type { Part } from "./training-layout.ts";

interface OasisSurrounds {
  raceways?: Raceway[];
  relief?: Relief;
  support?: Support;
}

export function oasisSurroundParts(site: OasisSite): Part[] {
  const { list, venue, ground } = site;
  const unlit: LampSpot[] = [];
  const extra = venue as OasisSurrounds;
  const xs = list.map((p) => p.x);
  const zs = list.map((p) => p.z);
  const centre: [number, number] = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ];
  const base = list[0]?.y ?? 0;
  return [
    ...oasisBuildings(venue.buildings, ground),
    oasisRaceways(extra.raceways ?? [], ground),
    ...oasisSupport(extra.support, ground),
    oasisGroundDetail(list, ground),
    ...lotParts(venue.lots ?? [], base, unlit),
    ...pavingParts(venue.roads ?? [], venue.lawns ?? [], base, unlit, null),
    ...oasisHorizon(extra.relief, centre),
  ];
}
