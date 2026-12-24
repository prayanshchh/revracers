import type { Climate } from "./crowd-cast.ts";
import type { Scheme } from "./crowd-placing.ts";

const even = {
  velza: 2.4,
  meridian: 1.7,
  halden: 1.4,
  corvus: 1.3,
  ardent: 0.6,
  krona: 0.6,
};

const fair: Scheme = {
  climate: "fair",
  taste: "day",
  home: "velza",
  homeShare: 0.16,
  merch: 0.8,
  support: even,
  flags: 0.2,
  nations: ["it"],
  umbrellas: 0.02,
  sheets: ["velza", "meridian", "velza", "corvus"],
};

const circuits: Record<string, Partial<Scheme>> = {
  "hill-country": {
    climate: "ranch",
    home: "strato",
    homeShare: 0.2,
    merch: 0.76,
    support: { ...even, strato: 2 },
    nations: ["us", "us", "tx", "mx"],
    sheets: ["velza", "strato", "us", "velza", "meridian", "corvus", "halden"],
    umbrellas: 0.035,
  },
  "neon-boulevard": {
    climate: "cold",
    taste: "night",
    home: "corvus",
    homeShare: 0.18,
    merch: 0.66,
    support: even,
    flags: 0.14,
    nations: ["us", "us", "mx"],
    sheets: ["velza", "corvus", "velza", "halden", "meridian"],
    umbrellas: 0,
  },
  "dune-bay": {
    climate: "desert",
    taste: "desert",
    home: "azura",
    homeShare: 0.2,
    merch: 0.7,
    support: { ...even, azura: 1.8 },
    flags: 0.2,
    nations: ["qa"],
    sheets: ["velza", "azura", "velza", "halden", "meridian"],
    umbrellas: 0,
  },
  "pearl-oasis": {
    climate: "desert",
    taste: "desert",
    home: "meridian",
    homeShare: 0.22,
    merch: 0.72,
    support: { ...even, meridian: 2 },
    flags: 0.2,
    nations: ["bh"],
    sheets: ["velza", "meridian", "bh", "velza", "corvus"],
    umbrellas: 0,
  },
  monza: {
    home: "velza",
    homeShare: 0.66,
    merch: 0.88,
    support: { ...even, velza: 5 },
    flags: 0.36,
    nations: ["it"],
    sheets: ["velza", "velza", "it", "velza", "meridian"],
    umbrellas: 0.02,
  },
};

const soaking = new Set(["little", "medium", "heavy"]);
const nightChill: Climate[] = ["fair", "ranch"];

export function schemeOf(
  circuit: string,
  rain: string,
  night: boolean,
): Scheme {
  const scheme = { ...fair, ...circuits[circuit] };
  if (soaking.has(rain))
    return {
      ...scheme,
      climate: "wet",
      taste: "wet",
      flags: scheme.flags * 0.6,
      umbrellas: rain === "little" ? 0.22 : 0.34,
    };
  if (night && nightChill.includes(scheme.climate))
    return { ...scheme, climate: "cold", taste: "night" };
  return scheme;
}
