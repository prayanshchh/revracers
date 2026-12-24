import * as THREE from "three/webgpu";
import terrainUrl from "../../../../content/tracks/pearl-oasis/terrain.json?url";
import { lampLens } from "./lamp-post.ts";
import { finishCircuit } from "./circuit-materials.ts";
import { clubScreens, duneTrim } from "./desert-club.ts";
import { downlightMaterial, venueSources } from "./desert-ground.ts";
import { desertMaps, surfaceFiles } from "./desert-surface.ts";
import {
  oasisBarrierFiles,
  oasisBarrierMaterials,
} from "./oasis-barriers-materials.ts";
import { oasisParts } from "./oasis-layout.ts";
import { oasisLightMaterials } from "./oasis-lights-materials.ts";
import { garageWear, oasisPitMaterials } from "./oasis-pit-materials.ts";
import type {
  AreaMaterials,
  OasisLook,
  OasisTrack,
  OasisVenue,
} from "./oasis-site.ts";
import { oasisStandMaterials } from "./oasis-stands-materials.ts";
import { type TerrainData, useTerrain } from "./oasis-terrain.ts";
import {
  oasisSurfaceFiles,
  oasisSurfaceMaterials,
} from "./oasis-surface-materials.ts";
import {
  oasisLandmarks,
  oasisSurroundMaterials,
} from "./oasis-surrounds-materials.ts";
import { oasisTowerMaterials } from "./oasis-tower-materials.ts";
import type { SkyRadiance } from "./road.ts";
import {
  decorations,
  materialPicker,
  streetFiles,
  streetSources,
} from "./street-ground.ts";
import { bakedGround, loadMaps, meshOf, sources } from "./training-ground.ts";
import { roadHistory } from "./road-history-map.ts";
import { type LinePath, stations } from "./training-layout.ts";
import { groundUse, trafficOf } from "./ground-use.ts";

export function oasisFiles(): string[] {
  return [
    ...streetFiles,
    ...surfaceFiles,
    ...oasisSurfaceFiles,
    ...oasisBarrierFiles,
    terrainUrl,
  ];
}

export async function oasisVenue(
  url: string,
  load: <T>(url: string) => Promise<T>,
): Promise<OasisVenue> {
  const [venue, terrain] = await Promise.all([
    load<OasisVenue>(url),
    load<TerrainData>(terrainUrl),
  ]);
  useTerrain(terrain);
  return venue;
}

function merged<T>(tables: (Record<string, T> | undefined)[]) {
  return Object.fromEntries(
    tables.flatMap((table) => Object.entries(table ?? {})),
  );
}

function areaMaterials(look: OasisLook): AreaMaterials[] {
  return [
    oasisSurfaceMaterials(look),
    oasisPitMaterials(look),
    oasisBarrierMaterials(look),
    oasisLightMaterials(),
    oasisStandMaterials(look),
    oasisTowerMaterials(),
    oasisSurroundMaterials(look),
  ];
}

export async function buildOasisCircuit(
  track: OasisTrack,
  line: LinePath | null,
  venue: OasisVenue,
  anisotropy: number,
  skyLoad: Promise<SkyRadiance | null>,
): Promise<THREE.Object3D> {
  const worn = roadHistory(track, stations(track, line), line, anisotropy);
  const maps = await loadMaps(anisotropy);
  const base: Record<string, THREE.MeshStandardMaterial> = {
    ...sources(maps),
    ...streetSources(maps, anisotropy),
    ...venueSources(),
  };
  const { soil, gravel } = desertMaps(anisotropy, maps.streaks);
  const sky = await skyLoad;
  const history = await worn;
  const { parts, crew, cars, lamps } = oasisParts(track, line, venue);
  const use = groundUse(
    trafficOf(parts, stations(track, line), venue.roads ?? [], line),
  );
  const areas = areaMaterials({ track, maps, base, soil, gravel, sky, use });
  const decorate = merged(areas.map((area) => area.decorate));
  const materialOf = materialPicker(
    merged([base, ...areas.map((area) => area.plain)]),
    (made, source) => {
      (decorate[source.name] ?? decorations[source.name])?.(made, source);
    },
    {
      track,
      anisotropy,
      baked: {
        ...bakedGround(maps),
        street: true,
        roadDrainage: true,
        history,
      },
      sky,
      special: merged<THREE.Material>([
        {
          "track stand lights": downlightMaterial(),
          "track lamp lens": lampLens(),
          "track dune screens": clubScreens(track, "BAHRAIN"),
          "track dune trim": duneTrim(),
        },
        ...areas.map((area) => area.special),
      ]),
    },
  );
  garageWear(
    materialOf("track garage interior"),
    maps.pavement,
    track.pitLane.baySpacing,
  );
  const root = new THREE.Group();
  root.name = "oasis circuit";
  const cast =
    /^(?:grandstands|tower|pit (?:building|membranes|rigs|gantries|wall stands)|oasis (?:boards|gantry steel|broadcast|hospitality|building walls|screens|arrival palms|garden court))/;
  for (const part of parts) {
    const mesh = meshOf(part, materialOf(part.material));
    mesh.castShadow ||= cast.test(part.name);
    root.add(mesh);
  }
  root.add(oasisLandmarks());
  root.userData["poles"] = [];
  root.userData["lamps"] = lamps;
  root.userData["crew"] = crew;
  root.userData["lap"] = track.length;
  finishCircuit(root, maps.pavement);
  root.userData["cars"] = cars;
  return root;
}
