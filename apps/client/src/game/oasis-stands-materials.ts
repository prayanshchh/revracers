import {
  cameraPosition,
  float,
  mix,
  normalWorld,
  positionWorld,
  step,
  uv,
  vec3,
} from "three/tsl";
import type { AreaMaterials } from "./oasis-site.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";

function standPaint() {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const kind = uv().x;
  const glass = step(0.8, kind);
  const tint = step(0.5, kind).mul(float(1).sub(glass));
  const fabric = step(0.15, kind).mul(float(1).sub(step(0.5, kind)));
  const display = step(0.1, kind).mul(float(1).sub(step(0.15, kind)));
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1).sub(normalWorld.dot(ray).abs()).pow(4);
  material.colorNode = colour
    .mul(float(1).sub(display.mul(0.85)))
    .mul(mix(float(1), float(0.72), cityGlow))
    .add(vec3(0.16, 0.22, 0.27).mul(edge).mul(glass));
  material.roughnessNode = mix(
    mix(float(0.66), float(0.9), fabric),
    float(0.08),
    glass,
  );
  const warm = mix(vec3(1, 1, 1), vec3(1, 0.8, 0.58), fabric);
  const night = colour
    .mul(warm)
    .mul(uv(2).y)
    .add(vec3(1, 0.74, 0.46).mul(uv().y).mul(glass))
    .add(vec3(0.13, 0.05, 1).mul(uv().y).mul(tint));
  material.emissiveNode = night
    .mul(cityGlow)
    .add(colour.mul(kind.mul(fabric).mul(1.5)).mul(float(1).sub(cityGlow)))
    .add(colour.mul(display).mul(0.2));
  return material;
}

export const oasisStandMaterials = (): AreaMaterials => ({
  special: { "track oasis stands": standPaint() },
});
