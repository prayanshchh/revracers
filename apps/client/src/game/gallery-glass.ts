import {
  clamp,
  float,
  floor,
  fract,
  fwidth,
  length,
  mix,
  normalize,
  normalView,
  smoothstep,
  step,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  type Colour,
  depthBehind,
  onlyWhere,
  type Pair,
  rolls,
  type Value,
  weatherAt,
} from "./facade-life.ts";

type Rgb = readonly [number, number, number];

export interface Gallery {
  s: Value;
  h: Value;
  storey: Value;
  mullion: Value;
  unit: number;
  low: number;
  high: number;
  glass: Rgb;
  frame: Rgb;
  band: Rgb;
  warmth: number;
  lit: number;
  where?: Value;
}

export interface GallerySurface {
  colour: Colour;
  rough: Value;
  light: Colour;
  normal: Colour;
  band: Value;
}

const roomDepth = 4.4;
const lampAcross = 1.9;
const lampBack = 1.5;
const lampBright = 2.3;
const halfFrame = 0.03;
const bandPiece = 2.4;
const paneTilt = 0.03;
const lounge: Rgb = [1, 0.61, 0.3];
const office: Rgb = [0.66, 0.82, 1];
const stage: Rgb = [0.62, 0.24, 1];

const placeWide = 0.86;
const party = 3.4;
const seatDrop = 0.44;

function limb(p: Pair, from: Pair, to: Pair, thick: number): Value {
  const reach = to.sub(from);
  const t = p.sub(from).dot(reach).div(reach.dot(reach)).clamp(0, 1);
  return length(p.sub(from).sub(reach.mul(t))).sub(thick);
}

export function company(
  along: Value,
  height: Value,
  floorKey: Value,
  spread: Value,
): Value {
  const row = floorKey.mul(7.9).floor();
  const place = along.div(placeWide);
  const guest = rolls(vec2(floor(place), row)).toVar();
  const pose = rolls(vec2(floor(place).add(31.7), row.add(5.3))).toVar();
  const crowd = rolls(vec2(floor(along.div(party)), row.add(11.9)));
  const present = step(guest.x, step(0.52, crowd.x).mul(0.66).add(0.05));
  const sat = step(0.7, pose.x);
  const y = height.add(sat.mul(seatDrop)).toVar();
  const tall = guest.z.mul(0.32).add(1.53).toVar();
  const part = y.div(tall).toVar();
  const hand = step(0.5, pose.y).mul(2).sub(1);
  const x = fract(place)
    .sub(0.5)
    .mul(placeWide)
    .add(guest.y.sub(0.5).mul(0.16))
    .add(pose.z.sub(0.5).mul(0.16).mul(part))
    .mul(hand)
    .toVar();
  const girth = pose.w.mul(0.36).add(0.7);
  const nod = pose.z.sub(0.5).mul(0.07);
  const skull = length(
    vec2(x.sub(nod).div(0.082), y.sub(tall.sub(0.12)).div(0.12)),
  )
    .sub(1)
    .mul(0.085);
  const neck = x
    .sub(nod.mul(0.6))
    .abs()
    .sub(0.05)
    .max(part.sub(0.9))
    .max(part.sub(0.8).negate());
  const slope = part.sub(0.79).div(0.055).clamp(0, 1);
  const flank = mix(
    mix(float(0.17), float(0.15), smoothstep(0.42, 0.62, part)),
    float(0.205),
    smoothstep(0.6, 0.76, part),
  )
    .mul(girth)
    .mul(slope.mul(slope).mul(0.72).oneMinus());
  const stride = part.sub(0.44).negate().mul(guest.w.mul(0.16)).max(0);
  const trunk = x
    .abs()
    .sub(flank.add(stride.mul(0.5)))
    .max(part.sub(0.845).mul(tall))
    .max(stride.sub(x.abs()).sub(0.03));
  const shoulder = vec2(girth.mul(0.18), tall.mul(0.79));
  const elbow = vec2(girth.mul(0.2).add(0.075), tall.mul(0.63));
  const busy = step(0.45, pose.z);
  const palm = mix(
    vec2(girth.mul(0.17).add(0.03), tall.mul(0.5)),
    vec2(0.15, tall.mul(0.74)),
    busy,
  );
  const p = vec2(x, y);
  const shape = skull
    .min(neck)
    .min(trunk)
    .min(limb(p, shoulder, elbow, 0.042))
    .min(limb(p, elbow, palm, 0.034));
  const soft = spread.mul(0.8).max(0.024);
  const figure = smoothstep(soft, soft.negate(), shape)
    .mul(present)
    .mul(
      mix(
        guest.y.mul(0.5).add(0.5),
        guest.w.mul(0.3).add(0.7),
        step(part, 0.5),
      ),
    );
  const low = crowd.z.mul(0.24).add(0.7);
  const table = smoothstep(soft, soft.negate(), height.sub(low))
    .mul(step(crowd.y, 0.62))
    .mul(
      smoothstep(
        soft,
        soft.negate(),
        fract(along.div(party))
          .sub(crowd.z.mul(0.2).add(0.4))
          .abs()
          .sub(crowd.w.mul(0.18).add(0.17))
          .mul(party),
      ),
    );
  return figure.max(table.mul(0.92));
}

