import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  kerbBeside,
  kerbRuns,
  kerbSpot,
} from "../apps/client/src/game/kerb-ends.ts";
import {
  fieldKerbs,
  kerbKindOf,
  ribbedKerb,
} from "../apps/client/src/game/kerb-shape.ts";
import { kerbRows, stations } from "../apps/client/src/game/training-layout.ts";
import { pitDeck, pitWallThin } from "./pit-deck.mjs";
import { openCorners } from "./open-corners.mjs";
import { entryRoad } from "./entry-road.mjs";
import { roadEdges } from "./road-edges.mjs";

const directory = process.argv[2] ?? "content/tracks/hill-country";
const track = JSON.parse(
  readFileSync(path.join(directory, "track.json"), "utf8"),
);
const mapFile = path.join(directory, "circuit-map.json");
const straightModeZones = existsSync(mapFile)
  ? JSON.parse(readFileSync(mapFile, "utf8")).straights
  : [];

const width = track.width;
const half = width / 2;
const wallsAtTheRoad = new Set(["neon-boulevard"]);
const minSideWidth = wallsAtTheRoad.has(track.id) ? 0.1 : 0.5;
const kerbHeight = 0.02;
const kerbRoughness = 0.008;
const kerbWavelength = 1.13;
const kerbMaxWidening = wallsAtTheRoad.has(track.id) ? 2.7 : 0.6;
const kerbLeastFelt = 0.1;
const kerbBandStart = 0.01;
const kerbClimb = 0.0039;
const kerbGrip = { name: "", friction: 1.1, rolling: 0.02 };
const widenedKerbGrip = { name: "wide-", friction: 1.2, rolling: 0.01 };
const ribPitch = 2.5 / 11;
const ribRoughness = 0.002;
const flatKerbCircuits = new Set(["pearl-oasis", "neon-boulevard"]);
const pavedBehindKerbs = new Set(["hill-country"]);
const kerbsFromPaintedEdge = new Set(["hill-country"]);
const pavedGap = 0.45;
const plainFeel = {
  name: "",
  roughness: kerbRoughness,
  wavelength: kerbWavelength,
};
const ribFeel = { name: "rib-", roughness: ribRoughness, wavelength: ribPitch };
const grassRoughness = 0.006;
const grassWavelength = 3;
const gravelFriction = 0.45;
const gravelRollingResistance = 0.2;
const gravelRoughness = 0.012;
const gravelWavelength = 0.7;
const gravelSpansPerEntry = 200;
const local = {
  station: "KAUS",
  timeOfDay: 14.8,
  sunAscension: 73.2,
  latitude: 30.1328,
  longitude: -97.6411,
  altitude: 170,
  climat: 10,
  precipitation: 860,
  ...track.local,
};
const sideSurface = track.sideSurface ?? "track-grass";
const pitWallHeight = 1;
const pit = track.pitLane;
const pitWallRamp = pit?.ramp ?? 30;
const pitSign = pit?.side === "right" ? -1 : 1;
const pitShiftEnd = pit?.shiftEnd ?? pit?.wallEnd;
const pitShift = pit ? pitSign * (pit.pitWall - half) : 0;

const points = track.centerline.map((p) => ({
  x: p.x,
  y: -p.z,
  z: p.y,
  gx: p.x,
  gz: p.z,
  width: p.width,
  camber: p.camber,
  wallLeft: p.wallLeft,
  wallRight: p.wallRight,
}));
const n = points.length;
const at = (i) => points[((i % n) + n) % n];
const spacing = track.length / n;

function covers(s, distance) {
  return s.from <= s.to
    ? distance >= s.from && distance <= s.to
    : distance >= s.from || distance <= s.to;
}

