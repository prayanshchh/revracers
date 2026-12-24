import type * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  positionLocal,
  sin,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { groundNoise } from "./ground-noise.ts";
import type { UseDistances } from "./ground-use.ts";

type Share = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

const wheelGap = 0.84;
const serviceRun = 6.4;
const marshalRun = 2.7;

type Sample = (at: THREE.Node<"vec2">) => THREE.Node<"vec4">;

export function sandGrain(soil: THREE.Texture): Sample {
  return (at) => {
    const read = texture(soil, at);
    return vec4(read.r, read.g, read.b.sub(0.58).mul(1.9), read.a);
  };
}

const photoSize = 2048;
const blurredFrom = 5;
const photoContrast = 4.5;

export function photoGrain(photo: THREE.Texture, mean: number): Sample {
  const level = (at: THREE.Node<"vec2">) =>
    texture(photo, at)
      .level(
        fwidth(at).length().mul(photoSize).max(1e-4).log2().max(blurredFrom),
      )
      .rgb.dot(vec3(1 / 3))
      .div(mean * 2)
      .sub(0.5)
      .mul(photoContrast)
      .add(0.5)
      .clamp(0, 1);
  return (at) => {
    const first = level(at);
    const second = level(at.yx.mul(0.83).add(0.37));
    return vec4(
      first,
      second,
      first.mul(second),
      second.sub(first).mul(0.5).add(0.5),
    );
  };
}

export const untrodden: UseDistances = {
  stand: float(12),
  wall: float(12),
  road: float(12),
  line: float(12),
};

export function groundGrain(sample: Sample = groundNoise) {
  const at = positionLocal.xz;
  const footprint = fwidth(at).length();
  return {
    at,
    footprint,
    sample,
    fields: sample(at.div(61)),
    clumps: sample(at.div(8.3).add(0.41)),
    fine: sample(at.div(1.37).add(0.17)),
    close: smoothstep(0.09, 0.012, footprint),
    near: smoothstep(0.5, 0.06, footprint),
  };
}

export type GroundGrain = ReturnType<typeof groundGrain>;

function band(value: Share, centre: number, half: number): Share {
  return smoothstep(half, half * 0.35, value.sub(centre).abs());
}

function wheelRuts(distance: Share, run: number, wander: Share): Share {
  const from = distance.add(wander.sub(0.5).mul(1.3)).sub(run).abs();
  return smoothstep(0.34, 0.1, from.sub(wheelGap).abs());
}

function traffic(use: UseDistances, grain: GroundGrain) {
  const { fields, clumps, near } = grain;
  const stand = use.stand.add(clumps.r.sub(0.5).mul(2.4));
  const under = smoothstep(0.9, -1.6, stand);
  const trodden = smoothstep(3.6, 0.6, stand)
    .mul(under.oneMinus())
    .mul(smoothstep(0.3, 0.72, fields.g.mul(0.5).add(clumps.g.mul(0.5))));
  const driven = smoothstep(0.24, 0.5, fields.r);
  const service = wheelRuts(use.stand, serviceRun, fields.g)
    .mul(driven)
    .add(wheelRuts(use.wall, marshalRun, fields.a).mul(driven.oneMinus()))
    .min(1)
    .mul(smoothstep(0.25, 0.6, clumps.a.mul(0.4).add(clumps.r.mul(0.6))))
    .mul(near.mul(0.75).add(0.25));
  const shoulder = smoothstep(1.5, 0.1, use.road.add(clumps.g.mul(1.1)));
  const footed = band(use.wall.add(fields.a.mul(0.9)), 1.5, 0.75).mul(
    smoothstep(0.42, 0.66, fields.g),
  );
  return { under, trodden, service, shoulder, footed };
}

export interface LawnLook {
  soil: Colour;
  straw: Colour;
  clover: Colour;
  sheen: number;
  litter: number;
  bare: number;
}

