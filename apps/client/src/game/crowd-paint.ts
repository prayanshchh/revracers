import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  floor,
  fract,
  mix,
  select,
  smoothstep,
  step,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { kinds, propStride } from "./crowd-models.ts";
import { patterns } from "./crowd-cast.ts";
import { noPrint, printColumns, printRows } from "./crowd-prints.ts";

type Scalar = THREE.Node<"float">;
type Triple = THREE.Node<"vec3">;
type Quad = THREE.Node<"vec4">;

const phoneBody = [0.012, 0.012, 0.014] as const;
const phoneScreen = [0.42, 0.5, 0.6] as const;
const cupShell = [0.8, 0.8, 0.78] as const;
const stickWood = [0.5, 0.42, 0.3] as const;

export interface FanPoint {
  place: Quad;
  facing: Quad;
  chart: Quad;
  bones: Quad;
  kind: Scalar;
  prop: Scalar;
}

export function fanPoint(reach: number): FanPoint {
  const place = attribute<"vec4">("fanPlace", "vec4");
  const bones = vec4(attribute("fanBones", "uvec4") as unknown as Quad);
  const prop = floor(bones.z.div(propStride));
  return {
    place: vec4(place.xyz.mul(reach), place.w),
    facing: attribute<"vec4">("fanFacing", "vec4"),
    chart: attribute<"vec4">("fanChart", "vec4"),
    bones,
    kind: bones.z.sub(prop.mul(propStride)),
    prop,
  };
}

export interface Cloths {
  body: THREE.Texture;
  mask: THREE.Texture;
}

export interface Paint {
  shirt: Scalar;
  second: Scalar;
  trousers: Scalar;
  cap: Scalar;
  rest: Triple;
  chart: Quad;
  ahead: Scalar;
  cloth: Scalar;
  screen: Scalar;
}

const at = (value: Scalar, from: number, to: number, soft = 0.012): Scalar =>
  smoothstep(from - soft, from + soft, value).mul(
    smoothstep(to - soft, to + soft, value).oneMinus(),
  );

function patterned(pattern: Scalar, chart: Quad, arm: Scalar): Scalar {
  const up = chart.w;
  const side = chart.z.sub(0.5).abs().mul(2);
  const torso = arm.oneMinus();
  const is = (id: number) => step(pattern.sub(id).abs(), 0.5);
  const panels = smoothstep(0.55, 0.58, side).mul(torso).mul(step(up, 0.86));
  const yoke = smoothstep(0.735, 0.75, up);
  const band = at(up, 0.5, 0.64).mul(torso);
  const hem = smoothstep(0.32, 0.34, up).oneMinus().mul(torso);
  const halves = smoothstep(0.495, 0.505, chart.z);
  const vest = at(up, 0.3, 0.38)
    .add(at(up, 0.58, 0.66))
    .mul(torso);
  const lines = (value: Scalar) => step(fract(value), 0.42);
  const check = lines(chart.z.mul(7))
    .add(lines(up.mul(9)))
    .mul(0.5);
  return panels
    .mul(is(patterns.panels))
    .add(yoke.mul(is(patterns.yoke)))
    .add(arm.mul(is(patterns.sleeves)))
    .add(band.mul(is(patterns.band)))
    .add(hem.mul(is(patterns.hem)))
    .add(halves.mul(is(patterns.halves)))
    .add(vest.mul(is(patterns.vest)))
    .add(check.mul(is(patterns.check)));
}

export interface Surface {
  chart: Quad;
  arm: Scalar;
  poncho: Scalar;
  ahead: Scalar;
  shade: Scalar;
  kind: Scalar;
}

export function surfaceOf(
  point: FanPoint,
  kind: Scalar,
  shade: Scalar = float(1),
): Surface {
  const is = (id: number) => step(point.kind.sub(id).abs(), 0.5);
  const soft = varying(
    vec4(is(kinds.arm), is(kinds.poncho), point.facing.z, shade),
  );
  return {
    chart: varying(point.chart),
    arm: soft.x,
    poncho: soft.y,
    ahead: soft.z,
    shade: soft.w,
    kind,
  };
}

