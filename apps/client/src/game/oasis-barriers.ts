import { overheads, props } from "./desert-layout.ts";
import type { OasisSite } from "./oasis-site.ts";
import {
  barrierBody,
  barrierFaces,
  fenceMesh,
  fencePosts,
} from "./street-layout.ts";
import { gantry, lamps, type Part } from "./training-layout.ts";

export function oasisBarrierParts(site: OasisSite): Part[] {
  const { list, track, runs, venue, length } = site;
  return [
    barrierFaces(list, track, runs, venue.boards),
    barrierBody(list, track, runs),
    fenceMesh(list, track, runs),
    fencePosts(list, track, runs),
    gantry(list, track),
    lamps(list, track),
    ...overheads(list, length, venue.gantries),
    ...props(list, length, venue),
  ];
}
