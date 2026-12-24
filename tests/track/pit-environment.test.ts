import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  PitLayout,
  type PitTrack,
  teamBoxes,
} from "../../apps/client/src/game/pit-layout.ts";
import {
  boxPaint,
  fields,
  pitApproach,
  runoffArt,
} from "../../apps/client/src/game/pit-marks.ts";
import { signals, workshop } from "../../apps/client/src/game/pit-workshop.ts";
import { streetParts } from "../../apps/client/src/game/street-layout.ts";
import { teamOfBay } from "../../apps/client/src/game/street-pit.ts";
import type { Venue } from "../../apps/client/src/game/street-venue.ts";
import { stations } from "../../apps/client/src/game/training-layout.ts";
import { teams } from "../../apps/client/src/game/weekend.ts";
import { openCorner, type Point, readTrack } from "../support/open-corner.ts";
import { corners, drawnHeights } from "../support/part-ground.ts";
import { repoRoot } from "../support/repo.ts";
import {
  sessionKind,
  startField,
  trackPoint,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

function layout(id: string) {
  const file = path.join(repoRoot, "content/tracks", id, "track.json");
  const track = JSON.parse(readFileSync(file, "utf8")) as PitTrack;
  return new PitLayout(stations(track, null), track);
}

function vegasPlate() {
  const g = layout("neon-boulevard");
  const field = fields.find(({ plate }) => plate);
  if (!field?.plate) throw new Error("no plate");
  g.plate(field.tile, field.from, field.to, field.plate);
  return g;
}

describe.each(["neon-boulevard", "hill-country"])("%s pit lane", (id) => {
  test.runIf(existsSync(wasm))(
    "the painted pit box and both drivers use the same team garage",
    async () => {
      const g = layout(id);
      const { track } = g;
      const frame = JSON.parse(
        readFileSync(
          path.join(repoRoot, "content/tracks", id, "sd-frame.json"),
          "utf8",
        ),
      ) as {
        origin: [number, number, number];
        heading: number;
        pit: { shift: number };
      };
      const m = await startField({
        track: id,
        kind: sessionKind.race,
        laps: 1,
        seed: 3,
      });
      const start = trackPoint(m, 0, 0);
      const cos = Math.cos(frame.heading);
      const sin = Math.sin(frame.heading);
      const boxes = teamBoxes(track);
      expect(boxes).toHaveLength(teams.length);
      for (const { s, team } of boxes) {
        const [px = 0, , pz = 0] = g.point(g.at(s), g.lane.boxLateral, 0);
        const dx = px - frame.origin[0];
        const dy = frame.origin[2] - pz;
        const x = start.x + cos * dx + sin * dy;
        const y = start.y - sin * dx + cos * dy;
        for (const seat of [0, 1]) {
          m._sdFieldPlayer(team.garage, seat, 0);
          const stop = trackPoint(
            m,
            m._sdFieldPlayerBox(),
            g.lane.boxLateral - frame.pit.shift,
          );
          expect(Math.hypot(stop.x - x, stop.y - y)).toBeLessThan(0.35);
          if (id === "neon-boulevard")
            expect(teamOfBay(1 + team.garage * 2 + seat)?.car).toBe(team.car);
        }
      }
    },
    120000,
  );

  test("the technicians and their workstations leave the fast lane open", () => {
    const g = layout(id);
    for (const unit of teamBoxes(g.track)) {
      workshop(g, unit);
      boxPaint(g, unit);
    }
    signals(g);
    pitApproach(g);
    expect(new Set(g.crew.map((person) => person.team)).size).toBe(
      teams.length,
    );
    for (const { s, position } of g.crew) {
      const at = g.at(s);
      const side =
        ((position[0] ?? 0) - at.x) * at.lx +
        ((position[2] ?? 0) - at.z) * at.lz;
      expect(side < g.lane.pitWall + 2.6 || side > g.lane.garageFront).toBe(
        true,
      );
    }
    for (const mesh of [g.steel, g.signs, g.paint]) {
      expect(mesh.position.every(Number.isFinite)).toBe(true);
      expect(mesh.index.every((k) => k >= 0 && k < mesh.count)).toBe(true);
      expect(
        mesh.uvs.every(
          (set) => set.length === mesh.count * 2 && set.every(Number.isFinite),
        ),
      ).toBe(true);
    }
  });
});

test("Vegas lettering follows the available paved widths beyond the kerbs", () => {
  const g = layout("neon-boulevard");
  runoffArt(g);
  let index = 0;
  for (const { side, from, to, plate } of fields) {
    if (plate) continue;
    const rows = Math.ceil((to - from) / 0.65);
    for (let i = 0; i <= rows; i++) {
      const at = g.at(from + ((to - from) * i) / rows);
      const wall = side > 0 ? at.wallLeft : at.wallRight;
      const clearance = Math.max(
        g.track.runoff,
        ...g.track.surfaces
          .filter(
            (k) =>
              k.kind === "kerb" &&
              k.side === (side > 0 ? "left" : "right") &&
              at.s >= k.from &&
              at.s <= k.to,
          )
          .map((k) => k.width),
      );
      for (let j = 0; j < 2; j++) {
        const distance =
          side *
          (((g.paint.position[index] ?? 0) - at.x) * at.lx +
            ((g.paint.position[index + 2] ?? 0) - at.z) * at.lz);
        expect(distance).toBeGreaterThan(at.half + clearance);
        expect(distance).toBeLessThan(wall);
        index += 3;
      }
    }
  }
  index += vegasPlate().paint.position.length;
  expect(index).toBe(g.paint.position.length);
});

test("Vegas run-off art sits only where the real circuit paints it", () => {
  const g = layout("neon-boulevard");
  const real = [
    { s: 350, side: -1, length: 160 },
    { s: 2120, side: -1, length: 10 },
  ];
  expect(
    fields.map(({ from, to, side }) => ({
      s: Math.round((from + to) / 20) * 10,
      side,
      length: Math.round((to - from) / 10) * 10,
    })),
  ).toEqual(real);
  for (const { s } of real) {
    const middle = g.at(s);
    expect(middle.wallRight).toBeGreaterThan(middle.half + 10);
  }
});

test("the Vegas plate has the real size and lies on the drawn floor inside turn 8", () => {
  const { paint } = vegasPlate();
  const track = readTrack("neon-boulevard");
  const { venue } = JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks/neon-boulevard/city.json"),
      "utf8",
    ),
  ) as { venue: Venue };
  const floor = streetParts(track, null, [], venue).parts.find(
    ({ name }) => name === "runoff",
  );
  if (!floor) throw new Error("no floor");
  const corner = openCorner(track);
  const plate = [...corners(paint)];
  const ends = plate.flat().map(([p]) => p);
  const across = Math.max(
    ...ends.map(([x, z]) =>
      Math.hypot(x - (ends[0]?.[0] ?? 0), z - (ends[0]?.[1] ?? 0)),
    ),
  );
  let area = 0;
  const spots = plate.map((triangle): [Point, number] => {
    const [[a, ya], [b, yb], [c, yc]] = triangle as [
      [Point, number],
      [Point, number],
      [Point, number],
    ];
    const turned =
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    area += Math.abs(turned) / 2;
    return [
      [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3],
      (ya + yb + yc) / 3,
    ];
  });
  expect(area).toBeCloseTo(12.4 * 18.5, 0);
  expect(across).toBeCloseTo(Math.hypot(12.4, 18.5), 1);
  const drawn = drawnHeights(
    floor,
    spots.map(([p]) => p),
  );
  spots.forEach(([p, height], k) => {
    const where = p.map((v) => v.toFixed(1)).join(", ");
    const above = height - (drawn[k] ?? -Infinity);
    expect(above, `plate at ${where}`).toBeGreaterThan(0.004);
    expect(above, `plate at ${where}`).toBeLessThan(0.02);
    expect(corner.inside(p), `plate at ${where}`).toBe(true);
    expect(corner.toWall(p), `plate at ${where}`).toBeGreaterThan(1);
    expect(corner.ground(p).past, `plate at ${where}`).toBeGreaterThan(2);
  });
});

test("Hill Country leaves the uphill merge line in the road model clear of extra paint", () => {
  const g = layout("hill-country");
  pitApproach(g);
  const { wallEnd, exit } = g.lane;
  const { position } = g.paint;
  expect(position.length).toBeGreaterThan(0);
  for (let s = wallEnd + 2; s < exit; s++) {
    const at = g.at(s);
    const edge = g.point(at, at.half, 0);
    let gap = Infinity;
    for (let i = 0; i < position.length; i += 3)
      gap = Math.min(
        gap,
        Math.hypot(
          Number(position[i]) - Number(edge[0]),
          Number(position[i + 2]) - Number(edge[2]),
        ),
      );
    expect(gap, `duplicated merge paint at ${s.toFixed(1)} m`).toBeGreaterThan(
      1,
    );
  }
});
