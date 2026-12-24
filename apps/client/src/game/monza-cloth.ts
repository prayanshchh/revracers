import * as THREE from "three/webgpu";
import {
  float,
  frontFacing,
  mix,
  normalLocal,
  positionLocal,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { skyIrradiance, SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { screenBump } from "./track-surface.ts";
import { chanceOf, dampWall, seam, stainMap } from "./wall-wear.ts";

const thrown = 0.26 / Math.PI;
const inside = 0.4 / Math.PI;
const beneath = 0.16;

export function marqueeCloth(): THREE.Material {
  const material = new SkyLitMaterial({
    name: "monza marquee",
    side: THREE.DoubleSide,
  });
  const map = stainMap();
  const gore = uv().x;
  const rise = uv().y;
  const drop = uv(1).x;
  const above = uv(1).y;
  const seed = uv(2).x;
  const flat = smoothstep(0.2, 0.6, normalLocal.y.abs());
  const weld = seam(gore, float(0.012));
  const runs = texture(
    map,
    vec2(gore.mul(0.21).add(seed.mul(5.3)), rise.oneMinus().mul(0.85)),
  ).r;
  const broad = texture(map, positionLocal.xz.div(23).add(seed)).g;
  const speck = texture(
    map,
    vec2(positionLocal.x.add(positionLocal.z), positionLocal.y).div(5.2),
  ).b;
  const settled = smoothstep(1.5, 0, drop)
    .mul(flat)
    .mul(broad.add(0.25))
    .mul(frontFacing.select(float(1), float(beneath)));
  const splash = smoothstep(broad.mul(0.8).add(0.15), 0, above).mul(
    flat.oneMinus(),
  );
  const grime = runs
    .mul(0.36)
    .add(settled.mul(0.46))
    .add(splash.mul(0.7))
    .add(smoothstep(0.5, 0.85, broad).mul(0.2))
    .min(0.75);
  const algae = smoothstep(0.5, 0.8, broad.add(speck.sub(0.5).mul(0.5)))
    .mul(settled.mul(0.7).add(splash.mul(0.5)).add(0.05))
    .min(0.6);
  const tone = chanceOf(gore.floor().add(seed.mul(31)), 4.1)
    .sub(0.5)
    .mul(0.035)
    .add(seed.sub(0.5).mul(0.07))
    .add(1);
  const clean = vec3(0.8, 0.775, 0.725).mul(tone);
  const soiled = mix(clean, vec3(0.36, 0.335, 0.27), grime);
  const cloth = mix(soiled, vec3(0.2, 0.235, 0.12), algae).mul(
    weld.mul(0.3).oneMinus(),
  );
  const wetted = dampWall(cloth, float(0.58).add(grime.mul(0.3)), float(0.1));
  material.colorNode = wetted.colour;
  material.roughnessNode = wetted.rough;
  const pull = smoothstep(1.4, 0, drop);
  const folds = sin(gore.mul(41).add(seed.mul(20)))
    .mul(0.5)
    .add(sin(gore.mul(17).add(drop.mul(2.6))))
    .mul(pull.mul(0.75).add(0.25));
  material.normalNode = screenBump(
    folds.mul(0.012).add(speck.mul(0.012)).add(weld.mul(0.008)),
    1,
  );
  const through = frontFacing.select(float(thrown), float(inside));
  const daylight = vec3(1.06, 1, 0.88).mul(
    skyIrradiance(float(1)).dot(vec3(0.3, 0.55, 0.15)),
  );
  const lit = uv(2).y;
  const pool = smoothstep(4.6, 0.6, drop).mul(0.55).add(0.45);
  const lamps = mix(vec3(1, 0.83, 0.6), vec3(1, 0.93, 0.8), pool)
    .mul(lit)
    .mul(pool)
    .mul(frontFacing.select(float(0.19), float(0.5)));
  material.emissiveNode = cloth
    .mul(daylight.mul(through))
    .add(cloth.mul(lamps).mul(weld.mul(0.6).oneMinus()).mul(cityGlow));
  return material;
}
