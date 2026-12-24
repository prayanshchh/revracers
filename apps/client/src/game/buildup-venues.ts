import type { Shot, ShotPoint } from "./buildup-shots.ts";
import type { MapLook, MapPose } from "./circuit-map.ts";
import type { Season } from "./scenery-look.ts";

export type MapStage = "map-sectors" | "map-zones" | "map-turns";

export interface BuildUpVenue {
  event: string;
  place: string;
  city: string;
  fact: string;
  turns: number;
  country: string;
  temperatures: Record<string, number>;
  season: Season;
  title: Shot;
  weather: Shot;
  feature: Shot;
  featureSeconds: number;
  maps: Record<MapStage, [MapPose, MapPose]>;
  mapLook: MapLook;
  gridCards: boolean;
}

function at(distance: number, lateral: number, height: number): ShotPoint {
  return { distance, lateral, height };
}

function orbit(
  target: [number, number, number],
  azimuth: number,
  elevation: number,
  distance: number,
  fov: number,
): MapPose {
  return { azimuth, elevation, distance, target, fov };
}

const hillCentre: [number, number, number] = [780, 0, -130];
const hillZones: [number, number, number] = [880, 0, -230];
const hillTurns: [number, number, number] = [800, 30, -60];

const hillCountry: BuildUpVenue = {
  event: "Austin Race Weekend 2026",
  place: "Austin - USA",
  city: "Austin",
  turns: 20,
  fact: "Turn 1 sits at the top of a steep climb from the grid, with a wide apex that invites several lines into the corner.",
  country: "US",
  temperatures: { spring: 24, summer: 33, autumn: 26, winter: 15 },
  season: "autumn",
  title: {
    eyeFrom: at(1716, 66, 56),
    eyeTo: at(1672, 74, 66),
    lookFrom: at(1262, 0, 6),
    lookTo: at(1292, 0, 10),
    fov: 44,
  },
  weather: {
    eyeFrom: at(1420, 60, 74),
    eyeTo: at(1450, 64, 82),
    lookFrom: at(4080, 0, 8),
    lookTo: at(4110, 0, 10),
    fov: 40,
  },
  feature: {
    eyeFrom: at(322, -3, 0.8),
    eyeTo: at(352, -3, 1),
    lookFrom: at(640, 0, 30),
    lookTo: at(640, 0, 34),
    fov: 32,
  },
  featureSeconds: 6,
  gridCards: false,
  mapLook: {
    centre: [780, -130],
    top: [0.15, 0.27, 0.32],
    lit: [0.055, 0.11, 0.14],
    shadow: [0.055, 0.11, 0.14],
    parking: [0.035, 0.07, 0.085],
    water: [0.02, 0.05, 0.08],
    ground: null,
  },
  maps: {
    "map-sectors": [
      orbit(hillCentre, 2.14, 0.68, 2500, 34),
      orbit(hillCentre, 2.24, 0.62, 2380, 34),
    ],
    "map-zones": [
      orbit(hillZones, -1.22, 0.56, 2500, 34),
      orbit(hillZones, -1.32, 0.5, 2400, 34),
    ],
    "map-turns": [
      orbit(hillTurns, -1.02, 0.26, 2500, 30),
      orbit(hillTurns, -0.86, 0.2, 2380, 30),
    ],
  },
};

const boulevardCentre: [number, number, number] = [-370, 0, -900];
const boulevardTurns: [number, number, number] = [-370, 20, -880];
const boulevardWeather: Shot = {
  eyeFrom: at(4290, 6.5, 6.5),
  eyeTo: at(4306, 6, 6.2),
  lookFrom: at(4470, -1, 7),
  lookTo: at(4480, -1, 7),
  fov: 52,
};

