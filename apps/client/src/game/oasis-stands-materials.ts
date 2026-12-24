import * as THREE from "three/webgpu";
import {
  cameraPosition,
  float,
  fwidth,
  positionLocal,
  reflectVector,
  mx_noise_float,
  sin,
  smoothstep,
  texture,
  vec2,
  mix,
  normalWorld,
  positionWorld,
  step,
  uv,
  vec3,
} from "three/tsl";
import { screenBump } from "./track-surface.ts";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { towerGlow } from "./tower-light.ts";

function standPaint({ maps: { pavement } }: OasisLook) {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const kind = uv().x;
  const glass = step(0.8, kind);
  const tint = step(0.5, kind).mul(float(1).sub(glass));
  const fabric = step(0.15, kind).mul(float(1).sub(step(0.5, kind)));
  const display = step(0.1, kind).mul(float(1).sub(step(0.15, kind)));
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1).sub(normalWorld.dot(ray).abs()).pow(4);
  const run = positionLocal.x.mul(0.91).add(positionLocal.z);
  const y = positionLocal.y;
  const chip = texture(
    pavement,
    vec2(run, y.add(positionLocal.x.mul(0.48))).mul(0.32),
  );
  const broad = texture(pavement, vec2(run.mul(0.15), y.mul(0.032)));
  const room = run.mul(0.7).add(ray.z.mul(0.6));
  const bay = room.floor().add(y.div(3.21).floor().mul(5.33));
  const light = sin(bay.mul(44.2)).mul(0.36).add(0.67);
  const ceiling = smoothstep(
    0.79,
    0.9,
    y.mul(0.31).add(ray.z.mul(0.25)).fract(),
  ).mul(smoothstep(0.48, 0.31, room.fract().sub(0.5).abs()));
  const tooth = smoothstep(0.04, 0.005, room.fract());
  const wear = chip.g.sub(0.5).mul(0.3).sub(broad.b.mul(0.05));
  const clean = float(1).sub(glass).sub(tint).sub(display);
  const row = y.div(0.48);
  const stagger = run.div(1.28).add(row.floor().mul(0.5));
  const base = step(0.4, colour.r).mul(step(kind, 0.05));
  const joint = smoothstep(0.036, 0.003, row.fract().min(stagger.fract()))
    .mul(smoothstep(0.21, 0.008, fwidth(row)))
    .mul(base);
  const seam = positionLocal.x.sub(positionLocal.z).div(1.7);
  const piping = smoothstep(0.013, 0.001, seam.fract())
    .mul(smoothstep(0.13, 0.005, fwidth(seam)))
    .mul(fabric);
  const drawn = mx_noise_float(vec2(run.mul(2.7), y.mul(0.13)));
  const washed = mx_noise_float(vec2(run.mul(0.31), y.mul(0.42)));
  const sheet = sin(run.div(2.45).floor().mul(12.9).add(4.1)).mul(43758.5);
  const grime = smoothstep(0.08, 0.62, drawn)
    .mul(0.09)
    .add(washed.mul(0.11))
    .add(sheet.fract().sub(0.5).mul(0.1))
    .mul(base);
  const shade = wear
    .sub(joint.mul(0.35))
    .sub(grime)
    .sub(piping.mul(0.24))
    .mul(clean);
  const reflected = mix(
    vec3(0.09, 0.063, 0.04),
    vec3(0.25, 0.37, 0.51),
    smoothstep(-0.06, 0.11, reflectVector.z),
  )
    .mul(edge.add(0.12))
    .mul(glass);
  material.normalNode = screenBump(
    chip.g.mul(0.014).add(piping.mul(0.049)).sub(joint.mul(0.047)).mul(clean),
    1,
  );
  material.colorNode = colour
    .mul(shade.add(1))
    .mul(fabric.mul(sin(run.mul(0.869)).mul(0.28).add(0.79)).add(1))
    .mul(float(1).sub(display.mul(0.85)))
    .mul(mix(float(1), float(0.72), cityGlow))
    .add(reflected.mul(float(1).sub(cityGlow.mul(0.85))));
  material.roughnessNode = mix(
    mix(float(0.66), float(0.9), fabric),
    float(0.08),
    glass,
  ).add(clean.mul(wear.mul(0.25)));
  const warm = mix(vec3(1, 1, 1), vec3(1, 0.8, 0.58), fabric);
  const night = colour
    .mul(warm)
    .mul(uv(2).y)
    .mul(shade.add(1))
    .add(
      vec3(1, 0.74, 0.46)
        .mul(uv().y)
        .mul(glass)
        .mul(light.mul(1.28).add(ceiling.mul(2.09)))
        .mul(float(1).sub(tooth.mul(0.6))),
    )
    .add(
      mix(
        vec3(0.008, 0.066, 2.8),
        vec3(0.009, 0.421, 2.64),
        smoothstep(0.62, 0.77, kind),
      )
        .mul(uv().y)
        .mul(tint),
    )
    .add(
      towerGlow(uv().y).mul(step(kind, 0.05)).mul(step(0.2, uv().y)).mul(0.95),
    );
  material.emissiveNode = night
    .mul(cityGlow)
    .add(colour.mul(kind.mul(fabric).mul(1.5)).mul(float(1).sub(cityGlow)))
    .add(colour.mul(display).mul(0.2));
  return material;
}

