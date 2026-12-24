import { packedFile } from "./packed-files.ts";
import hillFrame from "../../../../content/tracks/hill-country/sd-frame.json?url";
import hillMap from "../../../../content/tracks/hill-country/circuit-map.json?url";
import hillLine from "../../../../content/tracks/hill-country/racing-line.json?url";
import hillCameras from "../../../../content/tracks/hill-country/cameras.json?url";
import hillTrack from "../../../../content/tracks/hill-country/track.json?url";
import hillTrees from "../../../../content/tracks/hill-country/trees.bin?url";
import hillSkyline from "../../../../content/tracks/hill-country/skyline.json?url";
import hillCars from "../../../../content/tracks/hill-country/cars.bin?url";
import hillXml from "../../../../content/tracks/hill-country/hill-country.xml?url";
import hillAi from "../../wasm/hill-country-ai.txt?url";
import boulevardFrame from "../../../../content/tracks/neon-boulevard/sd-frame.json?url";
import boulevardMap from "../../../../content/tracks/neon-boulevard/circuit-map.json?url";
import boulevardLine from "../../../../content/tracks/neon-boulevard/racing-line.json?url";
import boulevardCameras from "../../../../content/tracks/neon-boulevard/cameras.json?url";
import boulevardTrack from "../../../../content/tracks/neon-boulevard/track.json?url";
import boulevardXml from "../../../../content/tracks/neon-boulevard/neon-boulevard.xml?url";
import boulevardCity from "../../../../content/tracks/neon-boulevard/city.json?url";
import boulevardAi from "../../wasm/neon-boulevard-ai.txt?url";
import duneFrame from "../../../../content/tracks/dune-bay/sd-frame.json?url";
import duneMap from "../../../../content/tracks/dune-bay/circuit-map.json?url";
import duneLine from "../../../../content/tracks/dune-bay/racing-line.json?url";
import duneCameras from "../../../../content/tracks/dune-bay/cameras.json?url";
import duneTrack from "../../../../content/tracks/dune-bay/track.json?url";
import duneVenue from "../../../../content/tracks/dune-bay/venue.json?url";
import duneTrees from "../../../../content/tracks/dune-bay/trees.bin?url";
import duneXml from "../../../../content/tracks/dune-bay/dune-bay.xml?url";
import duneAi from "../../wasm/dune-bay-ai.txt?url";
import oasisFrame from "../../../../content/tracks/pearl-oasis/sd-frame.json?url";
import oasisMap from "../../../../content/tracks/pearl-oasis/circuit-map.json?url";
import oasisLine from "../../../../content/tracks/pearl-oasis/racing-line.json?url";
import oasisCameras from "../../../../content/tracks/pearl-oasis/cameras.json?url";
import oasisTrack from "../../../../content/tracks/pearl-oasis/track.json?url";
import oasisVenue from "../../../../content/tracks/pearl-oasis/venue.json?url";
import oasisTrees from "../../../../content/tracks/pearl-oasis/trees.bin?url";
import oasisXml from "../../../../content/tracks/pearl-oasis/pearl-oasis.xml?url";
import oasisAi from "../../wasm/pearl-oasis-ai.txt?url";
import { oasisDay, oasisNight } from "./oasis-night.ts";
import { modelledPalms } from "./oasis-palm-shade.ts";
import { height } from "./oasis-terrain.ts";
import monzaFrame from "../../../../content/tracks/monza/sd-frame.json?url";
import monzaMap from "../../../../content/tracks/monza/circuit-map.json?url";
import monzaLine from "../../../../content/tracks/monza/racing-line.json?url";
import monzaCameras from "../../../../content/tracks/monza/cameras.json?url";
import monzaTrack from "../../../../content/tracks/monza/track.json?url";
import monzaVenue from "../../../../content/tracks/monza/venue.json?url";
import monzaTrees from "../../../../content/tracks/monza/trees.bin?url";
import monzaXml from "../../../../content/tracks/monza/monza.xml?url";
import monzaAi from "../../wasm/monza-ai.txt?url";
import trainingFrame from "../../../../content/tracks/training-ground/sd-frame.json?url";
import trainingXml from "../../wasm/training-ground.track?url";
import trainingMap from "../../../../content/tracks/training-ground/circuit-map.json?url";
import trainingLine from "../../../../content/tracks/training-ground/racing-line.json?url";
import trainingCameras from "../../../../content/tracks/training-ground/cameras.json?url";
import trainingTrack from "../../../../content/tracks/training-ground/track.json?url";
import trainingDome from "../../../../content/tracks/training-ground/sky/noon-dome.webp?url";
import trainingEnv from "../../../../content/tracks/training-ground/sky/noon-env.webp?url";
import trainingSky from "../../../../content/tracks/training-ground/sky/noon.json?url";
import type { DustLook } from "./kerb-dust.ts";
import type { Season } from "./scenery-look.ts";
import type { Dress, Species } from "./scenery-trees.ts";
import type { CompactSky } from "./skybox.ts";
import type { Lessons } from "./tutorial.ts";

