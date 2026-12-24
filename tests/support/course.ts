import { readFileSync } from "node:fs";
import path from "node:path";
import type { Course } from "../../apps/client/src/game/buildup-shots.ts";
import { centrelineFrame } from "./centreline.ts";
import { repoRoot } from "./repo.ts";
import { type SpeedDreams, startCircuit } from "./speed-dreams.ts";

type Point = [number, number, number];

interface CourseEngine extends SpeedDreams {
  _sdTrackLength: () => number;
  _sdAiLineCount: () => number;
  _sdAiLine: (sample: number, out: number) => void;
  _sdTrackBarrier: (x: number, y: number, out: number) => void;
}

interface Stand {
  from: number;
  to: number;
  side: number;
  rows: number;
  roof?: boolean;
  gap?: number;
  lateral?: number;
}

export interface Surroundings {
  course: Course;
  walls: (x: number, y: number) => { left: number; right: number };
  blocked: (point: Point) => string | null;
}

const lineFields = 6;
const seatRise = 0.55;
const seatDepth = 0.85;
const roofRise = 8;

function inside(x: number, z: number, ring: number[]): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax = 0, az = 0] = ring.slice(i, i + 2);
    const [bx = 0, bz = 0] = ring.slice(j, j + 2);
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      odd = !odd;
  }
  return odd;
}

function between(s: number, stand: Stand): boolean {
  return stand.from <= stand.to
    ? s >= stand.from && s <= stand.to
    : s >= stand.from || s <= stand.to;
}

function read(id: string, file: string): unknown {
  return JSON.parse(
    readFileSync(path.join(repoRoot, "content/tracks", id, file), "utf8"),
  );
}

function standsOf(id: string): Stand[] {
  if (id === "neon-boulevard")
    return (read(id, "city.json") as { venue: { stands: Stand[] } }).venue
      .stands;
  const file = id === "hill-country" ? "dressing.json" : "venue.json";
  return (read(id, file) as { stands: Stand[] }).stands;
}

export async function surroundings(id: string): Promise<Surroundings> {
  const m = await startCircuit<CourseEngine>(undefined, id);
  const length = m._sdTrackLength();
  const map = read(id, "circuit-map.json") as {
    turns: Course["turns"];
    buildings: { height: number; footprint: number[] }[];
  };
  const track = read(id, "track.json") as {
    length: number;
    width: number;
    centerline: { x: number; y: number; z: number }[];
  };
  const frame = read(id, "sd-frame.json") as { origin: Point; heading: number };
  const line = read(id, "racing-line.json") as { profile: { speed: number[] } };
  const out = m._malloc(lineFields * 8);
  const point = (distance: number, lateral: number): Point => {
    m._sdTrackLocal2Global(
      ((distance % length) + length) % length,
      lateral,
      out,
    );
    const [x = 0, y = 0, z = 0] = new Float32Array(m.HEAPF32.buffer, out, 3);
    return [x, y, z];
  };
  const doubles = (count: number) =>
    new Float64Array(m.HEAPF64.buffer, out, count);
  const lateral = Array.from({ length: m._sdAiLineCount() }, (_, k) => {
    m._sdAiLine(k, out);
    return doubles(1)[0] ?? 0;
  });
  const start = point(0, 0);
  const base = start[2] - (track.centerline[0]?.y ?? 0);
  const [ox, , oz] = frame.origin;
  const c = Math.cos(frame.heading);
  const s = Math.sin(frame.heading);
  const near = centrelineFrame(track);
  const stands = standsOf(id);

  return {
    course: {
      length,
      point,
      lateral,
      speed: line.profile.speed,
      turns: map.turns,
    },
    walls: (x, y) => {
      m._sdTrackBarrier(x, y, out);
      const values = doubles(lineFields);
      return { left: values[0] ?? 0, right: values[4] ?? 0 };
    },
    blocked: ([px, py, pz]) => {
      const x = px - start[0];
      const y = py - start[1];
      const wx = ox + c * x - s * y;
      const wz = oz - (s * x + c * y);
      const place = near.lateralOf(wx, wz);
      const height = pz - base - near.frameAt(place.s).point.y;
      const building = map.buildings.find(
        (b) => height < b.height && inside(wx, wz, b.footprint),
      );
      if (building) return `a building ${String(building.height)} m high`;
      const stand = stands.find((one) => {
        if (!between(place.s, one)) return false;
        const front = one.lateral ?? track.width / 2 + (one.gap ?? 0);
        const depth = place.lateral * one.side - front;
        const top = one.roof
          ? one.rows * seatRise + roofRise
          : depth * (seatRise / seatDepth) + 2;
        return depth > 0 && depth < one.rows * seatDepth && height < top;
      });
      return stand ? `the stand from ${String(stand.from)} m` : null;
    },
  };
}