const minCircleRadius = 8;
function circleRadius(i) {
  const a = at(i - 1);
  const b = at(i);
  const c = at(i + 1);
  const ab = Math.hypot(b.x - a.x, b.y - a.y);
  const bc = Math.hypot(c.x - b.x, c.y - b.y);
  const ca = Math.hypot(a.x - c.x, a.y - c.y);
  const area =
    Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
  return area < 1e-12 ? Infinity : (ab * bc * ca) / (4 * area);
}
for (let iteration = 0; iteration < 5000; iteration++) {
  const tight = [];
  for (let i = 0; i < n; i++)
    if (circleRadius(i) < minCircleRadius) tight.push(i);
  if (tight.length === 0) break;
  const moves = new Map();
  for (const i of tight) {
    for (let k = -2; k <= 2; k++) {
      const j = (((i + k) % n) + n) % n;
      const a = at(j - 1);
      const c = at(j + 1);
      const weight = k === 0 ? 0.5 : 0.25;
      moves.set(j, {
        x: ((a.x + c.x) / 2 - at(j).x) * weight,
        y: ((a.y + c.y) / 2 - at(j).y) * weight,
      });
    }
  }
  for (const [j, move] of moves) {
    points[j].x += move.x;
    points[j].y += move.y;
  }
}
const relaxed = Math.max(
  ...points.map((p) => Math.hypot(p.x - p.gx, p.y + p.gz)),
);

const onArc = (distance, from, to) =>
  from <= to
    ? distance >= from && distance <= to
    : distance >= from || distance <= to;
const lapDistance = (distance) =>
  ((distance % track.length) + track.length) % track.length;
const smooth = (t) => t * t * (3 - 2 * t);

function shiftAt(distance) {
  if (!pit) return 0;
  if (onArc(distance, pit.wallStart, pitShiftEnd)) return pitShift;
  const before = lapDistance(pit.wallStart - distance);
  const after = lapDistance(distance - pitShiftEnd);
  const ramp = Math.max(1 - before / pitWallRamp, 1 - after / pitWallRamp, 0);
  return pitShift * smooth(ramp);
}

function pitWallThickness(distance) {
  if (!pit) return pitWallThin;
  const { depth, start, end, ramp } = pitDeck(pit);
  if (!onArc(distance, start, end)) return pitWallThin;
  const inside = Math.min(
    lapDistance(distance - start),
    lapDistance(end - distance),
  );
  return (
    pitWallThin + (depth - pitWallThin) * smooth(Math.min(inside / ramp, 1))
  );
}

function pitZoneAt(distance) {
  if (!pit) return null;
  if (!onArc(distance, pit.entry, pit.exit)) return null;
  return onArc(distance, pit.wallStart, pit.wallEnd) ? "wall" : "mouth";
}

const normals = points.map((_, i) => {
  const a = at(i - 1);
  const b = at(i + 1);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
});
const corners = openCorners(track);
corners.standWalls(points, normals);
const road = entryRoad(track);
const drawnStations = stations(track, null);
const edges = roadEdges(track, drawnStations);
points.forEach((p, i) => {
  const distance = i * spacing;
  p.shift = shiftAt(distance);
  p.pitZone = pitZoneAt(distance);
  p.pitThickness = pitWallThickness(distance);
  if (p.pitZone && pitSign > 0)
    p.wallLeft = Math.min(p.wallLeft, pit.pitBarrier);
  if (p.pitZone && pitSign < 0)
    p.wallRight = Math.min(p.wallRight, pit.pitBarrier);
});
road.standWalls(points, normals);
points.forEach((p, i) => {
  p.x += normals[i].x * p.shift;
  p.y += normals[i].y * p.shift;
  p.z += p.camber * p.shift;
});

for (let i = 0; i < n; i++) {
  const prev = at(i - 1);
  const next = at(i + 1);
  const tx = next.x - prev.x;
  const ty = next.y - prev.y;
  const length = Math.hypot(tx, ty);
  points[i].tx = tx / length;
  points[i].ty = ty / length;
}
road.facePitWall(points);

const runs = kerbRuns(track);
const ribbedRuns = flatKerbCircuits.has(track.id)
  ? []
  : runs.filter(
      (run) =>
        kerbKindOf(
          kerbRows(drawnStations, track.length, run),
          fieldKerbs,
          run.ribbed,
        ) === ribbedKerb,
    );

points.forEach((p) => {
  p.zl = p.z + p.camber * half;
  p.zr = p.z - p.camber * half;
});

function kerbOver(side, distance) {
  const run = runs.find((r) => r.side === side && covers(r, distance));
  if (!run) return { away: 0, width: 0, share: 0, rise: 0, ribbed: false };
  const { done, away, lean } = kerbBeside(
    run,
    (distance - run.from + track.length) % track.length,
  );
  const { share, rise } = kerbSpot(run, done);
  return {
    away,
    width: run.width / Math.cos(lean),
    share,
    rise,
    ribbed: ribbedRuns.includes(run),
  };
}

