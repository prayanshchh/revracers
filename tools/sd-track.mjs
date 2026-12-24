import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCorners } from "./open-corners.mjs";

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
const minSideWidth = 0.5;
const kerbHeight = 0.02;
const kerbRoughness = 0.008;
const kerbWavelength = 1.13;
const kerbMaxWidening = 0.6;
const kerbMinWidth = 0.3;
const kerbRamp = 16;
const kerbGrip = { name: "", friction: 1.1, rolling: 0.02 };
const widenedKerbGrip = { name: "wide-", friction: 1.2, rolling: 0.01 };
const ribPitch = 2.5 / 11;
const ribRoughness = 0.002;
const ribbedTurn = 0.12;
const flatKerbCircuits = new Set(["pearl-oasis", "neon-boulevard"]);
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
const pitWallThin = 0.4;
const pitDeckRamp = 20;
const pitWallHeight = 1;
const pit = track.pitLane;
const pitWallRamp = pit?.ramp ?? 30;
const pitSign = pit?.side === "right" ? -1 : 1;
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

function kerbAt(side, distance, spans = track.surfaces) {
  return spans.some(
    (s) => s.kind === "kerb" && s.side === side && covers(s, distance),
  );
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
  if (onArc(distance, pit.wallStart, pit.wallEnd)) return pitShift;
  const before = lapDistance(pit.wallStart - distance);
  const after = lapDistance(distance - pit.wallEnd);
  const ramp = Math.max(1 - before / pitWallRamp, 1 - after / pitWallRamp, 0);
  return pitShift * smooth(ramp);
}

function pitWallThickness(distance) {
  if (!pit) return pitWallThin;
  if (!onArc(distance, pit.garageStart, pit.garageEnd)) return pitWallThin;
  const inside = Math.min(
    lapDistance(distance - pit.garageStart),
    lapDistance(pit.garageEnd - distance),
  );
  return (
    pitWallThin +
    (pit.pitWallDeck - pitWallThin) * smooth(Math.min(inside / pitDeckRamp, 1))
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
points.forEach((p, i) => {
  const distance = i * spacing;
  p.shift = shiftAt(distance);
  p.pitZone = pitZoneAt(distance);
  p.pitThickness = pitWallThickness(distance);
  if (p.pitZone && pitSign > 0)
    p.wallLeft = Math.min(p.wallLeft, pit.pitBarrier);
  if (p.pitZone && pitSign < 0)
    p.wallRight = Math.min(p.wallRight, pit.pitBarrier);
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

function spanTurn(span) {
  const first = Math.ceil(span.from / spacing);
  const reach =
    (((span.to - span.from) % track.length) + track.length) % track.length;
  const last = first + Math.floor(reach / spacing);
  let turn = 0;
  for (let k = first + 1; k < last; k++) {
    const [p, a, b] = [at(k - 1), at(k), at(k + 1)];
    const ax = a.gx - p.gx;
    const az = a.gz - p.gz;
    const bx = b.gx - a.gx;
    const bz = b.gz - a.gz;
    turn += Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  }
  return turn;
}

const ribbedSpans = flatKerbCircuits.has(track.id)
  ? []
  : track.surfaces.filter(
      (s) =>
        s.kind === "kerb" &&
        (s.side === "left" ? 1 : -1) * spanTurn(s) > ribbedTurn,
    );

points.forEach((p, i) => {
  p.zl = p.z + p.camber * half;
  p.zr = p.z - p.camber * half;
  p.kerbLeft = kerbAt("left", i * spacing);
  p.kerbRight = kerbAt("right", i * spacing);
  p.ribLeft = kerbAt("left", i * spacing, ribbedSpans);
  p.ribRight = kerbAt("right", i * spacing, ribbedSpans);
});

function kerbLevels(key) {
  const reach = Math.round(kerbRamp / spacing);
  const levels = points.map((p) => (p[key] ? Infinity : 0));
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < 2 * n; k++) {
      const i = pass === 0 ? k % n : (2 * n - 1 - k) % n;
      const before = levels[(i + (pass === 0 ? n - 1 : 1)) % n];
      levels[i] = Math.min(levels[i], before + 1);
    }
  }
  return levels.map((level) => Math.min(level / reach, 1));
}
const levelLeft = kerbLevels("kerbLeft");
const levelRight = kerbLevels("kerbRight");
points.forEach((p, i) => {
  p.kerbLeft = levelLeft[i];
  p.kerbRight = levelRight[i];
});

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
      kerbLeft: Math.min(p0.kerbLeft, p1.kerbLeft),
      kerbRight: Math.min(p0.kerbRight, p1.kerbRight),
      ribLeft: p0.ribLeft && p1.ribLeft,
      ribRight: p0.ribRight && p1.ribRight,
      shift: lerp(p0.shift, p1.shift, (s + e) / 2),
      freeLeft: corners.free("left", i) && corners.free("left", i + 1),
      freeRight: corners.free("right", i) && corners.free("right", i + 1),
      pitZone: p0.pitZone === p1.pitZone ? p0.pitZone : "mouth",
      pitThickness: lerp(p0.pitThickness, p1.pitThickness, (s + e) / 2),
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
        ribbed: s.ribLeft,
        free: s.freeLeft,
        wallStart: s.wallLeftStart,
        wallEnd: s.wallLeftEnd,
        letter: "l",
        extra: s.width / 2 - half - s.shift,
        reach: s.shift,
      }
    : {
        kerb: s.kerbRight,
        ribbed: s.ribRight,
        free: s.freeRight,
        wallStart: s.wallRightStart,
        wallEnd: s.wallRightEnd,
        letter: "r",
        extra: s.width / 2 - half + s.shift,
        reach: -s.shift,
      };
  return {
    ...edge,
    pitZone: pitSide ? s.pitZone : null,
    pitThickness: s.pitThickness,
  };
}

