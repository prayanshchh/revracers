import type * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  hash,
  materialColor,
  mix,
  mx_noise_float,
  normalLocal,
  positionWorld,
  smoothstep,
  step,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { blockLength } from "./barrier-blocks.ts";
import {
  type Coat,
  type Colour,
  type Surface,
  type Value,
  dampness,
  shade,
  tinted,
} from "./finish-coat.ts";
import { rustTone } from "./finish-fence.ts";
import { tyreSmear } from "./finish-smear.ts";
import { keepMirrorMask } from "./mirror-mask.ts";
import { held, smearedNoise, swept } from "./nearby-blur.ts";
import { screenBump } from "./track-surface.ts";

type Node2 = THREE.Node<"vec2">;

const pocketAt = 0.86;
const holeCell = 0.085;
const warmth = vec3(1.1, 1, 0.82);
const boltRows = [-0.112, -0.036, 0.036, 0.112];
const sand = vec3(0.6, 0.49, 0.34);
const moss = vec3(0.075, 0.088, 0.036);

function airHoles(at: Node2, close: Value) {
  const cell = at.div(holeCell);
  const seed = hash(floor(cell.x).add(floor(cell.y).mul(131)).add(911));
  const middle = vec2(fract(seed.mul(17)), fract(seed.mul(53)))
    .mul(0.5)
    .add(0.25);
  const size = fract(seed.mul(97)).mul(0.07).add(0.05);
  const away = fract(cell).sub(middle).length();
  return smoothstep(size, size.mul(0.6), away)
    .mul(step(0.8, fract(seed.mul(7))))
    .mul(close);
}

function runDown(across: Value, wide: number, below: Value, reach: Value) {
  return smoothstep(wide, wide * 0.15, across.abs()).mul(
    smoothstep(reach, 0, below),
  );
}

export function wallConcrete(m: Surface) {
  const s = uv(1).x;
  const rise = uv(1).y;
  const corner = uv(2).x;
  const climate = uv(2).y;
  const damp = climate.max(0);
  const block = s.div(blockLength);
  const own = hash(floor(block).add(3));
  const within = fract(block).mul(blockLength);
  const end = within.min(within.oneMinus().add(blockLength - 1));
  const at = vec2(s, rise.add(corner));
  const broad = smearedNoise(at.mul(vec2(0.55, 0.9)));
  const cloud = smearedNoise(at.mul(2.3).add(own.mul(40)));
  const grit = smearedNoise(at.mul(23));
  const close = smoothstep(0.06, 0.012, fwidth(rise.add(corner)).add(swept(s)));
  const topped = step(0.6, normalLocal.y);
  const side = topped.oneMinus();
  const edge = corner.min(end).add(grit.mul(0.02)).add(cloud.mul(0.012));
  const chipped = smoothstep(0.026, 0.012, edge)
    .mul(step(0.12, cloud.add(broad.mul(0.5))))
    .mul(close);
  const seam = smoothstep(0.06, 0.006, end).mul(0.5).mul(held(s, 0.12));
  const pocket = smoothstep(
    0.052,
    0.044,
    end.sub(pocketAt).abs().max(corner.sub(0.24).abs().mul(1.4)),
  )
    .mul(topped)
    .mul(close);
  const wander = cloud.mul(0.03);
  const drain = runDown(end.add(wander), 0.13, corner, own.mul(0.5).add(0.35));
  const fixing = runDown(
    within.sub(fract(own.mul(37)).mul(2.6).add(0.7)).add(wander),
    0.05,
    corner,
    fract(own.mul(11)).mul(0.5).add(0.2),
  ).mul(step(0.55, fract(own.mul(71))));
  const streak = drain.mul(0.3).add(fixing.mul(0.24)).mul(side);
  const wet = smoothstep(0.02, 0.4, broad.add(cloud.mul(0.45)))
    .mul(topped)
    .mul(damp.mul(0.34).add(0.1));
  const holes = airHoles(at, close);
  const wash = float(1)
    .add(broad.mul(0.2))
    .add(cloud.mul(0.13))
    .add(grit.mul(0.06))
    .sub(streak)
    .sub(wet)
    .sub(seam)
    .sub(holes.mul(0.4))
    .sub(chipped.mul(0.22))
    .sub(pocket.mul(0.6));
  const cement = (m.colorNode ?? materialColor) as Colour;
  const level = cement.dot(vec3(0.3, 0.59, 0.11));
  tinted(m, vec3(level).mul(warmth), float(1));
  const tone = own.mul(0.16).add(0.92);
  shade(
    m,
    tone
      .mul(wash)
      .mul(mix(0.56, 0.4, topped))
      .max(0.06),
  );
  const low = smoothstep(0.4, 0.02, rise.add(cloud.mul(0.16)));
  const jointed = smoothstep(0.34, 0.02, end.add(cloud.mul(0.2)))
    .mul(topped)
    .mul(damp)
    .mul(0.75);
  const dusted = smoothstep(0.1, 0.5, broad)
    .mul(topped)
    .mul(climate.min(0).abs())
    .mul(0.35);
  const share = low
    .mul(climate.abs())
    .mul(0.7)
    .max(jointed)
    .max(dusted)
    .clamp(0, 0.75);
  tinted(m, mix(sand, moss, step(0, climate)), share);
  m.roughnessNode = float(0.92).sub(wet.mul(0.3));
  m.normalNode = screenBump(
    grit
      .mul(0.0012)
      .sub(holes.mul(0.005))
      .sub(chipped.mul(0.006))
      .sub(pocket.mul(0.02))
      .mul(close),
    1,
  );
}