const sealedRows = Map.groupBy(track.sealed ?? [], ([row]) => Math.floor(row));

function pavedReach(sign, distance, from) {
  return (sealedRows.get(Math.floor(distance)) ?? [])
    .map(([, near, far]) => [sign * near, sign * far].sort((a, b) => a - b))
    .sort(([a], [b]) => a - b)
    .reduce(
      (reach, [near, far]) =>
        near - reach > pavedGap ? reach : Math.max(reach, far),
      from,
    );
}

const straightBelow = track.straightBelow ?? 1e-7;
const cross = (ax, ay, bx, by) => ax * by - ay * bx;
const dot = (ax, ay, bx, by) => ax * bx + ay * by;

function arc(ax, ay, tx, ty, bx, by) {
  const cx = bx - ax;
  const cy = by - ay;
  const chord = Math.hypot(cx, cy);
  const theta = 2 * Math.atan2(cross(tx, ty, cx, cy), dot(tx, ty, cx, cy));
  if (Math.abs(theta) < straightBelow)
    return { kind: "str", length: chord, arc: 0, radius: Infinity };
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  return {
    kind: theta > 0 ? "lft" : "rgt",
    length: radius * Math.abs(theta),
    arc: Math.abs(theta),
    radius,
  };
}

function biarc(p0, p1) {
  const vx = p1.x - p0.x;
  const vy = p1.y - p0.y;
  const sx = p0.tx + p1.tx;
  const sy = p0.ty + p1.ty;
  const vt = dot(vx, vy, sx, sy);
  const denominator = 2 * (1 - dot(p0.tx, p0.ty, p1.tx, p1.ty));
  let d;
  if (denominator < 1e-12) {
    const vt2 = dot(vx, vy, p1.tx, p1.ty);
    if (Math.abs(vt2) < 1e-12)
      return [arc(p0.x, p0.y, p0.tx, p0.ty, p1.x, p1.y)];
    d = dot(vx, vy, vx, vy) / (4 * vt2);
  } else {
    d =
      (-vt + Math.sqrt(vt * vt + denominator * dot(vx, vy, vx, vy))) /
      denominator;
  }
  const mx = (p0.x + p1.x + d * (p0.tx - p1.tx)) / 2;
  const my = (p0.y + p1.y + d * (p0.ty - p1.ty)) / 2;
  const first = arc(p0.x, p0.y, p0.tx, p0.ty, mx, my);
  const second = arc(p1.x, p1.y, -p1.tx, -p1.ty, mx, my);
  if (second.kind !== "str")
    second.kind = second.kind === "lft" ? "rgt" : "lft";
  return [first, second].filter((part) => part.length > 1e-6);
}

const segments = [];
const arcDistances = [0];
for (let i = 0; i < n; i++) {
  const p0 = at(i);
  const p1 = at(i + 1);
  const parts = biarc(p0, p1);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  arcDistances.push(arcDistances[i] + total);
  let travelled = 0;
  for (const part of parts) {
    const s = travelled / total;
    const e = (travelled + part.length) / total;
    travelled += part.length;
    const lerp = (a, b, t) => a + (b - a) * t;
    const shift = lerp(p0.shift, p1.shift, (s + e) / 2);
    segments.push({
      ...part,
      zsl: lerp(p0.zl, p1.zl, s),
      zsr: lerp(p0.zr, p1.zr, s),
      zel: lerp(p0.zl, p1.zl, e),
      zer: lerp(p0.zr, p1.zr, e),
      width: lerp(p0.width, p1.width, (s + e) / 2),
      wallLeftStart: lerp(p0.wallLeft, p1.wallLeft, s),
      wallLeftEnd: lerp(p0.wallLeft, p1.wallLeft, e),
      wallRightStart: lerp(p0.wallRight, p1.wallRight, s),
      wallRightEnd: lerp(p0.wallRight, p1.wallRight, e),
      middle: (i + (s + e) / 2) * spacing,
      kerbLeft: kerbOver("left", (i + (s + e) / 2) * spacing),
      kerbRight: kerbOver("right", (i + (s + e) / 2) * spacing),
      shift,
      ownLeft: edges.covers("left", i),
      ownRight: edges.covers("right", i),
      freeLeft: corners.free("left", i) && corners.free("left", i + 1),
      freeRight: corners.free("right", i) && corners.free("right", i + 1),
      pitZone: p0.pitZone === p1.pitZone ? p0.pitZone : "mouth",
      pitThickness: lerp(p0.pitThickness, p1.pitThickness, (s + e) / 2),
      ...road.besidePitWall(p0, p1, s, e, shift),
    });
  }
}