const plainStyle = [
  num("height", 0, "m"),
  str("surface", "asphalt-lines"),
  str("style", "plan"),
];

function borderReach(kerb, widened) {
  const kerbWidth = track.surfaces[0].width;
  if (!kerb) return track.runoff;
  return widened ? Math.max(track.runoff, kerbWidth) : kerbWidth;
}

function kerbStyle(edge, widened, width) {
  const grip = widened ? widenedKerbGrip : kerbGrip;
  const feel = edge.ribbed ? ribFeel : plainFeel;
  const band = widened
    ? [
        num("kerb start", edge.extra, "m"),
        num(
          "kerb width",
          Math.min(track.surfaces[0].width, width - edge.extra),
          "m",
        ),
      ]
    : [];
  return [
    num("height", kerbHeight * edge.kerb, "m"),
    str("surface", kerbName(grip, feel, edge.letter)),
    str("style", "curb"),
    ...band,
  ];
}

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
  const { extra } = edge;
  const widened = extra >= kerbMaxWidening;
  const room =
    Math.min(edge.wallStart, edge.wallEnd) - edge.reach - half - minSideWidth;
  const kerb = edge.kerb > 0 && (!widened || room - extra >= kerbMinWidth);
  const width = Math.min(Math.max(extra, 0) + borderReach(kerb, widened), room);
  const style = kerb ? kerbStyle(edge, widened, width) : plainStyle;
  return { width, xml: [num("width", width, "m"), ...style].join("") };
}

function side(name, s, isLeft) {
  const edge = sideOf(s, isLeft);
  const border = borderOf(edge);
  const sideWidth = (wall) =>
    Math.max(wall - edge.reach - half - border.width, minSideWidth);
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
      body.includes(`val="${kerbName(grip, feel, letter)}"`),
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
</section>${gravelSections()}${corners.section(lapToEngine, num, str)}${straightModeSection()}${sectorsSection()}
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
  `relaxed ${relaxed.toFixed(3)} m, ${segments.length} segments, ${segments.reduce((sum, s) => sum + s.length, 0).toFixed(3)} m, min radius ${minRadius.toFixed(2)} m, kerb segments ${segments.filter((s) => s.kerbLeft || s.kerbRight).length}, widest ${Math.max(...segments.map((s) => s.width)).toFixed(1)} m\n`,
);
