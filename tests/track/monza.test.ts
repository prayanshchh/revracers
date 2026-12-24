import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import { standSeats } from "../../apps/client/src/game/grandstand.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { monzaPoles } from "../../apps/client/src/game/monza-lights.ts";
import { parkField } from "../../apps/client/src/game/monza-park.ts";
import { floorEdges } from "../../apps/client/src/game/monza-pit-lane.ts";
import { tracks } from "../../apps/client/src/game/settings.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { dressed } from "../../apps/client/src/game/street-venue.ts";
import { wrapV } from "../../apps/client/src/game/trackside-plan.ts";
import {
  type Part,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { footings } from "../support/stand-footings.ts";
import { floating } from "../support/floating.ts";
import { repoRoot, run } from "../support/repo.ts";
import {
  type DrivenLine,
  kerbWidthAt,
  offAsphalt,
  wallCrossings,
} from "../support/track-checks.ts";

type Strip = [number, number, number];

interface CourseMap {
  track: { length: number; points: number[] };
  turns: { number: number; distance: number; side: string }[];
  sectors: number[];
  speedTrap: number;
}

const directory = path.join(repoRoot, "content/tracks/monza");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack & {
  gravel: Strip[];
  sealed: Strip[];
  sectors: number[];
  speedTrap: number;
  turns: { number: number; distance: number; side: string }[];
  local: { timeOfDay: number };
};
const venueOf = () => read("venue.json") as DesertVenue;
const mapOf = () => read("circuit-map.json") as CourseMap;
const points = track.centerline;
const pit = track.pitLane as unknown as {
  side: string;
  entry: number;
  exit: number;
  wallStart: number;
  wallEnd: number;
  pitWall: number;
  pitWallDeck: number;
  fastLane: number;
  innerLine: [number, number][];
  outerLine: [number, number][];
  garageStart: number;
  garageEnd: number;
  garageFront: number;
  baySpacing: number;
  rejoin: number;
  centerline: { x: number; z: number }[];
};

const quarterMetre = 0.25;
const boxFront = 2.6;
const lineGap = 2.3;
const { step, frameAt, lateralOf } = centrelineFrame(track);
const lap = (s: number) => ((s % track.length) + track.length) % track.length;
const ahead = (from: number, to: number) => lap(to - from);

function leftTurn(from: number, to: number): number {
  let turned = 0;
  for (let s = from; s < to; s += step) {
    const here = frameAt(s);
    const next = frameAt(s + step);
    turned += Math.atan2(
      -next.lz * here.lx + next.lx * here.lz,
      next.lz * here.lz + next.lx * here.lx,
    );
  }
  return (turned * 180) / Math.PI;
}

function stripsNear(strips: Strip[], from: number, to: number): Strip[] {
  return strips.filter(([s]) => ahead(from, s) <= ahead(from, to));
}

function turn(number: number): number {
  const found = track.turns.find((each) => each.number === number);
  if (!found) throw new Error(`no turn ${String(number)}`);
  return found.distance;
}

const cellSize = 12;
const cellOf = (x: number, z: number) =>
  `${String(Math.floor(x / cellSize))},${String(Math.floor(z / cellSize))}`;
let cells: Map<string, number[]> | null = null;

function rowsNear(x: number, z: number): number[] {
  if (!cells) {
    cells = new Map();
    for (const [i, p] of points.entries())
      cells.set(cellOf(p.x, p.z), [...(cells.get(cellOf(p.x, p.z)) ?? []), i]);
  }
  const near: number[] = [];
  for (const dx of [-cellSize, 0, cellSize])
    for (const dz of [-cellSize, 0, cellSize])
      near.push(...(cells.get(cellOf(x + dx, z + dz)) ?? []));
  return near;
}

function onAsphalt(x: number, z: number): { s: number; y: number } | null {
  let best = -1;
  let gap = Infinity;
  for (const i of rowsNear(x, z)) {
    const p = points[i];
    const d = p ? Math.hypot(x - p.x, z - p.z) : Infinity;
    if (d < gap) [gap, best] = [d, i];
  }
  const p = points[best];
  if (!p || gap > p.width) return null;
  const { lx, lz } = frameAt(best * step);
  const lateral = (x - p.x) * lx + (z - p.z) * lz;
  return Math.abs(lateral) < p.width / 2 - 0.2
    ? { s: best * step, y: p.y }
    : null;
}

function overAsphalt(part: Part): { s: number; lift: number }[] {
  const over: { s: number; lift: number }[] = [];
  for (let i = 0; i < part.position.length; i += 3) {
    const under = onAsphalt(part.position[i] ?? 0, part.position[i + 2] ?? 0);
    if (under)
      over.push({ s: under.s, lift: (part.position[i + 1] ?? 0) - under.y });
  }
  return over.sort((a, b) => a.lift - b.lift);
}

function wallAt(s: number, lateral: number): number {
  const station = frameAt(s).point;
  return lateral > 0 ? station.wallLeft : station.wallRight;
}

describe("monza circuit", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "monza-"));
  let made: Part[] | null = null;
  const built = () => (made ??= monzaParts(track, null, venueOf()).parts);
  const named = (name: RegExp): Part[] => {
    const found = built().filter((part) => name.test(part.name));
    if (found.length === 0) throw new Error(`no part matches ${String(name)}`);
    return found;
  };
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  test("monza.xml and sd-frame.json are generated from the current track.json", () => {
    for (const file of ["track.json", "circuit-map.json"])
      copyFileSync(path.join(directory, file), path.join(scratch, file));
    const result = run("node", ["tools/sd-track.mjs", scratch]);
    expect(result.code, result.output).toBe(0);
    for (const file of ["monza.xml", "sd-frame.json"])
      expect(readFileSync(path.join(scratch, file), "utf8")).toBe(
        readFileSync(path.join(directory, file), "utf8"),
      );
  });

  test("the lap is the real 5.793 km, starts at 15:00 and the menu shows the same", () => {
    expect(track.length).toBe(5793);
    const listed = tracks.find((t) => t.id === "monza");
    expect(listed?.length).toBe(track.length);
    expect(listed?.hour).toBe(15);
    expect(track.local.timeOfDay).toBe(15);
  });

  test("the centreline is one closed clockwise loop of even two metre steps", () => {
    expect(step).toBeCloseTo(2, 2);
    points.forEach((point, i) => {
      const next = points[(i + 1) % points.length] ?? point;
      const gap = Math.hypot(next.x - point.x, next.z - point.z);
      expect(gap, `s ${(i * step).toFixed(0)}`).toBeGreaterThan(step * 0.97);
      expect(gap, `s ${(i * step).toFixed(0)}`).toBeLessThan(step * 1.03);
    });
    expect(leftTurn(0, track.length)).toBeCloseTo(-360, 0);
  });

  test("the eleven corners come in Monza's order: two chicanes, Curva Grande, the Lesmos, Ascari and Parabolica", () => {
    const sides = [
      "right",
      "left",
      "right",
      "left",
      "right",
      "right",
      "right",
      "left",
      "right",
      "left",
      "right",
    ];
    expect(track.turns.map((each) => each.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(track.turns.map((each) => each.side)).toEqual(sides);
    track.turns.forEach((each, i) => {
      const bend = leftTurn(each.distance - 10, each.distance + 10);
      expect(
        bend * (each.side === "left" ? 1 : -1),
        `turn ${String(each.number)}`,
      ).toBeGreaterThan(4);
      if (i > 0)
        expect(each.distance).toBeGreaterThan(
          track.turns[i - 1]?.distance ?? 0,
        );
    });
    expect(turn(2) - turn(1)).toBeLessThan(90);
    expect(turn(5) - turn(4)).toBeLessThan(90);
    expect(turn(10) - turn(8)).toBeLessThan(330);
    expect(-leftTurn(turn(3) - 150, turn(3) + 350)).toBeGreaterThan(55);
    expect(-leftTurn(turn(11) - 80, turn(11) + 420)).toBeGreaterThan(150);
    expect(-leftTurn(turn(6) - 60, turn(7) + 120)).toBeGreaterThan(120);
  });

  test("the lap straightens out of Parabolica and runs dead straight from the line to the first chicane", () => {
    const braking = track.length + turn(1) - 100;
    expect(braking - track.length).toBeGreaterThan(800);
    let worst = 0;
    for (let s = track.length; s < braking; s += 20)
      worst = Math.max(worst, Math.abs(leftTurn(s, s + 20)));
    expect(worst).toBeLessThan(0.6);
    expect(Math.abs(leftTurn(turn(11) + 500, braking))).toBeLessThan(12);
  });

  test("the start line, sector lines and speed trap sit where the FIA map puts them", () => {
    const pole = Math.max(...track.grid.map((slot) => slot.distance));
    expect(Math.abs(pole + boxFront + lineGap - 309)).toBeLessThan(3);
    expect(track.startLine).toBeGreaterThan(pole);
    expect(track.startLine).toBeLessThan(pole + 12);
    expect(track.sectors).toHaveLength(2);
    expect(Math.abs((track.sectors[0] ?? 0) - 1909)).toBeLessThan(5);
    expect(Math.abs((track.sectors[1] ?? 0) - 3732)).toBeLessThan(5);
    expect(track.speedTrap).toBeCloseTo(turn(1) - 190, 1);
    expect(track.sectors[0]).toBeGreaterThan(turn(3));
    expect(track.sectors[0]).toBeLessThan(turn(4));
    expect(track.sectors[1]).toBeGreaterThan(turn(7));
    expect(track.sectors[1]).toBeLessThan(turn(8));
    for (const slot of track.grid) {
      expect(slot.distance).toBeLessThan(track.startLine);
      expect(slot.distance).toBeGreaterThan(track.startLine - 200);
    }
    expect(track.grid).toHaveLength(22);
  });

  test("the timing map shows the same lap, corners, sectors and trap as the track", () => {
    const map = mapOf();
    expect(map.track.length).toBe(track.length);
    expect(map.turns).toEqual(track.turns);
    expect(map.sectors).toEqual(track.sectors);
    expect(map.speedTrap).toBe(track.speedTrap);
    const drawn = map.track.points;
    expect(drawn.length % 3).toBe(0);
    const count = drawn.length / 3;
    let worst = 0;
    for (let i = 0; i < count; i++) {
      const { lateral } = lateralOf(drawn[3 * i] ?? 0, drawn[3 * i + 2] ?? 0);
      worst = Math.max(worst, Math.abs(lateral));
    }
    expect(count).toBeGreaterThan(points.length / 4);
    expect(worst).toBeLessThan(0.5);
  });

  test("the pit wall is on the right, between the track and the pit lane", () => {
    expect(pit.side).toBe("right");
    const xml = readFileSync(path.join(directory, "monza.xml"), "utf8");
    const segments = xml
      .split("\n")
      .filter((line) => line.startsWith('<section name="s'));
    const walled = (side: string) =>
      segments.filter((line) =>
        new RegExp(`name="${side} Border">(?:(?!</section>).)*val="wall"`).test(
          line,
        ),
      ).length;
    const span = ahead(pit.wallStart, pit.wallEnd) / step;
    expect(walled("Right")).toBeGreaterThan(span * 0.95);
    expect(walled("Left")).toBe(0);
  });

  test("the pit lane leaves after Parabolica, passes the garages on the right inside their wall and rejoins on the right of the road before the first chicane", () => {
    expect(pit.entry).toBeGreaterThan(turn(11));
    expect(pit.rejoin).toBeGreaterThan(lap(pit.exit));
    expect(pit.rejoin).toBeLessThan(turn(1) - 100);
    expect(ahead(pit.entry, pit.wallStart)).toBeLessThan(
      ahead(pit.entry, pit.exit),
    );
    expect(ahead(pit.wallStart, track.startLine)).toBeLessThan(
      ahead(pit.wallStart, pit.wallEnd),
    );
    expect(pit.centerline.length).toBeGreaterThan(20);
    const walled = ahead(pit.entry, pit.wallEnd);
    let merging = 0;
    for (const p of pit.centerline.filter((_, i) => i % 5 === 0)) {
      const { s, lateral } = lateralOf(p.x, p.z);
      const station = frameAt(s).point;
      const where = `s ${s.toFixed(0)}`;
      expect(-lateral, where).toBeLessThan(station.wallRight);
      if (ahead(pit.entry, s) <= walled)
        expect(lateral, where).toBeLessThan(-station.width / 2 - 1);
      else {
        expect(lateral, where).toBeLessThan(-2);
        merging++;
      }
    }
    expect(merging).toBeGreaterThan(20);
  });

  test("a car in the pit lane clears both ends of the pit wall", () => {
    const wallAndHalfCar = 1.4;
    const room = 1;
    for (const end of [pit.wallStart, pit.wallEnd]) {
      const passing = pit.centerline
        .map((p) => lateralOf(p.x, p.z))
        .filter(({ s }) => Math.abs(s - lap(end)) <= step);
      expect(passing.length).toBeGreaterThan(0);
      for (const { lateral } of passing)
        expect(-lateral).toBeGreaterThan(pit.pitWall + wallAndHalfCar + room);
    }
  });

  test("the venue's garages are the pit lane's garages, with a bay for each of the eleven teams beside the pit wall", () => {
    const venue = venueOf();
    const pad = venue.paddock;
    if (!pad) throw new Error("missing paddock");
    expect(pad.from).toBe(pit.garageStart);
    expect(pad.to).toBe(pit.garageEnd);
    expect(pad.front).toBe(pit.garageFront);
    expect(pad.bay).toBe(pit.baySpacing);
    expect((pad.to - pad.from) / pad.bay).toBeGreaterThanOrEqual(11);
    expect(ahead(pit.wallStart, pad.from)).toBeLessThan(
      ahead(pit.wallStart, pit.wallEnd),
    );
    expect(ahead(pit.wallStart, pad.to)).toBeLessThan(
      ahead(pit.wallStart, pit.wallEnd),
    );
    expect(pad.front).toBeGreaterThan(pit.pitWall + 8);
    for (let s = pad.from; s <= pad.to; s += 10)
      expect(frameAt(s).point.wallRight, `s ${String(s)}`).toBeLessThanOrEqual(
        pad.front + 0.5,
      );
  });

  test("every wall stands outside the asphalt and none cuts across another stretch of the lap", () => {
    for (const [i, c] of points.entries()) {
      const where = `s ${(i * step).toFixed(0)}`;
      expect(c.wallLeft, where).toBeGreaterThan(c.width / 2);
      expect(c.wallRight, where).toBeGreaterThan(c.width / 2);
    }
    expect(wallCrossings(track)).toEqual([]);
  });

  test("gravel and sealed run-off lie between the track edge and the wall, with gravel outside the Lesmos, Ascari and Parabolica and a sealed escape at the first chicane", () => {
    for (const [name, strips] of [
      ["gravel", track.gravel],
      ["sealed", track.sealed],
    ] as const) {
      expect(strips.length, name).toBeGreaterThan(200);
      for (const [s, from, to] of strips) {
        const station = frameAt(s).point;
        const near = Math.min(Math.abs(from), Math.abs(to));
        const far = Math.max(Math.abs(from), Math.abs(to));
        expect(Math.sign(from) * Math.sign(to), name).toBeGreaterThanOrEqual(0);
        expect(near, `${name} at s ${s.toFixed(0)}`).toBeGreaterThan(
          station.width / 2 - 0.05,
        );
        expect(far, `${name} at s ${s.toFixed(0)}`).toBeLessThan(
          Math.max(wallAt(s, from + to), wallAt(s + step, from + to)) +
            quarterMetre,
        );
      }
    }
    const outside = (from: number, to: number, strips: Strip[]) =>
      stripsNear(strips, from, to)
        .filter(([, a, b]) => a + b > 0)
        .reduce((most, [, a, b]) => Math.max(most, Math.abs(b - a)), 0);
    expect(outside(turn(6) - 20, turn(6) + 120, track.gravel)).toBeGreaterThan(
      8,
    );
    expect(outside(turn(7) - 20, turn(7) + 120, track.gravel)).toBeGreaterThan(
      8,
    );
    expect(
      outside(turn(11) + 40, turn(11) + 300, track.gravel),
    ).toBeGreaterThan(15);
    expect(
      stripsNear(track.gravel, turn(8) - 30, turn(10) + 120).length,
    ).toBeGreaterThan(20);
    expect(outside(turn(1) - 60, turn(2) + 60, track.sealed)).toBeGreaterThan(
      10,
    );
  });

  test("each corner has a kerb on its inside at the apex", () => {
    const missing = track.turns
      .filter(
        (each) =>
          kerbWidthAt(track, each.side as "left" | "right", each.distance) ===
          0,
      )
      .map((each) => each.number);
    expect(missing).toEqual([]);
  });

  test("the road rises and falls gently like the park and never steps", () => {
    const levels = points.map((point) => point.y);
    const climb = Math.max(...levels) - Math.min(...levels);
    expect(climb).toBeGreaterThan(5);
    expect(climb).toBeLessThan(20);
    points.forEach((point, i) => {
      const next = points[(i + 1) % points.length] ?? point;
      expect(
        Math.abs(next.y - point.y) / step,
        `s ${(i * step).toFixed(0)}`,
      ).toBeLessThan(0.04);
    });
  });

  test.each(["ai-line.json", "racing-line.json"])(
    "%s follows the current track.json and stays on the asphalt or the kerbs",
    (file) => {
      expect(offAsphalt(track, read(file) as DrivenLine)).toEqual([]);
    },
  );

  test("the racing line's speed profile is a low-downforce Monza lap: slowest at the chicanes, flat out before them", () => {
    const { profile } = read("racing-line.json") as {
      profile: { lapTime: number; speed: number[] };
    };
    expect(profile.speed).toHaveLength(points.length);
    expect(profile.lapTime).toBeGreaterThan(72);
    expect(profile.lapTime).toBeLessThan(95);
    const kph = (s: number) =>
      (profile.speed[Math.round(lap(s) / step) % points.length] ?? 0) * 3.6;
    const slowest = profile.speed.indexOf(Math.min(...profile.speed)) * step;
    expect(Math.min(...profile.speed) * 3.6).toBeLessThan(110);
    expect(Math.abs(slowest - (turn(1) + turn(2)) / 2)).toBeLessThan(60);
    expect(kph(track.speedTrap)).toBeGreaterThan(310);
    expect(kph(turn(3) + 100)).toBeGreaterThan(250);
    expect(kph(turn(4) - 250)).toBeGreaterThan(300);
  });

  test("every grandstand seat is outside the walls and off the pit lane, and the main stand faces the grid", () => {
    const venue = venueOf();
    const list = stations(track, null);
    const seats = standSeats(list, track.length, venue.stands.map(dressed));
    expect(seats.length / 3).toBeGreaterThan(5000);
    let facingGrid = 0;
    for (let i = 0; i < seats.length; i += 3 * 7) {
      const { s, lateral } = lateralOf(seats[i] ?? 0, seats[i + 2] ?? 0);
      expect(Math.abs(lateral), `seat at s ${s.toFixed(0)}`).toBeGreaterThan(
        wallAt(s, lateral),
      );
      if (lateral > 0 && ahead(track.startLine - 250, s) < 300) facingGrid++;
    }
    expect(facingGrid).toBeGreaterThan(100);
  });

  test("gantries leave the podium and the old banking clear, every bridge clears the cars, and marker boards count down to a corner", () => {
    const venue = venueOf() as DesertVenue & {
      podium: { at: number };
      bridges: { kind: string; at: number; clear: number }[];
    };
    const oval = venue.bridges.find((each) => each.kind === "oval-overpass");
    if (!oval) throw new Error("no oval overpass");
    const apart = (a: number, b: number) => Math.min(ahead(a, b), ahead(b, a));
    expect(venue.gantries.length).toBeGreaterThan(4);
    for (const gantry of venue.gantries) {
      expect(gantry.at).toBeGreaterThanOrEqual(0);
      expect(gantry.at).toBeLessThan(track.length);
      expect(apart(gantry.at, venue.podium.at)).toBeGreaterThan(80);
      expect(apart(gantry.at, oval.at)).toBeGreaterThan(80);
    }
    expect(apart(venue.podium.at, 0)).toBeLessThan(60);
    expect(oval.at).toBeGreaterThan(turn(7) + 500);
    expect(oval.at).toBeLessThan(turn(8) - 250);
    for (const bridge of venue.bridges.filter((each) => each.kind !== "podium"))
      expect(bridge.clear, bridge.kind).toBeGreaterThanOrEqual(4.5);
    expect(venue.markers.length).toBeGreaterThanOrEqual(36);
    for (const marker of venue.markers) {
      const toCorner = Math.min(
        ...track.turns.map((each) =>
          ahead(marker.at + marker.metres, each.distance),
        ),
      );
      expect(toCorner, `marker at ${String(marker.at)}`).toBeLessThan(120);
    }
    expect(venue.posts.length).toBeGreaterThan(8);
  });

  test("every bridge banner shows one whole title from the print sheet", () => {
    const banners = built().filter((part) => part.name === "banner wraps");
    expect(banners).toHaveLength(venueOf().gantries.length);
    for (const { uvs } of banners) {
      const heights = new Set(uvs[0]?.filter((_, k) => k % 2 === 1));
      const [low = 0, high = 0] = [...heights].sort((a, b) => a - b);
      expect(heights.size).toBe(2);
      expect(high - low).toBeCloseTo(Math.abs(wrapV(0, 1) - wrapV(0, 0)), 6);
    }
  });

  const treeRows = () => {
    const bytes = readFileSync(path.join(directory, "trees.bin"));
    return new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
  };

  test("every tree stands on the drawn ground, on the banks of the Serraglio cutting too", () => {
    const { height } = parkField(stations(track, null));
    const values = treeRows();
    let banked = 0;
    let above = -Infinity;
    let below = -Infinity;
    for (let i = 0; i < values.length; i += 8) {
      const x = values[i] ?? 0;
      const z = -(values[i + 1] ?? 0);
      const ground = height(x, z);
      const gap = (values[i + 2] ?? 0) - ground;
      above = Math.max(above, gap);
      below = Math.max(below, -gap);
      const { s, lateral } = lateralOf(x, z);
      if (s > 3560 && s < 3660 && Math.abs(lateral) < 40)
        if (ground - frameAt(s).point.y > 3) banked++;
    }
    expect(above).toBeLessThan(0.02);
    expect(below).toBeLessThan(0.25);
    expect(banked).toBeGreaterThan(20);
  });

  test("every tree grows outside the walls and clear of the grandstands and the pit building", () => {
    const venue = venueOf();
    const values = treeRows();
    const stride = 8;
    const count = values.length / stride;
    expect(count).toBeGreaterThan(3000);
    const list = stations(track, null);
    const seats = standSeats(list, track.length, venue.stands.map(dressed));
    const seatCell = (x: number, z: number) =>
      `${String(Math.floor(x / 4))},${String(Math.floor(z / 4))}`;
    const taken = new Set<string>();
    for (let i = 0; i < seats.length; i += 3)
      taken.add(seatCell(seats[i] ?? 0, seats[i + 2] ?? 0));
    const pad = venue.paddock;
    if (!pad) throw new Error("missing paddock");
    const inPits = (s: number, lateral: number) =>
      lateral < 0 &&
      ahead(pad.from, s) <= ahead(pad.from, pad.end) &&
      -lateral < pad.front + pad.depth;
    const inWoods = (s: number, lateral: number) =>
      Math.abs(lateral) < 80 &&
      ahead(turn(5) + 100, s) < ahead(turn(5) + 100, turn(8) - 100);
    let wooded = 0;
    for (let i = 0; i < values.length; i += stride) {
      const x = values[i] ?? 0;
      const z = -(values[i + 1] ?? 0);
      const { s, lateral } = lateralOf(x, z);
      const where = `at s ${s.toFixed(0)}`;
      expect(Math.abs(lateral), `tree ${where}`).toBeGreaterThan(
        wallAt(s, lateral),
      );
      expect(taken.has(seatCell(x, z)), `tree in a stand ${where}`).toBe(false);
      expect(inPits(s, lateral), `tree in the pit building ${where}`).toBe(
        false,
      );
      if (inWoods(s, lateral)) wooded++;
    }
    expect(wooded).toBeGreaterThan(300);
  });

  test("the drawn road lies on the surveyed centreline heights all lap", () => {
    for (const part of named(/^road$/))
      for (let i = 0; i < part.position.length; i += 3 * 7) {
        const { s } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        const here = frameAt(s).point.y;
        const next = frameAt(s + step).point.y;
        const y = part.position[i + 1] ?? 0;
        expect(y, `road at s ${s.toFixed(0)}`).toBeGreaterThan(
          Math.min(here, next) - 0.05,
        );
        expect(y, `road at s ${s.toFixed(0)}`).toBeLessThan(
          Math.max(here, next) + 0.05,
        );
      }
  });

  test("nothing but paint and kerbs stands on the asphalt: every bridge, gantry and banner clears the cars by 4.5 m", () => {
    const flatOnGround =
      /^(road|edge lines|pit merge line|markings|finish line|kerbs|verge|terrain|Brianza hills)$/;
    const low: string[] = [];
    const overhead = new Set<string>();
    for (const part of built()) {
      const lowest = flatOnGround.test(part.name)
        ? undefined
        : overAsphalt(part)[0];
      if (!lowest) continue;
      overhead.add(part.name);
      if (lowest.lift < 4.5)
        low.push(
          `${part.name} ${lowest.lift.toFixed(1)} m at s ${lowest.s.toFixed(0)}`,
        );
    }
    expect(low).toEqual([]);
    expect([...overhead]).toEqual(
      expect.arrayContaining(["start lamps", "gantry banking"]),
    );
  });

  test("the old banked oval crosses over the lap between Lesmo 2 and Ascari", () => {
    const reach = named(/^gantry banking$/)
      .flatMap(overAsphalt)
      .map((vertex) => vertex.s)
      .sort((a, b) => a - b);
    expect(reach[0]).toBeGreaterThan(turn(7) + 500);
    expect(reach.at(-1)).toBeLessThan(turn(8) - 250);
    const oval = (
      venueOf() as unknown as { bridges: { kind: string; at: number }[] }
    ).bridges.find((each) => each.kind === "oval-overpass");
    if (!oval) throw new Error("no oval overpass");
    expect(Math.abs(Number(reach[0]) - oval.at)).toBeLessThan(25);
    expect(Math.abs(Number(reach.at(-1)) - oval.at)).toBeLessThan(25);
  });

  test("all four corners of every stand footing reach the park terrain", () => {
    const { height } = parkField(stations(track, null));
    const { pads, shallowest } = footings(built(), height);
    expect(pads).toBeGreaterThan(700);
    expect(shallowest).toBeGreaterThan(0.1);
  });

  test("nothing built around the circuit hangs in the air", () => {
    const parts = built();
    expect(parts.length).toBeGreaterThan(60);
    const field = parkField(stations(track, null));
    expect(
      floating(
        parts.filter((part) => !/^(terrain|Brianza hills)$/.test(part.name)),
        field.height,
      ),
    ).toEqual([]);
  });

  test("the pit lane, its lines and its cushions stay off the racing surface on the right", () => {
    const pitParts = named(
      /^(pit lane|pit lane lines|pit cushions red|pit cushions white|paddock floor)$/,
    );
    expect(new Set(pitParts.map((part) => part.name)).size).toBe(5);
    for (const part of pitParts)
      for (let i = 0; i < part.position.length; i += 3 * 5) {
        const { s, lateral } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        expect(lateral, `${part.name} at s ${s.toFixed(0)}`).toBeLessThan(
          -frameAt(s).point.width / 2,
        );
      }
  });

  test("the pit wall's platform, stands and people fill the solid strip a car hits and never lean out of it", () => {
    const bareWall = 0.6;
    const rampSag = 0.1;
    const besideLane = 9;
    const widths = readFileSync(path.join(directory, "monza.xml"), "utf8")
      .split("\n")
      .filter((line) => line.startsWith('<section name="s'))
      .map((line) =>
        Number(
          /"Right Border"><attnum name="width" unit="m" val="([\d.]+)"\/>(?:(?!<\/section>).)*val="wall"/.exec(
            line,
          )?.[1] ?? 0,
        ),
      );
    const segmentAt = (s: number) => (s * widths.length) / track.length;
    const solidTo = (s: number) =>
      Math.max(
        ...[Math.floor, Math.ceil].map(
          (round) => widths[round(segmentAt(s)) % widths.length] ?? 0,
        ),
      );
    const lane = pit.centerline.filter(
      (p) => solidTo(lateralOf(p.x, p.z).s) > bareWall,
    );
    const range = (values: number[]) =>
      [
        Math.min(...values) - besideLane,
        Math.max(...values) + besideLane,
      ] as const;
    const [west, east] = range(lane.map((p) => p.x));
    const [north, south] = range(lane.map((p) => p.z));
    const beside = (x: number, z: number) =>
      x > west && x < east && z > north && z < south;
    const { parts, crew } = monzaParts(track, null, venueOf());
    const onWall = crew.filter((person) => !person.garage);
    expect(onWall.length).toBeGreaterThan(40);
    const things = [
      ...parts.flatMap(({ name, position }) =>
        Array.from({ length: position.length / 3 }, (_, i) => i * 3)
          .filter((i) => beside(position[i] ?? 0, position[i + 2] ?? 0))
          .map((i) => ({
            name,
            at: Array.from(position.slice(i, i + 3)),
            body: 0,
          })),
      ),
      ...onWall.map((person) => ({
        name: "crew",
        at: person.position,
        body: 0.25,
      })),
    ]
      .map(({ name, at: [x = 0, y = 0, z = 0], body }) => {
        const { s: row, lateral } = lateralOf(x, z);
        const { point, lx, lz } = frameAt(row + step / 4);
        const s = lap(row + (z - point.z) * lx - (x - point.x) * lz);
        return { name, s, right: body - lateral, lift: y - point.y };
      })
      .filter(
        ({ s, lift }) => solidTo(s) > bareWall && lift > 0.3 && lift < 4.4,
      )
      .filter(({ right }) => right > pit.pitWall && right < pit.fastLane + 1);
    const outside = things.filter(
      ({ s, right }) => right > pit.pitWall + solidTo(s) + rampSag,
    );
    expect(
      outside.map(
        ({ name, s, right }) =>
          `${name} at s ${s.toFixed(1)}: ${right.toFixed(2)}`,
      ),
    ).toEqual([]);
    const reach = new Map<number, number>();
    for (const { s, right } of things) {
      const segment = Math.floor(segmentAt(s));
      reach.set(segment, Math.max(reach.get(segment) ?? 0, right));
    }
    const bare = [...widths.entries()].filter(
      ([segment, width]) =>
        width > bareWall &&
        (reach.get(segment) ?? 0) < pit.pitWall + width - 0.2,
    );
    expect(bare).toEqual([]);
  });

  test("a car on the fast lane fits between the painted lines and passes the pit wall with room to spare", () => {
    const halfCar = 1;
    const lineAt = (marks: [number, number][], s: number) =>
      marks.reduce((best, mark) =>
        Math.abs(mark[0] - s) < Math.abs(best[0] - s) ? mark : best,
      )[1];
    const lane = pit.centerline
      .map((p) => lateralOf(p.x, p.z))
      .filter(
        ({ s }) => ahead(pit.wallStart, s) < ahead(pit.wallStart, pit.exit),
      );
    expect(lane.length).toBeGreaterThan(200);
    for (const { s, lateral } of lane) {
      const where = `s ${s.toFixed(0)}`;
      expect(-lateral - halfCar, where).toBeGreaterThan(
        lineAt(pit.innerLine, s),
      );
      expect(-lateral + halfCar, where).toBeLessThan(lineAt(pit.outerLine, s));
    }
    expect(
      pit.fastLane - halfCar - pit.pitWall - pit.pitWallDeck,
    ).toBeGreaterThan(0.7);
  });

  test("the middle of the pit lane runs on the lane, the road or sealed ground all the way through its entry and exit tapers", () => {
    const list = stations(track, null);
    const lane = floorEdges(list, track);
    const sealedAt = new Map<number, Strip[]>();
    for (const row of track.sealed)
      sealedAt.set(row[0], [...(sealedAt.get(row[0]) ?? []), row]);
    const tapered = pit.centerline
      .map((point) => lateralOf(point.x, point.z))
      .filter(
        ({ s }) =>
          ahead(pit.entry, s) < ahead(pit.entry, pit.wallStart) ||
          ahead(pit.wallEnd, s) < ahead(pit.wallEnd, pit.rejoin),
      );
    expect(tapered.length).toBeGreaterThan(250);
    const bare = tapered.filter(({ s, lateral }) => {
      const onRoad = Math.abs(lateral) <= frameAt(s).point.width / 2;
      const edges = lane(s);
      const onLane =
        edges !== null && -lateral >= edges[0] && -lateral <= edges[1];
      const onSealed = [Math.floor(s), Math.ceil(s)].some((metre) =>
        (sealedAt.get(lap(metre)) ?? []).some(
          ([, near, far]) =>
            lateral >= Math.min(near, far) && lateral <= Math.max(near, far),
        ),
      );
      return !onRoad && !onLane && !onSealed;
    });
    expect(
      bare.map(({ s, lateral }) => `${s.toFixed(0)} ${lateral.toFixed(2)}`),
    ).toEqual([]);
  });

  test("every floodlight mast of a night race stands behind the barrier, off the run-off and the escape roads", () => {
    const poles = monzaPoles(track, built());
    expect(poles.length).toBeGreaterThan(150);
    const inside = poles
      .map(({ base }) => lateralOf(base.x, base.z))
      .filter(({ s, lateral }) => Math.abs(lateral) <= wallAt(s, lateral))
      .map(({ s, lateral }) => `${s.toFixed(0)} ${lateral.toFixed(1)}`);
    expect(inside).toEqual([]);
  });

  test("no stand, building, car park, service road or parked vehicle lies between the walls", () => {
    const outside = named(
      /^(stand concrete|stand roof|stand frame|scenery walls|scenery trim|service roads|lot surface|lot cars white|service white|paddock windows)$/,
    );
    expect(new Set(outside.map((part) => part.name)).size).toBe(10);
    for (const part of outside)
      for (let i = 0; i < part.position.length; i += 3 * 13) {
        const { s, lateral } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        const station = frameAt(s).point;
        expect(
          Math.abs(lateral),
          `${part.name} at s ${s.toFixed(0)}`,
        ).toBeGreaterThan(Math.min(wallAt(s, lateral), station.width / 2 + 4));
      }
  });
});
