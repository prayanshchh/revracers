import * as THREE from "three/webgpu";
import {
  cameraPosition,
  normalLocal,
  normalView,
  normalWorld,
  positionWorld,
  positionLocal,
  float,
  floor,
  fract,
  mix,
  smoothstep,
  step,
  texture,
  time,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import {
  type Colour,
  panelled,
  rolls,
  type Value,
  weatherAt,
} from "./facade-life.ts";
import { joint } from "./finish-coat.ts";
import { gallery } from "./gallery-glass.ts";
import { circuitChart } from "./garage-art.ts";
import { cityGlow } from "./street-city.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import type { StreetTrack } from "./street-layout.ts";

const sand = [0.41, 0.33, 0.225] as const;
const panelRun = 2.6;
const panelRise = 3.1;
const lampPiece = 1.7;
const dustShare = 0.72;

export function duneTrim(worn = false) {
  const material = new SkyLitMaterial();
  const paint = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glass = step(0.8, uv().y);
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1).sub(normalWorld.dot(ray).abs()).pow(3);
  const v = positionLocal.y.sub(uv().x).div(uv().y.max(0.1)).add(0.5);
  const lintel = smoothstep(0.03, 0, v.sub(0.86).abs());
  const glazing = vec3(0.22, 0.42, 0.63)
    .mul(edge.mul(0.48).add(v.clamp(0, 1).mul(0.2)))
    .add(vec3(0.58, 0.39, 0.22).mul(lintel));
  if (!worn) {
    material.colorNode = paint;
    material.roughnessNode = mix(float(0.56), float(0.12), glass);
    material.emissiveNode = paint
      .mul(uv(2).y)
      .add(glazing.mul(glass))
      .mul(cityGlow);
    return material;
  }
  const along = positionLocal.x
    .mul(normalLocal.z)
    .sub(positionLocal.z.mul(normalLocal.x));
  const lobby = gallery({
    s: along,
    h: v.mul(uv().y.max(0.1)),
    storey: uv().y.max(0.1),
    mullion: float(2.2),
    unit: 3,
    low: 0.01,
    high: 0.985,
    glass: [0.014, 0.034, 0.046],
    frame: [0.1, 0.105, 0.11],
    band: [0.017, 0.077, 0.115],
    warmth: 0.7,
    lit: 0.7,
    where: glass,
  });
  const lamp = step(1.2, uv(2).y);
  const aged = desertWear(paint, along, lamp);
  material.colorNode = mix(aged.colour, lobby.colour, glass);
  material.roughnessNode = mix(aged.rough, lobby.rough, glass);
  material.normalNode = mix(normalView, lobby.normal, glass);
  material.emissiveNode = mix(
    aged.colour.mul(uv(2).y).mul(aged.power),
    lobby.light.mul(0.9),
    glass,
  ).mul(cityGlow);
  return material;
}

function desertWear(paint: Colour, along: Value, lamp: Value) {
  const up = smoothstep(0.55, 0.85, normalLocal.y);
  const face = panelled(vec2(along, positionLocal.y), panelRun, panelRise);
  const soil = weatherAt(positionLocal.xz.mul(0.083));
  const grit = weatherAt(positionLocal.xz.mul(0.61)).toVar();
  const drift = smoothstep(
    0.22,
    0.95,
    soil.a.mul(0.62).add(grit.r.mul(0.38)).add(grit.b.mul(0.16)),
  )
    .add(0.12)
    .mul(up);
  const foot = positionLocal.y.mul(-1.5).exp().min(1);
  const dust = foot
    .mul(soil.r.mul(0.6).add(0.45))
    .max(drift)
    .max(face.drip.mul(0.24))
    .mul(lamp.oneMinus())
    .mul(dustShare)
    .clamp(0, 1);
  const grey = paint.dot(vec3(0.3, 0.55, 0.15));
  const faded = mix(paint, vec3(grey), soil.r.mul(0.2).add(0.04));
  const piece = rolls(
    vec2(floor(along.div(lampPiece)), floor(positionLocal.y.mul(0.9))),
  );
  return {
    colour: mix(
      mix(faded.mul(mix(face.tone, grit.g.mul(0.3).add(0.8), up)), paint, lamp),
      vec3(...sand),
      dust,
    ),
    rough: dust.mul(0.36).add(0.52),
    power: mix(
      float(1),
      piece.x.mul(0.5).add(0.66).mul(step(0.03, piece.y)),
      lamp,
    ),
  };
}

