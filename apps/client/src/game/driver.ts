import * as THREE from "three/webgpu";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { boostMode } from "./energy.ts";
import { frameIndex } from "./frame-layout.ts";
import { Paddles } from "./wheel-paddles.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const wheelCentre = new THREE.Vector3(0, 0.6, 0.535);
const wheelTilt = THREE.MathUtils.degToRad(14);
export const steeringColumn = new THREE.Vector3(
  0,
  -Math.sin(wheelTilt),
  Math.cos(wheelTilt),
);
const wheelUp = new THREE.Vector3(0, Math.cos(wheelTilt), Math.sin(wheelTilt));
const gripCentre = new THREE.Vector3(0.139, 0.591, 0.541);
const comfort = 0.455;
const protract = 0.095;
const swivelAtRest = THREE.MathUtils.degToRad(26);
const swivelLowered = 0.45;
const swivelRaised = -0.62;
const swivelRange = [
  THREE.MathUtils.degToRad(-10),
  THREE.MathUtils.degToRad(72),
] as const;
const reachShare = 0.997;
const nearTwist = 0.4;
const foldSpan = 0.62;
const slipShare = 0.055;
const slipMost = 0.09;
const longestStep = 0.25;
const gripRate = 7;
const pullSeconds = { start: 0.045, hold: 0.05, end: 0.17 };
const pressSeconds = { lift: 0.09, press: 0.08, hold: 0.07, end: 0.2 };
const readyAngle = -5;
const pullAngle = 9;
const pullShare: Record<number, number> = { 2: 1, 3: 0.75 };
const looseAngle = -3.2;
const straight = { flex: 0, aside: 0 };
const buzzHertz = 23;
const buzzReach = 0.9;
const lift = [-10, 1.5, 0, -8, -7] as const;
const press = [7, 2, 0, -8, -11.5] as const;
const arms = [
  "clavicle",
  "upper",
  "upper-twist",
  "lower",
  "lower-twist",
  "wrist",
] as const;
const fingers = [1, 2, 3, 4, 5] as const;
const joints = [1, 2, 3] as const;
const reachOfDriver = new THREE.Sphere(new THREE.Vector3(0, 0.45, 0.25), 0.72);

type ArmBone = (typeof arms)[number];

interface Finger {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
}

interface Bend {
  flex: number;
  aside: number;
}

interface Side {
  mirror: 1 | -1;
  bones: Record<ArmBone, THREE.Object3D>;
  fingers: Finger[];
  pulled: number;
  pressed: number;
}

export interface ArmFolds {
  value: THREE.Vector2;
}