const maxRadius = track.maxRadius ?? Infinity;
let carried = 0;
for (const segment of segments) {
  const turn =
    (segment.kind === "lft" ? 1 : segment.kind === "rgt" ? -1 : 0) *
      segment.arc +
    carried;
  if (Math.abs(turn) * maxRadius < segment.length) {
    Object.assign(segment, { kind: "str", arc: 0, radius: Infinity });
    carried = turn;
  } else if (Number.isFinite(maxRadius)) {
    Object.assign(segment, {
      kind: turn > 0 ? "lft" : "rgt",
      arc: Math.abs(turn),
      radius: segment.length / Math.abs(turn),
    });
    carried = 0;
  }
}

const minRadius = Math.min(
  ...segments.filter((s) => s.kind !== "str").map((s) => s.radius),
);
if (minRadius <= half) {
  throw new Error(
    `biarc radius ${minRadius.toFixed(2)} m is tighter than half the track width`,
  );
}

const f = (v) => Number(v.toFixed(6)).toString();
const num = (name, value, unit) =>
  `<attnum name="${name}"${unit ? ` unit="${unit}"` : ""} val="${f(value)}"/>`;
const str = (name, value) => `<attstr name="${name}" val="${value}"/>`;

function kerbName(grip, feel, letter) {
  return `track-kerb-${grip.name}${feel.name}${letter}`;
}

function kerbSurface(letter, grip, feel) {
  return `<section name="${kerbName(grip, feel, letter)}">${[
    str("texture name", `tr-curb-${letter}.png`),
    str("texture type", "continuous"),
    num("texture size", 2, "m"),
    num("friction", grip.friction),
    num("rolling resistance", grip.rolling),
    num("roughness", feel.roughness),
    num("roughness wavelength", feel.wavelength),
  ].join("")}</section>`;
}

function grassSurface() {
  return `<section name="track-grass">${[
    str("texture name", "tr-grass.png"),
    str("texture type", "continuous"),
    num("texture size", 2, "m"),
    num("friction", 0.4),
    num("rolling resistance", 0.08),
    num("roughness", grassRoughness),
    num("roughness wavelength", grassWavelength),
  ].join("")}</section>`;
}

const gravelSpans = track.gravel ?? [];

function gravelSurface() {
  if (!gravelSpans.length) return "";
  return `
<section name="track-gravel">${[
    str("texture name", "tr-gravel.png"),
    str("texture type", "continuous"),
    num("texture size", 2, "m"),
    num("friction", gravelFriction),
    num("rolling resistance", gravelRollingResistance),
    num("roughness", gravelRoughness),
    num("roughness wavelength", gravelWavelength),
  ].join("")}</section>`;
}

function spanSection(name, list) {
  const spans = list.map(([distance, near, far]) => {
    const shift = shiftAt(distance);
    return [distance, near - shift, far - shift]
      .map((v) => Number(v.toFixed(2)))
      .join(",");
  });
  const entries = [];
  for (let i = 0; i < spans.length; i += gravelSpansPerEntry)
    entries.push(
      str(
        `spans ${String(entries.length).padStart(3, "0")}`,
        spans.slice(i, i + gravelSpansPerEntry).join(";"),
      ),
    );
  return `<section name="${name}">${num("count", spans.length)}${entries.join("")}</section>`;
}

function straightModeSection() {
  if (!straightModeZones.length) return "";
  const zones = straightModeZones.map(
    ([start, end], i) =>
      `<section name="${String(i + 1)}">${num("start", start, "m")}${num("end", end, "m")}</section>`,
  );
  return `
<section name="Straight Mode Zones">${zones.join("")}</section>`;
}

function sectorsSection() {
  const lines = track.sectors.map(
    (distance, i) =>
      `<section name="${String(i + 1)}">${num("distance from start", distance, "m")}</section>`,
  );
  return `
<section name="Sectors">${lines.join("")}</section>`;
}

function gravelSections() {
  if (!gravelSpans.length) return "";
  return `
${spanSection("Gravel Beds", gravelSpans)}
${spanSection("Sealed Run-off", track.sealed ?? [])}`;
}

