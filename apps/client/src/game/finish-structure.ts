import * as THREE from "three/webgpu";
import {
  cameraPosition,
  float,
  floor,
  fract,
  fwidth,
  mix,
  mx_noise_float,
  normalLocal,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import {
  type Coat,
  type Surface,
  type Value,
  emission,
  shade,
  joint,
} from "./finish-coat.ts";
import { cityGlow } from "./street-city.ts";
import { screenBump } from "./track-surface.ts";

export function masonry(m: Surface, { plane, grit, run }: Coat) {
  const panels = plane.div(vec2(2.4, 1.2));
  const lines = joint(panels.x, 0.005).max(joint(panels.y, 0.008));
  const holes = fract(panels.mul(2)).sub(0.5).mul(vec2(1.2, 0.6)).length();
  const tie = smoothstep(0.029, 0.012, holes).mul(
    smoothstep(0.045, 0.009, fwidth(holes)),
  );
  const drip = run.mul(0.55).add(grit.mul(0.54));
  const cavities = lines.mul(0.31).add(tie.mul(0.59));
  const light = normalLocal.y.mul(0.12).add(0.92);
  const cell = floor(panels);
  const cast = roll(cell.x.add(cell.y.mul(17.3)), 4.1)
    .sub(0.5)
    .mul(0.12);
  shade(m, drip.add(1).add(cast).sub(cavities).mul(light).max(0.14));
  m.roughnessNode = run.mul(0.4).add(0.78).clamp(0.5, 0.96);
  m.normalNode = screenBump(grit.mul(0.08).sub(cavities.mul(0.21)), 1);
}

export function metal(m: Surface, { plane, grit, run, graze }: Coat) {
  const patina = run.mul(0.32).add(grit.mul(0.39));
  const sheen = normalLocal.y.mul(0.22).add(0.86).add(graze.mul(0.56));
  const brush = joint(plane.y.mul(32), 0.12);
  shade(m, sheen.add(patina).add(brush.mul(0.13)));
  m.roughnessNode = patina.add(0.43).clamp(0.19, 0.73);
  m.metalness = Math.max(0.27, m.metalness);
  m.normalNode = screenBump(grit.add(brush.mul(0.6)).mul(0.058), 1);
}

export function glaze(m: Surface, { graze, run, plane }: Coat) {
  const lip = joint(plane.x.div(1.8), 0.009);
  const sheen = vec3(0.048, 0.077, 0.12).mul(graze.mul(1.85).add(0.12));
  m.emissiveNode = emission(m).add(sheen.mul(lip.oneMinus()));
  shade(m, run.mul(0.16).add(1).sub(lip.mul(0.26)));
}

export function sheeting(m: Surface, { plane, run, grit }: Coat) {
  const ribs = joint(plane.x.mul(4), 0.067);
  const lap = joint(plane.x.div(1.5), 0.009);
  const tone = run.mul(0.29).add(grit.mul(0.26)).add(0.98);
  const folds = ribs.mul(0.12).add(lap.mul(0.22));
  shade(m, tone.sub(folds));
  m.normalNode = screenBump(folds.mul(0.43).add(grit.mul(0.024)), 1);
}

type Colour = THREE.Node<"vec3">;

function roll(value: Value, salt: number) {
  return fract(sin(value.mul(91.7).add(salt)).mul(4375.85));
}

function piece() {
  const mark = uv(1).y;
  const seed = fract(mark);
  const level = floor(mark);
  const only = (n: number) => smoothstep(0.6, 0.4, level.sub(n).abs());
  return {
    seed,
    sand: only(0),
    street: only(1),
    dust: only(2),
    damp: only(3),
  };
}

type Piece = ReturnType<typeof piece>;

function dirtOf({ sand, street, dust, damp }: Piece): Colour {
  return vec3(0.43, 0.305, 0.185)
    .mul(sand)
    .add(vec3(0.085, 0.082, 0.077).mul(street))
    .add(vec3(0.33, 0.27, 0.185).mul(dust))
    .add(vec3(0.088, 0.071, 0.047).mul(damp));
}

function lit(m: Surface, colour: Colour, share = 0.2) {
  m.colorNode = colour;
  m.emissiveNode = emission(m).add(colour.mul(cityGlow.mul(share)));
}

function detail(at: THREE.Node<"vec2">, from: number, to: number) {
  return smoothstep(to, from, fwidth(at.y).max(fwidth(at.x)));
}

function cloud(at: THREE.Node<"vec2">) {
  return mx_noise_float(at).mul(0.62).add(0.5).clamp(0, 1);
}

export function castConcrete(m: Surface, { grain }: Coat) {
  const p = piece();
  const face = uv().x;
  const v = uv().y;
  const below = uv(1).x;
  const side = uv(2).x;
  const run = face.mul(side);
  const flat = step(1.8, side);
  const tall = flat.oneMinus();
  const at = vec2(run.add(p.seed.mul(37)), v.add(p.seed.mul(11)));
  const broad = cloud(at.mul(vec2(1.7, 0.9)));
  const film = cloud(vec2(at.x.mul(6.5), at.y.mul(0.24)));
  const fine = grain(at.mul(1.9));
  const pits = grain(at.mul(vec2(3.7, 3.1)).add(0.37));
  const drawn = grain(vec2(at.x.mul(1.35), at.y.mul(0.075)));
  const lift = v.add(p.seed.mul(1.9)).div(2.35);
  const wander = broad.sub(0.5).mul(0.02);
  const pour = joint(lift.add(wander), 0.0035).mul(
    roll(floor(lift.add(0.5)).add(p.seed), 3.1)
      .mul(0.6)
      .add(0.4),
  );
  const batch = roll(floor(lift).add(p.seed.mul(7)), 1.7).sub(0.5);
  const inFace = fract(face);
  const corner = inFace.min(inFace.oneMinus()).mul(side);
  const close = detail(at, 0.002, 0.009);
  const airy = p.damp.mul(0.05);
  const hole = smoothstep(float(0.71).sub(airy), float(0.77).sub(airy), pits.r)
    .mul(smoothstep(0.35, 0.55, broad))
    .mul(close);
  const broken = smoothstep(
    0.42,
    0.7,
    uv(2).y.mul(tall).add(fine.g.sub(0.5).mul(0.7)),
  ).mul(smoothstep(0.05, 0.022, corner.add(fine.r.sub(0.5).mul(0.045))));
  const stones = mix(
    vec3(0.21, 0.207, 0.2),
    vec3(0.5, 0.488, 0.465),
    smoothstep(0.44, 0.56, pits.b),
  );
  const mendFace = floor(roll(p.seed, 8.3).mul(4));
  const mendAt = vec2(
    inFace.sub(roll(p.seed, 9.7).mul(0.5).add(0.25)).mul(side),
    v.sub(roll(p.seed, 12.1).mul(2.2).add(0.7)),
  )
    .abs()
    .sub(vec2(roll(p.seed, 14.9).mul(0.09).add(0.07), 0.16))
    .add(fine.r.sub(0.5).mul(0.025));
  const mendGap = mendAt.x.max(mendAt.y);
  const mended = step(0.52, roll(p.seed, 16.3))
    .mul(step(floor(face.add(0.0001)).sub(mendFace).abs(), 0.5))
    .mul(tall);
  const mend = smoothstep(0.006, -0.006, mendGap).mul(mended);
  const mendEdge = smoothstep(0.014, 0.002, mendGap.abs()).mul(mended);
  const board = run.div(0.155).add(p.seed.mul(3));
  const course = floor(lift);
  const plank = roll(floor(board.add(course.mul(0.37))), 6.7).sub(0.5);
  const form = joint(board.add(course.mul(0.37)).add(0.5), 0.035)
    .mul(roll(floor(board), 9.1).mul(0.7).add(0.3))
    .mul(p.damp)
    .mul(tall);
  const wet = smoothstep(0.5, 0.72, film.add(drawn.g.sub(0.5).mul(0.7)))
    .mul(smoothstep(p.seed.mul(3.4).add(1.4), 0, below))
    .mul(tall);
  const patch = cloud(vec2(run.mul(0.31).add(p.seed.mul(53)), p.seed.mul(17)));
  const leak = smoothstep(0.6, 0.78, patch)
    .mul(film.mul(0.5).add(0.5))
    .mul(p.damp.mul(0.5).add(0.5))
    .mul(flat);
  const lime = smoothstep(0.36, 0.24, patch).mul(film).mul(flat);
  const ends = smoothstep(0.05, 0.012, run.min(side.sub(run))).mul(flat);
  const tail = smoothstep(0.5, 0.3, film).mul(
    smoothstep(1.9, 0.1, fract(lift.oneMinus()).mul(2.35)).mul(
      smoothstep(0, 0.09, fract(lift.oneMinus())),
    ),
  );
  const seep = smoothstep(0.42, 0.56, film.add(drawn.r.sub(0.5).mul(0.8)))
    .mul(smoothstep(p.seed.mul(6).add(12), 0.4, below))
    .mul(p.damp)
    .mul(tall);
  const rising = smoothstep(
    broad.mul(2.3).add(film.mul(1.1)).add(0.7),
    0.05,
    v,
  ).mul(p.damp);
  const splash = smoothstep(
    fine.g.mul(0.36).add(broad.mul(0.75)).add(0.08),
    0,
    v.sub(0.04),
  );
  const shaded = roll(floor(face.add(0.001)).add(p.seed), 5.3);
  const moss = smoothstep(0.45, 0.72, broad.add(fine.r.sub(0.5).mul(0.7)))
    .mul(smoothstep(1.7, 0.1, v))
    .mul(p.damp)
    .mul(smoothstep(0.25, 0.7, shaded));
  const worn = smoothstep(0.036, 0.008, corner.add(fine.g.sub(0.5).mul(0.028)));
  const tone = p.seed
    .sub(0.5)
    .mul(tall.mul(0.1).add(0.2))
    .add(batch.mul(tall.mul(0.07).add(0.07)))
    .add(broad.sub(0.5).mul(tall.mul(0.24).add(0.18)))
    .add(fine.r.sub(0.5).mul(0.22))
    .add(film.sub(0.5).mul(tall.mul(0.11).add(0.03)))
    .add(plank.mul(p.damp).mul(tall).mul(0.3))
    .add(broad.sub(0.5).mul(p.damp).mul(tall).mul(0.42))
    .add(1);
  const base = mix(
    mix(vec3(0.4, 0.39, 0.365), vec3(0.47, 0.435, 0.375), p.sand.add(p.dust)),
    vec3(0.148, 0.162, 0.169),
    p.damp,
  );
  const clean = base
    .mul(tone)
    .mul(worn.mul(0.13).add(1))
    .mul(pour.mul(0.32).oneMinus())
    .mul(hole.mul(0.5).oneMinus())
    .mul(wet.mul(p.damp.mul(0.12).add(0.4)).oneMinus())
    .mul(tail.mul(tall).mul(0.08).oneMinus())
    .mul(form.mul(0.3).oneMinus())
    .mul(seep.mul(0.56).oneMinus())
    .mul(leak.mul(0.34).oneMinus())
    .mul(lime.mul(0.16).add(1))
    .mul(ends.mul(0.45).oneMinus())
    .mul(mendEdge.mul(0.3).oneMinus())
    .mul(mend.mul(roll(p.seed, 18.1).sub(0.35).mul(0.42)).add(1));
  const exposed = mix(
    clean,
    stones.mul(p.damp.mul(-0.5).add(1)),
    broken.mul(0.9),
  );
  const greened = mix(exposed, vec3(0.05, 0.072, 0.036), rising.mul(0.88));
  const soiled = mix(greened, dirtOf(p), splash.mul(p.damp.mul(-0.5).add(0.8)));
  lit(m, mix(soiled, vec3(0.09, 0.105, 0.047), moss.mul(0.62)));
  m.roughnessNode = fine.r.mul(0.12).add(0.83).sub(wet.mul(0.1));
  m.normalNode = screenBump(
    fine.r
      .mul(0.0011)
      .sub(hole.mul(0.0024))
      .sub(pour.mul(0.0032))
      .sub(broken.mul(pits.b.mul(0.006).add(0.003)))
      .add(form.mul(0.0018))
      .mul(close)
      .add(broad.mul(0.003)),
    1,
  );
}

export function steelwork(m: Surface, { grain, graze }: Coat) {
  const p = piece();
  const near = uv().y;
  const kind = uv(2).y;
  const painted = smoothstep(2.4, 2.6, kind).mul(smoothstep(3.6, 3.4, kind));
  const rubber = smoothstep(3.4, 3.6, kind);
  const fitting = smoothstep(1.4, 1.6, kind).mul(painted.oneMinus());
  const bolted = smoothstep(0.4, 0.6, kind).mul(smoothstep(1.6, 1.4, kind));
  const at = vec2(uv().x.add(p.seed.mul(23)), near.add(p.seed.mul(17)));
  const broad = grain(at.div(vec2(1.4, 2.6)));
  const fine = grain(at.mul(2.6));
  const drawn = grain(vec2(at.x.mul(2.2), at.y.mul(0.13)));
  const tip = near.min(uv(1).x);
  const top = smoothstep(0.55, 0.85, normalLocal.y);
  const climate = p.damp
    .mul(1)
    .add(p.dust.mul(0.5))
    .add(p.street.mul(0.45))
    .add(p.sand.mul(0.24));
  const bite = fine.g.sub(0.5).mul(1.3).add(broad.r).add(p.seed.mul(0.22));
  const joints = smoothstep(0.17, 0.01, tip)
    .mul(fitting.mul(0.75).oneMinus())
    .max(bolted.mul(0.42));
  const rust = smoothstep(0.86, 1.18, bite.add(joints.mul(0.5)))
    .mul(climate)
    .mul(joints)
    .mul(smoothstep(0.15, 0.95, roll(p.seed, 6.1)).mul(0.85).add(0.15));
  const bleed = smoothstep(0.62, 0.8, drawn.g)
    .mul(smoothstep(0.8, 0.12, uv(1).x))
    .mul(climate)
    .mul(0.3);
  const spangle = broad.r
    .sub(0.5)
    .mul(0.34)
    .add(fine.g.sub(0.5).mul(0.24))
    .add(p.seed.sub(0.5).mul(0.26));
  const zinc = mix(
    vec3(0.36, 0.375, 0.385),
    vec3(0.43, 0.435, 0.425),
    roll(p.seed, 2.9),
  );
  const grey = mix(zinc, vec3(0.46, 0.465, 0.45), fitting);
  const film = drawn.r.sub(0.5).mul(0.3).add(1);
  const coat = mix(
    grey.mul(spangle.add(1)),
    vec3(0.71, 0.69, 0.64).mul(spangle.mul(0.42).add(1)),
    painted,
  ).mul(film);
  const rusty = mix(vec3(0.165, 0.082, 0.043), vec3(0.1, 0.056, 0.034), fine.r);
  const splash = smoothstep(fine.g.mul(0.3).add(0.12), 0, near)
    .mul(normalLocal.y.abs().oneMinus())
    .mul(0.32)
    .mul(bolted.oneMinus());
  const settled = top.mul(fine.r.mul(0.5).add(0.25));
  const dusty = mix(coat, dirtOf(p), splash.max(settled.mul(0.7)));
  const aged = mix(dusty, rusty, rust.max(bleed).min(0.92));
  lit(m, mix(aged, vec3(0.022, 0.022, 0.023), rubber.mul(0.92)));
  const matt = rust.max(settled).max(splash).min(1);
  m.roughnessNode = mix(
    fine.r.mul(0.2).add(0.42).add(p.seed.mul(0.12)),
    float(0.9),
    matt,
  );
  m.metalnessNode = mix(
    float(0.38),
    float(0.02),
    matt.max(fitting).max(painted),
  );
  m.emissiveNode = emission(m).add(coat.mul(graze).mul(cityGlow).mul(0.05));
}

export function padding(m: Surface, { grain }: Coat) {
  const p = piece();
  const v = uv().y;
  const kind = uv(2).y;
  const timber = smoothstep(1.4, 1.6, kind);
  const grout = smoothstep(0.4, 0.6, kind).mul(timber.oneMinus());
  const flat = step(0.7, normalLocal.y);
  const shift = p.seed.mul(29);
  const at = mix(vec2(uv().x, v), positionLocal.xz, flat).add(shift);
  const broad = grain(at.mul(0.55));
  const fine = grain(at.mul(2.3));
  const boards = grain(at.mul(vec2(0.35, 4.6)));
  const splash = smoothstep(fine.g.mul(0.16).add(broad.g.mul(0.2)), 0, v);
  const pooled = smoothstep(0.42, 0.7, broad.g).mul(flat);
  const edge = smoothstep(0.05, 0.01, uv(1).x).mul(flat.oneMinus());
  const moss = smoothstep(0.45, 0.68, broad.r.add(fine.g.sub(0.5).mul(0.7)))
    .mul(p.damp)
    .mul(mix(smoothstep(0.32, 0.05, v), float(0.55), flat));
  const tone = broad.r
    .sub(0.5)
    .mul(0.5)
    .add(fine.r.sub(0.5).mul(0.3))
    .add(p.seed.sub(0.5).mul(0.34))
    .add(1);
  const cement = mix(
    mix(vec3(0.38, 0.365, 0.335), vec3(0.45, 0.41, 0.34), p.sand.add(p.dust)),
    vec3(0.212, 0.22, 0.208),
    p.damp,
  );
  const wood = mix(
    vec3(0.27, 0.2, 0.125),
    vec3(0.2, 0.178, 0.15),
    roll(p.seed, 7.7),
  ).mul(boards.r.mul(0.7).add(0.6));
  const raw = mix(
    mix(cement, vec3(0.42, 0.415, 0.395), grout.mul(0.6)),
    wood,
    timber,
  );
  const stained = raw
    .mul(tone)
    .mul(pooled.mul(0.24).oneMinus())
    .mul(edge.mul(0.1).add(1));
  const soiled = mix(
    stained,
    dirtOf(p),
    splash.mul(0.8).max(flat.mul(fine.g).mul(0.42)),
  );
  lit(m, mix(soiled, vec3(0.085, 0.105, 0.042), moss.mul(0.62)));
  m.roughnessNode = float(0.93);
  const close = detail(at, 0.002, 0.01);
  m.normalNode = screenBump(
    fine.r.mul(0.0028).add(broad.r.mul(0.004)).mul(close),
    1,
  );
}

export function earthRing(m: Surface, { grain }: Coat) {
  const p = piece();
  const out = uv().x;
  const strength = uv(2).x;
  const drip = uv(2).y;
  const at = positionWorld.xy;
  const broad = grain(at.mul(0.31));
  const fine = grain(at.mul(1.7));
  const speck = grain(at.mul(5.3));
  const ragged = broad.r.sub(0.5).mul(1.1).add(fine.g.sub(0.5).mul(0.8));
  const cover = smoothstep(0.02, 0.62, out.oneMinus().add(ragged.mul(0.62)))
    .mul(smoothstep(1, 0.72, out))
    .mul(mix(float(1), smoothstep(0.3, 0.55, broad.g), drip.mul(0.75)));
  const pebble = smoothstep(0.62, 0.74, speck.r).mul(detail(at, 0.003, 0.012));
  const earth = dirtOf(p)
    .mul(fine.r.sub(0.5).mul(0.6).add(broad.g.sub(0.5).mul(0.6)).add(1))
    .mul(pebble.mul(0.55).add(1))
    .mul(drip.mul(p.sand.mul(-0.12).add(-0.1)).add(1));
  lit(m, earth, 0.02);
  const heavy = p.street.mul(-0.42).add(0.94);
  const packed = smoothstep(0.46, 0.2, out.add(ragged.mul(0.12)))
    .mul(drip.oneMinus())
    .mul(p.street.mul(-0.4).add(1));
  m.opacityNode = cover.mul(strength).mul(heavy).max(packed).clamp(0, 1);
  m.roughnessNode = float(0.97);
  m.normalNode = screenBump(
    fine.r
      .mul(0.008)
      .add(pebble.mul(0.004))
      .mul(detail(at, 0.004, 0.02)),
    1,
  );
  m.transparent = true;
  m.depthWrite = false;
  m.polygonOffset = true;
  m.polygonOffsetFactor = 2;
  m.polygonOffsetUnits = 8;
}

export function bladeTufts(m: Surface) {
  const p = piece();
  const tint = uv(2).x;
  const rise = uv().x;
  const live = mix(vec3(0.17, 0.3, 0.06), vec3(0.3, 0.38, 0.11), tint);
  const straw = mix(vec3(0.44, 0.36, 0.17), vec3(0.3, 0.3, 0.12), tint);
  const colour = mix(live, straw, p.dust.max(smoothstep(0.86, 0.95, tint)));
  lit(m, colour.mul(rise.mul(0.75).add(0.45)), 0.1);
  m.roughnessNode = float(0.85);
  m.normalNode = transformNormalToView(vec3(0, 1, 0));
  const far = positionWorld.sub(cameraPosition).length();
  const kept = smoothstep(62, 30, far);
  m.positionNode = positionLocal.sub(
    vec3(0, uv().y.mul(kept.oneMinus()).add(kept.oneMinus().mul(0.02)), 0),
  );
}

export function decking(m: Surface, coat: Coat) {
  const { plane, grit, grain } = coat;
  const at = uv();
  const swept = step(0.001, at.x.abs().add(at.y.abs()));
  const sheet = mix(plane, at, swept);
  const bay = sheet.div(vec2(2.4, 1.5));
  const cell = floor(bay);
  const mark = roll(cell.x.add(cell.y.mul(17.3)), 4.1);
  const patch = mark.sub(0.5).mul(0.11);
  const down = fract(bay.y);
  const drawn = grain(vec2(sheet.x.mul(0.9), sheet.y.mul(0.11)));
  const stain = smoothstep(0.55, 0.74, drawn.g)
    .mul(smoothstep(0.95, 0.1, down))
    .mul(step(0.38, roll(mark, 8.3)));
  const rim = smoothstep(0.05, 0.004, fract(bay.x).min(fract(bay.x).oneMinus()))
    .mul(smoothstep(0.12, 0.02, fwidth(bay.x)))
    .mul(drawn.r);
  const lines = joint(bay.x, 0.004).max(joint(bay.y, 0.006));
  const damp = cloud(sheet.mul(vec2(0.31, 0.47))).sub(0.5);
  const upright = normalLocal.y.abs().oneMinus();
  shade(
    m,
    patch
      .add(1)
      .add(grit.mul(0.3))
      .add(damp.mul(0.28))
      .sub(stain.mul(upright.mul(0.08).add(0.24)))
      .sub(rim.mul(0.2))
      .sub(lines.mul(0.3))
      .max(0.2),
  );
  m.roughnessNode = stain.mul(-0.1).add(0.88);
  m.normalNode = screenBump(grit.mul(0.05).sub(lines.mul(0.18)), 1);
}

const plainSource = {
  "track stand column": [0.42, 0.9, 0],
  "track stand steelwork": [0.42, 0.5, 0.38],
  "track stand pads": [0.42, 0.93, 0],
  "track stand soil": [0.2, 0.97, 0],
  "track stand grass": [0.15, 0.9, 0],
};

export function structureSources(): Record<string, THREE.MeshStandardMaterial> {
  return Object.fromEntries(
    Object.entries(plainSource).map(
      ([name, [tone = 0, roughness, metalness]]) => [
        name,
        new THREE.MeshStandardMaterial({
          name,
          color: new THREE.Color(tone, tone, tone),
          roughness: roughness ?? 1,
          metalness: metalness ?? 0,
        }),
      ],
    ),
  );
}
