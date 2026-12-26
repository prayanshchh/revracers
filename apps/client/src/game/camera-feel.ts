import * as THREE from "three/webgpu";
import { frameIndex } from "./frame-layout.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const lensSlot = frameIndex.camera + 16;
const cameraListSlot = frameIndex.camera + 21;
const carCameraList = -1;
const gravity = 9.81;
const hardestStop = 5;
const hardestCorner = 4.5;
const pullSmoothing = 0.025;
const headRate = 24;
const kickRate = 45;
const downshiftShare = 0.6;
const kickFrom = 5;
const buzzFrom = 80 / 3.6;
const buzzFull = 300 / 3.6;
const lensFrom = 60 / 3.6;
const lensFull = 320 / 3.6;
const lensTime = 0.4;
const lensSettled = 0.001;
const longestStep = 0.25;
const jumpSlack = 2;

interface CameraMount {
  lens: { rest: number; fast: number };
  creep: number;
  surge: number;
  dip: number;
  shift: number;
  lean: number;
  kick: number;
  buzz: number;
  heave: number;
}

const mounts: Record<string, CameraMount> = {
  chase: {
    lens: { rest: 0, fast: 6 },
    creep: 0,
    surge: 0.03,
    dip: 0.0005,
    shift: 0.012,
    lean: 0.001,
    kick: 0.0006,
    buzz: 0.0003,
    heave: 0,
  },
  airbox: {
    lens: { rest: 4, fast: 12 },
    creep: 0.018,
    surge: 0.01,
    dip: 0.002,
    shift: 0.007,
    lean: 0.0035,
    kick: 0.0035,
    buzz: 0.0011,
    heave: 0.0004,
  },
  rollHoop: {
    lens: { rest: 1, fast: 6 },
    creep: 0,
    surge: 0.001,
    dip: 0.0004,
    shift: 0.001,
    lean: 0.0005,
    kick: 0.001,
    buzz: 0.0009,
    heave: 0.0002,
  },
  eyes: {
    lens: { rest: 2, fast: 8 },
    creep: 0,
    surge: 0.01,
    dip: 0.0022,
    shift: 0.007,
    lean: 0.004,
    kick: 0.0035,
    buzz: 0.00095,
    heave: 0.0004,
  },
  nose: {
    lens: { rest: 0, fast: 6 },
    creep: 0,
    surge: 0.002,
    dip: 0.0005,
    shift: 0.0015,
    lean: 0.0008,
    kick: 0.0012,
    buzz: 0.0012,
    heave: 0.0002,
  },
};

const mountOfLens = new Map([
  [52, mounts["chase"]],
  [50, mounts["airbox"]],
  [42.9, mounts["rollHoop"]],
  [43, mounts["eyes"]],
  [60, mounts["nose"]],
]);

const buzzTones = {
  pitch: [11.3, 14.9, 18.2, 21.7, 25.3],
  heave: [12.1, 15.7, 19.4, 23.6, 26.2],
  yaw: [10.7, 13.8, 17.3, 20.9, 24.4],
};
const yawShare = 0.35;

export function onCarCamera(frame: Float64Array): boolean {
  return frame[cameraListSlot] === carCameraList;
}

function mountOf(frame: Float64Array): CameraMount | null {
  return onCarCamera(frame)
    ? (mountOfLens.get(frame[lensSlot] ?? 0) ?? null)
    : null;
}

function buzz(tones: number[], time: number): number {
  let sum = 0;
  tones.forEach((tone, i) => {
    const drift = 1.3 * Math.sin(time * (4.1 + i * 0.83) + i * 2.4);
    sum += Math.sin(2 * Math.PI * tone * time + drift);
  });
  return sum / Math.sqrt(tones.length / 2);
}

function capped(value: number, limit: number): number {
  return limit * Math.tanh(value / limit);
}

class Settling {
  value = 0;
  private velocity = 0;

  constructor(private readonly rate: number) {}

  kick(peak: number): void {
    this.velocity += peak * this.rate * Math.E;
  }

  step(target: number, dt: number): void {
    const away = this.value - target;
    const push = this.velocity + this.rate * away;
    const left = Math.exp(-this.rate * dt);
    this.value = target + (away + push * dt) * left;
    this.velocity = (this.velocity - this.rate * push * dt) * left;
  }

  rest(): void {
    this.value = 0;
    this.velocity = 0;
  }

  remember(): Restore {
    const { value, velocity } = this;
    return rememberFields(this, { value, velocity });
  }
}