function raceBoard(look: OasisLook) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("Missing venue board canvas");
  const wash = pen.createLinearGradient(0, 0, 884, 512);
  wash.addColorStop(0, "#0a2638");
  wash.addColorStop(1, "#050e17");
  pen.fillStyle = wash;
  pen.fillRect(0, 0, 1024, 512);
  pen.fillStyle = "#ffb54a";
  pen.fillRect(0, 0, 16, 512);
  pen.fillStyle = "#ffffff";
  pen.font = "italic 900 62px sans-serif";
  pen.fillText("REVRACERS", 62, 98);
  pen.fillStyle = "#53d4cb";
  pen.font = "800 70px sans-serif";
  pen.fillText("BAHRAIN", 60, 275);
  pen.fillText("CIRCUIT", 60, 348);
  pen.fillStyle = "#ecf2f5";
  pen.font = "bold 35px monospace";
  pen.fillText("5.412 KM    15 TURNS", 64, 450);
  const points = look.track.centerline;
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  const x0 = Math.min(...xs),
    z0 = Math.min(...zs);
  const scale = Math.min(
    535 / (Math.max(...xs) - x0),
    390 / (Math.max(...zs) - z0),
  );
  const xy = (p: (typeof points)[number]) =>
    [437 + (p.x - x0) * scale, 53 + (p.z - z0) * scale] as const;
  pen.beginPath();
  for (const p of points) pen.lineTo(...xy(p));
  pen.closePath();
  pen.lineJoin = "round";
  pen.strokeStyle = "#143140";
  pen.lineWidth = 24;
  pen.stroke();
  pen.strokeStyle = "#e9fcff";
  pen.lineWidth = 9;
  pen.stroke();
  const first = points[0];
  if (first) {
    pen.beginPath();
    pen.arc(...xy(first), 14, 0, Math.PI * 2);
    pen.fillStyle = "#ff9231";
    pen.fill();
  }
  const art = new THREE.CanvasTexture(canvas);
  art.colorSpace = THREE.SRGBColorSpace;
  art.anisotropy = look.maps.asphalt.anisotropy;
  const mat = new THREE.MeshStandardNodeMaterial();
  const row = uv().y.mul(192);
  const scan = smoothstep(0.24, 0.04, row.fract()).mul(
    smoothstep(0.7, 0.05, fwidth(row)),
  );
  const rgb = texture(art, uv()).rgb.mul(float(1).sub(scan.mul(0.24)));
  mat.colorNode = rgb.mul(0.19);
  mat.emissiveNode = rgb.mul(cityGlow.mul(0.49).add(0.78));
  mat.roughnessNode = float(0.37);
  return mat;
}
export const oasisStandMaterials = (look: OasisLook): AreaMaterials => ({
  special: {
    "track oasis venue display": raceBoard(look),
    "track oasis stands": standPaint(look),
  },
});
