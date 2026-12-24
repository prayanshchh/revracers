import { readFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { expect, test } from "vitest";
import { duneAds } from "../../apps/client/src/game/dune-runoff-ads.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/dune-bay");
const track = JSON.parse(
  readFileSync(path.join(directory, "track.json"), "utf8"),
) as StreetTrack & {
  length: number;
  surfaces: {
    kind: string;
    side: string;
    from: number;
    to: number;
    width: number;
  }[];
};
const missing = lfsMissing(
  "content/tracks/dune-bay/textures/apron_a.png",
  "content/tracks/dune-bay/textures/apron_b.png",
);
const mask = (name: string) =>
  missing
    ? new PNG({ width: 1, height: 1 })
    : PNG.sync.read(readFileSync(path.join(directory, "textures", name)));
const ground = mask("apron_a.png");
const pattern = mask("apron_b.png");
const fold = 5429;
const reach = 64;

function shows({ width, height, data }: PNG, channel: number) {
  return (s: number, lateral: number) => {
    const row = s / 0.5;
    const second = row >= fold ? 1 : 0;
    const v = (row - second * fold + 0.5) / fold;
    const across = Math.min(1, Math.max(0, (lateral + reach) / (reach * 2)));
    const x = Math.min(width - 1, Math.floor(((across + second) / 2) * width));
    const y = Math.min(height - 1, Math.floor(v * height));
    return (data[(y * width + x) * 4 + channel] ?? 0) > 127;
  };
}

const paint = shows(ground, 0);
const plainPad = shows(ground, 3);
const lattice = shows(pattern, 0);
const stones = shows(pattern, 1);
const border = shows(pattern, 2);

function halfWidth(s: number) {
  const points = track.centerline;
  const k = Math.round((s / track.length) * points.length) % points.length;
  return (points[k]?.width ?? 0) / 2;
}

test("Qatar run-off ads sit where the real circuit paints them", () => {
  expect(
    duneAds.map((ad) => ({
      art: ad.art,
      side: ad.side,
      middle: Math.round((ad.from + ad.to) / 20) * 10,
      near: Math.round(ad.near),
    })),
  ).toEqual([
    { art: "airline", side: 1, middle: 840, near: 9 },
    { art: "lettering", side: 1, middle: 1590, near: 21 },
    { art: "courier", side: 1, middle: 1880, near: 11 },
    { art: "oval", side: -1, middle: 2270, near: 9 },
    { art: "welcome", side: 1, middle: 3080, near: 12 },
    { art: "script", side: 1, middle: 3120, near: 12 },
    { art: "convoy", side: -1, middle: 3330, near: 10 },
    { art: "band", side: 1, middle: 5050, near: 7 },
  ]);
});

test.skipIf(missing)(
  "every Qatar run-off ad lies on painted run-off, clear of the track and kerbs",
  () => {
    for (const ad of duneAds) {
      const kerb = Math.max(
        0,
        ...track.surfaces
          .filter(
            (span) =>
              span.kind === "kerb" &&
              span.side === (ad.side > 0 ? "left" : "right") &&
              span.from < ad.to &&
              span.to > ad.from,
          )
          .map((span) => span.width),
      );
      let inside = 0;
      let samples = 0;
      for (let i = 0; i <= 40; i++) {
        const s = ad.from + ((ad.to - ad.from) * i) / 40;
        expect(ad.near).toBeGreaterThan(halfWidth(s) + kerb - 0.6);
        for (let j = 0; j <= 6; j++) {
          const lateral = ad.side * (ad.near + ((ad.far - ad.near) * j) / 6);
          const along = s + (ad.lean * j) / 6;
          samples++;
          if (paint(along, lateral) || stones(along, lateral)) inside++;
        }
      }
      expect(inside / samples, ad.art).toBeGreaterThan(0.95);
    }
  },
);

test.skipIf(missing)(
  "the wordmarks at Turn 1 and the last corner stand on one plain colour",
  () => {
    for (const ad of duneAds.filter(({ art }) =>
      ["airline", "band"].includes(art),
    ))
      for (let s = ad.from + 2; s < ad.to - 2; s += 1)
        for (let across = ad.near; across < ad.far - 1; across += 0.5) {
          const lateral = ad.side * across;
          const plain =
            paint(s, lateral) || stones(s, lateral)
              ? plainPad(s, lateral)
              : false;
          expect(
            plain && !lattice(s, lateral) && !border(s, lateral),
            `${ad.art} at ${String(s)} m, ${String(across)} m out`,
          ).toBe(true);
        }
  },
);