export interface EngineFile {
  path: string;
  url: string;
  compression?: "gzip";
}

type CircuitGround =
  "glb" | "training" | "street" | "desert" | "oasis" | "monza";

type Rgb = [number, number, number];

export interface NightLook {
  zenith: Rgb;
  horizon: Rgb;
  glow: Rgb;
  haze: Rgb;
  visibility: number;
  flood: number;
  tint: Rgb;
  dome: number;
  layer: number;
  glare?: number;
  crowd?: Rgb;
  permanentMasts?: boolean;
}

export interface SkyLook {
  tint: Rgb;
  haze: Rgb;
  veil: Rgb;
  aloft: Rgb;
  air: Rgb;
  visibility: number;
  scatter: number;
  glare: number;
  iris: readonly [number, number];
  milk: readonly [number, number, number];
  photo: Rgb;
  sunlight?: Rgb;
  overcast?: { sky: Rgb; diffuse: Rgb };
  sun: number;
  exposure: number;
}

export interface SunPath {
  latitude: number;
  declination: number;
  highest: number;
}

export interface DayLook extends SkyLook {
  path: SunPath;
  skies: Partial<Record<string, Partial<SkyLook>>>;
}

export interface Circuit {
  id: string;
  ground: CircuitGround;
  city: string | null;
  plan: string | null;
  engineFiles: EngineFile[];
  frame: string;
  map: string;
  racingLine: string;
  cameras: string;
  track: string;
  lessons: Lessons;
  sky: CompactSky | null;
  night: NightLook | null;
  day: DayLook | null;
  venue: boolean;
  trees: string | null;
  skyline?: string;
  parked?: string;
  flora?: Species[];
  floraDress?: Dress;
  mapHeading?: number;
  season: Season;
  dust?: DustLook;
}

export const trainingGround = "training-ground";