export function wornLawn(
  grass: { colour: Colour; relief: Share },
  use: UseDistances,
  look: LawnLook,
  grain: GroundGrain,
): { colour: Colour; relief: Share } {
  const { fields, clumps, fine, close, near } = grain;
  const { under, trodden, service, shoulder, footed } = traffic(use, grain);
  const bright = grass.colour.dot(vec3(0.3, 0.59, 0.11));
  const vigour = fields.r
    .sub(0.5)
    .mul(0.34)
    .add(clumps.r.sub(0.5).mul(0.3))
    .add(1);
  const blades = bright.div(look.sheen).clamp(0.35, 1.9);
  const dry = smoothstep(
    0.56,
    0.8,
    fields.g
      .mul(0.52)
      .add(clumps.g.mul(0.34))
      .add(fine.a.mul(0.14))
      .add(blades.sub(1).mul(0.22)),
  ).mul(0.56);
  const patch = smoothstep(0.12, 0.42, clumps.b).mul(
    smoothstep(0.42, 0.62, fields.a),
  );
  const lush = mix(
    grass.colour.mul(vigour),
    look.clover.mul(bright).mul(fine.b.mul(0.8).add(0.66)),
    patch.mul(0.42),
  );
  const parched = mix(lush, look.straw.mul(blades), dry.max(under.mul(0.24)));
  const wear = under
    .mul(fields.a.mul(0.5).add(clumps.r.mul(0.55)).add(0.1))
    .max(trodden.mul(0.62))
    .max(service.mul(0.72))
    .max(shoulder.mul(0.66))
    .max(footed.mul(0.5))
    .max(
      smoothstep(
        0.56,
        0.82,
        clumps.r.mul(0.6).add(fields.g.mul(0.4)).add(fine.r.sub(0.5).mul(0.34)),
      ).mul(look.bare),
    );
  const thin = smoothstep(
    0.36,
    0.74,
    wear
      .mul(0.92)
      .add(fine.a.sub(0.5).mul(0.34).mul(near))
      .sub(blades.sub(1).mul(0.16)),
  );
  const grit = grain.sample(grain.at.div(0.31).add(0.71));
  const pebbled = fine.b
    .mul(0.35)
    .add(fine.g.mul(0.5))
    .add(0.62)
    .mul(grit.a.sub(0.5).mul(1.1).add(grit.b.mul(0.5)).mul(close).add(1));
  const strawed = smoothstep(1.12, 1.55, blades.add(fine.g.sub(0.5).mul(0.3)));
  const earth = mix(
    look.soil.mul(pebbled).mul(mix(float(1), float(0.72), service.mul(near))),
    look.straw.mul(blades),
    strawed.mul(look.bare).mul(0.7),
  );
  const flakes = smoothstep(0.42, 0.55, fine.b)
    .mul(smoothstep(0.5, 0.75, clumps.a))
    .mul(close)
    .mul(look.litter);
  const colour = mix(
    mix(parched, earth, thin.mul(0.88)),
    vec3(0.2, 0.115, 0.03),
    flakes,
  );
  return {
    colour,
    relief: grass.relief
      .mul(thin.mul(-0.75).add(1))
      .mul(vigour)
      .add(clumps.r.mul(0.05))
      .sub(service.mul(0.045))
      .add(fine.b.mul(thin).mul(0.012)),
  };
}

function strideMarks(grain: GroundGrain): Share {
  const heel = grain.sample(grain.at.div(vec2(9.1, 7.3)).add(0.63)).b;
  return smoothstep(0.32, 0.5, heel).mul(grain.close);
}

export interface SandLook {
  packed: Colour;
  loose: Colour;
  stone: Colour;
}

