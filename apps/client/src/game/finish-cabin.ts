import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  normalLocal,
  positionLocal,
  sin,
  smoothstep,
  step,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { rolls, weatherAt } from "./facade-life.ts";
import {
  type Coat,
  joint,
  shade,
  type Surface,
  tinted,
} from "./finish-coat.ts";
import { screenBump } from "./track-surface.ts";

const ribRun = 0.28;
const sheetRun = 1.18;
const dust = vec3(0.35, 0.29, 0.21);
const bleached = vec3(0.38, 0.41, 0.43);
const rust = vec3(0.19, 0.075, 0.028);

export function sheetSteel(m: Surface, { plane, grit, run }: Coat) {
  const upright = smoothstep(0.6, 0.3, normalLocal.y.abs());
  const near = smoothstep(ribRun * 0.5, ribRun * 0.12, fwidth(plane.x));
  const wave = sin(plane.x.mul((Math.PI * 2) / ribRun))
    .mul(1.7)
    .clamp(-1, 1);
  const rib = wave.mul(near).mul(upright);
  const lap = joint(plane.x.div(sheetRun), 0.012).mul(upright);
  const sheet = rolls(vec2(floor(plane.x.div(sheetRun)), 7.3)).x;
  const soil = weatherAt(plane.mul(vec2(0.11, 0.05)));
  const streak = weatherAt(plane.mul(vec2(0.23, 0.031))).g;
  shade(
    m,
    rib
      .mul(0.1)
      .add(sheet.sub(0.5).mul(0.13))
      .add(run.mul(0.24))
      .sub(lap.mul(0.35))
      .add(0.95),
  );
  const crate = rolls(floor(positionLocal.xz.div(14)));
  tinted(m, bleached, soil.r.mul(0.24).add(crate.x.mul(0.2)));
  const drift = positionLocal.y
    .mul(-1.35)
    .exp()
    .mul(soil.a.mul(0.75).add(0.3))
    .max(upright.oneMinus().mul(soil.r.mul(0.7).add(0.2)))
    .add(smoothstep(0.5, 0.85, streak).mul(0.2))
    .clamp(0, 0.72);
  tinted(m, dust, drift);
  const chipped = smoothstep(0.16, 0.3, grit.add(soil.b.sub(0.5).mul(0.35)))
    .mul(lap.mul(2).add(0.16))
    .mul(near);
  tinted(m, rust, chipped.clamp(0, 0.8));
  m.roughnessNode = drift.mul(0.4).add(0.48);
  m.normalNode = screenBump(rib.mul(0.022).add(grit.mul(0.012)), 1);
}

export function plaster(m: Surface, { grit, run }: Coat) {
  shade(m, run.mul(0.26).add(grit.mul(0.2)).add(1));
}

export function tentCloth(m: Surface, { plane, run, grit }: Coat) {
  const seam = joint(plane.x.div(2.5), 0.006);
  const sag = sin(fract(plane.x.div(5)).mul(Math.PI));
  const soil = weatherAt(plane.mul(0.071));
  shade(
    m,
    sag
      .mul(0.16)
      .add(run.mul(0.26))
      .add(grit.mul(0.1))
      .sub(seam.mul(0.3))
      .add(0.88),
  );
  tinted(m, dust, soil.a.mul(0.24).add(soil.r.mul(0.1)));
  m.normalNode = screenBump(sag.mul(0.09).add(run.mul(0.05)), 1);
}

export function cabinWindow() {
  const own = rolls(uv().mul(vec2(37.7, 11.3)));
  const drawn = step(uv(1).y, own.y.mul(0.8).add(0.1));
  const slat = fract(uv(1).y.mul(16)).mul(0.3).add(0.8);
  const awake = step(0.4, own.x).mul(step(0.001, uv().x));
  return mix(vec3(0.27, 0.32, 0.35), vec3(0.34, 0.24, 0.14), own.z)
    .mul(mix(float(0.42), slat, drawn))
    .mul(own.w.mul(0.8).add(0.5))
    .mul(awake);
}
