import { type Season, seasonOf } from "./scenery-look.ts";

export interface BuildUpVenue {
  event: string;
  place: string;
  turns: number;
  country: string;
  coordinates: readonly [number, number];
  temperatures: Record<string, number>;
  season: Season;
}

const hillCountry: BuildUpVenue = {
  event: "Austin Race Weekend 2026",
  place: "Austin - USA",
  turns: 20,
  country: "US",
  coordinates: [30.133, -97.641],
  temperatures: { spring: 24, summer: 33, autumn: 26, winter: 15 },
  season: "autumn",
};

const venues: Record<string, BuildUpVenue> = {
  "hill-country": hillCountry,
  "neon-boulevard": {
    event: "Las Vegas Race Weekend 2026",
    place: "Las Vegas - USA",
    turns: 17,
    country: "US",
    coordinates: [36.115, -115.173],
    temperatures: { spring: 19, summer: 32, autumn: 12, winter: 8 },
    season: "autumn",
  },
  "dune-bay": {
    event: "Qatar Race Weekend 2026",
    place: "Lusail - Qatar",
    turns: 16,
    country: "QA",
    coordinates: [25.49, 51.454],
    temperatures: { spring: 29, summer: 37, autumn: 30, winter: 22 },
    season: "autumn",
  },
  "pearl-oasis": {
    event: "Bahrain Race Weekend 2026",
    place: "Sakhir - Bahrain",
    turns: 15,
    country: "BH",
    coordinates: [26.032, 50.511],
    temperatures: { spring: 27, summer: 35, autumn: 29, winter: 18 },
    season: "autumn",
  },
  monza: {
    event: "Monza Race Weekend 2026",
    place: "Monza - Italy",
    turns: 11,
    country: "IT",
    coordinates: [45.616, 9.281],
    temperatures: { spring: 18, summer: 28, autumn: 17, winter: 7 },
    season: "summer",
  },
};

export function buildUpVenue(circuit: string): BuildUpVenue {
  return venues[circuit] ?? hillCountry;
}

export function airTemperature(
  venue: BuildUpVenue,
  choice: string,
  rain: number,
  overcast: boolean,
): number {
  const dressed = choice === "now" ? "from track" : choice;
  const season = seasonOf(dressed, venue.season);
  return (venue.temperatures[season] ?? 27) - rain - (overcast ? 2 : 0);
}
