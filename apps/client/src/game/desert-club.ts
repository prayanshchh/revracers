import * as THREE from "three/webgpu";
import {
  cameraPosition,
  normalWorld,
  positionWorld,
  positionLocal,
  float,
  floor,
  fract,
  mix,
  sin,
  smoothstep,
  step,
  texture,
  time,
  uv,
  vec3,
} from "three/tsl";
import { cityGlow } from "./street-city.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import type { StreetTrack } from "./street-layout.ts";

export function duneTrim() {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glass = step(0.8, uv().y);
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1).sub(normalWorld.dot(ray).abs()).pow(3);
  const v = positionLocal.y.sub(uv().x).div(uv().y.max(0.1)).add(0.5);
  const lintel = smoothstep(0.03, 0, v.sub(0.86).abs());
  const glazing = vec3(0.22, 0.42, 0.63)
    .mul(edge.mul(0.48).add(v.clamp(0, 1).mul(0.2)))
    .add(vec3(0.58, 0.39, 0.22).mul(lintel));
  material.colorNode = colour;
  material.roughnessNode = mix(float(0.56), float(0.12), glass);
  material.emissiveNode = colour
    .mul(uv(2).y)
    .add(glazing.mul(glass))
    .mul(cityGlow);
  return material;
}

export function clubGlass() {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const s = uv().x;
  const h = uv().y;
  const level = h.sub(10).div(4.75);
  const column = s.div(1.8);
  const pane = fract(column);
  const v = fract(level);
  const unit = floor(column.div(4)).add(floor(level).mul(173.23));
  const lit = fract(sin(unit.mul(72.919)).mul(43758.53));
  const glazed = step(0.045, pane)
    .mul(step(pane, 0.954))
    .mul(step(0.08, v))
    .mul(step(v, 0.93));
  const frame = vec3(0.22, 0.23, 0.25);
  const glass = vec3(0.019, 0.053, 0.079);
  const roof = step(h, -0.1);
  const shade = mix(glass, vec3(0.063, 0.058, 0.069), lit);
  material.colorNode = mix(
    mix(frame, shade, glazed),
    vec3(0.32, 0.34, 0.36),
    roof,
  );
  material.roughnessNode = mix(
    float(0.74),
    float(0.17),
    glazed.mul(float(1).sub(roof)),
  );
  const ceiling = smoothstep(0.02, 0, v.sub(0.78).abs()).mul(0.76);
  const room = smoothstep(0.05, 0.85, v).mul(lit).mul(0.34).add(0.026);
  const light = mix(
    vec3(0.18, 0.41, 0.55),
    vec3(1, 0.62, 0.3),
    step(0.49, lit),
  );
  material.emissiveNode = light
    .mul(room.add(ceiling))
    .mul(glazed)
    .mul(cityGlow)
    .mul(step(0, h));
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
  const xs = track.centerline.map((p) => p.x);
  const zs = track.centerline.map((p) => p.z);
  const left = Math.min(...xs),
    top = Math.min(...zs);
  const scale = Math.min(
    240 / (Math.max(...xs) - left),
    190 / (Math.max(...zs) - top),
  );
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#ffe4be";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const { x, z } of track.centerline)
    ctx.lineTo(743 + (x - left) * scale, 32 + (z - top) * scale);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function clubScreens(track: StreetTrack) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    board(ctx, track, "DUNE BAY", "GRAND PRIX", 0);
    board(ctx, track, "RACE CONTROL", "DUNE BAY", 1);
    board(ctx, track, "SKY CLUB", "DUNE BAY", 2);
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