export function painted(
  { chart, arm: sleeve, poncho, ahead, kind }: Surface,
  cloths: Cloths,
  pattern: Scalar,
): Paint {
  const is = (id: number) => step(kind.sub(id).abs(), 0.5);
  const trim = is(kinds.trim);
  const brim = is(kinds.brim);
  const hat = is(kinds.hat).add(brim);
  const flag = is(kinds.flag);
  const screen = is(kinds.screen);
  const loose = vec3(...phoneBody)
    .mul(is(kinds.phone))
    .add(vec3(...phoneScreen).mul(screen))
    .add(vec3(...cupShell).mul(is(kinds.cup)))
    .add(vec3(...stickWood).mul(is(kinds.stick)));
  const body = step(kind, kinds.head + 0.5)
    .add(is(kinds.poncho))
    .mul(poncho.oneMinus());
  const colour = texture(cloths.body, chart.xy) as unknown as Quad;
  const mask = texture(cloths.mask, chart.xy) as unknown as Quad;
  const arm = smoothstep(0.4, 0.6, sleeve);
  const cloth = mask.r.mul(body);
  const dyed = patterned(pattern, chart, arm).clamp(0, 1);
  const stripes = at(chart.w, 0.34, 0.67);
  const front = chart.z.sub(0.5).abs().sub(0.5).negate();
  const badge = hat
    .sub(brim)
    .mul(
      smoothstep(
        0.8,
        1,
        vec2(front.div(0.046), chart.w.sub(0.3).div(0.115)).length(),
      ).oneMinus(),
    );
  const level = colour.g;
  const weave = level.mul(1.12);
  return {
    shirt: weave
      .mul(cloth)
      .mul(dyed.oneMinus())
      .add(poncho.mul(0.92))
      .add(flag.mul(stripes.oneMinus()).mul(0.9)),
    second: weave
      .mul(cloth)
      .mul(dyed)
      .add(trim.mul(0.85))
      .add(badge.mul(0.9))
      .add(flag.mul(stripes).mul(0.9)),
    trousers: weave.mul(mask.g).mul(body),
    cap: hat.mul(badge.oneMinus()).mul(brim.mul(0.12).oneMinus()).mul(0.88),
    rest: colour.rgb
      .mul(mask.r.add(mask.g).clamp(0, 1).oneMinus())
      .mul(body)
      .add(loose),
    chart,
    ahead,
    cloth: cloth.mul(arm.oneMinus()),
    screen,
  };
}

export function printed(
  map: THREE.Texture,
  { chart, ahead, cloth }: Paint,
  prints: Scalar,
): Scalar {
  const back = floor(prints.div(64).add(1e-3));
  const front = prints.sub(back.mul(64));
  const behind = step(ahead, 0);
  const index = floor(select(behind.greaterThan(0.5), back, front).add(0.5));
  const across = chart.z.sub(0.5);
  const u = mix(across.div(0.5), across.negate().div(0.66), behind).add(0.5);
  const v = mix(
    chart.w.sub(0.46).div(0.4),
    chart.w.sub(0.24).div(0.66),
    behind,
  );
  const inside = step(0, u).mul(step(u, 1)).mul(step(0, v)).mul(step(v, 1));
  const cell = vec2(index.mod(printColumns), floor(index.div(printColumns)));
  const place = cell
    .add(vec2(u.clamp(0.01, 0.99), v.clamp(0.01, 0.99).oneMinus()))
    .div(vec2(printColumns, printRows));
  const ink = texture(map, place) as unknown as Quad;
  return ink.r
    .mul(inside)
    .mul(cloth)
    .mul(step(index, noPrint - 0.5))
    .mul(smoothstep(0.15, 0.4, ahead.abs()));
}

export const lumaOf = (colour: Triple): Scalar =>
  colour.dot(vec3(0.2126, 0.7152, 0.0722));

export const hiddenProp = (point: FanPoint, held: Scalar): Scalar =>
  step(0.5, point.prop).mul(step(0.5, point.prop.sub(held).abs()));