function smooth(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function pulse(age: number, start: number, hold: number, end: number): number {
  if (age < 0) return 0;
  if (age < start) return smooth(age / start);
  return 1 - smooth((age - start - hold) / end);
}

function named(root: THREE.Object3D, name: string): THREE.Object3D {
  const found = root.getObjectByName(name);
  if (!found) throw new Error(`driver model has no ${name}`);
  return found;
}

function sideOf(root: THREE.Object3D, name: string, mirror: 1 | -1): Side {
  const bones = Object.fromEntries(
    arms.map((bone) => [bone, named(root, `${name}-${bone}`)]),
  ) as Record<ArmBone, THREE.Object3D>;
  return {
    mirror,
    bones,
    fingers: fingers.flatMap((digit) =>
      joints.map((joint) => {
        const bone = named(
          root,
          `${name}-finger${String(digit)}-${String(joint)}`,
        );
        return { bone, rest: bone.quaternion.clone() };
      }),
    ),
    pulled: Infinity,
    pressed: Infinity,
  };
}

class ArmSolver {
  private readonly rest: Record<ArmBone, THREE.Vector3>;
  private readonly spans: [number, number];
  private readonly bend: number;
  private readonly edge = new THREE.Vector3();
  private readonly spin = new THREE.Quaternion();
  private readonly slip = new THREE.Quaternion();
  private readonly blade = new THREE.Quaternion();
  private readonly upper = new THREE.Quaternion();
  private readonly lower = new THREE.Quaternion();
  private readonly near = new THREE.Quaternion();
  private readonly far = new THREE.Quaternion();
  private readonly roll = new THREE.Quaternion();
  private readonly wrist = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly down = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  fold = 0;

  constructor(side: Side) {
    this.rest = Object.fromEntries(
      arms.map((bone) => {
        const { x, y, z } = side.bones[bone].position;
        return [bone, new THREE.Vector3(x * side.mirror, y, z)];
      }),
    ) as Record<ArmBone, THREE.Vector3>;
    const { upper, lower, wrist } = this.rest;
    this.spans = [upper.distanceTo(lower), lower.distanceTo(wrist)];
    this.bend = this.opening(upper, lower, wrist);
    this.acrossOf(this.edge.set(1, 0, 0), this.from.copy(wrist).sub(lower));
  }

  private acrossOf(v: THREE.Vector3, axis: THREE.Vector3): THREE.Vector3 {
    axis.normalize();
    return v.addScaledVector(axis, -v.dot(axis)).normalize();
  }

  private opening(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
    return this.from.copy(a).sub(b).angleTo(this.to.copy(c).sub(b));
  }

  private between(
    out: THREE.Quaternion,
    a: THREE.Vector3,
    b: THREE.Vector3,
  ): THREE.Quaternion {
    return out.setFromUnitVectors(a.normalize(), b.normalize());
  }

  private placeWrist(angle: number, jitter: number): void {
    const { rest, spin, slip, wrist } = this;
    spin.setFromAxisAngle(steeringColumn, angle);
    slip.setFromAxisAngle(
      steeringColumn,
      THREE.MathUtils.clamp(-angle * slipShare, -slipMost, slipMost) + jitter,
    );
    wrist
      .copy(rest.wrist)
      .sub(gripCentre)
      .applyQuaternion(slip)
      .add(gripCentre)
      .sub(wheelCentre)
      .applyQuaternion(spin)
      .add(wheelCentre);
    spin.multiply(slip);
  }

  private placeElbow(angle: number): void {
    const { rest, shoulder, wrist, elbow, way, down, out } = this;
    const [upper, lower] = this.spans;
    way.copy(wrist).sub(rest.upper);
    const reach = way.length();
    const lean = Math.min(Math.max(reach - comfort, 0) * 0.9, protract);
    shoulder.copy(rest.upper).addScaledVector(way, lean / reach);
    way.copy(wrist).sub(shoulder);
    const far = way.length();
    way.divideScalar(far);
    const stretch = Math.max(1, far / ((upper + lower) * reachShare));
    const a = upper * stretch;
    const b = lower * stretch;
    const along = (a * a - b * b + far * far) / (2 * far);
    const tall = Math.sqrt(Math.max(a * a - along * along, 0));
    down.set(0, -1, 0).addScaledVector(way, way.y).normalize();
    out.crossVectors(way, down);
    if (out.x < 0) out.negate();
    const follow = angle > 0 ? swivelRaised : -swivelLowered;
    const swivel = THREE.MathUtils.clamp(
      swivelAtRest + angle * follow,
      ...swivelRange,
    );
    elbow
      .copy(shoulder)
      .addScaledVector(way, along)
      .addScaledVector(down, tall * Math.cos(swivel))
      .addScaledVector(out, tall * Math.sin(swivel));
  }

  private turnArm(): void {
    const { rest, shoulder, elbow, wrist, from, to } = this;
    this.between(
      this.blade,
      from.copy(rest.upper).sub(rest.clavicle),
      to.copy(shoulder).sub(rest.clavicle),
    );
    this.between(
      this.upper,
      from.copy(rest.lower).sub(rest.upper),
      to.copy(elbow).sub(shoulder),
    );
    from.copy(rest.wrist).sub(rest.lower).applyQuaternion(this.upper);
    this.between(this.lower, from, to.copy(wrist).sub(elbow)).multiply(
      this.upper,
    );
    const way = this.way.copy(wrist).sub(elbow).normalize();
    const now = this.acrossOf(
      from.copy(this.edge).applyQuaternion(this.lower),
      way,
    );
    const goal = this.acrossOf(
      to.copy(this.edge).applyQuaternion(this.spin),
      way,
    );
    const twist = Math.atan2(
      this.spot.crossVectors(now, goal).dot(way),
      now.dot(goal),
    );
    this.near
      .copy(this.lower)
      .premultiply(this.roll.setFromAxisAngle(way, twist * nearTwist));
    this.far
      .copy(this.lower)
      .premultiply(this.roll.setFromAxisAngle(way, twist));
  }

  private put(
    side: Side,
    bone: ArmBone,
    turn: THREE.Quaternion,
    from: THREE.Vector3,
    to: THREE.Vector3,
  ): void {
    const { mirror } = side;
    const target = side.bones[bone];
    const spot = this.spot
      .copy(this.rest[bone])
      .sub(from)
      .applyQuaternion(turn)
      .add(to);
    target.position.set(spot.x * mirror, spot.y, spot.z);
    target.quaternion.set(turn.x, turn.y * mirror, turn.z * mirror, turn.w);
  }

  pose(side: Side, angle: number, jitter: number): void {
    const { rest } = this;
    this.placeWrist(angle, jitter);
    this.placeElbow(angle);
    this.turnArm();
    this.put(side, "clavicle", this.blade, rest.upper, this.shoulder);
    this.put(side, "upper", this.upper, rest.upper, this.shoulder);
    this.put(side, "upper-twist", this.upper, rest.lower, this.elbow);
    this.put(side, "lower", this.near, rest.lower, this.elbow);
    this.put(side, "lower-twist", this.far, rest.wrist, this.wrist);
    this.put(side, "wrist", this.spin, rest.wrist, this.wrist);
    this.fold = smooth(
      (this.opening(this.shoulder, this.elbow, this.wrist) - this.bend) /
        foldSpan,
    );
  }

  remember(): Restore {
    const { fold } = this;
    return rememberFields(this, { fold });
  }
}

export class Driver {
  readonly root: THREE.Object3D;
  private readonly folds: ArmFolds;
  private readonly left: Side;
  private readonly right: Side;
  private readonly leftArm: ArmSolver;
  private readonly rightArm: ArmSolver;
  private readonly meshes: THREE.SkinnedMesh[] = [];
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private paddles: Paddles | null = null;
  private gear: number | null = null;
  private buttons: { mode: number; boosting: boolean } | null = null;
  private time = 0;
  private grip = 0;
  private buzz = 0;

  constructor(model: Pick<GLTF, "scene">, folds: ArmFolds) {
    this.folds = folds;
    this.root = model.scene;
    this.root.name = "driver";
    this.left = sideOf(this.root, "left", 1);
    this.right = sideOf(this.root, "right", -1);
    this.leftArm = new ArmSolver(this.left);
    this.rightArm = new ArmSolver(this.right);
    this.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      object.boundingSphere = reachOfDriver.clone();
      this.meshes.push(object as THREE.SkinnedMesh);
    });
  }

  hold(wheel: THREE.Object3D): void {
    this.paddles = Paddles.take(wheel, wheelUp);
  }

  show(visible: boolean): void {
    this.root.visible = visible;
  }

  shake(amount: number): void {
    this.buzz = amount;
  }

  watchButtons(mode: number, overtake: boolean): void {
    const boosting = overtake || mode === boostMode;
    const last = this.buttons;
    this.buttons = { mode, boosting };
    if (!last) return;
    if (boosting !== last.boosting) this.left.pressed = 0;
    else if (mode !== last.mode) this.right.pressed = 0;
  }

  private changeGear(gear: number): void {
    const last = this.gear;
    this.gear = gear;
    if (last === null || gear === last) return;
    if (gear > last) this.right.pulled = 0;
    else this.left.pulled = 0;
  }

  private rest(): void {
    this.gear = null;
    for (const side of [this.left, this.right])
      side.pulled = side.pressed = Infinity;
  }

  private bendThumb(age: number): Bend[] {
    const { lift: up, press: down, hold, end } = pressSeconds;
    const raised = age < up + down ? pulse(age, up, 0, down) : 0;
    const pushed = pulse(age - up, down, hold, end);
    const at = (k: number) =>
      THREE.MathUtils.degToRad(
        (lift[k] ?? 0) * raised + (press[k] ?? 0) * pushed,
      );
    return [
      { flex: at(0), aside: at(1) },
      { flex: at(3), aside: 0 },
      { flex: at(4), aside: 0 },
    ];
  }

  private bendFinger(digit: number, pull: number): Bend[] {
    const loose = (1 - this.grip) * looseAngle;
    const ready = (readyAngle + pullAngle * pull) * (pullShare[digit] ?? 0);
    return joints.map((joint) => ({
      flex: THREE.MathUtils.degToRad(
        joint === 1
          ? loose * 0.6 + ready
          : loose * 0.8 + (ready * 0.55) / joint,
      ),
      aside: 0,
    }));
  }

  private bendFingers(side: Side, live: boolean): number {
    const { start, hold, end } = pullSeconds;
    const pull = live ? pulse(side.pulled, start, hold, end) : 0;
    const bends = [
      this.bendThumb(live ? side.pressed : Infinity),
      ...fingers.slice(1).map((digit) => this.bendFinger(digit, pull)),
    ].flat();
    side.fingers.forEach(({ bone, rest }, k) => {
      const { flex, aside } = bends[k] ?? straight;
      this.euler.set(flex, aside * side.mirror, 0);
      bone.quaternion.copy(rest).multiply(this.turn.setFromEuler(this.euler));
    });
    return pull;
  }

  follow(frame: Float64Array): void {
    const time = frame[frameIndex.time] ?? 0;
    const step = time - this.time;
    this.time = time;
    if (step < 0 || step > longestStep) this.rest();
    const seconds = THREE.MathUtils.clamp(step, 0, longestStep);
    for (const side of [this.left, this.right]) {
      side.pulled += seconds;
      side.pressed += seconds;
    }
    this.changeGear(frame[frameIndex.gear] ?? 0);
    const load = Math.min(
      1,
      (frame[frameIndex.brake] ?? 0) * 0.6 +
        (Math.abs(frame[frameIndex.steer] ?? 0) *
          Math.abs(frame[frameIndex.speed] ?? 0)) /
          20,
    );
    this.grip += (load - this.grip) * (1 - Math.exp(-seconds * gripRate));
  }

  pose(frame: Float64Array, angle: number): void {
    const time = frame[frameIndex.time] ?? 0;
    const live = time === this.time;
    const wave = Math.sin(time * buzzHertz * Math.PI * 2);
    const jitter = live ? wave * this.buzz * buzzReach : 0;
    this.leftArm.pose(this.left, angle, jitter);
    this.rightArm.pose(this.right, -angle, -jitter);
    this.folds.value.set(this.leftArm.fold, this.rightArm.fold);
    const left = this.bendFingers(this.left, live);
    const right = this.bendFingers(this.right, live);
    this.paddles?.pull(left, right);
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.skeleton.dispose();
  }

  remember(): Restore {
    const { left, right, leftArm, rightArm, gear, buttons, time, grip, buzz } =
      this;
    return rememberFields(this, {
      left,
      right,
      leftArm,
      rightArm,
      gear,
      buttons,
      time,
      grip,
      buzz,
    });
  }
}
