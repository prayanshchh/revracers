import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pitDeck } from "../pit-deck.mjs";

const bayRows = 14;
const garageBays = 25;
const firstFreeBay = 2;
const gridSetback = 2;

function gridCar(track, slot) {
  const points = track.centerline;
  const count = points.length;
  const f =
    (((slot.distance - gridSetback) % track.length) / track.length) * count;
  const i = Math.floor(f);
  const t = f - i;
  const at = (k) => points[((k % count) + count) % count];
  const a = at(i);
  const b = at(i + 1);
  const fx = at(i + 1).x - at(i - 1).x;
  const fz = at(i + 1).z - at(i - 1).z;
  const size = Math.hypot(fx, fz);
  return {
    x: a.x + (b.x - a.x) * t + (fz / size) * slot.offset,
    z: a.z + (b.z - a.z) * t - (fx / size) * slot.offset,
    heading: Math.atan2(-fz, fx),
  };
}

function section(name, values) {
  return `${name} ${String(values.length)}\n${values.join(" ")}\n`;
}

function kerbMask(track, side, count) {
  const step = track.length / count;
  const mask = new Array(count).fill(0);
  for (const surface of track.surfaces) {
    if (surface.kind !== "kerb" || surface.side !== side) continue;
    for (let i = 0; i < count; i++) {
      const d = i * step;
      const inside =
        surface.from <= surface.to
          ? d >= surface.from && d <= surface.to
          : d >= surface.from || d <= surface.to;
      if (inside) mask[i] = surface.width;
    }
  }
  return mask;
}

function pitPath(track) {
  const { centerline, entryRoad: road, roadStart } = track.pitLane;
  if (!road) return centerline;
  const step = track.length / track.centerline.length;
  const joined = road.rows.at(-1)[6];
  const after = centerline.findIndex((_, i) => roadStart + i * step > joined);
  return [...road.path.map(([x, z]) => ({ x, z })), ...centerline.slice(after)];
}

function approach({ entry, entryRoad: road }, { limitStart }) {
  if (!road) return [];
  const [from, to] = road.approach;
  return [limitStart, entry - from, to - entry, road.laneFrom - entry];
}

function roadEdges(centre) {
  if (!centre.some((c) => c.left !== undefined || c.right !== undefined))
    return [];
  return ["left", "right"].map((side) =>
    section(
      `edge_${side}`,
      centre.map((c) => c[side] ?? c.width / 2),
    ),
  );
}

export function writeTrackData(root, id, target) {
  const directory = path.join(root, "content/tracks", id);
  const read = (file) =>
    JSON.parse(readFileSync(path.join(directory, file), "utf8"));
  const optional = (file, fallback) =>
    existsSync(path.join(directory, file)) ? read(file) : fallback;
  const track = read("track.json");
  const line = read("racing-line.json");
  const aiLine = optional("ai-line.json", line);
  const frame = read("sd-frame.json");
  const calibration = optional("ai-calibration.json", { gain: [1] });
  const openingCalibration = optional("ai-opening-calibration.json", {
    gain: [1],
  });
  const kerbs = {
    length: track.length,
    ...optional("ai-kerbs.json", { surfaces: track.surfaces }),
  };
  const centre = track.centerline;
  const pit = track.pitLane;
  const span =
    ((pit.garageEnd - pit.garageStart) % track.length) + track.length;
  const wrapped = span % track.length;
  const bays = Math.max(garageBays, Math.floor(wrapped / bayRows));
  const spacing = wrapped / bays;
  const deck = pitDeck(pit);
  const lane = pitPath(track);
  const body = [
    section("frame", [...frame.origin, frame.heading]),
    section("line_x", aiLine.x),
    section("line_z", aiLine.z),
    section("opening_x", line.x),
    section("opening_z", line.z),
    section("line_speed", line.profile.speed),
    section(
      "centre_x",
      centre.map((c) => c.x),
    ),
    section(
      "centre_z",
      centre.map((c) => c.z),
    ),
    section(
      "centre_width",
      centre.map((c) => c.width),
    ),
    ...roadEdges(centre),
    section(
      "kerb_left",
      aiLine.kerbLeft ?? kerbMask(kerbs, "left", centre.length),
    ),
    section(
      "kerb_right",
      aiLine.kerbRight ?? kerbMask(kerbs, "right", centre.length),
    ),
    section(
      "pit_x",
      lane.map((c) => c.x),
    ),
    section(
      "pit_z",
      lane.map((c) => c.z),
    ),
    section("pit", [
      frame.pit.entry,
      frame.pit.wallStart,
      frame.pit.wallEnd,
      frame.pit.exit,
      frame.pit.pitWall,
      frame.pit.shift,
      frame.pit.ramp,
      frame.pit.fastLane,
      frame.pit.speedLimit,
      frame.pit.boxLateral,
      frame.pit.garageDistances?.[0] ?? pit.garageStart,
      spacing,
      firstFreeBay,
      frame.pit.side ?? 1,
      deck.depth,
      deck.start,
      deck.end,
      deck.ramp,
      frame.pit.shiftEnd ?? frame.pit.wallEnd,
      ...approach(pit, frame.pit),
    ]),
    section("garage_distances", frame.pit.garageDistances ?? []),
    section(
      "grid_x",
      track.grid.map((g) => gridCar(track, g).x),
    ),
    section(
      "grid_z",
      track.grid.map((g) => gridCar(track, g).z),
    ),
    section(
      "grid_heading",
      track.grid.map((g) => gridCar(track, g).heading),
    ),
    section("gain", calibration.gain),
    section("opening_gain", openingCalibration.gain),
  ];
  writeFileSync(target, body.join(""));
}