export class CameraFeel {
  strength = 0;
  private readonly pull = new Settling(headRate);
  private readonly swing = new Settling(headRate);
  private readonly knock = new Settling(kickRate);
  private pulling = 0;
  private swinging = 0;
  private time = -Infinity;
  private speed = 0;
  private heading = 0;
  private gear = 0;
  private readonly at = new THREE.Vector3();
  private mount: CameraMount | null = null;
  private widening = 0;
  private elapsed = 0;
  private readonly place = new THREE.Vector3();
  private readonly offset = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();

  move(frame: Float64Array, view: THREE.Matrix4): number {
    const base = frame[lensSlot] ?? 0;
    const mount = mountOf(frame);
    const fresh = mount !== this.mount;
    this.mount = mount;
    this.follow(frame);
    if (!mount || this.strength === 0) {
      this.mount = null;
      return base;
    }
    this.widen(mount, fresh);
    this.shake(mount, view);
    return base + this.widening * this.strength;
  }

  private follow(frame: Float64Array): void {
    const read = (slot: number) => frame[slot] ?? 0;
    const pose = frameIndex.posMat;
    const time = read(frameIndex.time);
    const speed = read(frameIndex.speed);
    const gear = read(frameIndex.gear);
    const heading = Math.atan2(read(pose + 1), read(pose));
    this.place.fromArray(frame, pose + 12);
    const dt = time - this.time;
    const broken = this.jumped(speed, dt);
    this.elapsed = broken ? Infinity : dt;
    if (broken) this.settle();
    else if (dt > 0) this.feel(speed, heading, gear, dt);
    else return;
    this.at.copy(this.place);
    Object.assign(this, { time, speed, heading, gear });
  }

  private jumped(speed: number, dt: number): boolean {
    const reach = Math.max(Math.abs(speed), Math.abs(this.speed)) * dt * 1.5;
    const moved = this.place.distanceTo(this.at);
    return dt < 0 || dt > longestStep || moved > reach + jumpSlack;
  }

  private settle(): void {
    for (const spring of [this.pull, this.swing, this.knock]) spring.rest();
    this.pulling = 0;
    this.swinging = 0;
  }

  private feel(speed: number, heading: number, gear: number, dt: number) {
    const turned = Math.atan2(
      Math.sin(heading - this.heading),
      Math.cos(heading - this.heading),
    );
    const along = (speed - this.speed) / dt / gravity;
    const across = (speed * turned) / dt / gravity;
    const share = 1 - Math.exp(-dt / pullSmoothing);
    this.pulling += (capped(along, hardestStop) - this.pulling) * share;
    this.swinging += (capped(across, hardestCorner) - this.swinging) * share;
    if (gear !== this.gear && Math.min(gear, this.gear) > 0 && speed > kickFrom)
      this.knock.kick(gear > this.gear ? 1 : downshiftShare);
    this.pull.step(this.pulling, dt);
    this.swing.step(this.swinging, dt);
    this.knock.step(0, dt);
  }

  private widen({ lens }: CameraMount, fresh: boolean): void {
    const pace = THREE.MathUtils.smoothstep(
      Math.abs(this.speed),
      lensFrom,
      lensFull,
    );
    const target = lens.rest + (lens.fast - lens.rest) * pace;
    if (fresh) this.widening = target;
    this.widening += (target - this.widening) * this.lensShare();
    if (Math.abs(target - this.widening) < lensSettled) this.widening = target;
  }

  private lensShare(): number {
    return 1 - Math.exp(-this.elapsed / lensTime);
  }

  private shake(mount: CameraMount, view: THREE.Matrix4): void {
    const { time, strength } = this;
    const pull = this.pull.value * strength;
    const swing = this.swing.value * strength;
    const rough =
      strength *
      THREE.MathUtils.smoothstep(Math.abs(this.speed), buzzFrom, buzzFull);
    const pitch =
      pull * mount.dip -
      this.knock.value * strength * mount.kick +
      rough * mount.buzz * buzz(buzzTones.pitch, time);
    const yaw = rough * yawShare * mount.buzz * buzz(buzzTones.yaw, time);
    this.offset
      .makeTranslation(
        swing * mount.shift,
        rough * mount.heave * buzz(buzzTones.heave, time),
        pull * mount.surge - this.widening * strength * mount.creep,
      )
      .multiply(this.turn.makeRotationY(yaw))
      .multiply(this.turn.makeRotationX(pitch))
      .multiply(this.turn.makeRotationZ(swing * mount.lean));
    view.premultiply(this.offset.invert());
  }

  remember(): Restore {
    const { pull, swing, knock, pulling, swinging, time, speed } = this;
    const { heading, gear, at, mount, widening, elapsed } = this;
    const springs = { pull, swing, knock, pulling, swinging };
    const last = { time, speed, heading, gear, at, elapsed };
    return rememberFields(this, { ...springs, ...last, mount, widening });
  }
}