function sideOf(s, isLeft) {
  const pitSide = isLeft === pitSign > 0;
  const edge = isLeft
    ? {
        kerb: s.kerbLeft,
        own: s.ownLeft,
        free: s.freeLeft,
        wallStart: s.wallLeftStart,
        wallEnd: s.wallLeftEnd,
        letter: "l",
        extra: s.width / 2 - half - s.shift,
        reach: s.shift,
        sign: 1,
      }
    : {
        kerb: s.kerbRight,
        own: s.ownRight,
        free: s.freeRight,
        wallStart: s.wallRightStart,
        wallEnd: s.wallRightEnd,
        letter: "r",
        extra: s.width / 2 - half + s.shift,
        reach: -s.shift,
        sign: -1,
      };
  return {
    ...edge,
    middle: s.middle,
    pitZone: pitSide ? s.pitZone : null,
    pitThickness: s.pitThickness,
    leastSide: isLeft ? (s.leastSide ?? minSideWidth) : minSideWidth,
  };
}

const plainStyle = [
  num("height", 0, "m"),
  str("surface", "asphalt-lines"),
  str("style", "plan"),
];

function borderWidth(edge, kerb, widened) {
  const { extra, reach, sign, middle } = edge;
  const { away, width, share } = edge.kerb;
  const open = Math.max(extra, 0) + track.runoff;
  const back = extra + away + width * share;
  if (!kerb) return open;
  if (pavedBehindKerbs.has(track.id)) {
    const origin = half + reach;
    const paved = pavedReach(sign, middle, origin + back) - origin;
    return Math.max(back, Math.min(paved, open));
  }
  const felt = Math.max(extra, 0) + away + width;
  return widened ? Math.max(open, felt) : felt;
}

function kerbStyle(edge, widened, { span: [start, end], inside }, width) {
  const grip = widened ? widenedKerbGrip : kerbGrip;
  const feel = edge.kerb.ribbed ? ribFeel : plainFeel;
  const whole = start <= kerbBandStart && end >= width && inside === 0;
  const band = whole
    ? []
    : [
        num("kerb start", Math.max(start, kerbBandStart), "m"),
        num("kerb width", end - Math.max(start, kerbBandStart), "m"),
        ...(inside > 0 ? [num("kerb inside", inside, "m")] : []),
      ];
  return [
    num("height", edge.kerb.height, "m"),
    str("surface", kerbName(grip, feel, edge.letter)),
    str("style", "curb"),
    ...band,
  ];
}

function bandOf(edge) {
  const { extra } = edge;
  const { away, width, share } = edge.kerb;
  const widened = extra >= kerbMaxWidening;
  const room =
    Math.min(edge.wallStart, edge.wallEnd) - edge.reach - half - edge.leastSide;
  if (edge.own)
    return {
      width: Math.min(track.runoff, room),
      kerb: width * share >= kerbLeastFelt,
    };
  const widthOf = (kerb) => Math.min(borderWidth(edge, kerb, widened), room);
  const reach = extra + away + width * share;
  const span = [Math.max(extra + away, 0), Math.min(reach, widthOf(true))];
  const kerb = span[1] - span[0] >= kerbLeastFelt;
  const inside =
    kerb && kerbsFromPaintedEdge.has(track.id) ? Math.max(0, -extra - away) : 0;
  return { width: widthOf(kerb), span, inside, kerb, widened };
}

function easeKerbs(isLeft) {
  const count = segments.length;
  const kerbs = segments.map((s) => {
    const edge = sideOf(s, isLeft);
    const { kerb } = edge;
    kerb.height = bandOf(edge).kerb ? kerbHeight * kerb.rise : 0;
    return kerb;
  });
  const climb = (i, from) => {
    const kerb = kerbs[i % count];
    kerb.height = Math.min(kerb.height, kerbs[from % count].height + kerbClimb);
  };
  for (let i = 1; i <= 2 * count; i++) climb(i, i - 1);
  for (let i = 2 * count; i > 0; i--) climb(i - 1, i);
}

easeKerbs(true);
easeKerbs(false);

