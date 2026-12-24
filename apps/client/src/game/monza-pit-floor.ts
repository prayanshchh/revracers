import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { apron, apronRim, monzaPit } from "./monza-pit-lane.ts";
import type { StreetTrack } from "./street-layout.ts";
import type { Maps } from "./training-ground.ts";

type Float = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

const block = 5.9;
const bandWide = 1.05;
const bandEdge = 0.09;
const drain = 0.3;
const yellowBack = 2.35;
const slab = 5.9;
const swings = [
  { reach: 8.5, start: 2.6, shift: 0.12, dark: 0.85 },
  { reach: 11, start: 3.4, shift: -0.16, dark: 0.7 },
  { reach: 14, start: 2.2, shift: 0.31, dark: 0.55 },
  { reach: 18, start: 4.4, shift: -0.38, dark: 0.45 },
  { reach: 9.5, start: 1.4, shift: 0.55, dark: 0.6 },
  { reach: 12.5, start: 4.9, shift: -0.62, dark: 0.55 },
  { reach: 16, start: 3.1, shift: 0.74, dark: 0.4 },
];
const paint = {
  white: vec3(0.72, 0.72, 0.68),
  red: vec3(0.5, 0.03, 0.022),
  green: vec3(0.015, 0.21, 0.075),
  yellow: vec3(0.63, 0.34, 0.045),
  plum: vec3(0.205, 0.037, 0.085),
};

function letteredBand(anisotropy: number) {
  const sheet = document.createElement("canvas");
  sheet.width = 2048;
  sheet.height = 160;
  const ctx = sheet.getContext("2d");
  if (!ctx) throw new Error("the Monza pit lane band needs a canvas");
  ["#36a653", "#3b99bd"].forEach((colour, k) => {
    ctx.fillStyle = colour;
    ctx.fillRect(k * 1024, 0, 1024, 160);
    ctx.save();
    ctx.translate(k * 1024 + 512, 80);
    ctx.font = '900 128px "Arial Black", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.scale(900 / ctx.measureText("REVRACERS").width, 1);
    ctx.fillStyle = "#eceee4";
    ctx.fillText("REVRACERS", 0, 46);
    ctx.restore();
  });
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  return map;
}