const circuits: Circuit[] = [
  {
    id: "hill-country",
    ground: "glb",
    city: null,
    plan: null,
    engineFiles: [
      { path: "tracks/circuit/hill-country/hill-country.xml", url: hillXml },
      { path: "tracks/circuit/hill-country/ai.dat", url: hillAi },
    ],
    frame: hillFrame,
    map: hillMap,
    racingLine: hillLine,
    cameras: hillCameras,
    track: hillTrack,
    lessons: { brake: 1, boost: 11, camera: 12 },
    sky: null,
    night: null,
    day: {
      tint: [0.32, 0.76, 2.12],
      haze: [0.84, 1.08, 1.18],
      veil: [0.48, 0.88, 2.35],
      aloft: [0.23, 0.65, 2.1],
      air: [0.75, 0.85, 1.25],
      visibility: 20600,
      scatter: 3,
      glare: 0.22,
      iris: [1.3, 1.3],
      milk: [1.6, 0.35, 3],
      photo: [1, 1, 1],
      sun: 1,
      exposure: 1,
      path: { latitude: 30.1328, declination: -12.1, highest: 46.2 },
      skies: {
        noon: { photo: [0.28, 0.65, 1.24] },
        morning: { photo: [0.44, 0.62, 1.22] },
        late: {
          sun: 1.8,
          exposure: 1.25,
          iris: [1.9, -0.15],
          visibility: 6000,
          scatter: 7,
          haze: [0.7, 0.9, 0.5],
          milk: [1.6, 2.2, 3],
          glare: 0.08,
          veil: [0.44, 0.8, 1.04],
          tint: [0.3, 0.64, 1.7],
        },
      },
    },
    venue: true,
    trees: packedFile(hillTrees),
    skyline: hillSkyline,
    parked: packedFile(hillCars),
    flora: ["liveoak", "juniper", "mesquite", "cedarelm"],
    season: "autumn",
    dust: {
      tint: [0.52, 0.46, 0.37],
      amount: 1,
      flecks: [
        [0.46, 0.41, 0.33],
        [0.34, 0.31, 0.25],
        [0.2, 0.26, 0.08],
        [0.31, 0.29, 0.12],
      ],
    },
  },
  {
    id: "neon-boulevard",
    ground: "street",
    city: boulevardCity,
    plan: null,
    engineFiles: [
      {
        path: "tracks/circuit/neon-boulevard/neon-boulevard.xml",
        url: boulevardXml,
      },
      { path: "tracks/circuit/neon-boulevard/ai.dat", url: boulevardAi },
    ],
    frame: boulevardFrame,
    map: boulevardMap,
    racingLine: boulevardLine,
    cameras: boulevardCameras,
    track: boulevardTrack,
    lessons: { brake: 1, boost: 12, camera: 13 },
    sky: null,
    night: {
      permanentMasts: true,
      zenith: [0.001, 0.002, 0.008],
      horizon: [0.017, 0.021, 0.055],
      glow: [0.082, 0.033, 0.025],
      haze: [0.066, 0.055, 0.089],
      visibility: 2450,
      flood: 2.7,
      glare: 1.85,
      tint: [0.93, 0.96, 1],
      dome: 0.16,
      layer: 26,
    },
    day: null,
    venue: true,
    trees: null,
    season: "autumn",
    dust: {
      tint: [0.3, 0.29, 0.27],
      amount: 0.6,
      flecks: [
        [0.2, 0.19, 0.18],
        [0.29, 0.28, 0.26],
        [0.12, 0.12, 0.12],
      ],
    },
  },
  {
    id: "dune-bay",
    ground: "desert",
    city: null,
    plan: duneVenue,
    engineFiles: [
      { path: "tracks/circuit/dune-bay/dune-bay.xml", url: duneXml },
      { path: "tracks/circuit/dune-bay/ai.dat", url: duneAi },
    ],
    frame: duneFrame,
    map: duneMap,
    racingLine: duneLine,
    cameras: duneCameras,
    track: duneTrack,
    lessons: { brake: 1, boost: 16, camera: 2 },
    sky: null,
    night: {
      permanentMasts: true,
      zenith: [0.0018, 0.0034, 0.009],
      horizon: [0.012, 0.018, 0.034],
      glow: [0.039, 0.026, 0.014],
      haze: [0.038, 0.035, 0.04],
      visibility: 2600,
      flood: 1.3,
      tint: [1, 0.98, 0.95],
      dome: 0.115,
      layer: 22,
      glare: 0.9,
    },
    day: null,
    venue: true,
    trees: duneTrees,
    flora: ["palm", "shrub"],
    floraDress: {
      shrub: [1.17, 0.8, 1.02, 0.84],
      palm: [1.16, 0.8, 0.96, 1],
      lamplit: [70, 67, 42],
      shadowAtFoot: true,
      shadeOn: "flat",
    },
    mapHeading: 180,
    season: "autumn",
    dust: {
      tint: [0.6, 0.43, 0.27],
      amount: 1.6,
      flecks: [
        [0.62, 0.46, 0.3],
        [0.52, 0.38, 0.24],
        [0.7, 0.55, 0.37],
      ],
    },
  },
  {
    id: "pearl-oasis",
    ground: "oasis",
    city: null,
    plan: oasisVenue,
    engineFiles: [
      { path: "tracks/circuit/pearl-oasis/pearl-oasis.xml", url: oasisXml },
      { path: "tracks/circuit/pearl-oasis/ai.dat", url: oasisAi },
    ],
    frame: oasisFrame,
    map: oasisMap,
    racingLine: oasisLine,
    cameras: oasisCameras,
    track: oasisTrack,
    lessons: { brake: 1, boost: 15, camera: 2 },
    sky: null,
    night: oasisNight,
    day: oasisDay,
    venue: true,
    trees: oasisTrees,
    flora: ["palm", "shrub", "mesquite"],
    floraDress: {
      mesquite: [1.38, 1.22, 1.55, 0.56],
      palm: [0.94, 0.88, 0.86, 1],
      shadowAtFoot: true,
      shadeOn: height,
      shadeAlso: modelledPalms,
    },
    mapHeading: -88,
    season: "autumn",
    dust: {
      tint: [0.62, 0.47, 0.31],
      amount: 1.5,
      flecks: [
        [0.64, 0.5, 0.33],
        [0.54, 0.41, 0.27],
        [0.72, 0.58, 0.4],
      ],
    },
  },
  {
    id: "monza",
    ground: "monza",
    city: null,
    plan: monzaVenue,
    engineFiles: [
      { path: "tracks/circuit/monza/monza.xml", url: monzaXml },
      { path: "tracks/circuit/monza/ai.dat", url: monzaAi },
    ],
    frame: monzaFrame,
    map: monzaMap,
    racingLine: monzaLine,
    cameras: monzaCameras,
    track: monzaTrack,
    lessons: { brake: 1, boost: 7, camera: 8 },
    sky: null,
    night: null,
    day: {
      tint: [0.36, 0.78, 2.02],
      haze: [0.9, 1.08, 1.1],
      veil: [0.56, 0.9, 2.1],
      aloft: [0.25, 0.66, 2.05],
      air: [0.82, 0.88, 1.16],
      visibility: 14500,
      scatter: 3.4,
      glare: 0.2,
      iris: [1.3, 1.1],
      milk: [1.7, 0.5, 3],
      photo: [1, 1, 1],
      sun: 1,
      exposure: 1,
      path: { latitude: 45.6156, declination: 6, highest: 50.4 },
      skies: {
        noon: { photo: [0.3, 0.66, 1.2] },
        morning: { photo: [0.45, 0.63, 1.18] },
        late: {
          sun: 1.7,
          exposure: 1.2,
          iris: [1.8, -0.1],
          visibility: 7000,
          scatter: 6,
          haze: [0.74, 0.9, 0.56],
          milk: [1.6, 2, 3],
          glare: 0.09,
          veil: [0.46, 0.8, 1.02],
          tint: [0.32, 0.64, 1.64],
        },
      },
    },
    venue: true,
    trees: monzaTrees,
    mapHeading: -85,
    season: "summer",
    dust: {
      tint: [0.42, 0.37, 0.28],
      amount: 0.9,
      flecks: [
        [0.36, 0.31, 0.23],
        [0.27, 0.24, 0.18],
        [0.17, 0.25, 0.08],
        [0.24, 0.3, 0.11],
      ],
    },
  },
  {
    id: trainingGround,
    ground: "training",
    city: null,
    plan: null,
    engineFiles: [
      {
        path: "tracks/circuit/training-ground/training-ground.xml",
        url: trainingXml,
        compression: "gzip",
      },
    ],
    frame: trainingFrame,
    map: trainingMap,
    racingLine: trainingLine,
    cameras: trainingCameras,
    track: trainingTrack,
    lessons: { brake: 1, boost: 4, camera: 5 },
    sky: {
      name: "noon",
      dome: trainingDome,
      env: trainingEnv,
      meta: trainingSky,
    },
    night: null,
    day: null,
    venue: false,
    trees: null,
    season: "summer",
  },
];

export function circuitOf(id: string): Circuit {
  const circuit = circuits.find((c) => c.id === id) ?? circuits[0];
  if (!circuit) throw new Error("no circuits defined");
  return circuit;
}

export function engineDownloads(circuit: Circuit): string[] {
  return circuit.engineFiles.map((file) => file.url);
}

export function circuitFiles(circuit: Circuit): string[] {
  const sky = circuit.sky
    ? [circuit.sky.dome, circuit.sky.env, circuit.sky.meta]
    : [];
  return [
    circuit.frame,
    circuit.map,
    circuit.racingLine,
    circuit.cameras,
    circuit.track,
    ...(circuit.city ? [circuit.city] : []),
    ...(circuit.plan ? [circuit.plan] : []),
    ...sky,
  ];
}