function riseAt(side, distance) {
  const key = side === "left" ? "kerbLeft" : "kerbRight";
  const next = segments.findIndex(({ middle }) => middle >= distance);
  const [a, b] = [segments.at(next - 1), segments.at(next)];
  if (next < 1) return b[key].height;
  const share = (distance - a.middle) / (b.middle - a.middle);
  return a[key].height + (b[key].height - a[key].height) * share;
}

function besideAt(side, distance) {
  const { away, width, share } = kerbOver(side, distance);
  const wide = width * share;
  const reach = (out) => edges.reachAt(side, distance, out);
  const edge = edges.edgeAt(side, distance);
  const sign = side === "left" ? 1 : -1;
  const sealed = (from) =>
    pavedBehindKerbs.has(track.id)
      ? pavedReach(sign, distance, edge + from) - edge
      : reach(track.runoff);
  if (wide < kerbLeastFelt)
    return {
      near: 0,
      far: 0,
      rise: 0,
      paved: Math.max(reach(track.runoff), sealed(0)),
    };
  const near = away && reach(away);
  const far = reach(away + wide);
  const rise = riseAt(side, distance);
  return { near, far, rise, paved: Math.max(far, sealed(far)) };
}

function ownKerb(side, from, to) {
  const spots = [];
  for (let s = from; s <= to; s++) spots.push(kerbOver(side, s));
  const ribbed = spots.some((spot) => spot.ribbed);
  return kerbName(kerbGrip, ribbed ? ribFeel : plainFeel, side.at(0));
}

const edgesXml = edges.section({
  distanceOf: lapToEngine,
  besideAt,
  kerbOf: ownKerb,
  num,
  str,
});

function borderOf(edge) {
  if (edge.pitZone === "wall")
    return {
      width: edge.pitThickness,
      xml: [
        num("width", edge.pitThickness, "m"),
        num("height", pitWallHeight, "m"),
        str("surface", "barrier"),
        str("style", "wall"),
      ].join(""),
    };
  const { width, kerb, widened, ...band } = bandOf(edge);
  const style =
    kerb && !edge.own ? kerbStyle(edge, widened, band, width) : plainStyle;
  return { width, xml: [num("width", width, "m"), ...style].join("") };
}

function side(name, s, isLeft) {
  const edge = sideOf(s, isLeft);
  const border = borderOf(edge);
  const sideWidth = (wall) =>
    Math.max(wall - edge.reach - half - border.width, edge.leastSide);
  const surface = edge.pitZone ? "asphalt-lines" : sideSurface;
  return [
    `<section name="${name} Border">${border.xml}</section>`,
    `<section name="${name} Side">${num("start width", sideWidth(edge.wallStart), "m")}${num("end width", sideWidth(edge.wallEnd), "m")}${str("surface", surface)}</section>`,
    `<section name="${name} Barrier">${num("width", 0.5, "m")}${num("height", 1, "m")}${str("surface", "barrier")}${str("style", edge.free ? "no barrier" : "wall")}</section>`,
  ].join("");
}

function kerbSurfaces() {
  const used = (grip, feel) =>
    ["l", "r"].some((letter) =>
      (body + edgesXml).includes(`val="${kerbName(grip, feel, letter)}"`),
    );
  return [kerbGrip, widenedKerbGrip]
    .flatMap((grip) => [plainFeel, ribFeel].map((feel) => [grip, feel]))
    .filter(([grip, feel], k) => k === 0 || used(grip, feel))
    .flatMap(([grip, feel]) =>
      ["l", "r"].map((letter) => kerbSurface(letter, grip, feel)),
    )
    .join("\n");
}

const body = segments
  .map((s, index) => {
    const geometry =
      s.kind === "str"
        ? [str("type", "str"), num("lg", s.length, "m")]
        : [
            str("type", s.kind),
            num("radius", s.radius, "m"),
            num("arc", (s.arc * 180) / Math.PI, "deg"),
          ];
    return [
      `<section name="s${String(index).padStart(5, "0")}">`,
      ...geometry,
      num("z start left", s.zsl, "m"),
      num("z start right", s.zsr, "m"),
      num("z end left", s.zel, "m"),
      num("z end right", s.zer, "m"),
      str("profil", "linear"),
      side("Left", s, true),
      side("Right", s, false),
      "</section>",
    ].join("");
  })
  .join("\n");

