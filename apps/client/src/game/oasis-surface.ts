import { terrain, verge } from "./desert-layout.ts";
import { apronSponsors } from "./oasis-aprons.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pitMarkings } from "./street-layout.ts";
import {
  edgeLines,
  kerbs,
  markings,
  type Part,
  road,
} from "./training-layout.ts";

export function oasisSurfaceParts(site: OasisSite): Part[] {
  const { list, track, edges } = site;
  return [
    road(list, track),
    edgeLines(list, track),
    markings(list, track),
    pitMarkings(list, track, false),
    kerbs(list, track),
    verge(list, track, edges),
    terrain(list),
    apronSponsors(list, track),
  ];
}
