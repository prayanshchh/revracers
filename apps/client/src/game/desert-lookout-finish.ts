import * as THREE from "three/webgpu";
import {
  atan,
  attribute,
  float,
  floor,
  fract,
  fwidth,
  mix,
  normalLocal,
  normalView,
  positionLocal,
  positionViewDirection,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { kinds } from "./desert-lookout-kit.ts";
import { chance, levels } from "./desert-lookout-plan.ts";
import { type Branch, twigsOf, webOf } from "./desert-lookout-web.ts";
import {
  type Colour,
  type Pair,
  panelled,
  rolls,
  type Value,
  weatherAt,
} from "./facade-life.ts";
import { dampness } from "./finish-coat.ts";
import { company, gallery } from "./gallery-glass.ts";
import { skyIrradiance, SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

const course = 0.31;
const blockLong = 1.05;
const slabLong = 2.4;
const slabTall = 0.65;
const washLevel = 0.42;
const slotRise = 0.62;
const slotPitch = 2.5;
const slotFrom = 1.2;
const slotTo = 3.7;
const slotRuns = [
  [58.5, 86.3],
  [98.4, 113.7],
] as const;
const sand = [0.41, 0.33, 0.225] as const;
const lampGrid = 2.4;
const guestWide = 0.86;
const laceSize = 1024;
const panelWide = 2.05;
const runWide = 0.37;
const plinthAt = [-161.7, -421.6] as const;
const webEnd = 29.4;
const roofEnd = 24;
const gardenFrom = [-146.5, -388] as const;
const gardenSide = [0.931, -0.364] as const;
const gardenLong = 131;
const gardenBow = 40;
const gardenDim = 0.84;
const shadeNear = [0.47, 0.39, 0.26] as const;
const shadeDeep = [0.145, 0.14, 0.14] as const;
const terraceEdge = [30, 45] as const;

export function only(kind: Value, wanted: number): Value {
  return step(kind.sub(wanted).abs(), 0.5);
}

function behindBank(): Value {
  const from = positionLocal.xz.sub(vec2(...gardenFrom));
  const along = from.dot(vec2(-gardenSide[1], gardenSide[0])).div(gardenLong);
  const bow = along.mul(along.oneMinus()).mul(gardenBow);
  return from.dot(vec2(...gardenSide)).add(bow);
}

function sheltered(): Value {
  const out = positionLocal.xz.sub(vec2(...plinthAt)).length();
  return smoothstep(0, 4.5, behindBank()).mul(smoothstep(...terraceEdge, out));
}

function bankShade(): Colour {
  const left = mix(
    vec3(...shadeNear),
    vec3(...shadeDeep),
    smoothstep(5, 20, behindBank()),
  );
  const low = smoothstep(11, 6.5, positionLocal.y);
  return mix(vec3(1), left, sheltered().mul(low).mul(cityGlow));
}

function unlit(lit: Value): Value {
  const out = positionLocal.xz.sub(vec2(...plinthAt)).length();
  const web = step(levels.canopy + 0.1, positionLocal.y);
  const end = mix(float(roofEnd), float(webEnd), web);
  return step(levels.roof - 0.1, positionLocal.y)
    .mul(smoothstep(end, end.sub(2), out))
    .mul(0.84)
    .max(lit.mul(web.mul(0.3).add(0.55)))
    .mul(cityGlow)
    .oneMinus();
}

export function floodwash(): Value {
  const height = positionLocal.y;
  const side = normalLocal.x.mul(-0.8).sub(normalLocal.z.mul(0.6));
  return mix(float(0.15), float(1), smoothstep(-0.95, 0.3, side))
    .mul(normalLocal.y.abs().mul(-0.6).add(1))
    .mul(height.max(0).mul(-0.029).add(1))
    .mul(mix(float(1), float(0.35), smoothstep(14.5, 19, height)))
    .mul(smoothstep(22.2, 21.4, height))
    .mul(cityGlow)
    .mul(washLevel);
}

function seam(gap: Value, soft: Value, half: number): Value {
  return smoothstep(soft.add(half), soft.mul(0.25).add(half * 0.4), gap).mul(
    float(half * 2.2)
      .div(soft.add(half))
      .min(1),
  );
}

function coursed(at: Pair): Colour {
  const soft = fwidth(at.x).max(fwidth(at.y));
  const row = floor(at.y.div(course));
  const bond = rolls(vec2(row, 3.1));
  const spot = at.x.div(blockLong).add(bond.x);
  const own = rolls(vec2(floor(spot), row)).toVar();
  const bed = seam(fract(at.y.div(course)).mul(course), soft, 0.016);
  const head = seam(fract(spot).mul(blockLong), soft, 0.006).mul(0.5);
  const vein = weatherAt(vec2(at.x.mul(0.041), at.y.mul(0.46)).add(own.xy));
  const soil = weatherAt(at.mul(vec2(0.037, 0.019))).toVar();
  const drip = smoothstep(0.5, 0.85, soil.g)
    .mul(at.y.sub(levels.deck).mul(0.42).exp().min(1))
    .mul(0.34);
  const splash = at.y.mul(-1.15).exp().mul(soil.a.mul(0.6).add(0.4));
  const pillar = at.x.div(slotPitch);
  const which = rolls(vec2(floor(pillar), 17.3));
  const lift = at.y.div(slotRise).add(step(0.5, fract(pillar.mul(0.5))).div(2));
  const patch = slotRuns
    .map(([from, to]) => step(from, at.x).mul(step(at.x, to)))
    .reduce((all, run) => all.add(run));
  const slot = smoothstep(0.045, 0.075, fract(lift).mul(slotRise))
    .mul(smoothstep(0.215, 0.185, fract(lift).mul(slotRise)))
    .mul(step(fract(pillar), which.x.mul(0.1).add(0.62)))
    .mul(step(slotFrom, at.y))
    .mul(step(at.y, slotTo))
    .mul(patch)
    .mul(smoothstep(0.3, 0.1, soft));
  const stone = mix(vec3(0.62, 0.565, 0.475), vec3(0.54, 0.475, 0.385), own.y)
    .mul(own.z.mul(0.15).add(0.92))
    .mul(vein.r.mul(0.24).add(0.88))
    .mul(soil.r.mul(0.2).add(0.9));
  return mix(stone, vec3(...sand), splash.mul(0.6).clamp(0, 0.6))
    .mul(drip.oneMinus())
    .mul(bed.max(head).mul(0.46).oneMinus())
    .mul(slot.mul(0.6).oneMinus());
}

export function banded(at: Pair): Colour {
  const soft = fwidth(at.x).max(fwidth(at.y));
  const row = floor(at.y.div(slabTall));
  const spot = vec2(at.x.div(slabLong).add(row.mul(0.5)), at.y.div(slabTall));
  const own = rolls(floor(spot).add(vec2(8.1, 2.7))).toVar();
  const inside = fract(spot).mul(vec2(slabLong, slabTall));
  const joint = seam(inside.x.min(inside.y), soft, 0.007);
  const grain = weatherAt(vec2(at.x.mul(0.023), at.y.mul(0.57)).add(own.zw));
  const soil = weatherAt(at.mul(vec2(0.061, 0.021))).toVar();
  const top = at.y.sub(levels.parapet).mul(1.6).exp().min(1);
  const streak = smoothstep(0.44, 0.8, soil.g).mul(top.mul(0.24).add(0.08));
  return mix(vec3(0.65, 0.585, 0.5), vec3(0.6, 0.525, 0.435), own.y)
    .mul(own.x.mul(0.07).add(0.96))
    .mul(grain.r.mul(0.24).add(0.88))
    .mul(joint.mul(0.42).oneMinus())
    .mul(streak.oneMinus())
    .mul(soil.a.mul(0.14).add(0.93));
}

export function paved(at: Pair, tint: Colour, worn: Value): Colour {
  const tile = panelled(at, 1.2, 1.2, float(0));
  const tone = mix(tile.tone, float(1), worn.mul(0.72));
  const soil = weatherAt(at.mul(0.057));
  const grit = weatherAt(at.mul(0.47));
  const drift = smoothstep(0.35, 0.95, soil.a.mul(0.65).add(grit.r.mul(0.4)));
  return mix(tint.mul(tone), vec3(...sand), drift.mul(0.5));
}

export function sheeted(tint: Colour, kind: Value, at: Pair): Colour {
  const lit = only(kind, kinds.lit);
  const dust = weatherAt(positionLocal.xz.mul(0.19).add(positionLocal.y));
  const top = smoothstep(0.6, 0.9, normalLocal.y)
    .mul(dust.a.mul(0.5))
    .mul(only(kind, kinds.road).mul(0.88).oneMinus());
  const along = fract(at.x.div(panelWide)).mul(panelWide);
  const joint = seam(along, fwidth(at.x), 0.012).mul(0.5);
  const run = at.x.div(runWide);
  const grime = smoothstep(0.55, 1, rolls(vec2(floor(run), 5.3)).x)
    .mul(smoothstep(0.5, 0.1, fract(run).sub(0.5).abs()))
    .mul(at.y.clamp(0, 1).mul(0.21).add(0.09));
  return mix(tint.mul(dust.r.mul(0.2).add(0.88)), vec3(...sand), top).mul(
    joint.max(grime).mul(step(normalLocal.y.abs(), 0.5)).mul(lit).oneMinus(),
  );
}

export function gleaming(tint: Colour, lit: Value): Colour {
  const strip = uv()
    .y.max(0)
    .mul(-2.4)
    .exp()
    .mul(step(normalLocal.y, 0.9))
    .mul(vec3(1, 0.5, 0.13));
  return tint.mul(uv(1).y).mul(mix(vec3(1), strip, lit));
}

export function lookoutFinish(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout walls";
  const tint = attribute<"vec3">("tint", "vec3");
  const kind = uv(1).x;
  const at = uv();
  const plinth = only(kind, kinds.plinth);
  const slab = only(kind, kinds.slab);
  const paving = only(kind, kinds.paving);
  const ground = only(kind, kinds.floor).add(paving);
  const lit = only(kind, kinds.lit);
  const soffit = only(kind, kinds.soffit);
  const water = only(kind, kinds.water);
  const plain = sheeted(tint, kind, at);
  const wet = dampness.mul(normalLocal.y.mul(0.5).add(0.5)).toVar();
  const face = mix(
    mix(mix(plain, coursed(at), plinth), banded(at).mul(tint), slab),
    paved(at, tint, paving),
    ground,
  )
    .mul(wet.mul(0.36).oneMinus())
    .mul(mix(bankShade(), vec3(1), slab))
    .mul(unlit(lit))
    .mul(water.oneMinus())
    .add(tint.mul(water))
    .toVar();
  const shade = slab
    .mul(step(levels.deck + 0.05, positionLocal.y))
    .mul(step(positionLocal.y, levels.ceiling - 0.05))
    .mul(-0.66)
    .add(1);
  const spot = fract(at.div(lampGrid)).sub(0.5).mul(lampGrid);
  const own = rolls(floor(at.div(lampGrid)));
  const lamp = smoothstep(0.17, 0.09, spot.length()).mul(step(0.08, own.x));
  const pool = spot.length().mul(-1.7).exp().mul(own.x.mul(0.5).add(0.5));
  material.colorNode = face;
  material.roughnessNode = mix(
    float(0.74).sub(ground.mul(0.2)),
    float(0.24),
    wet,
  ).sub(water.mul(0.16));
  material.emissiveNode = gleaming(tint, lit)
    .add(
      vec3(1, 0.72, 0.42)
        .mul(lamp.mul(2.6).add(pool.mul(0.16)).add(0.025))
        .mul(soffit),
    )
    .mul(cityGlow)
    .add(
      face
        .mul(floodwash())
        .mul(sheltered().mul(gardenDim).oneMinus())
        .mul(soffit.oneMinus())
        .mul(lit.mul(0.62).oneMinus())
        .mul(shade),
    );
  return material;
}

export function lookoutGlass(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout panes";
  const lounge = step(2.5, uv().y);
  const storey = mix(
    float(levels.head - levels.sill),
    float(levels.ceiling - levels.deck),
    lounge,
  );
  const rooms = gallery({
    s: uv().x,
    h: uv().y.mul(storey),
    storey,
    mullion: mix(float(3.1), float(1.9), lounge),
    unit: 3,
    low: 0.012,
    high: 0.985,
    glass: [0.013, 0.03, 0.036],
    frame: [0.05, 0.053, 0.056],
    band: [0.06, 0.062, 0.064],
    warmth: 0.75,
    lit: 0.55,
  });
  material.colorNode = rooms.colour;
  material.roughnessNode = rooms.rough;
  material.normalNode = rooms.normal;
  const graze = normalView.dot(positionViewDirection).abs().oneMinus();
  const mirrored = skyIrradiance(float(0.55))
    .mul(vec3(0.27, 0.32, 0.33))
    .mul(graze.pow(4).mul(0.7).add(0.13))
    .mul(rooms.band.oneMinus().max(0));
  material.emissiveNode = rooms.light
    .mul(lounge.mul(0.44).add(0.1))
    .add(vec3(0.008, 0.015, 0.018))
    .mul(cityGlow)
    .add(mirrored.mul(cityGlow.oneMinus()));
  return material;
}

export function lookoutGuests(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout guests";
  const at = uv();
  const row = uv(1).x;
  const place = floor(at.x.div(guestWide));
  const who = rolls(vec2(place.add(3.3), row.mul(5.7)));
  const room = step(who.w, uv(1).y);
  const robe = mix(
    mix(vec3(0.05, 0.05, 0.06), vec3(0.17, 0.12, 0.1), step(0.4, who.x)),
    mix(vec3(0.1, 0.13, 0.2), vec3(0.72, 0.71, 0.68), step(0.78, who.x)),
    step(0.55, who.x),
  );
  const head = step(1.42, at.y);
  const skin = mix(vec3(0.36, 0.22, 0.15), robe, step(0.62, who.y));
  const low = step(at.y, 0.95).mul(step(who.x, 0.55));
  material.colorNode = mix(mix(robe, vec3(0.2, 0.165, 0.125), low), skin, head)
    .mul(who.z.mul(0.3).add(0.8))
    .toVar();
  material.roughnessNode = float(0.9);
  material.emissiveNode = material.colorNode.mul(floodwash());
  material.opacityNode = company(at.x, at.y, row, fwidth(at.x)).mul(room);
  material.alphaTest = 0.42;
  return material;
}

function twigs(ctx: CanvasRenderingContext2D, branch: Branch, i: number) {
  for (const { root, tip, seed } of twigsOf(branch, i)) {
    ctx.lineWidth = 0.2 + chance(seed + 0.8) * 0.32;
    ctx.strokeStyle = `rgb(${(150 + chance(seed + 0.9) * 90).toFixed()} 0 0)`;
    ctx.beginPath();
    ctx.moveTo(root.x, root.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
  }
}

function laceMap(radius: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = laceSize;
  canvas.height = laceSize;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.translate(laceSize / 2, laceSize / 2);
    ctx.scale(laceSize / 2 / radius, laceSize / 2 / radius);
    ctx.lineCap = "butt";
    webOf(radius).forEach((branch, i) => {
      twigs(ctx, branch, i);
    });
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = THREE.NoColorSpace;
  map.anisotropy = 8;
  return map;
}

export function lookoutLace(radius: number): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  material.name = "lookout lace";
  const cut = texture(laceMap(radius), uv());
  const soil = weatherAt(positionLocal.xz.mul(0.031));
  const steel = vec3(0.6, 0.53, 0.42)
    .mul(cut.r.div(cut.a.max(0.02)).min(1).mul(0.6).add(0.45))
    .mul(soil.a.mul(0.3).add(0.8));
  material.colorNode = steel.mul(cityGlow.mul(0.85).oneMinus());
  material.roughnessNode = float(0.7);
  material.normalNode = normalView;
  material.emissiveNode = steel
    .mul(vec3(1, 0.5, 0.16))
    .mul(soil.r.mul(0.09).add(0.05))
    .mul(cityGlow);
  material.opacityNode = cut.a;
  return material;
}

export function lookoutGarden(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout garden";
  const at = positionLocal.xz;
  const clump = uv().x;
  const broad = weatherAt(at.mul(0.027)).toVar();
  const fine = weatherAt(at.mul(0.31)).toVar();
  const leaf = weatherAt(at.mul(1.7)).toVar();
  const near = smoothstep(0.5, 0.1, fwidth(at.x).max(fwidth(at.y)));
  const cover = smoothstep(
    0.08,
    0.3,
    clump.add(broad.r.mul(0.5)).add(fine.g.mul(0.3)).sub(0.34),
  ).mul(uv().y);
  const green = mix(
    vec3(0.062, 0.078, 0.036),
    vec3(0.135, 0.142, 0.072),
    fine.a,
  )
    .mul(mix(float(1), leaf.r.mul(1.1).add(0.45), near))
    .mul(clump.mul(0.75).add(0.55));
  const soil = vec3(0.25, 0.18, 0.115).mul(leaf.a.mul(0.35).add(0.75));
  const low = smoothstep(1.2, 0.7, positionLocal.y);
  const petals = step(0.68, leaf.g).mul(low).mul(near).mul(cover);
  const bloom = mix(vec3(0.62, 0.55, 0.5), vec3(0.5, 0.16, 0.24), fine.b);
  const face = mix(mix(soil, green, cover), bloom, petals.mul(0.7))
    .mul(bankShade())
    .toVar();
  material.colorNode = face;
  material.emissiveNode = face.mul(floodwash()).mul(1.6);
  material.roughnessNode = float(0.95);
  return material;
}

export function lookoutFlare(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  material.name = "lookout flare";
  keepMirrorMask(material, true);
  const at = uv().sub(0.5).mul(2);
  const far = at.length();
  const turn = atan(at.y, at.x);
  const ray = turn.mul(3).add(0.5).cos().abs().pow(38);
  const glare = far
    .mul(far)
    .mul(-210)
    .exp()
    .mul(3)
    .add(far.mul(-5.6).exp().mul(0.34))
    .add(far.mul(-4.2).exp().mul(ray).mul(0.62));
  material.colorNode = vec3(0.94, 0.96, 1)
    .mul(glare)
    .mul(smoothstep(1, 0.55, far))
    .mul(cityGlow);
  return material;
}

export function lookoutScreen(): THREE.MeshBasicNodeMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 592;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const fill = ctx.createLinearGradient(0, 0, 1024, 592);
    fill.addColorStop(0, "#5a0d2c");
    fill.addColorStop(0.6, "#8f1541");
    fill.addColorStop(1, "#2a1450");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 1024, 592);
    ctx.fillStyle = "#e9b04a";
    for (let i = 0; i < 9; i++) ctx.fillRect(64 + i * 34, 398, 20, 14 + i * 9);
    ctx.fillStyle = "#ffffff";
    ctx.font = "italic 900 148px Arial";
    ctx.fillText("REVRACERS", 60, 320, 904);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const cell = rolls(floor(uv().mul(vec2(15, 9))));
  material.colorNode = texture(map, uv())
    .rgb.mul(cell.x.mul(0.06).add(0.96))
    .mul(cityGlow.mul(0.75).add(0.55));
  return material;
}