function startingGrid() {
  const [slot] = track.grid ?? [];
  const pole =
    slot && str("pole position side", slot.offset < 0 ? "right" : "left");
  if (!track.gridRows)
    return Math.abs(pitShift) > half
      ? `
<section name="Starting Grid">
${pole}
</section>`
      : "";
  return `
<section name="Starting Grid">
${num("rows", track.gridRows)}
${num("distance to start", track.length - slot.distance, "m")}
${pole}
</section>`;
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE params SYSTEM "../../../src/libs/tgf/params.dtd" [
<!ENTITY default-surfaces SYSTEM "../../../data/tracks/surfaces.xml">
]>
<params name="${track.id}" type="param" mode="mw">
<section name="Surfaces">
&default-surfaces;
${kerbSurfaces()}
${grassSurface()}${gravelSurface()}
</section>${gravelSections()}${corners.section(lapToEngine, num, str)}${edgesXml}${road.section({ biarc, start: at(0), lapToEngine, shiftAt, num, str })}${straightModeSection()}${sectorsSection()}
<section name="Header">
${str("name", track.name)}
${str("category", "circuit")}
${num("version", 4)}
${str("author", `generated from content/tracks/${track.id}/track.json`)}
</section>${startingGrid()}
<section name="Local Info">
${str("station", local.station)}
${num("time of day", local.timeOfDay, "hour")}
${num("sun ascension", local.sunAscension, "deg")}
${num("latitude", local.latitude)}
${num("longitude", local.longitude)}
${num("altitude", local.altitude, "m")}
${num("climat", local.climat)}
${num("precipitation", local.precipitation)}
</section>
<section name="Graphic">
${str("3d description", "road.glb")}
</section>
<section name="Main Track">
${num("width", width, "m")}
${str("surface", "asphalt-lines")}
<section name="Left Side">${str("banking type", "tangent")}</section>
<section name="Right Side">${str("banking type", "tangent")}</section>
${str("profil", "linear")}
<section name="Track Segments">
${body}
</section>
</section>
</params>
`;

writeFileSync(path.join(directory, `${track.id}.xml`), xml);

function pitDistance(distance) {
  return track.id === "neon-boulevard" ? lapToEngine(distance) : distance;
}

function lapToEngine(distance) {
  const index = lapDistance(distance) / spacing;
  const i = Math.floor(index);
  return (
    arcDistances[i] + (arcDistances[i + 1] - arcDistances[i]) * (index - i)
  );
}

function garageDistances() {
  if (track.id !== "neon-boulevard") return undefined;
  const span = lapDistance(pit.garageEnd - pit.garageStart);
  const bays = Math.round(span / pit.baySpacing);
  return Array.from({ length: 2 * bays + 1 }, (_, i) =>
    pitDistance(pit.garageStart + (i * pit.baySpacing) / 2),
  );
}

const start = at(0);
const frame = {
  origin: [start.x, start.z, -start.y],
  heading: Math.atan2(start.ty, start.tx),
  width,
  segments: segments.length,
  pit: pit && {
    length: segments.reduce((sum, s) => sum + s.length, 0),
    entry: pitDistance(pit.entry),
    wallStart: pitDistance(pit.wallStart),
    wallEnd: pitDistance(pit.wallEnd),
    ...(pit.limitStart && { limitStart: pitDistance(pit.limitStart) }),
    ...(pit.entryRoad && { roadEdge: pit.entryRoad.edge }),
    ...(pit.shiftEnd && { shiftEnd: pitDistance(pit.shiftEnd) }),
    exit: pitDistance(pit.rejoin ?? pit.exit),
    side: pitSign,
    pitWall: pit.pitWall,
    shift: pitShift,
    ramp: pitWallRamp,
    fastLane: pit.fastLane,
    speedLimit: pit.speedLimit,
    boxDistance: pitDistance(pit.boxDistance),
    boxLateral: pit.boxLateral,
    garageDistances: garageDistances(),
  },
};
writeFileSync(
  path.join(directory, "sd-frame.json"),
  `${JSON.stringify(frame, null, 2)}\n`,
);
process.stdout.write(
  `relaxed ${relaxed.toFixed(3)} m, ${segments.length} segments, ${segments.reduce((sum, s) => sum + s.length, 0).toFixed(3)} m, min radius ${minRadius.toFixed(2)} m, kerb segments ${segments.filter((s) => s.kerbLeft.share || s.kerbRight.share).length}, widest ${Math.max(...segments.map((s) => s.width)).toFixed(1)} m\n`,
);