export function wornSand(
  sand: { colour: Colour; relief: Share },
  use: UseDistances,
  look: SandLook,
  grain: GroundGrain,
): { colour: Colour; relief: Share } {
  const { at, fields, clumps, fine, close, near } = grain;
  const { under, trodden, service, shoulder, footed } = traffic(use, grain);
  const beaten = under
    .mul(0.95)
    .max(trodden.mul(0.8))
    .max(shoulder.mul(0.6))
    .max(footed.mul(0.7));
  const steps = strideMarks(grain).mul(beaten);
  const blown = smoothstep(2.1, 0.25, use.wall.add(clumps.r.mul(1.5))).mul(
    smoothstep(0.32, 0.7, fields.g.mul(0.6).add(clumps.g.mul(0.4))),
  );
  const comb = at.x
    .mul(31)
    .add(at.y.mul(17))
    .add(clumps.r.mul(17))
    .add(clumps.g.mul(9));
  const ripples = sin(comb)
    .mul(smoothstep(2.4, 0.7, fwidth(comb)))
    .mul(
      blown
        .max(smoothstep(0.58, 0.78, fields.a).mul(0.7))
        .mul(beaten.oneMinus()),
    );
  const scattered = smoothstep(0.5, 0.58, fine.b)
    .mul(smoothstep(0.55, 0.8, clumps.a.mul(0.5).add(fields.g.mul(0.5))))
    .mul(close);
  const tone = fields.r
    .sub(0.5)
    .mul(0.2)
    .add(clumps.g.sub(0.5).mul(0.13))
    .add(1);
  const packed = mix(
    sand.colour,
    look.packed.mul(fine.g.mul(0.3).add(0.85)),
    beaten.mul(0.68),
  );
  const tracked = packed.mul(service.mul(0.24).oneMinus());
  const drifted = mix(
    tracked,
    look.loose.mul(fine.a.mul(0.16).add(0.92)),
    blown.mul(0.7),
  );
  const colour = mix(
    drifted.mul(tone).mul(ripples.mul(0.07).add(1)),
    look.stone.mul(fine.g.mul(0.6).add(0.6)),
    scattered.mul(0.8),
  ).mul(steps.mul(0.2).oneMinus());
  return {
    colour,
    relief: sand.relief
      .mul(beaten.max(blown).mul(-0.6).add(1))
      .add(ripples.mul(0.008))
      .add(scattered.mul(0.02))
      .sub(steps.mul(0.016))
      .sub(service.mul(near).mul(0.03)),
  };
}

const cutLength = 27;
const cutLane = 3.4;

function utilityCuts(across: Share, along: Share) {
  const cell = vec2(floor(across.div(cutLane)), floor(along.div(cutLength)));
  const roll = (salt: number) =>
    fract(sin(cell.dot(vec2(12.99, 78.23)).add(salt)).mul(43758.55));
  const from = vec2(
    fract(across.div(cutLane)).sub(0.5).mul(cutLane),
    fract(along.div(cutLength)).sub(0.5).mul(cutLength),
  )
    .abs()
    .sub(vec2(roll(3.1).mul(0.8).add(0.5), roll(7.7).mul(4).add(1.1)));
  const outside = from.x.max(from.y);
  const present = step(roll(1.9), 0.3);
  const soft = fwidth(outside).max(0.004);
  return {
    inside: smoothstep(soft, soft.negate(), outside).mul(present),
    tar: smoothstep(soft.add(0.035), soft.mul(0.4), outside.abs()).mul(present),
    fresh: roll(5.3),
  };
}

export function wornStreet(
  asphalt: Colour,
  use: UseDistances,
  grit: Colour,
  grain: GroundGrain,
  lanes: { across: Share; along: Share },
): { colour: Colour; relief: Share } {
  const { fields, clumps, fine, near } = grain;
  const { inside, tar, fresh } = utilityCuts(lanes.across, lanes.along);
  const patched = asphalt.mul(mix(float(1), fresh.mul(0.34).add(0.7), inside));
  const spill = smoothstep(
    0.34,
    0.74,
    clumps.b.add(clumps.a.sub(0.5).mul(0.55)).add(fine.r.sub(0.5).mul(0.3)),
  )
    .mul(smoothstep(0.5, 0.74, fields.g))
    .mul(0.15);
  const sealed = smoothstep(0.011, 0.004, fields.r.sub(0.52).abs())
    .mul(smoothstep(0.5, 0.62, fields.a))
    .mul(near)
    .max(tar.mul(0.8));
  const gutter = smoothstep(
    0.95,
    0.08,
    use.wall.add(clumps.g.mul(0.75)).add(fine.a.sub(0.5).mul(0.3)),
  );
  const run = smoothstep(1.7, 0.2, use.wall).mul(
    smoothstep(0.56, 0.8, clumps.a.mul(0.6).add(fields.g.mul(0.4))),
  );
  const stained = patched
    .mul(spill.add(run.mul(0.26)).oneMinus())
    .mul(clumps.r.sub(0.5).mul(0.16).add(1));
  return {
    colour: mix(
      mix(stained, vec3(0.017, 0.017, 0.018), sealed.mul(0.72)),
      grit.mul(fine.g.mul(0.6).add(0.62)),
      gutter.mul(0.62),
    ),
    relief: sealed.mul(0.004).add(gutter.mul(fine.b).mul(0.008)),
  };
}