const neonBoulevard: BuildUpVenue = {
  event: "Las Vegas Race Weekend 2026",
  place: "Las Vegas - USA",
  city: "Las Vegas",
  turns: 17,
  fact: "The run down the Boulevard is close to two kilometres at full throttle, the longest flat-out stretch of the season.",
  country: "US",
  temperatures: { spring: 19, summer: 32, autumn: 12, winter: 8 },
  season: "autumn",
  title: {
    eyeFrom: at(4846, -175, 40),
    eyeTo: at(4870, -165, 44),
    lookFrom: at(4846, 130, 40),
    lookTo: at(4866, 130, 42),
    fov: 44,
  },
  weather: boulevardWeather,
  feature: {
    eyeFrom: boulevardWeather.eyeTo,
    eyeTo: boulevardWeather.eyeTo,
    lookFrom: boulevardWeather.lookTo,
    lookTo: boulevardWeather.lookTo,
    fov: boulevardWeather.fov,
  },
  featureSeconds: 1.2,
  gridCards: true,
  mapLook: {
    centre: [-370, -900],
    top: [0.25, 0.35, 0.375],
    lit: [0.17, 0.235, 0.255],
    shadow: [0.06, 0.098, 0.106],
    parking: [0.09, 0.15, 0.165],
    water: [0.04, 0.08, 0.1],
    ground: [0.12, 0.215, 0.235],
  },
  maps: {
    "map-sectors": [
      orbit(boulevardCentre, 1.05, 0.6, 3450, 34),
      orbit(boulevardCentre, 1.13, 0.56, 3300, 34),
    ],
    "map-zones": [
      orbit(boulevardCentre, 1.1, 0.56, 3400, 34),
      orbit(boulevardCentre, 1.0, 0.52, 3250, 34),
    ],
    "map-turns": [
      orbit(boulevardTurns, 1.4, 0.22, 2500, 30),
      orbit(boulevardTurns, 1.46, 0.19, 2380, 30),
    ],
  },
};

const duneCentre: [number, number, number] = [404, 0, -160];
const duneTurns: [number, number, number] = [404, 20, -160];

const duneBay: BuildUpVenue = {
  event: "Qatar Race Weekend 2026",
  place: "Lusail - Qatar",
  city: "Lusail",
  turns: 16,
  fact: "A kilometre-long main straight feeds a lap of fast, flowing corners, most of them right-handers, all lit by rows of floodlight masts.",
  country: "QA",
  temperatures: { spring: 29, summer: 37, autumn: 30, winter: 22 },
  season: "autumn",
  title: {
    eyeFrom: at(760, 60, 50),
    eyeTo: at(730, 66, 58),
    lookFrom: at(300, 0, 6),
    lookTo: at(330, 0, 10),
    fov: 44,
  },
  weather: {
    eyeFrom: at(1150, -55, 60),
    eyeTo: at(1180, -60, 66),
    lookFrom: at(1500, 0, 8),
    lookTo: at(1530, 0, 10),
    fov: 40,
  },
  feature: {
    eyeFrom: at(322, -3, 0.8),
    eyeTo: at(352, -3, 1),
    lookFrom: at(720, 0, 4),
    lookTo: at(720, 0, 6),
    fov: 32,
  },
  featureSeconds: 6,
  gridCards: false,
  mapLook: {
    centre: [404, -160],
    top: [0.15, 0.27, 0.32],
    lit: [0.055, 0.11, 0.14],
    shadow: [0.055, 0.11, 0.14],
    parking: [0.035, 0.07, 0.085],
    water: [0.02, 0.05, 0.08],
    ground: null,
  },
  maps: {
    "map-sectors": [
      orbit(duneCentre, 2.14, 0.68, 2700, 34),
      orbit(duneCentre, 2.24, 0.62, 2580, 34),
    ],
    "map-zones": [
      orbit(duneCentre, -1.22, 0.56, 2700, 34),
      orbit(duneCentre, -1.32, 0.5, 2600, 34),
    ],
    "map-turns": [
      orbit(duneTurns, -1.02, 0.26, 2700, 30),
      orbit(duneTurns, -0.86, 0.2, 2580, 30),
    ],
  },
};

