import type * as THREE from "three/webgpu";
import {
  exp,
  float,
  fwidth,
  mix,
  normalView,
  positionViewDirection,
  positionWorld,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { type RoadHistory, historyAt, roadPlace } from "./road-history-map.ts";
import { pavementSamples } from "./pavement.ts";
import { cityGlow } from "./street-city.ts";
import { smearedTexture } from "./nearby-blur.ts";
import { laidStreaks } from "./road-grain.ts";

type Value = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

export const asphaltMean = 0.0152;
const asphaltContrast = 0.365;
const grazingGain = 0.5;
const grazingReach = 0.09;
const roadTile = 2;
const stoneScale = 0.32;
const dragAcross = 0.83;
const dragAlong = 0.021;
const streakTone = 0.11;
const streakRubber = 0.45;
const streakDust = 0.11;
const streakSheen = 0.035;
const tarTone = vec3(0.024, 0.024, 0.025);

export function grazing(): Value {
  const facing = normalView.dot(positionViewDirection).abs();
  return exp(facing.div(grazingReach).negate()).mul(grazingGain).add(1);
}

export function asphaltGrain(sample: Colour): Value {
  const grain = sample
    .dot(vec3(1 / 3))
    .div(asphaltMean)
    .sub(1);
  const visible = smoothstep(0.069, 0.0045, fwidth(uv()).length());
  const contrast = visible.mul(0.72).add(0.28).mul(asphaltContrast);
  return grain.clamp(-0.82, 1.14).mul(contrast).add(1);
}

function binderTone({ asphalt, underLamps }: RoadHistory["plan"]["look"]) {
  const day = vec3(...asphalt);
  return underLamps ? mix(day, vec3(...underLamps), cityGlow) : day;
}

export interface WornRoad {
  colour: Colour;
  roughness: Value;
  relief: Value;
  mottle: Value;
}

export function wornRoad(
  history: RoadHistory,
  grain: Value,
  pavement: THREE.Texture,
): WornRoad {
  const { sand, crumbs, polish } = history.plan.look;
  const spot = roadPlace(history, roadTile);
  const read = historyAt(history, spot).toVar();
  const stone = pavementSamples(uv().mul(roadTile * stoneScale))(
    pavement,
  ).toVar();
  const chip = stone.r.sub(0.5);
  const seam = read.a.sub(0.5);
  const drag = smearedTexture(
    pavement,
    vec2(spot.lateral.mul(dragAcross), spot.s.mul(dragAlong)),
  )
    .r.sub(0.5)
    .toVar();
  const streak = laidStreaks(spot.lateral, spot.s).toVar();
  const rubber = read.g
    .mul(chip.mul(0.7).add(drag.mul(1.5)).sub(streak.mul(streakRubber)).add(1))
    .clamp(0, 1)
    .toVar();
  const loose = smoothstep(
    0.08,
    0.92,
    read.b.sub(chip.mul(0.42)).add(read.b.mul(streak).mul(streakDust)),
  ).toVar();
  const crumb = smoothstep(0.24, 0.72, stone.b).mul(read.b).mul(crumbs).toVar();
  const tar = smoothstep(0.1, 0.36, seam.abs().add(chip.mul(0.1))).toVar();
  const warm = mix(vec3(1.05, 1.005, 0.94), vec3(0.955, 0.995, 1.055), stone.g);
  const plain = binderTone(history.plan.look)
    .mul(read.r.add(0.5))
    .mul(mix(grain, float(1), rubber.mul(0.42)))
    .mul(chip.mul(0.34).add(drag.mul(0.07)).add(streak.mul(streakTone)).add(1))
    .mul(warm)
    .mul(mix(float(1), grazing(), 0.42));
  const rubbed = plain.mul(rubber.mul(0.62).oneMinus());
  const dusty = mix(
    rubbed,
    vec3(...sand).mul(grain.mul(0.4).add(0.6)),
    loose.mul(0.62),
  );
  const littered = dusty.mul(crumb.mul(0.72).oneMinus());
  return {
    colour: mix(littered, tarTone, tar.mul(0.66)),
    roughness: float(0.86)
      .add(chip.mul(0.15))
      .sub(rubber.mul(polish))
      .add(loose.mul(0.1))
      .add(streak.mul(streakSheen))
      .sub(tar.mul(0.17))
      .clamp(0.3, 1),
    relief: chip
      .mul(0.026)
      .mul(rubber.mul(0.5).oneMinus())
      .add(crumb.mul(0.05))
      .add(seam.mul(0.012)),
    mottle: read.r.sub(0.5).mul(2.4).add(chip.mul(0.3)),
  };
}

export function wornLine(
  history: RoadHistory,
  colour: Colour,
  pavement: THREE.Texture,
): { colour: Colour; roughness: Value } {
  const { sand } = history.plan.look;
  const read = historyAt(history, roadPlace(history, 1)).toVar();
  const stone = smearedTexture(pavement, positionWorld.xy.mul(0.41)).toVar();
  const chip = stone.r.sub(0.5);
  const driven = read.g.toVar();
  const smear = driven.mul(chip.mul(0.7).add(1)).mul(0.6);
  const bare = smoothstep(
    0.6,
    0.98,
    driven.mul(0.78).add(stone.g.mul(0.18)).add(chip.mul(0.44)),
  );
  const film = smoothstep(0.1, 1, read.b.sub(chip.mul(0.4))).mul(0.34);
  const painted = colour
    .mul(chip.mul(0.16).add(1))
    .mul(read.r.sub(0.5).mul(0.5).add(1))
    .mul(smear.oneMinus());
  return {
    colour: mix(
      mix(painted, vec3(...sand), film),
      binderTone(history.plan.look).mul(chip.mul(0.5).add(1)),
      bare.mul(0.86),
    ),
    roughness: float(0.62).add(film.mul(0.3)).add(bare.mul(0.2)),
  };
}
