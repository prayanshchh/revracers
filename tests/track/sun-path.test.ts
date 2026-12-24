import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { circuitOf } from "../../apps/client/src/game/circuits.ts";
import { SdSky } from "../../apps/client/src/game/sky.ts";
import { repoRoot } from "../support/repo.ts";

const deg = Math.PI / 180;
const latitude = 30.1328;
const longitude = -97.6411;
const centralDaylight = -5;
const allowed = 3;
const frame = frameOf("hill-country");
const circuits = [
  { id: "hill-country", world: [1184, 1668], grid: [208, 52] },
  { id: "monza", world: [2356, 1180], grid: [535, 1132] },
  { id: "pearl-oasis", world: [1282, 956], grid: [524, 858] },
  { id: "dune-bay", world: [1488, 1096], grid: [481, 1006] },
  { id: "neon-boulevard", world: [1926, 1734], grid: [676, 22] },
] as const;
const menuTimes = [
  ["dawn", 6 + 13 / 60 + 20 / 3600],
  ["morning", 10],
  ["noon", 12],
  ["afternoon", 15],
  ["dusk", 17 + 46 / 60 + 40 / 3600],
  ["night", 0],
] as const;

function frameOf(id: string): { heading: number } {
  return JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "sd-frame.json"),
      "utf8",
    ),
  ) as { heading: number };
}

function realSun(
  day: number,
  clock: number,
): { elevation: number; azimuth: number } {
  const utc =
    Date.UTC(2026, 9, day) / 86400000 + (clock - centralDaylight) / 24;
  const n = utc + 2440587.5 - 2451545;
  const mean = (280.46 + 0.9856474 * n) % 360;
  const anomaly = ((357.528 + 0.9856003 * n) % 360) * deg;
  const ecliptic =
    (mean + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * deg;
  const tilt = (23.439 - 0.0000004 * n) * deg;
  const ascension = Math.atan2(
    Math.cos(tilt) * Math.sin(ecliptic),
    Math.cos(ecliptic),
  );
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const sidereal = (18.697374558 + 24.06570982441908 * n) % 24;
  const angle = ((sidereal * 15 + longitude) % 360) * deg - ascension;
  const at = latitude * deg;
  const elevation = Math.asin(
    Math.sin(at) * Math.sin(declination) +
      Math.cos(at) * Math.cos(declination) * Math.cos(angle),
  );
  const azimuth = Math.atan2(
    -Math.sin(angle),
    Math.tan(declination) * Math.cos(at) - Math.sin(at) * Math.cos(angle),
  );
  return { elevation, azimuth: (azimuth / deg + 360) % 360 };
}

function skyAt(
  id: string,
  hours: number,
  world: readonly [number, number],
  heading: number,
): SdSky {
  return new SdSky(
    {
      timeOfDay: hours * 3600,
      sunAscension: 73.2 * deg,
      rain: 0,
      visibility: 16000,
      worldX: world[0],
      worldY: world[1],
      worldZ: 100,
    },
    circuitOf(id).day,
    heading,
  );
}

function gameBearing(elevation: number, afternoon: boolean): number {
  const height = (90 - elevation / deg) / 15;
  const hours = afternoon ? 12 + height : 12 - height;
  const sky = skyAt("hill-country", hours, [2000, 2000], frame.heading);
  const [x, y] = sky.update(-1, 0, 1000, 1000).sunPosition;
  const world = Math.atan2(x - 1000, y - 1000) - frame.heading;
  return (((world / deg) % 360) + 360) % 360;
}

function apart(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

describe("Hill Country sun", () => {
  test.each([
    ["sunrise light", 24, 8.25],
    ["mid-morning", 24, 10],
    ["race start", 25, 14],
    ["qualifying", 24, 16.85],
    ["evening", 24, 18.25],
  ])(
    "at %s the game sun stands where the real Austin sun stood that weekend",
    (_, day, clock) => {
      const real = realSun(day, clock);
      const bearing = gameBearing(real.elevation, clock > 13.25);
      expect(apart(bearing, real.azimuth)).toBeLessThan(allowed);
    },
  );
});

describe("the sun when the race clock starts", () => {
  test.each(circuits)(
    "$id: it already stands where it stands two seconds later",
    ({ id, world, grid }) => {
      const [x, y] = grid;
      const bearing = (sky: SdSky, time: number) => {
        const [sunX, sunY] = sky.update(time, time, x, y).sunPosition;
        return Math.atan2(sunX - x, sunY - y) / deg;
      };
      for (const [name, hours] of menuTimes) {
        const sky = skyAt(id, hours, world, frameOf(id).heading);
        const waiting = bearing(sky, -1.5);
        for (const time of [0, 0.02, 2])
          expect(apart(bearing(sky, time), waiting), name).toBeLessThan(
            allowed,
          );
      }
    },
  );
});