export function clubGlass() {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const h = uv().y;
  const roof = step(h, -0.1);
  const rooms = gallery({
    s: uv().x,
    h: h.sub(10),
    storey: float(4.75),
    mullion: float(1.8),
    unit: 4,
    low: 0.06,
    high: 0.93,
    glass: [0.017, 0.036, 0.05],
    frame: [0.2, 0.205, 0.21],
    band: [0.4, 0.405, 0.4],
    warmth: 0.6,
    lit: 0.62,
    where: roof.oneMinus(),
  });
  const membrane = weatherAt(positionLocal.xz.mul(0.021));
  const lane = positionLocal.x.add(positionLocal.z).div(2.4);
  const lapped = joint(lane, 0.012);
  const grit = weatherAt(positionLocal.xz.mul(0.43)).toVar();
  const strip = rolls(
    vec2(
      floor(lane),
      floor(positionLocal.x.sub(positionLocal.z).div(19).add(lane.mul(0.17))),
    ),
  );
  const deck = mix(
    vec3(0.33, 0.34, 0.35),
    vec3(...sand),
    smoothstep(0.25, 0.9, membrane.a.mul(0.6).add(grit.r.mul(0.42))).mul(0.6),
  )
    .mul(membrane.r.mul(0.34).add(0.72))
    .mul(strip.x.mul(0.22).add(0.89))
    .mul(grit.b.mul(0.22).add(0.89))
    .mul(lapped.mul(0.25).oneMinus())
    .toVar();
  material.colorNode = mix(rooms.colour, deck, roof);
  material.roughnessNode = mix(rooms.rough, float(0.82), roof);
  material.normalNode = mix(rooms.normal, normalView, roof);
  material.emissiveNode = rooms.light
    .mul(step(0, h))
    .add(deck.mul(membrane.r.mul(0.13).add(0.03)).mul(roof))
    .mul(cityGlow);
  return material;
}

function board(
  ctx: CanvasRenderingContext2D,
  track: StreetTrack,
  title: string,
  sub: string,
  index: number,
) {
  ctx.save();
  ctx.translate(0, index * 256);
  const fill = ctx.createLinearGradient(0, 0, 1024, 0);
  fill.addColorStop(0, "#200c26");
  fill.addColorStop(0.55, index === 1 ? "#183553" : "#791331");
  fill.addColorStop(1, index === 1 ? "#157686" : "#dc1854");
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = "#ffffff40";
  ctx.lineWidth = 3;
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 11, 249);
    ctx.bezierCurveTo(416, 119 + i * 13, 432, 354, 1000 + i * 21, 4);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  ctx.font = "italic 900 109px Arial";
  ctx.fillText(title, 48, 144, 645);
  ctx.font = "bold 40px Arial";
  ctx.letterSpacing = "9px";
  ctx.fillText(sub, 58, 198, 623);
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#ffe4be";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const [x, y] of circuitChart(track, 240, 190))
    ctx.lineTo(743 + x, 32 + y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function clubScreens(track: StreetTrack, name = "QATAR") {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    board(ctx, track, name, "CIRCUIT", 0);
    board(ctx, track, "RACE CONTROL", name, 1);
    board(ctx, track, "SKY CLUB", name, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshBasicNodeMaterial({ map });
  const sweep = fract(
    uv().x.mul(0.58).add(uv().y.mul(0.19)).sub(time.mul(0.27)),
  );
  const beam = smoothstep(0.09, 0, sweep.sub(0.5).abs());
  mat.colorNode = texture(map, uv())
    .rgb.mul(beam.mul(1.25).add(1.1))
    .add(beam.mul(0.062));
  return mat;
}
