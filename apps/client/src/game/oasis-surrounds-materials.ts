import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  floor,
  fwidth,
  reflectVector,
  fract,
  mix,
  mx_noise_float,
  positionWorld,
  normalLocal,
  positionLocal,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { screenBump } from "./track-surface.ts";
import { lawnMaterial, lotMaterial, roadMaterial } from "./desert-ground.ts";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { lodger } from "./facade-life.ts";
import type { Colour, Value } from "./finish-coat.ts";
import {
  agedWall,
  type Climate,
  chanceOf,
  dampWall,
  desert,
  seam,
  stainMap,
  type Stains,
  type Wall,
  wallStains,
} from "./wall-wear.ts";
import { vehicleShade } from "./vehicle-paint.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

const storey = 3.9;
const bay = 3.4;
const wallLampEvery = 16;
const ribPitch = 0.9;
const raceTile = 6;
const yardTile = 5;
const slabSize = 6;
const tilePan = 0.23;
const tileCourse = 0.36;

function hash(value: THREE.Node<"float">) {
  return fract(sin(value.mul(12.9898)).mul(43758.5453));
}

function districtMaterial() {
  const material = new SkyLitMaterial();
  material.name = "oasis district";
  const tone = vec3(uv(1).x, uv(1).y, uv(2).x);
  const style = uv().x;
  const tower = step(1.95, style);
  const vertical = normalLocal.y.abs().oneMinus();
  const height = positionLocal.y.sub(uv().y);
  const storeys = height.div(3.9);
  const facade = positionLocal.x
    .mul(normalLocal.z)
    .sub(positionLocal.z.mul(normalLocal.x));
  const bayIndex = facade.div(float(5.7).sub(style.mul(1.34)));
  const cell = floor(bayIndex)
    .add(floor(storeys).mul(51.97))
    .add(style.mul(334.7));
  const roll = hash(cell);
  const x = fract(bayIndex).sub(0.5).abs(),
    y = fract(storeys).sub(0.5).abs();
  const manner = chanceOf(style, 5.3);
  const ribbon = tower.mul(step(0.62, manner));
  const wide = mix(
    float(0.17).add(manner.mul(0.12)).add(tower.mul(0.17)),
    float(0.485),
    ribbon,
  );
  const high = float(0.19)
    .add(chanceOf(style, 9.1).mul(0.08))
    .add(tower.mul(0.07).mul(ribbon.oneMinus()));
  const column = chanceOf(floor(bayIndex).add(style.mul(71.9)), 7.9);
  const glazed = step(mix(float(0.17), float(0.1), tower), column);
  const softU = fwidth(bayIndex).mul(0.57).clamp(0.017, 0.43);
  const softV = fwidth(storeys).mul(0.57).clamp(0.017, 0.41);
  const pane = smoothstep(wide.add(softU), wide.sub(softU), x)
    .mul(smoothstep(high.add(softV), high.sub(softV), y))
    .mul(vertical)
    .mul(glazed)
    .mul(step(0.99, style))
    .mul(step(0.1, height));
  const floorRoll = chanceOf(
    floor(storeys).add(style.mul(91.3)).add(uv().y),
    6.7,
  );
  const awake = step(tower.mul(0.24), floorRoll);
  const busy = chanceOf(style, 3.7).mul(0.32).add(0.3);
  const lit = smoothstep(busy, busy.add(0.4), roll)
    .mul(chanceOf(cell, 2.3).pow(2).mul(1.35).add(0.3))
    .mul(awake)
    .mul(pane);
  const weather = texture(
    stainMap(),
    vec2(facade.div(23).add(style.mul(5.1)), height.div(31)),
  );
  const drawn = step(0.6, chanceOf(cell, 8.1)).mul(
    step(chanceOf(cell, 4.9), fract(storeys)),
  );
  const shade = mix(
    vec3(0.038, 0.051, 0.066),
    vec3(0.099, 0.166, 0.205),
    tower,
  );
  const sill = mix(
    tone.mul(0.71),
    tone,
    smoothstep(0.02, 0.27, fract(storeys)).max(step(style, 0.01)),
  );
  const falloff = smoothstep(0.15, 9, height).mul(0.42).add(0.58);
  const garden = step(uv(2).y, -0.5);
  const lane = smoothstep(12, 13, uv().x.abs().max(uv().y.abs()));
  const porch = smoothstep(18, 0.5, uv().add(vec2(9, 11)).length());
  const pavement = mix(tone, vec3(0.092, 0.082, 0.077), lane);
  const plaster = sill.mul(
    weather.g
      .sub(0.5)
      .mul(0.42)
      .add(floorRoll.sub(0.5).mul(0.06))
      .add(1)
      .sub(weather.r.mul(0.24)),
  );
  const looked = mix(
    shade.mul(chanceOf(cell, 1.3).mul(0.9).add(0.55)),
    vec3(0.3, 0.285, 0.25),
    drawn.mul(0.55),
  );
  material.colorNode = mix(
    mix(plaster, looked, pane).mul(falloff.max(step(style, 0.01))),
    pavement,
    garden,
  );
  material.roughnessNode = float(0.85).sub(pane.mul(0.56));
  const white = mix(
    vec3(1, 0.575, 0.245),
    vec3(0.67, 0.824, 1),
    chanceOf(cell, 11.7).pow(2).mul(chanceOf(style, 6.1).mul(0.9).add(0.2)),
  );
  const street = mix(
    1,
    smoothstep(26, 1, height)
      .mul(0.85)
      .add(0.5)
      .mul(weather.g.mul(0.3).add(0.85)),
    step(0.99, style),
  );
  material.emissiveNode = tone
    .mul(uv(2).y.max(0))
    .mul(street)
    .add(white.mul(lit).mul(0.68))
    .add(vec3(0.38, 0.16, 0.065).mul(porch.mul(porch).add(0.034)).mul(garden))
    .mul(cityGlow);
  return material;
}