export function gallery(plan: Gallery): GallerySurface {
  const { s, h, storey, mullion, unit, low, high } = plan;
  const relief = depthBehind(s, h);
  const slide = relief.slide.toVar();
  const at = vec2(s.div(mullion), h.div(storey));
  const level = floor(at.y);
  const v = fract(at.y);
  const across = fract(at.x);
  const spread = fwidth(at.x).max(fwidth(at.y));
  const near = smoothstep(0.7, 0.25, spread);
  const edge = spread.mul(0.6).add(0.006);
  const glazed = smoothstep(edge.negate(), edge, v.sub(low)).mul(
    smoothstep(edge, edge.negate(), v.sub(high)),
  );
  const rail = float(halfFrame).div(mullion);
  const post = smoothstep(
    fwidth(at.x).mul(0.7).add(rail).add(0.006),
    rail,
    across.sub(0.5).abs().sub(0.5).abs(),
  ).mul(near);
  const pane = glazed.mul(post.oneMinus()).toVar();

  const headroom = v
    .oneMinus()
    .sub(1 - high)
    .mul(storey);
  const footroom = v.sub(low).mul(storey);
  const toCeiling = headroom.max(0).div(slide.y.max(0.03));
  const toFloor = footroom.max(0).div(slide.y.negate().max(0.03));
  const hit = toCeiling.min(toFloor).min(roomDepth).toVar();
  const ceiling = step(toCeiling, hit.add(1e-4));
  const ground = step(toFloor, hit.add(1e-4));
  const along = s.add(slide.x.mul(hit));
  const height = footroom.add(slide.y.mul(hit));
  const suite = along.div(mullion.mul(unit)).add(level.mul(0.37));
  const who = rolls(vec2(floor(suite), level.mul(3.7).add(1.3))).toVar();
  const open = step(who.x, plan.lit);
  const power = open.mul(who.y.mul(who.y).mul(0.95).add(0.24)).add(0.035);
  const tone = mix(
    mix(
      vec3(...office),
      vec3(...lounge),
      clamp(who.z.sub(0.5).mul(0.9).add(plan.warmth), 0, 1),
    ),
    vec3(...stage),
    step(0.95, who.w),
  );
  const lampAt = fract(vec2(along.div(lampAcross), hit.div(lampBack))).sub(0.5);
  const lamp = mix(
    float(0.05),
    smoothstep(0.17, 0.07, length(lampAt.mul(vec2(1, 0.8)))),
    near,
  );
  const crowd = onlyWhere(
    pane
      .mul(near)
      .mul(ceiling.max(ground).oneMinus())
      .mul(plan.where ?? float(1)),
    [along, height, level.add(who.z), fwidth(along)],
    (...at) => vec4(company(...at), 0, 0, 0),
  ).x;
  const board = along.div(1.35);
  const fitted = rolls(vec2(floor(board), level.mul(1.9).add(who.w))).toVar();
  const picture = step(0.83, fitted.x)
    .mul(step(0.12, fract(board)))
    .mul(step(fract(board), 0.88))
    .mul(step(1.25, height))
    .mul(step(height, fitted.y.mul(0.5).add(1.9)))
    .mul(fitted.z.mul(1.1).add(0.35));
  const paper = weatherAt(vec2(along.mul(0.047), level.mul(0.29))).r;
  const wall = headroom
    .sub(slide.y.mul(hit))
    .mul(-0.75)
    .exp()
    .mul(0.46)
    .add(paper.mul(0.24))
    .add(0.05)
    .mul(fitted.y.mul(0.34).add(0.8))
    .add(picture.mul(near))
    .mul(mix(float(0.25), crowd, near).mul(0.8).oneMinus());
  const inside = mix(
    mix(wall, float(0.1), ground),
    lamp.mul(lampBright).add(0.13),
    ceiling,
  );
  const own = rolls(vec2(floor(at.x), level.mul(5.1).add(7.7))).toVar();
  const run = rolls(
    vec2(floor(at.x.div(unit).add(level.mul(0.37))), level.mul(4.3).add(19.1)),
  ).toVar();
  const hung = step(0.68, run.x)
    .mul(step(0.14, own.w))
    .max(step(0.95, own.w).mul(0.8));
  const drop = run.y
    .mul(0.72)
    .add(0.08)
    .add(step(0.55, own.x).mul(own.y.sub(0.5)).mul(0.36))
    .clamp(0.05, 0.94)
    .mul(high - low);
  const blind = step(high, v.add(drop)).mul(hung);
  const light = tone
    .mul(power)
    .mul(mix(inside, headroom.mul(0.09).oneMinus().mul(0.2), blind))
    .mul(pane);

  const piece = s.div(bandPiece);
  const cut = rolls(vec2(floor(piece), level.mul(2.3).add(3.1)));
  const soil = weatherAt(vec2(s.mul(0.113), h.mul(0.03)));
  const soft = fwidth(s);
  const joint = smoothstep(
    soft.add(0.018),
    soft.mul(0.4),
    fract(piece).sub(0.5).abs().sub(0.5).abs().mul(bandPiece),
  ).mul(smoothstep(0.35, 0.08, soft));
  const drips = smoothstep(0.45, 0.8, soil.g);
  const worn = cut.x
    .sub(0.5)
    .mul(0.13)
    .add(1)
    .mul(joint.mul(0.5).oneMinus())
    .mul(drips.mul(0.3).oneMinus())
    .mul(soil.r.mul(0.24).add(0.88));
  const slat = mix(
    float(0.8),
    fract(h.mul(14)).mul(0.5).add(0.55),
    smoothstep(0.03, 0.012, fwidth(h)),
  );
  const cloth = mix(
    vec3(...plan.glass),
    vec3(0.3, 0.29, 0.27).mul(slat),
    blind.mul(run.z.mul(0.12).add(0.17)),
  );
  const film = soil.a.mul(0.5).add(0.75);
  return {
    colour: mix(
      mix(vec3(...plan.band).mul(worn), vec3(...plan.frame), post.mul(glazed)),
      cloth.mul(film),
      pane,
    ),
    rough: mix(float(0.66), soil.r.mul(0.12).add(0.05), pane),
    light,
    normal: normalize(
      normalView
        .add(relief.along.mul(own.y.sub(0.5)).mul(pane).mul(near).mul(paneTilt))
        .add(relief.up.mul(own.z.sub(0.5)).mul(pane).mul(near).mul(paneTilt)),
    ),
    band: glazed.oneMinus().mul(worn),
  };
}