export function guardRail(m: Surface, { graze }: Coat) {
  const s = uv().x;
  const h = uv().y;
  const tone = uv(1).x;
  const rust = uv(1).y.max(0);
  const fresh = step(uv(1).y, -0.5);
  const worn = fresh.oneMinus();
  const close = smoothstep(0.03, 0.006, fwidth(h).add(swept(s)));
  const seed = tone.mul(131);
  const patch = smearedNoise(vec2(s.mul(1.7).add(seed), h.mul(6)))
    .mul(0.3)
    .add(smearedNoise(vec2(s.mul(21).add(seed), h.mul(24))).mul(0.13));
  const scratch = smearedNoise(vec2(s.mul(9).sub(seed), h.mul(34)));
  const rubbed = smearedNoise(vec2(s.mul(0.55).add(seed), h.mul(4).add(9)));
  const scuff = smoothstep(0.3, 0.75, scratch)
    .mul(smoothstep(0.08, 0.03, h.abs().sub(0.07).abs()))
    .mul(smoothstep(0.08, 0.4, rubbed))
    .mul(0.24);
  let ring: Value = float(9);
  for (const row of boltRows)
    for (const at of [-0.125, -0.045])
      ring = ring.min(vec2(s.sub(at), h.sub(row)).length());
  const post = vec2(s.sub(2).mul(0.7), h).length();
  ring = ring.min(post);
  const head = smoothstep(0.0145, 0.0105, ring).mul(close);
  const halo = smoothstep(0.034, 0.012, ring).mul(close);
  const lip = smoothstep(0.007, 0.001, s.add(0.168).abs()).max(
    smoothstep(0.004, 0.012, h.abs().sub(0.143)).mul(0.4),
  );
  const drip = smoothstep(0.016, 0.004, s.sub(2).abs())
    .mul(step(h, 0))
    .mul(smoothstep(-0.12, 0, h))
    .mul(close);
  const bolted = s.sub(-0.085).abs().sub(0.04).abs();
  const wash = smoothstep(
    0.035,
    0.004,
    bolted.min(s.sub(2).abs()).add(patch.mul(0.03)),
  )
    .mul(smoothstep(-0.155, 0.03, h))
    .mul(smoothstep(0.125, 0.04, h))
    .mul(smoothstep(0.3, 0.75, fract(seed.mul(3.7))))
    .mul(close);
  const zinc = tone
    .mul(patch.mul(fresh.mul(-0.4).add(0.62)).add(1))
    .sub(scuff.mul(worn))
    .sub(wash.mul(worn).mul(0.16))
    .sub(lip.mul(0.32).mul(close))
    .add(head.mul(fresh.mul(0.16).add(0.2)))
    .sub(halo.sub(head).mul(0.28))
    .add(graze.mul(0.14));
  const crest = smoothstep(0.062, 0.02, h.abs().sub(0.072).abs());
  const rubber = tyreSmear(uv(2).x, uv(2).y.add(h), 1.5).mul(crest);
  shade(m, zinc.max(0.1).mul(rubber.mul(0.75).oneMinus()));
  const eaten = halo
    .mul(0.75)
    .add(drip.mul(0.7))
    .add(smoothstep(0.2, 0.34, patch).mul(0.3))
    .add(lip.mul(0.6))
    .mul(rust)
    .clamp(0, 0.8);
  tinted(m, rustTone, eaten);
  m.metalness = 0.32;
  m.roughnessNode = float(0.5)
    .add(patch.mul(0.4))
    .add(eaten.mul(0.35))
    .add(scuff.mul(0.3))
    .add(rubber.mul(0.3))
    .sub(head.add(0.4).mul(fresh).mul(0.18));
  m.normalNode = screenBump(
    head.mul(0.008).add(patch.mul(0.012)).sub(scuff.mul(0.002)),
    1,
  );
}

export function footSoil(m: Surface) {
  const cover = uv().x;
  const across = uv().y;
  const litter = uv(2).y;
  const at = positionWorld.xy;
  const near = smoothstep(0.03, 0.006, fwidth(at.x).max(fwidth(at.y)));
  const broad = mx_noise_float(at.mul(1.3));
  const lumps = mx_noise_float(at.mul(6.1));
  const grains = mx_noise_float(at.mul(58)).mul(near);
  const flecks = mx_noise_float(at.mul(19).add(7));
  const leaf = smoothstep(0.32, 0.48, flecks).mul(litter);
  const base = vec3(uv(1).x, uv(1).y, uv(2).x) as Colour;
  m.colorNode = mix(
    base.mul(broad.mul(0.2).add(lumps.mul(0.14)).add(grains.mul(0.22)).add(1)),
    mix(
      vec3(0.25, 0.135, 0.04),
      vec3(0.16, 0.13, 0.05),
      step(0, mx_noise_float(at.mul(9).add(31))),
    ),
    leaf.mul(0.7),
  ).mul(dampness.mul(0.45).oneMinus());
  const edge = across.add(broad.mul(0.3)).add(lumps.mul(0.16));
  const thin = smoothstep(0.95, 0.1, edge);
  const settled = thin
    .mul(cover)
    .mul(grains.mul(0.7).add(lumps.mul(0.35)).add(1))
    .clamp(0, 1);
  m.opacityNode = settled
    .max(leaf.mul(cover).mul(thin.sqrt()))
    .mul(smoothstep(1, 0.8, across))
    .mul(0.9);
  m.transparent = true;
  m.depthWrite = false;
  keepMirrorMask(m);
  m.roughnessNode = float(0.96).sub(dampness.mul(0.12));
  m.normalNode = screenBump(
    lumps.mul(0.006).add(grains.mul(0.002)).add(leaf.mul(0.006)),
    1,
  );
}