function openingIn(
  across: Value,
  rise: Value,
  half: Value,
  low: Value,
  spring: Value,
  arched: Value,
): Value {
  const soft = fwidth(across).max(fwidth(rise)).mul(0.6).max(0.004);
  const above = rise.sub(spring).max(0);
  const crown = above.mul(above).add(across.mul(across)).sqrt();
  const inside = mix(across.max(above.add(half)), crown, arched);
  const over = mix(
    smoothstep(soft, soft.negate(), rise.sub(spring)),
    float(1),
    arched,
  );
  return smoothstep(half.add(soft), half.sub(soft), mix(across, inside, arched))
    .mul(over)
    .mul(smoothstep(soft.negate(), soft, rise.sub(low)));
}

function shutterLeaves(
  across: Value,
  rise: Value,
  half: Value,
  low: Value,
  spring: Value,
  own: Value,
): { cover: Value; paint: Colour } {
  const leaf = half.mul(0.94);
  const middle = half.add(0.06).add(leaf.mul(0.5));
  const cover = openingIn(
    abs(across.sub(middle)),
    rise,
    leaf.mul(0.5),
    low.sub(0.04),
    spring.add(0.03),
    float(0),
  );
  const slats = seam(rise.div(0.09), float(0.16)).mul(0.34);
  const stiles = smoothstep(
    0.06,
    0.045,
    leaf.mul(0.5).sub(abs(across.sub(middle))),
  );
  const hue = mix(
    vec3(0.055, 0.105, 0.068),
    vec3(0.19, 0.12, 0.072),
    step(0.58, chanceOf(own, 8.3)),
  );
  return { cover, paint: hue.mul(slats.mul(stiles.oneMinus()).oneMinus()) };
}

export interface Front {
  name: string;
  climate: Climate;
  shutters: boolean;
  tiles?: boolean;
}

const gulfFront: Front = {
  name: "oasis facade",
  climate: desert,
  shutters: false,
};