const oasisCentre: [number, number, number] = [370, 8, 112];
const pearlOasis: BuildUpVenue = {
  event: "Bahrain Race Weekend 2026",
  place: "Sakhir - Bahrain",
  city: "Sakhir",
  turns: 15,
  fact: "The tight left at Turn 10 starts while the car is still turning through Turn 9. Brake early and keep the inside front tyre rolling.",
  country: "BH",
  temperatures: { spring: 27, summer: 35, autumn: 29, winter: 18 },
  season: "autumn",
  title: {
    eyeFrom: at(640, 68, 62),
    eyeTo: at(602, 86, 54),
    lookFrom: at(338, -23, 10),
    lookTo: at(323, -22, 12),
    fov: 39,
  },
  weather: {
    eyeFrom: at(269, 20, 39),
    eyeTo: at(314, 12, 34),
    lookFrom: at(512, -25, 20),
    lookTo: at(552, -31, 18),
    fov: 38,
  },
  feature: {
    eyeFrom: at(367, 7, 7),
    eyeTo: at(417, 6, 10),
    lookFrom: at(491, -39, 22),
    lookTo: at(470, -41, 21),
    fov: 46,
  },
  featureSeconds: 6,
  gridCards: false,
  mapLook: {
    centre: [oasisCentre[0], oasisCentre[2]],
    top: [0.39, 0.31, 0.23],
    lit: [0.17, 0.124, 0.094],
    shadow: [0.07, 0.06, 0.074],
    parking: [0.058, 0.047, 0.05],
    water: [0.026, 0.06, 0.095],
    ground: [0.081, 0.061, 0.057],
  },
  maps: {
    "map-sectors": [
      orbit(oasisCentre, 2.84, 0.79, 2320, 34),
      orbit(oasisCentre, 2.94, 0.7, 2180, 34),
    ],
    "map-zones": [
      orbit(oasisCentre, 0.29, 0.65, 2180, 36),
      orbit(oasisCentre, 0.11, 0.58, 2080, 36),
    ],
    "map-turns": [
      orbit(oasisCentre, -2.86, 0.43, 2240, 32),
      orbit(oasisCentre, -2.99, 0.36, 2160, 32),
    ],
  },
};

const monzaCentre: [number, number, number] = [-57, 0, -12];
const monzaTurns: [number, number, number] = [-57, 20, -12];

const monza: BuildUpVenue = {
  event: "Monza Race Weekend 2026",
  place: "Monza - Italy",
  city: "Monza",
  turns: 11,
  fact: "Most of the lap is flat out through the royal park, so the first chicane asks for the hardest stop of the lap, from top speed down to second gear.",
  country: "IT",
  temperatures: { spring: 18, summer: 28, autumn: 17, winter: 7 },
  season: "summer",
  title: {
    eyeFrom: at(700, 34, 52),
    eyeTo: at(664, 40, 44),
    lookFrom: at(318, -8, 8),
    lookTo: at(300, -9, 10),
    fov: 40,
  },
  weather: {
    eyeFrom: at(800, -24, 38),
    eyeTo: at(832, -20, 33),
    lookFrom: at(985, 8, 9),
    lookTo: at(1020, 12, 8),
    fov: 40,
  },
  feature: {
    eyeFrom: at(322, -3, 0.8),
    eyeTo: at(352, -3, 1),
    lookFrom: at(760, 0, 4),
    lookTo: at(760, 0, 6),
    fov: 32,
  },
  featureSeconds: 6,
  gridCards: false,
  mapLook: {
    centre: [monzaCentre[0], monzaCentre[2]],
    top: [0.15, 0.27, 0.32],
    lit: [0.055, 0.11, 0.14],
    shadow: [0.055, 0.11, 0.14],
    parking: [0.035, 0.07, 0.085],
    water: [0.02, 0.05, 0.08],
    ground: null,
  },
  maps: {
    "map-sectors": [
      orbit(monzaCentre, 1.42, 0.74, 4050, 34),
      orbit(monzaCentre, 1.54, 0.68, 3900, 34),
    ],
    "map-zones": [
      orbit(monzaCentre, 2.72, 0.58, 3300, 34),
      orbit(monzaCentre, 2.6, 0.52, 3180, 34),
    ],
    "map-turns": [
      orbit(monzaTurns, 0.36, 0.28, 4300, 30),
      orbit(monzaTurns, 0.5, 0.22, 4150, 30),
    ],
  },
};

const venues: Record<string, BuildUpVenue> = {
  "hill-country": hillCountry,
  "neon-boulevard": neonBoulevard,
  "dune-bay": duneBay,
  "pearl-oasis": pearlOasis,
  monza,
};

export function buildUpVenue(circuit: string): BuildUpVenue {
  return venues[circuit] ?? hillCountry;
}

export function airTemperature(
  venue: BuildUpVenue,
  season: Season,
  rain: number,
  overcast: boolean,
): number {
  return (venue.temperatures[season] ?? 27) - rain * 3 - (overcast ? 2 : 0);
}
