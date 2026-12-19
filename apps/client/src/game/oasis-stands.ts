import { standCanopies } from "./oasis-canopies.ts";
import type { OasisSite } from "./oasis-site.ts";
import { venueParts } from "./street-venue.ts";
import { Builder, type Part } from "./training-layout.ts";

export function oasisStandParts(site: OasisSite): Part[] {
  const { list, track, venue, at, length } = site;
  const roof = new Builder(3);
  for (const stand of venue.stands)
    if (stand.roof ?? stand.rows >= 16) standCanopies(roof, at, length, stand);
  const stands = venue.stands.map((stand) => ({ ...stand, roof: false }));
  return [
    ...venueParts(list, track, { stands, paddock: null }, track.pitLane),
    roof.part("stand canopies", "track dune trim"),
  ];
}