function roofTiles(base: Colour, stains: Stains, own: Value) {
  const across = uv().x.div(tilePan);
  const up = uv().y.div(tileCourse);
  const pan = fract(across).sub(0.5).abs().mul(2);
  const rung = fract(up);
  const near = smoothstep(0.5, 0.1, fwidth(across));
  const tile = floor(across).add(floor(up).mul(57.3)).add(own.mul(311));
  const fired = chanceOf(tile, 4.7).sub(0.5).mul(near);
  const slipped = step(0.985, chanceOf(tile, 8.9)).mul(near);
  const lichen = smoothstep(0.06, 0.24, stains.blotch.add(fired.mul(0.12)));
  const moss = smoothstep(0.55, 0.8, stains.fringe.add(stains.fine.mul(0.5)));
  const gap = smoothstep(0.86, 0.98, rung).add(
    smoothstep(0.72, 1, pan).mul(0.6),
  );
  const clay = base.mul(fired.mul(0.55).add(stains.fine.mul(0.35)).add(1));
  const aged = mix(
    mix(clay, vec3(0.3, 0.285, 0.23), lichen.mul(0.42)),
    vec3(0.06, 0.07, 0.035),
    moss.mul(0.45).mul(rung.mul(0.6).add(0.4)),
  );
  return {
    colour: aged
      .mul(gap.mul(near).mul(0.5).oneMinus())
      .mul(slipped.mul(0.5).oneMinus()),
    relief: pan
      .mul(pan)
      .oneMinus()
      .mul(0.035)
      .sub(rung.mul(0.02))
      .add(fired.mul(0.008))
      .mul(near),
  };
}

