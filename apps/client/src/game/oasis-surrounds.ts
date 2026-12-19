import { surroundings } from "./desert-layout.ts";
import { skylineHorizon } from "./oasis-horizon.ts";
import type { OasisSite } from "./oasis-site.ts";
import { fanVillage } from "./oasis-village.ts";
import type { Part } from "./training-layout.ts";

export function oasisSurroundParts(site: OasisSite): Part[] {
  const { list, length, venue, spots } = site;
  return [
    fanVillage(spots),
    ...skylineHorizon(list),
    ...surroundings(list, length, venue, spots),
  ];
}
