import * as THREE from "three/webgpu";
import {
  float,
  fract,
  mix,
  normalLocal,
  normalViewGeometry,
  positionLocal,
  positionViewDirection,
  reflectVector,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { type Front, facadeMaterial } from "./oasis-surrounds-materials.ts";
import { marqueeCloth } from "./monza-cloth.ts";
import { dampness } from "./finish-coat.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { screenBump } from "./track-surface.ts";
import type { Maps } from "./training-ground.ts";
import {
  agedWall,
  alongWall,
  chanceOf,
  type Climate,
  dampWall,
  parkland,
  seam,
  stainMap,
  wallPiece,
  wallStains,
} from "./wall-wear.ts";

const front: Front = {
  name: "monza house front",
  climate: parkland,
  shutters: true,
  tiles: true,
};

const litHall = 0.4;
const glazeSheen = vec3(0.048, 0.077, 0.12);
const upkept: Climate = { ...parkland, runs: 0.4, foot: 0.5, growth: 0.16 };

function tint() {
  return vec3(uv(1).x, uv(1).y, uv(2).x);
}

function fittings() {
  const material = new SkyLitMaterial({ name: "monza fittings" });
  const colour = tint();
  const glow = uv(2).y;
  const wall = wallPiece();
  const stains = wallStains(wall);
  const tall = smoothstep(0.7, 1, wall.rise.add(wall.below));
  const gaps = seam(wall.along.div(2.44), float(0.0022)).mul(tall);
  const sheet = chanceOf(wall.along.div(2.44).floor().add(wall.seed), 3.9)
    .sub(0.5)
    .mul(0.07)
    .mul(tall);
  const aged = agedWall(
    colour.mul(sheet.add(1).sub(gaps.mul(0.45))),
    wall,
    stains,
    upkept,
  );
  const paint = mix(colour, aged, step(glow, 0.5));
  const wetted = dampWall(
    paint,
    float(0.55).add(stains.blotch.mul(0.35)),
    float(0),
  );
  material.colorNode = wetted.colour;
  material.roughnessNode = wetted.rough;
  material.normalNode = screenBump(
    stains.blotch.mul(0.012).sub(gaps.mul(0.03)),
    1,
  );
  material.emissiveNode = paint.mul(glow).mul(cityGlow);
  return material;
}

function windows() {
  const material = new SkyLitMaterial({ name: "monza glass" });
  const colour = tint();
  const pane = wallPiece();
  const hall = step(litHall, uv(2).y);
  const stains = wallStains(pane);
  const height = pane.rise.add(pane.below).max(0.1);
  const part = pane.rise.div(height);
  const habit = chanceOf(pane.seed, 5.3);
  const drop = habit.sub(0.6).max(0).mul(1.55).mul(hall.oneMinus());
  const drawn = smoothstep(0, 0.012, drop.sub(part.oneMinus()));
  const slats = seam(pane.rise.div(0.075), float(0.12)).mul(0.22).oneMinus();
  const bent = chanceOf(pane.seed, 3.1)
    .sub(0.5)
    .mul(0.16)
    .add(stains.blotch.mul(0.3))
    .add(part.sub(0.5).mul(chanceOf(pane.seed, 9.7).sub(0.5)).mul(0.12));
  const up = reflectVector.z.add(bent);
  const clear = mix(
    vec3(0.085, 0.105, 0.11),
    mix(
      vec3(0.3, 0.36, 0.42),
      vec3(0.16, 0.25, 0.39),
      smoothstep(0.2, 0.8, up),
    ),
    smoothstep(0.02, 0.16, up),
  );
  const sky = mix(
    clear,
    vec3(clear.dot(vec3(0.3, 0.55, 0.15))),
    dampness.mul(0.92),
  );
  const facing = normalViewGeometry.dot(positionViewDirection).abs();
  const graze = facing.oneMinus().pow(3);
  const mirror = graze.mul(0.6).add(0.085);
  const shown = mix(glazeSheen, vec3(0.075), dampness).mul(
    cityGlow.mul(0.8).oneMinus(),
  );
  const settled = shown.sub(glazeSheen).mul(graze.mul(1.85).add(0.12));
  const inside = mix(
    chanceOf(pane.seed, 7.9).mul(0.7).add(0.55),
    0.9,
    hall,
  ).mul(smoothstep(-0.2, 0.9, part).mul(0.6).add(0.55));
  const lamps = seam(pane.along.div(1.2), float(0.06))
    .mul(smoothstep(0.035, 0.01, part.sub(0.86).abs()))
    .mul(step(0.45, chanceOf(pane.seed, 2.2)));
  const film = stains.run
    .mul(0.022)
    .add(smoothstep(0.3, 0, pane.rise).mul(0.028));
  const lit = mix(
    step(0.35, chanceOf(pane.seed, 6.6)).mul(
      chanceOf(pane.seed, 4.4).mul(0.8).add(0.3),
    ),
    0.5,
    hall,
  );
  material.colorNode = mix(
    colour.mul(inside),
    vec3(0.25, 0.255, 0.25).mul(slats),
    drawn,
  ).add(film);
  material.roughnessNode = float(0.14).add(drawn.mul(0.3)).add(film);
  material.emissiveNode = sky
    .mul(mirror)
    .mul(drawn.mul(0.45).oneMinus())
    .mul(cityGlow.mul(0.9).oneMinus())
    .add(settled)
    .add(vec3(1, 0.93, 0.78).mul(lamps.mul(drawn.oneMinus())).mul(0.5))
    .add(
      vec3(0.62, 0.53, 0.38)
        .mul(lit)
        .mul(mix(part.mul(0.55).add(0.2), slats.mul(0.3), drawn))
        .mul(cityGlow),
    );
  return material;
}

function render() {
  const material = new SkyLitMaterial({ name: "monza plaster" });
  const wall = wallPiece();
  material.colorNode = agedWall(
    vec3(0.6, 0.555, 0.465),
    wall,
    wallStains(wall),
    upkept,
  );
  material.roughnessNode = float(0.92);
  return material;
}

function castStone({ concrete, pavement }: Maps) {
  const material = new SkyLitMaterial({
    name: "monza concrete",
    side: THREE.DoubleSide,
  });
  const upright = smoothstep(0.75, 0.4, normalLocal.y.abs());
  const under = smoothstep(-0.55, -0.8, normalLocal.y);
  const along = alongWall();
  const plane = mix(positionLocal.xz, vec2(along, positionLocal.y), upright);
  const spots = texture(concrete, plane.div(4.5)).rgb;
  const grit = texture(pavement, plane.div(1.7)).g.sub(0.49);
  const wear = texture(stainMap(), plane.div(vec2(8.5, 13)));
  const broad = texture(stainMap(), plane.div(37)).g;
  const height = positionLocal.y;
  const drip = texture(
    stainMap(),
    vec2(along.div(7), fract(height.div(3.1).negate())),
  ).r.mul(upright);
  const boards = seam(mix(plane.x, height, upright).div(0.19), float(0.035));
  const plank = chanceOf(
    mix(plane.x, height, upright).div(0.19).floor(),
    2.9,
  ).sub(0.5);
  const lift = seam(height.div(1.55), float(0.006)).mul(upright);
  const slab = chanceOf(
    positionLocal.xz.div(5).floor().dot(vec2(3.7, 9.1)),
    1.1,
  )
    .sub(0.5)
    .mul(0.18);
  const brown = spots
    .dot(vec3(0.333))
    .mul(vec3(0.82, 0.74, 0.62))
    .mul(slab.add(grit.mul(0.5)).add(plank.mul(0.09)).add(1.05));
  const lime = smoothstep(0.52, 0.6, wear.g.add(wear.b.sub(0.5).mul(0.5)))
    .mul(upright)
    .mul(0.55);
  const washed = mix(brown, vec3(0.56, 0.55, 0.5), lime);
  const salts = smoothstep(0.56, 0.72, wear.r.add(broad.mul(0.3)))
    .mul(under)
    .mul(0.35);
  const growth = smoothstep(0.5, 0.75, broad)
    .mul(smoothstep(0.35, 0.65, wear.b))
    .mul(upright.mul(0.3).add(under.mul(0.15)).add(0.24));
  const colour = mix(
    mix(washed, vec3(0.62, 0.6, 0.54), salts),
    vec3(0.075, 0.085, 0.045),
    growth,
  )
    .mul(drip.mul(0.5).oneMinus())
    .mul(boards.mul(0.12).add(lift.mul(0.4)).oneMinus());
  const flaked = smoothstep(
    0.36,
    0.52,
    wear.b.mul(0.7).add(wear.g.mul(0.35)).add(grit.mul(0.5)),
  );
  const coat = uv().x.mul(upright).mul(flaked);
  const painted = vec3(0.5, 0.49, 0.44)
    .mul(broad.mul(0.35).add(0.78))
    .mul(drip.mul(0.62).oneMinus())
    .mul(boards.mul(0.05).add(lift.mul(0.3)).oneMinus());
  const wetted = dampWall(
    mix(colour, painted, coat.mul(0.86)),
    float(0.95),
    float(1),
  );
  material.colorNode = wetted.colour;
  material.roughnessNode = wetted.rough;
  material.normalNode = screenBump(
    grit
      .mul(0.05)
      .add(coat.mul(0.004))
      .add(plank.mul(0.006))
      .sub(boards.mul(0.008))
      .sub(lift.mul(0.02)),
    1,
  );
  return material;
}

export function monzaWalls(maps: Maps): Record<string, THREE.Material> {
  return {
    "monza fittings": fittings(),
    "monza glass": windows(),
    "monza concrete": castStone(maps),
    "monza plaster": render(),
    "monza marquee": marqueeCloth(),
    "track oasis facade": facadeMaterial(maps.pavement, front),
  };
}