export function facadeMaterial(
  pavement: THREE.Texture,
  { name, climate, shutters, tiles }: Front = gulfFront,
): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide, name });
  const u = uv().x;
  const v = uv().y;
  const mark = uv(2).y;
  const lot = floor(mark.div(1000).add(0.0002));
  const tag = mark.sub(lot.mul(1000));
  const code = floor(tag.div(100).add(0.001));
  const top = tag.sub(code.mul(100));
  const own = lot.add(0.5).div(64);
  const is = (n: number) => step(abs(code.sub(n)), float(0.5));
  const base = vec3(uv(1).x, uv(1).y, uv(2).x);
  const arched = is(8);
  const wall = is(1).add(arched);
  const flat = smoothstep(0.55, 0.85, normalLocal.y);
  const upright = wall.add(is(2));
  const piece: Wall = {
    seed: own,
    along: mix(positionLocal.x, u, upright),
    rise: mix(positionLocal.z, v, upright),
    below: top.sub(v).max(0),
    grounded: upright,
    upright,
    flat: flat.mul(upright.oneMinus()),
  };
  const stains = wallStains(piece);
  const level = fract(v.div(storey));
  const column = fract(u.div(bay));
  const place = vec2(floor(u.div(bay)), floor(v.div(storey)).add(own.mul(97)));
  const roll = chanceOf(place.x.add(place.y.mul(7.7)), 3.3);
  const across = abs(column.sub(0.5)).mul(bay);
  const rise = level.mul(storey);
  const ground = step(v, storey);
  const wide = chanceOf(own, 2.9).mul(0.17).add(0.5);
  const half = mix(wide, mix(float(0.62), float(1.15), ground), arched);
  const spring = mix(
    chanceOf(own, 6.1).mul(0.35).add(2.35),
    mix(float(2.2), float(2.55), ground),
    arched,
  );
  const sill = mix(float(1.18), mix(float(1.15), float(0), ground), arched);
  const zone = step(0.8, v)
    .mul(step(v, top.sub(1.3)))
    .max(ground.mul(arched))
    .mul(wall)
    .mul(step(0.055, roll).max(arched));
  const pane = openingIn(across, rise, half, sill, spring, arched).mul(zone);
  const rim = openingIn(
    across,
    rise,
    half.add(0.13),
    sill.sub(0.1),
    spring.add(arched.oneMinus().mul(0.1)),
    arched,
  )
    .mul(zone)
    .sub(pane)
    .max(0);
  const shadowed = smoothstep(0.22, 0, spring.sub(rise))
    .mul(arched.oneMinus())
    .max(smoothstep(0.1, 0, half.sub(across)));
  const drip = smoothstep(0.1, 0.015, abs(across.sub(half)))
    .mul(smoothstep(roll.mul(0.9).add(0.15), 0, sill.sub(rise)))
    .mul(step(rise, sill))
    .mul(arched.oneMinus())
    .mul(zone);
  const plinth = step(v, 0.5).mul(0.16).mul(wall);
  const rib = smoothstep(0.32, 0.5, abs(fract(u.div(ribPitch)).sub(0.5))).mul(
    0.18,
  );
  const clad = is(2).mul(rib.add(seam(v.div(3), float(0.01)).mul(0.3)));
  const x = column.sub(0.5).abs();
  const pattern = column
    .mul(10)
    .add(level.mul(7))
    .fract()
    .sub(0.5)
    .abs()
    .min(column.mul(10).sub(level.mul(7)).fract().sub(0.5).abs());
  const fine = smoothstep(0.12, 0.004, fwidth(column));
  const grille = smoothstep(0.153, 0.063, pattern)
    .mul(step(roll, 0.36))
    .mul(fine);
  const stile = smoothstep(0.019, 0.004, x)
    .max(smoothstep(0.017, 0.002, level.sub(0.567).abs()))
    .max(grille);
  const cloth = vec2(
    column.sub(0.5).mul(bay).div(half.mul(2)).add(0.5),
    rise.sub(sill).div(spring.sub(sill)),
  );
  const tenant = lodger({
    key: place,
    cloth,
    room: cloth,
    share: float(0.42),
    warmth: float(0.62),
  });
  const sheen = smoothstep(
    -0.15,
    0.4,
    reflectVector.z.add(tenant.tilt.x.mul(0.16)).add(stains.blotch.mul(0.14)),
  );
  const glazing = mix(
    vec3(0.028, 0.034, 0.041),
    vec3(0.105, 0.135, 0.165),
    sheen,
  ).mul(cityGlow.mul(0.75).oneMinus());
  const glass = mix(
    mix(glazing, tenant.fabric.mul(0.62), tenant.covered.mul(0.75)),
    base.mul(0.71),
    stile,
  ).mul(shadowed.mul(0.55).oneMinus());
  const grit = texture(pavement, uv().mul(vec2(0.314, 0.27)));
  const sand = grit.g.sub(0.51).mul(wall).mul(0.32);
  const roofing = tiles ? roofTiles(base, stains, own) : null;
  const relief = sand
    .mul(0.13)
    .sub(rim.mul(0.026))
    .sub(clad.mul(0.12))
    .sub(pane.mul(0.021));
  material.normalNode = screenBump(
    roofing ? mix(relief, roofing.relief, is(9)) : relief,
    1,
  );
  const plaster = agedWall(
    base.mul(sand.add(1).sub(plinth).sub(clad).max(0.2)),
    piece,
    stains,
    climate,
  );
  const washed = mix(plaster, base.mul(vec3(0.42, 0.37, 0.3)), drip.mul(0.42));
  const framed = mix(washed, base.mul(0.6), rim.mul(0.85));
  const leaves = shutters
    ? shutterLeaves(across, rise, half, sill, spring, own)
    : null;
  const faded = roll.mul(0.35).add(stains.blotch.mul(0.4)).add(0.85);
  const dressed = leaves
    ? mix(
        framed,
        leaves.paint.mul(faded),
        leaves.cover.mul(zone).mul(arched.oneMinus()),
      )
    : framed;
  const walled = mix(dressed, glass, pane);
  const surface = roofing ? mix(walled, roofing.colour, is(9)) : walled;
  const lit = tenant.light
    .mul(pane)
    .mul(float(1).sub(stile.mul(0.89)))
    .mul(3.1);
  const solar = is(7);
  const cellU = abs(fract(u.div(1.05)).sub(0.5));
  const cellV = abs(fract(v.div(1.7)).sub(0.5));
  const frame = step(0.47, cellU.max(cellV));
  const panel = mix(
    mix(base, vec3(0.32, 0.27, 0.2), stains.blotch.add(0.34).clamp(0, 0.6)),
    vec3(0.42, 0.44, 0.47),
    frame,
  );
  const wetted = dampWall(
    mix(surface, panel, solar),
    mix(mix(float(0.88), float(0.45), is(2)), float(0.12), pane).mul(
      float(1).sub(solar.mul(0.55)),
    ),
    wall,
  );
  material.colorNode = wetted.colour;
  material.metalnessNode = solar.mul(float(1).sub(frame)).mul(0.2);
  material.roughnessNode = wetted.rough;
  const lampRun = fract(u.div(wallLampEvery).add(0.5))
    .sub(0.5)
    .mul(wallLampEvery);
  const throwOf = vec2(lampRun, v.sub(3.4).mul(0.8)).length();
  const pool = throwOf.mul(throwOf).mul(0.16).add(1).reciprocal();
  const lampLit = dressed.min(base.mul(1.5));
  material.emissiveNode = lit
    .add(
      lampLit
        .mul(
          wall
            .mul(0.6)
            .add(is(2).mul(0.5))
            .add(is(0).mul(normalLocal.y.abs().oneMinus()).mul(0.3)),
        )
        .mul(pane.mul(0.93).oneMinus())
        .mul(pool.mul(vec3(0.62, 0.5, 0.33)).add(0.12)),
    )
    .add(base.mul(is(4).mul(6)))
    .mul(cityGlow)
    .add(base.mul(is(6).mul(9)));
  return material;
}

