import * as THREE from "three/webgpu";
import {
  atan,
  attribute,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  ivec2,
  mix,
  normalize,
  select,
  sign,
  sin,
  smoothstep,
  step,
  texture,
  textureLoad,
  time,
  vec2,
  vec3,
} from "three/tsl";
import type { FanAsset, PoseBook } from "./crowd-asset.ts";
import { boneCount, poseColumns } from "./crowd-asset.ts";
import { acts, choices, dealt, roles, states } from "./crowd-acts.ts";
import { actRow } from "./crowd-models.ts";

type Scalar = THREE.Node<"float">;
type Triple = THREE.Node<"vec3">;
type Quad = THREE.Node<"vec4">;

export const lapBins = 256;
export const sightReach = 200;
const texelsPerAct = 2;
const clipRate = 15;
const holdSeconds = [4.5, 9.5] as const;
const fadeShare = 0.09;
const glance = 1.2;
const strollSpeed = 1.05;

export interface CrowdSignals {
  poses: THREE.DataTexture;
  rows: number;
  width: number;
  table: THREE.DataTexture;
  mood: THREE.DataTexture;
}

export function moodMap(): THREE.DataTexture {
  const map = new THREE.DataTexture(
    new Float32Array(lapBins * 4),
    lapBins,
    1,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  map.minFilter = THREE.NearestFilter;
  map.magFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  return map;
}

export function actTable(asset: FanAsset, book: PoseBook): THREE.DataTexture {
  const data = new Float32Array(choices * states.length * texelsPerAct * 4);
  const spriteAt = new Map<string, number>();
  let sprites = 0;
  for (const { clip, frames } of acts) {
    spriteAt.set(clip, sprites);
    sprites += frames.length;
  }
  states.forEach((state, row) => {
    dealt(state).forEach((clip, column) => {
      const played = acts.find((item) => item.clip === clip);
      const { start, count } = actRow(book, asset, played?.pose ?? clip);
      const at = (row * texelsPerAct * choices + column) * 4;
      data.set([start, count, played?.prop ?? 0, 0], at);
      data.set(
        [
          spriteAt.get(clip) ?? 0,
          played?.frames.length ?? 1,
          played?.cycles ?? 1,
          count,
        ],
        at + choices * 4,
      );
    });
  });
  const map = new THREE.DataTexture(
    data,
    choices,
    states.length * texelsPerAct,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  map.minFilter = THREE.NearestFilter;
  map.magFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  return map;
}

export interface Fan {
  spot: Quad;
  mood: Quad;
  wear: Quad;
  role: Quad;
}

export function fanAttributes(): Fan {
  return {
    spot: attribute<"vec4">("fanSpot", "vec4"),
    mood: attribute<"vec4">("fanMood", "vec4"),
    wear: attribute<"vec4">("fanWear", "vec4"),
    role: attribute<"vec4">("fanRole", "vec4"),
  };
}

export function unpacked(colour: Scalar): Triple {
  const red = floor(colour.div(65536));
  const green = floor(colour.sub(red.mul(65536)).div(256));
  const blue = colour.sub(red.mul(65536)).sub(green.mul(256));
  const level = vec3(red, green, blue).div(255);
  return level.mul(level);
}

const drawnFrom = (seed: Scalar, salt: Scalar): Scalar =>
  fract(sin(seed.mul(913.7).add(salt.mul(17.31))).mul(43758.5453));

const tempoOf = (seed: Scalar): Scalar =>
  drawnFrom(seed, float(4)).mul(0.24).add(0.88);

export const clipPhase = (seed: Scalar, frames: Scalar, salt = 7): Scalar =>
  fract(
    time
      .mul(tempoOf(seed))
      .mul(clipRate)
      .div(frames)
      .add(drawnFrom(seed, float(salt))),
  );

export interface Behaviour {
  rowA: Scalar;
  rowB: Scalar;
  blend: Scalar;
  prop: Scalar;
  risen: Scalar;
  yaw: Scalar;
  lean: Scalar;
  sprite: Scalar;
  stroll: Triple;
  heading: Scalar;
}

const isRole = (role: Scalar, name: keyof typeof roles): Scalar =>
  step(role.sub(roles[name]).abs(), 0.5);

export function behaviour(
  { mood, role: job }: Pick<Fan, "mood" | "role">,
  { table, mood: moods }: CrowdSignals,
  rise: { start: number; count: number },
): Behaviour {
  const [heading, lap, seed, side] = [mood.x, mood.y, mood.z, mood.w];
  const role = job.z;
  const drawn = (salt: Scalar) => drawnFrom(seed, salt);
  const roll = (salt: number) => drawn(float(salt));
  const bin = lap.mul(lapBins).sub(0.5);
  const under = floor(bin);
  const bins = float(lapBins);
  const load = (at: Scalar) =>
    textureLoad(moods, ivec2(at.add(bins).mod(bins).toInt(), 0)) as Quad;
  const field = mix(load(under), load(under.add(1)), bin.sub(under)).toVar();
  const seated = isRole(role, "seat").toVar();
  const nerve = roll(1).mul(0.72).add(0.08);
  const risen = mix(
    float(1),
    smoothstep(nerve, nerve.add(0.2), field.x),
    seated,
  ).toVar();
  const calmness = roll(2).mul(0.75).add(0.05);
  const heat = smoothstep(calmness, calmness.add(0.16), field.y).toVar();

  const hold = mix(float(holdSeconds[0]), float(holdSeconds[1]), roll(3));
  const beat = time.div(hold).add(seed.mul(61.7)).toVar();
  const turn = floor(beat);
  const fade = smoothstep(1 - fadeShare, 1, fract(beat));
  const up = step(0.5, risen);
  const base = select(
    seated.mul(up).greaterThan(0.5),
    float(roles.stand),
    role,
  );
  const excited = step(1, heat);
  const stirred = step(1e-4, heat);
  const moving = stirred.sub(excited);
  const choose = (hot: Scalar, at: Scalar) => {
    const column = floor(
      drawn(at.mod(97).add(5).add(hot.mul(41))).mul(choices),
    );
    const row = base.mul(2).add(hot).mul(texelsPerAct);
    return [0, 1].map((k) =>
      (
        textureLoad(table, ivec2(column.toInt(), row.add(k).toInt())) as Quad
      ).toVar(),
    ) as unknown as [Quad, Quad];
  };
  const [playA, spriteA] = choose(excited, turn);
  const [playB, spriteB] = choose(stirred, turn.add(moving.oneMinus()));
  const solo = step(roles.pole - 0.5, role);
  const mixed = mix(fade, heat, moving).mul(solo.oneMinus());
  const tempo = tempoOf(seed);
  const frameA = playA.x.add(clipPhase(seed, playA.y).mul(playA.y));
  const frameB = playB.x.add(clipPhase(seed, playB.y, 8).mul(playB.y));
  const riseFrame = float(rise.start).add(risen.mul(rise.count - 1));
  const low = step(1e-4, risen).mul(step(risen, 0.25));
  const middle = step(0.25, risen).mul(step(risen, 0.75));
  const high = step(0.75, risen).mul(step(risen, 1 - 1e-4));
  const changing = low.add(middle).add(high).clamp(0, 1).mul(seated).toVar();
  const rising = low
    .mul(smoothstep(0, 0.25, risen))
    .add(middle)
    .add(high.mul(smoothstep(0.75, 1, risen).oneMinus()));
  const main = step(0.5, mixed);
  const rowA = select(
    changing.greaterThan(0.5),
    select(main.greaterThan(0.5), frameB, frameA),
    frameA,
  );
  const rowB = select(changing.greaterThan(0.5), riseFrame, frameB);
  const blend = select(changing.greaterThan(0.5), rising, mixed);
  const strong = select(main.greaterThan(0.5), playB, playA);
  const prop = select(
    changing.mul(step(0.5, rising)).greaterThan(0.5),
    float(0),
    strong.z,
  );
  const cell = select(main.greaterThan(0.5), spriteB, spriteA);
  const cycle = fract(
    time.mul(tempo).mul(clipRate).div(cell.w).mul(cell.z).add(roll(9)),
  );
  const riseAt = acts
    .slice(
      0,
      acts.findIndex(({ clip }) => clip === "rise"),
    )
    .reduce((sum, { frames }) => sum + frames.length, 0);
  const sprite = select(
    changing.mul(step(0.5, rising)).greaterThan(0.5),
    float(riseAt).add(step(0.5, risen)),
    cell.x.add(floor(cycle.mul(cell.y))),
  );
  const strolls = isRole(role, "walk").toVar();
  const watch = solo
    .mul(0.75)
    .add(isRole(role, "steward").mul(0.6))
    .add(strolls)
    .clamp(0, 1)
    .oneMinus();
  const wander = sin(time.mul(0.37).add(seed.mul(40))).mul(0.22);
  const yaw = atan(field.z.mul(sightReach), side.abs().max(9))
    .mul(sign(side))
    .clamp(-glance, glance)
    .mul(field.w)
    .add(wander.mul(field.w.oneMinus()))
    .mul(watch);
  const lean = mix(
    mix(float(0.5), float(0.32), seated.mul(up.oneMinus())),
    float(0.22),
    isRole(role, "rail"),
  );
  const span = job.w.max(0.01);
  const pace = fract(
    time.mul(strollSpeed).div(span.mul(2)).add(seed.mul(7.7)),
  ).mul(2);
  const outward = step(pace, 1);
  const gone = pace.sub(1).abs().oneMinus().mul(span).mul(strolls);
  const forward = vec3(sin(heading), side, cos(heading));
  return {
    rowA,
    rowB,
    blend,
    prop,
    risen,
    yaw,
    lean,
    sprite,
    stroll: forward.mul(gone),
    heading: heading.add(strolls.mul(outward.oneMinus()).mul(Math.PI)),
  };
}

export interface Rig {
  bone: (index: Scalar) => [turn: Quad, shift: Quad];
  pivot: (index: number) => Triple;
  torso: Scalar;
  head: Scalar;
}

const sampled = (
  { poses, rows, width }: CrowdSignals,
  column: Scalar,
  row: Scalar,
): Quad =>
  texture(
    poses,
    vec2(column.add(0.5).div(width), row.add(0.5).div(rows)),
  ).level(float(0));

const aligned = (lead: Quad, turn: Quad): Scalar =>
  select(dot(lead, turn).lessThan(0), -1, 1);

export function stillRig(signals: CrowdSignals, bones: Quad, row: Scalar): Rig {
  const first = floor(bones.x.div(poseColumns / 2)).mul(poseColumns);
  return {
    bone: (index) => [
      sampled(signals, index.mul(2), row).toVar(),
      sampled(signals, index.mul(2).add(1), row),
    ],
    pivot: (index) =>
      sampled(signals, first.add(boneCount * 2 + index), row).xyz,
    torso: float(0),
    head: float(0),
  };
}

export function blendedBone(
  signals: CrowdSignals,
  column: Scalar,
  { rowA, rowB, blend }: Pick<Behaviour, "rowA" | "rowB" | "blend">,
): [turn: Quad, shift: Quad] {
  const next = column.add(1);
  const lead = sampled(signals, column, rowA).toVar();
  const other = sampled(signals, column, rowB).toVar();
  const share = blend.mul(aligned(lead, other)).toVar();
  const rest = blend.oneMinus();
  const turn = lead.mul(rest).add(other.mul(share)).toVar();
  const shift = sampled(signals, next, rowA)
    .mul(rest)
    .add(sampled(signals, next, rowB).mul(share));
  const size = turn.length().max(1e-5).toVar();
  return [turn.div(size), shift.div(size)];
}

export const blendedPivot = (
  signals: CrowdSignals,
  column: Scalar,
  { rowA, rowB, blend }: Pick<Behaviour, "rowA" | "rowB" | "blend">,
): Quad =>
  mix(sampled(signals, column, rowA), sampled(signals, column, rowB), blend);

const spinAbout = (v: Triple, angle: Scalar): Triple => {
  const c = cos(angle).toVar();
  const s = sin(angle).toVar();
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
};

export const aroundUp = spinAbout;

export interface Skinned {
  place: Triple;
  normal: Triple;
}

export function skinned(
  point: { place: Quad; facing: Quad; bones: Quad },
  rig: Rig,
): Skinned {
  const share = point.place.w;
  const [turnA, shiftA] = rig.bone(point.bones.x);
  const [turnB, shiftB] = rig.bone(point.bones.y);
  const other = share.mul(aligned(turnA, turnB)).toVar();
  const real = turnA.mul(share.oneMinus()).add(turnB.mul(other)).toVar();
  const dual = shiftA.mul(share.oneMinus()).add(shiftB.mul(other));
  const size = real.length().max(1e-5).toVar();
  const r = real.div(size).toVar();
  const d = dual.div(size).toVar();
  const spin = (v: Triple) =>
    v.add(cross(r.xyz, cross(r.xyz, v).add(v.mul(r.w))).mul(2));
  const moved = spin(point.place.xyz)
    .add(r.w.mul(d.xyz).sub(d.w.mul(r.xyz)).add(cross(r.xyz, d.xyz)).mul(2))
    .toVar();
  const hips = rig.pivot(0).toVar();
  const neck = rig.pivot(1).toVar();
  const torsoTurn = rig.torso.mul(point.facing.w).toVar();
  const headTurn = rig.head.mul(point.bones.w.div(255)).toVar();
  const nodded = spinAbout(moved.sub(neck), headTurn).add(neck).toVar();
  return {
    place: spinAbout(nodded.sub(hips), torsoTurn).add(hips),
    normal: spinAbout(
      spin(normalize(point.facing.xyz)).toVar(),
      headTurn.add(torsoTurn),
    ),
  };
}
