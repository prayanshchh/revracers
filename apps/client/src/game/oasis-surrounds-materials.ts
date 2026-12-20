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

const storey = 3.9;
const bay = 3.4;
const ribPitch = 0.9;
const raceTile = 6;
const yardTile = 5;
const slabSize = 6;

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
  const wide = float(0.226).add(tower.mul(0.211));
  const high = float(0.227).add(tower.mul(0.094));
  const softU = fwidth(bayIndex).mul(0.57).clamp(0.017, 0.43);
  const softV = fwidth(storeys).mul(0.57).clamp(0.017, 0.41);
  const pane = smoothstep(wide.add(softU), wide.sub(softU), x)
    .mul(smoothstep(high.add(softV), high.sub(softV), y))
    .mul(vertical)
    .mul(step(0.99, style))
    .mul(step(0.1, height));
  const lit = smoothstep(0.407, 0.812, roll).mul(pane);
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
  material.colorNode = mix(
    mix(sill, shade, pane).mul(falloff.max(step(style, 0.01))),
    pavement,
    garden,
  );
  material.roughnessNode = float(0.85).sub(pane.mul(0.56));
  const white = mix(
    vec3(1, 0.575, 0.245),
    vec3(0.67, 0.824, 1),
    step(0.745, roll),
  );
  material.emissiveNode = tone
    .mul(uv(2).y.max(0))
    .add(white.mul(lit).mul(0.68))
    .add(vec3(0.38, 0.16, 0.065).mul(porch.mul(porch).add(0.034)).mul(garden))
    .mul(cityGlow);
  return material;
}

function facadeMaterial(
  pavement: THREE.Texture,
): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "oasis facade";
  const u = uv().x;
  const v = uv().y;
  const tag = uv(2).y;
  const code = floor(tag.div(100).add(0.001));
  const top = tag.sub(code.mul(100));
  const is = (n: number) => step(abs(code.sub(n)), float(0.5));
  const base = vec3(uv(1).x, uv(1).y, uv(2).x);
  const mottle = mx_noise_float(positionWorld.mul(0.37)).mul(0.07).add(1);
  const level = fract(v.div(storey));
  const column = fract(u.div(bay));
  const placeSeed = floor(positionWorld.x.mul(0.02)).add(
    floor(positionWorld.y.mul(0.02)).mul(31.7),
  );
  const cell = floor(u.div(bay))
    .add(floor(v.div(storey)).mul(57.3))
    .add(placeSeed);
  const roll = hash(cell);
  const arched = is(8);
  const wall = is(1).add(arched);
  const zone = step(0.8, v).mul(step(v, top.sub(1.3)));
  const square = step(0.3, level)
    .mul(step(level, 0.64))
    .mul(step(0.32, column))
    .mul(step(column, 0.68));
  const squareRim = step(0.26, level)
    .mul(step(level, 0.68))
    .mul(step(0.29, column))
    .mul(step(column, 0.71));
  const across = abs(column.sub(0.5)).mul(bay);
  const rise = level.mul(storey);
  const ground = step(v, storey);
  const half = mix(float(0.62), float(1.15), ground);
  const spring = mix(float(2.2), float(2.55), ground);
  const sill = mix(float(1.15), float(0), ground);
  const capped = (width: THREE.Node<"float">) =>
    step(sill, rise)
      .mul(step(across, width))
      .mul(
        step(rise, spring).max(
          step(
            rise.sub(spring).mul(rise.sub(spring)).add(across.mul(across)),
            width.mul(width),
          ),
        ),
      );
  const arch = capped(half);
  const archRim = capped(half.add(0.14)).sub(arch);
  const pane = mix(square, arch, arched)
    .mul(zone.max(ground.mul(arched)))
    .mul(wall);
  const reveal = mix(squareRim.sub(square), archRim, arched)
    .mul(zone.max(ground.mul(arched)))
    .mul(wall);
  const streakSeed = hash(floor(u.mul(1.7)).add(placeSeed));
  const streak = smoothstep(top, top.sub(3.2), v)
    .mul(streakSeed)
    .mul(0.16)
    .mul(wall);
  const plinth = step(v, 0.5).mul(0.26).mul(wall);
  const splash = smoothstep(1.4, 0, v).mul(0.12).mul(wall);
  const rib = smoothstep(0.32, 0.5, abs(fract(u.div(ribPitch)).sub(0.5))).mul(
    0.18,
  );
  const joint = step(fract(v.div(3)), 0.03).mul(0.12);
  const clad = is(2).mul(rib.add(joint));
  const shade = float(1).sub(streak).sub(plinth).sub(splash).sub(clad);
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
  const glass = mix(vec3(0.039, 0.053, 0.069), base.mul(0.71), stile);
  const grit = texture(pavement, uv().mul(vec2(0.314, 0.27)));
  const sand = grit.g.sub(0.51).mul(wall).mul(0.37);
  material.normalNode = screenBump(
    sand
      .mul(0.13)
      .sub(reveal.mul(0.026))
      .sub(clad.mul(0.12))
      .sub(pane.mul(0.021)),
    1,
  );
  const surface = mix(
    mix(
      base.mul(mottle).mul(shade.add(sand).max(0.2)),
      base.mul(0.55),
      reveal.clamp(0, 1),
    ),
    glass,
    pane,
  );
  const lit = step(0.55, roll)
    .mul(pane)
    .mul(float(1).sub(stile.mul(0.89)));
  const warm = mix(vec3(1, 0.74, 0.45), vec3(0.86, 0.9, 1), step(0.88, roll));
  const solar = is(7);
  const cellU = abs(fract(u.div(1.05)).sub(0.5));
  const cellV = abs(fract(v.div(1.7)).sub(0.5));
  const frame = step(0.47, cellU.max(cellV));
  const panel = mix(base.mul(mottle), vec3(0.42, 0.44, 0.47), frame);
  material.colorNode = mix(surface, panel, solar);
  material.metalnessNode = solar.mul(float(1).sub(frame)).mul(0.2);
  material.roughnessNode = mix(
    mix(float(0.88), float(0.45), is(2)),
    float(0.12),
    pane,
  ).mul(float(1).sub(solar.mul(0.65)));
  material.emissiveNode = warm
    .mul(lit.mul(1.17))
    .add(
      base
        .mul(wall.mul(0.199).add(clad.mul(0.35)).add(is(2).mul(0.113)))
        .mul(smoothstep(0.058, 0.7, level).mul(0.58).add(0.44)),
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
    blending: THREE.AdditiveBlending,
  });
  material.name = "oasis lamp pool";
  material.fog = false;
  const reach = float(1).sub(uv().length()).clamp(0, 1);
  material.colorNode = vec4(
    sodium.mul(reach.mul(reach).mul(uv(1).x).mul(cityGlow).mul(0.11)),
    1,
  );
  return material;
}

function lampBulbMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial();
  material.name = "oasis lamp bulb";
  material.colorNode = sodium.mul(cityGlow.mul(3.2).add(0.06));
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
      "track oasis lamp bulb": lampBulbMaterial(),
      "track lot asphalt": parkingSurface(look.maps.pavement),
      "track service road": roadMaterial(look.soil),
      "track desert lawn": lawnMaterial(look.maps.grass),
    },
  };
}