function yardMaterial(grain: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial();
  material.name = "oasis yard";
  const place = uv();
  const code = floor(uv(2).y.div(100).add(0.001));
  const is = (n: number) => step(abs(code.sub(n)), float(0.5));
  const base = vec3(uv(1).x, uv(1).y, uv(2).x);
  const textured = float(1).sub(is(3));
  const fine = texture(grain, place.div(yardTile)).rgb;
  const broad = mx_noise_float(vec3(place.x, place.y, 0).mul(0.035))
    .mul(0.09)
    .add(mx_noise_float(vec3(place.x, place.y, 3).mul(0.21)).mul(0.04))
    .add(1);
  const slab = is(0).add(is(2).mul(0.6));
  const seam = float(1).sub(
    step(0.035, fract(place.x.div(slabSize)))
      .mul(step(0.035, fract(place.y.div(slabSize))))
      .oneMinus()
      .mul(slab)
      .mul(0.22),
  );
  const lane = abs(
    mx_noise_float(vec3(place.x.mul(0.02), place.y.mul(0.45), 7)),
  );
  const tracks = smoothstep(0.08, 0, lane)
    .mul(0.16)
    .mul(is(0).add(is(1)));
  const stain = smoothstep(
    0.55,
    0.75,
    mx_noise_float(vec3(place.x, place.y, 11).mul(0.3)),
  ).mul(0.18);
  const grit = mix(float(1), fine.r.mul(1.8), textured.mul(0.4));
  const shade = broad
    .mul(seam)
    .mul(grit)
    .mul(float(1).sub(tracks).sub(stain.mul(textured)));
  material.colorNode = base.mul(shade);
  material.normalNode = screenBump(fine.g.mul(0.038).add(seam.mul(0.16)), 1);
  material.roughnessNode = mix(float(0.92), float(0.7), is(3));
  material.emissiveNode = base
    .mul(slab.add(is(3)))
    .mul(cityGlow)
    .mul(0.071);
  return material;
}

function groundDetailMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
  });
  material.name = "oasis ground detail";
  material.toneMapped = false;
  material.fog = false;
  const place = uv();
  const at = (scale: number, seed: number) =>
    mx_noise_float(vec3(place.x, place.y, seed).mul(scale));
  const broad = at(1 / 340, 1)
    .mul(0.6)
    .add(at(1 / 110, 2).mul(0.4));
  const fine = at(1 / 23, 3);
  const tone = mix(
    vec3(0.8, 0.74, 0.66),
    vec3(1.08, 1.07, 1.05),
    smoothstep(-0.45, 0.45, broad.add(fine.mul(0.3))),
  );
  const lane = abs(at(1 / 260, 4).add(at(1 / 37, 5).mul(0.03)));
  const ruts = smoothstep(0.006, 0.002, abs(lane.sub(0.012))).add(
    smoothstep(0.006, 0.002, abs(lane.sub(0.03))),
  );
  const rut = ruts.mul(step(0, at(1 / 500, 6))).clamp(0, 1);
  const rock = smoothstep(0.38, 0.48, at(1 / 70, 7)).mul(
    smoothstep(0.05, 0.25, at(1 / 400, 8)),
  );
  const pebble = at(1.3, 9).mul(0.5).add(0.5);
  const stone = mix(vec3(0.42, 0.4, 0.38), vec3(0.8, 0.76, 0.7), pebble);
  const scrub = smoothstep(0.5, 0.7, at(1 / 9, 10)).mul(0.16);
  const detail = mix(
    mix(tone.mul(float(1).sub(scrub)), vec3(0.74, 0.7, 0.64), rut),
    stone,
    rock,
  );
  const fade = smoothstep(
    3200,
    1200,
    positionWorld.sub(cameraPosition).length(),
  )
    .mul(uv(1).x)
    .clamp(0, 1);
  material.colorNode = vec4(mix(vec3(1), detail, fade), 1);
  return material;
}

