import type { GroundUse } from "./ground-use.ts";
import type * as THREE from "three/webgpu";
import type { LampSpot } from "./desert-lamps.ts";
import type { DesertVenue } from "./desert-layout.ts";
import { type LaneEdges, laneEdges } from "./desert-pitlane.ts";
import { barrierLines } from "./open-corner.ts";
import type { SkyRadiance } from "./road.ts";
import type { Decorate } from "./street-ground.ts";
import { pitSign, type StreetTrack, wallRuns } from "./street-layout.ts";
import type { GravelMaps } from "./track-surface.ts";
import type { Maps } from "./training-ground.ts";
import {
  type LinePath,
  type Station,
  stationAt,
  stations,
} from "./training-layout.ts";
import { height } from "./oasis-terrain.ts";

export type OasisVenue = DesertVenue;
export type OasisTrack = StreetTrack & { sealed?: [number, number, number][] };
type Paddock = NonNullable<OasisVenue["paddock"]>;

export interface OasisSite {
  track: OasisTrack;
  venue: OasisVenue;
  list: Station[];
  length: number;
  at: (s: number) => Station;
  ground: (x: number, z: number) => number;
  edges: LaneEdges;
  runs: ReturnType<typeof barrierLines<ReturnType<typeof wallRuns>[number]>>;
  paddock: (Paddock & { sign: number }) | null;
  spots: LampSpot[];
}

export interface OasisLook {
  track: OasisTrack;
  maps: Maps;
  base: Record<string, THREE.MeshStandardMaterial>;
  soil: THREE.Texture;
  gravel: GravelMaps;
  sky: SkyRadiance | null;
  use: GroundUse;
}

export interface AreaMaterials {
  plain?: Record<string, THREE.MeshStandardMaterial>;
  special?: Record<string, THREE.Material>;
  decorate?: Record<string, Decorate>;
}

export function oasisSite(
  track: OasisTrack,
  line: LinePath | null,
  venue: OasisVenue,
): OasisSite {
  const list = stations(track, line);
  const sign = pitSign(track);
  return {
    track,
    venue,
    list,
    length: track.length,
    at: (s) => stationAt(list, track.length, s),
    ground: height,
    edges: laneEdges(list, track),
    runs: barrierLines(wallRuns(track), list, track),
    paddock: venue.paddock ? { ...venue.paddock, sign } : null,
    spots: [],
  };
}