export function pitFloor(
  m: THREE.MeshStandardNodeMaterial,
  track: StreetTrack,
  maps: Maps,
  anisotropy: number,
) {
  const pit = monzaPit(track);
  const x = uv().x.mul(-2) as Float;
  const s = uv().y.mul(2).mod(track.length) as Float;
  const soft = fwidth(x).mul(0.7).max(0.012);
  const softAlong = fwidth(uv().y.mul(2)).mul(0.7).max(0.012);
  const over = (at: Float, edge: number | Float, blur: Float = soft) =>
    smoothstep(blur.negate(), blur, at.sub(edge));
  const between = (at: Float, a: number, b: number, blur: Float = soft) =>
    over(at, a, blur).mul(over(at, b, blur).oneMinus());
  const stripe = (at: Float, centre: number, half: number, blur?: Float) =>
    between(at, centre - half, centre + half, blur);

  const road = (m.colorNode ?? vec3(0.19)) as Colour;
  const worn = texture(maps.pavement, vec2(x.mul(0.11), s.mul(0.045))).r;
  const streak = texture(maps.streaks, vec2(x.mul(0.2), s.mul(0.05))).r;
  const fine = texture(maps.streaks, vec2(x.mul(1.3), s.mul(0.11))).r;
  const asphalt = road
    .mul(vec3(0.39, 0.385, 0.39))
    .mul(worn.mul(0.5).add(0.76))
    .mul(
      smoothstep(1.5, 0.4, x.sub(pit.fastLane).abs().sub(0.8).abs())
        .mul(streak)
        .mul(-0.3)
        .add(1),
    );

  const inGarages = between(s, 0, pit.garageEnd, softAlong);
  const band = pit.pitLaneSign;
  const bandOut = band + bandWide;
  const kerbside = bandOut + 0.05 + drain;

  const stone = texture(maps.concrete, vec2(x, s).div(4.3)).rgb;
  const stained = texture(maps.pavement, vec2(x.mul(0.07), s.mul(0.031))).g;
  const joints = stripe(
    fract(s.div(slab)).mul(slab),
    slab / 2,
    0.02,
    softAlong,
  ).max(stripe(x, pit.boxLateral + 1.7, 0.018));
  const concrete = stone
    .mul(vec3(0.9, 0.85, 0.76))
    .mul(stained.mul(0.95).add(0.42))
    .mul(joints.mul(-0.45).add(1));

  const pitch = pit.baySpacing * 2;
  const bay = s.sub(pit.garageStart).div(pitch).add(0.5);
  const along = fract(bay).sub(0.5).mul(pitch) as Float;
  const luck = fract(sin(floor(bay).mul(91.7)).mul(437.5));
  const across = x.sub(pit.boxLateral) as Float;
  const swung = pit.fastLane - pit.boxLateral;
  let rubber: Float = float(0);
  for (const { reach, start, shift, dark } of swings) {
    const length = luck.mul(4).add(reach);
    const run = along.abs().sub(start).div(length).clamp(0, 1);
    const path = run.mul(run).mul(run.mul(-2).add(3)).mul(swung).add(shift);
    const off = across.sub(path).abs().sub(0.79).abs();
    rubber = rubber.max(
      smoothstep(0.23, 0.08, off).mul(dark).mul(fine.mul(0.8).add(0.3)),
    );
  }
  const parked = smoothstep(0.24, 0.1, across.abs().sub(0.79).abs())
    .mul(smoothstep(4.6, 2.2, along.abs()))
    .mul(streak.mul(0.5).add(0.5));
  const marks = rubber.max(parked).mul(over(x, kerbside)).mul(inGarages);

  const boxLine = (half: number, a: number, b: number) =>
    stripe(across.abs(), half, 0.05).mul(between(along, a, b, softAlong));
  const centreLine = stripe(across, 0, 0.09)
    .mul(between(along, -8.2, 3.1, softAlong))
    .mul(over(fract(along.div(3.6)).mul(3.6), 0.5, softAlong));
  const ticks = [-1.72, 1.72, 3.1]
    .map((at) => stripe(along, at, 0.07, softAlong))
    .reduce<Float>((sum, tick) => sum.max(tick), float(0))
    .mul(between(across.abs(), 1.05, 1.8));
  const sides = boxLine(1.35, -7.4, 5.6);

  const title = texture(
    letteredBand(anisotropy),
    vec2(
      uv()
        .y.mul(-2)
        .div(block * 2),
      x
        .sub(band + bandEdge)
        .div(bandWide - bandEdge * 2)
        .clamp(0, 1),
    ),
  ).rgb;
  const grate = step(0.5, fract(s.mul(7).add(x.mul(7))))
    .mul(step(0.5, fract(s.mul(7).sub(x.mul(7)))))
    .mul(0.42)
    .add(0.36);

  const garage = pit.garageFront;
  const white = stripe(x, band + bandEdge / 2, bandEdge / 2)
    .max(stripe(x, bandOut - bandEdge / 2, bandEdge / 2))
    .max(centreLine);
  let floorPaint: Colour = mix(asphalt, concrete, over(x, kerbside));
  floorPaint = mix(floorPaint, title, between(x, band, bandOut));
  floorPaint = mix(
    floorPaint,
    concrete.mul(grate),
    between(x, bandOut, kerbside),
  );
  const chips = worn.mul(0.55).add(0.55).clamp(0, 1);
  floorPaint = mix(floorPaint, paint.white, white.mul(chips));
  floorPaint = mix(floorPaint, paint.red, sides.max(ticks).mul(chips));
  floorPaint = mix(
    floorPaint,
    paint.yellow,
    stripe(x, garage - yellowBack, 0.08).mul(chips),
  );
  floorPaint = mix(
    floorPaint,
    vec3(0.09),
    between(x, garage - 0.5, garage - 0.22),
  );
  floorPaint = mix(floorPaint, paint.red, over(x, garage - 0.2));
  const dragged = smoothstep(0.5, 0.86, fine)
    .mul(smoothstep(0.35, 0.7, stained))
    .mul(over(x, kerbside))
    .mul(over(x, garage - yellowBack).oneMinus())
    .mul(0.5);
  floorPaint = floorPaint.mul(marks.max(dragged).mul(-0.82).add(1));

  const edge = pit.fastLane + 1.775 + 0.1;
  const rim = uv(1).x.sub(apronRim) as Float;
  const entering = between(s, apron.from, apron.to, softAlong).mul(
    over(x, edge),
  );
  const entry = mix(
    paint.plum.mul(worn.mul(0.5).add(0.75)),
    paint.white,
    over(x, rim.sub(0.22)).max(over(s, apron.to - 0.3, softAlong)),
  );
  const exitFrom = pit.garageEnd + 3,
    exitTo = pit.wallEnd + 13;
  const verge = s
    .sub(exitFrom)
    .div(exitTo - exitFrom)
    .mul(17.4 - kerbside)
    .add(kerbside) as Float;
  const leaving = between(s, exitFrom, exitTo, softAlong).mul(
    between(x.sub(verge), 0, 60).mul(over(rim, x)),
  );
  const flagged = over(x, verge.add(0.24)).mul(over(rim.sub(0.24), x));
  const phase = fract(s.add(x.mul(1.25)).div(12.4)).mul(12.4) as Float;
  const flags = mix(
    mix(paint.white, paint.red, between(phase, 3.7, 6.2, softAlong.mul(2))),
    paint.green,
    between(phase, 9.9, 12.4, softAlong.mul(2)),
  );
  const farewell = mix(
    paint.white,
    flags.mul(worn.mul(0.5).add(0.75)),
    flagged,
  );
  const mouth = mix(
    mix(asphalt, entry, entering.mul(over(x, rim).oneMinus())),
    farewell,
    leaving,
  );
  m.colorNode = mix(mouth, floorPaint, inGarages);
}