const sodium = vec3(1, 0.46, 0.13);

function pondMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial();
  material.name = "oasis pond";
  const ripple = mx_noise_float(vec3(positionWorld.xy, 0).mul(0.9)).mul(0.08);
  const wind = sin(
    positionWorld.x.mul(21).add(positionWorld.y.mul(6.28)).add(ripple.mul(79)),
  );
  const slope = ripple.add(wind.mul(0.019));
  const fresnel = reflectVector.z.abs().oneMinus().pow(4);
  const water = vec3(uv(1).x, uv(1).y, uv(2).x).mul(slope.mul(2.5).add(0.95));
  material.colorNode = mix(water, vec3(0.23, 0.33, 0.42), fresnel.mul(0.73));
  material.normalNode = screenBump(slope, 0.9);
  material.roughnessNode = float(0.06).add(ripple.abs());
  return material;
}

function lampPoolMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });
  material.name = "oasis lamp pool";
  keepMirrorMask(material, true);
  material.fog = false;
  const reach = float(1).sub(uv().length()).clamp(0, 1);
  material.colorNode = vec4(
    sodium.mul(reach.mul(reach).mul(uv(1).x).mul(cityGlow).mul(0.11)),
    1,
  );
  return material;
}

function racewayMaterial(grain: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial();
  material.name = "oasis raceway";
  const along = uv().x;
  const lateral = uv().y;
  const half = uv(1).x;
  const karting = uv(1).y;
  const edge = abs(lateral);
  const asphalt = texture(grain, positionWorld.xy.div(raceTile)).rgb;
  const line = step(half.sub(0.75), edge)
    .mul(step(edge, half.sub(0.45)))
    .mul(float(1).sub(karting));
  const kerb = step(half.sub(1), edge).mul(karting);
  const stripe = step(0.5, fract(along.div(1.4)));
  const dust = smoothstep(half.sub(0.4), half, edge).mul(0.35);
  const road = mix(
    asphalt.mul(vec3(0.5, 0.52, 0.55)),
    vec3(0.42, 0.37, 0.3),
    dust,
  );
  const kerbPaint = mix(vec3(0.5, 0.03, 0.03), vec3(0.72, 0.71, 0.68), stripe);
  material.colorNode = mix(
    mix(road, vec3(0.7, 0.7, 0.68), line),
    kerbPaint,
    kerb,
  );
  material.roughnessNode = float(0.9);
  return material;
}

export function oasisLandmarks(): THREE.Object3D {
  return new THREE.Group();
}

function parkingSurface(grain: THREE.Texture) {
  const material = lotMaterial();
  const dust = texture(grain, uv().mul(0.31));
  const tracks = uv().x.div(2.7).fract().sub(0.5).abs().sub(0.289).abs();
  const smear = smoothstep(0.093, 0.017, tracks)
    .mul(dust.g)
    .mul(smoothstep(0.28, 0.06, fwidth(uv().x)));
  if (material.colorNode)
    material.colorNode = material.colorNode.mul(
      dust.r.mul(0.32).add(0.87).sub(smear.mul(0.52)),
    );
  material.normalNode = screenBump(dust.g.mul(0.02), 1);
  return material;
}
export function oasisSurroundMaterials(look: OasisLook): AreaMaterials {
  return {
    special: {
      "track oasis district": districtMaterial(),
      "track oasis facade": facadeMaterial(look.maps.pavement),
      "track oasis raceway": racewayMaterial(look.maps.asphalt),
      "track oasis yard": yardMaterial(look.maps.pavement),
      "track oasis ground detail": groundDetailMaterial(),
      "track oasis lamp pool": lampPoolMaterial(),
      "track oasis pond": pondMaterial(),
      "track vehicle shade": vehicleShade(),
      "track lot asphalt": parkingSurface(look.maps.pavement),
      "track service road": roadMaterial(look.maps.pavement),
      "track desert lawn": lawnMaterial(look.maps.grass),
    },
  };
}
