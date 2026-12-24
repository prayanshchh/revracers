import { describe, expect, test } from "vitest";
import {
  type PlatformSpan,
  platformParts,
  pitWallStand,
  solidDepth,
  standLength,
  standScreens,
  standSeats,
  wallPlatform,
} from "../../apps/client/src/game/pit-wall-stand.ts";
import {
  Builder,
  type Station,
} from "../../apps/client/src/game/training-layout.ts";

const length = 5000;
const drawnWall = 0.6;
const curb = 0.05;

function straight(s: number): Station {
  return {
    s,
    x: s,
    y: 0,
    z: 0,
    lx: 0,
    lz: 1,
    half: 7,
    left: 7,
    right: 7,
    wallLeft: 9.9,
    wallRight: 9.9,
    line: 0,
    rubber: 0,
  };
}

function span(deck: number): PlatformSpan {
  const platform = wallPlatform({
    pitWall: 9.9,
    pitWallDeck: deck,
    garageStart: 4900,
    garageEnd: 200,
  });
  if (!platform) throw new Error("no platform");
  return platform;
}

function points(draw: (builder: Builder) => void): [number, number, number][] {
  const builder = new Builder(3);
  draw(builder);
  const { position } = builder.part("stand", "track pit kit");
  return Array.from({ length: position.length / 3 }, (_, k) => [
    position[3 * k] ?? 0,
    position[3 * k + 1] ?? 0,
    position[3 * k + 2] ?? 0,
  ]);
}

describe("the pit wall stand and the solid strip under it", () => {
  test.each([2, 2.4, 3.5])(
    "with a %s m strip nothing of the stand is outside what a car hits, and the strip is drawn to its edge",
    (deck) => {
      const platform = span(deck);
      const edge = platform.wall + deck;
      const stand = points((builder) => {
        pitWallStand(builder, straight, platform, 40, [0.1, 0.2, 0.6]);
      });
      const across = stand.map(([, , lateral]) => lateral);
      expect(Math.max(...across)).toBeLessThanOrEqual(edge + 1e-3);
      expect(Math.max(...across)).toBeGreaterThan(edge - 0.1);
      expect(Math.min(...across)).toBeGreaterThan(platform.wall);
      const along = stand.map(([s]) => Math.abs(s - 40));
      expect(Math.max(...along)).toBeLessThanOrEqual(standLength / 2 + 1e-3);
      for (const { lateral } of [
        ...standSeats(platform),
        ...standScreens(platform),
      ]) {
        expect(lateral).toBeGreaterThan(platform.wall + drawnWall);
        expect(lateral).toBeLessThan(edge - 0.3);
      }
    },
  );

  test("between the stands the platform's lane edge follows the solid strip, ramps included", () => {
    const platform = span(2.4);
    const raised = points((builder) => {
      platformParts(builder, straight, length, platform, [4940, 5080]);
    }).filter(([, height]) => height > curb);
    for (let u = 0; u <= 300; u += 2) {
      const s = platform.from + u;
      const solid = solidDepth(platform, length, s % length);
      const drawn = raised
        .filter(([x]) => Math.abs(x - s) < 0.01)
        .map(([, , lateral]) => lateral - platform.wall);
      expect(
        Math.max(drawnWall, ...drawn),
        `platform at ${String(s)}`,
      ).toBeCloseTo(Math.max(drawnWall, solid), 2);
    }
  });
});
