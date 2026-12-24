import type { LampSpot } from "./desert-lamps.ts";
import { neighbourhoods } from "./oasis-districts.ts";
import { hospitality } from "./oasis-festival.ts";
import { services } from "./oasis-services.ts";
import { lotParts } from "./desert-lots.ts";
import { clearOfLots, pavingParts } from "./desert-paving.ts";
import { oasisHorizon, type Relief } from "./oasis-horizon.ts";
import type { OasisSite } from "./oasis-site.ts";
import { oasisBuildings } from "./oasis-surrounds-buildings.ts";
import { oasisRaceways, type Raceway } from "./oasis-surrounds-raceways.ts";
import { oasisLampPools } from "./oasis-surrounds-lamps.ts";
import { oasisGroundDetail } from "./oasis-surrounds-ground.ts";
import {
  oasisPonds,
  oasisSupport,
  type Support,
} from "./oasis-surrounds-support.ts";
import type { Part } from "./training-layout.ts";

interface OasisSurrounds {
  raceways?: Raceway[];
  relief?: Relief;
  support?: Support;
  ponds?: number[][];
}

export function oasisSurroundParts(site: OasisSite): Part[] {
  const { list, venue, ground } = site;
  const lotLamps: LampSpot[] = [];
  const roadLamps: LampSpot[] = [];
  const extra = venue as OasisSurrounds;
  const xs = list.map((p) => p.x);
  const zs = list.map((p) => p.z);
  const centre: [number, number] = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ];
  const base = list[0]?.y ?? 0;
  const grounds = venue.lots ?? [];
  const lots = [
    ...lotParts(grounds.slice(0, 2), base, lotLamps, "gulf"),
    ...lotParts(grounds.slice(2).reverse(), base, lotLamps, "gulf"),
  ];
  return [
    ...oasisBuildings(venue.buildings, ground),
    oasisRaceways(extra.raceways ?? [], ground),
    ...oasisSupport(extra.support, ground),
    hospitality(site, extra.support),
    ...oasisPonds(extra.ponds ?? [], ground),
    oasisGroundDetail(list, ground),
    ...lots,
    services(site, extra.ponds ?? []),
    ...pavingParts(
      clearOfLots(venue.roads, venue.lots),
      venue.lawns ?? [],
      base,
      roadLamps,
      null,
      "gulf",
    ),
    ...oasisLampPools(lotLamps, roadLamps, ground),
    neighbourhoods(site),
    ...oasisHorizon(extra.relief, centre),
  ];
}
