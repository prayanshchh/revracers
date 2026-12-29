import * as THREE from "three/webgpu";
import { rememberFields, type Restore } from "./session-state.ts";

const fullSpeed = 15;
const strikeSpeed = 45;
const grassShare = 0.45;
const attack = 0.04;
const release = 0.12;
const kerb = 1;
const grass = 2;
const substep = 1 / 240;
const longestStep = 0.1;
const quiet = 1e-4;
const buzzHertz = 26;
const buzzYaw = 0.0004;
const buzzPitch = 0.0006;
const flatBuzz = 0.45;
const grassRide = 0.5;
const flatRide = 0.4;
const waves = [
  { length: 1.3, height: 0.004 },
  { length: 2.5, height: 0.0075 },
  { length: 5.3, height: 0.006 },
];
const lipHit = 0.012;
const flatLipHit = 0.018;
const lipDrop = 0.6;
const hitTime = 0.03;
const settleTime = 0.015;
const roadDamper = 9000;

const body = { mass: 730, pitch: 1590, roll: 270 };
const tyreSpring = 400000;
const frontAxle = { along: 1.49, ...onTyre(265000, 4500) };
const rearAxle = { along: -2.011, ...onTyre(175000, 5625) };
const corners = [
  { across: -0.8, ...frontAxle },
  { across: 0.8, ...frontAxle },
  { across: -0.8, ...rearAxle },
  { across: 0.8, ...rearAxle },
];

const turn = new THREE.Matrix4();

function onTyre(spring: number, damper: number) {
  const share = tyreSpring / (tyreSpring + spring);
  return { spring: spring * share, damper: damper * share * share };
}

export function bounceMatrix(
  shake: Pick<Shake, "heave" | "pitch" | "roll">,
  share: number,
  out: THREE.Matrix4,
): THREE.Matrix4 {
  return out
    .makeTranslation(0, 0, shake.heave * share)
    .multiply(turn.makeRotationY(-shake.pitch * share))
    .multiply(turn.makeRotationX(shake.roll * share));
}

export interface RumbleWheel {
  surface: number;
  ribbed?: boolean | undefined;
  lift?: number | undefined;
}

export interface Shake {
  amount: number;
  heave: number;
  pitch: number;
  roll: number;
  buzzYaw: number;
  buzzPitch: number;
}

export function rumbleTarget(
  wheels: RumbleWheel[],
  speed: number,
  tyreRough = 0,
): number {
  const share = (surface: number) =>
    wheels.filter((w) => w.surface === surface).length /
    Math.max(1, wheels.length);
  const onRough = Math.max(
    tyreRough,
    Math.min(
      1,
      Math.sqrt(2 * share(kerb)) + grassShare * Math.sqrt(2 * share(grass)),
    ),
  );
  return onRough * Math.min(1, Math.abs(speed) / fullSpeed);
}

function smoothKerb(wheel: RumbleWheel): boolean {
  return wheel.surface === kerb && wheel.ribbed === false;
}

function climbOf(wheel: RumbleWheel): number {
  if (wheel.surface === kerb) return 1;
  if (wheel.surface === grass) return grassRide;
  return 0;
}

function roughness(wheel: RumbleWheel): number {
  return smoothKerb(wheel) ? flatRide : climbOf(wheel);
}

function buzzShare(wheels: RumbleWheel[]): number {
  const kerbs = wheels.filter((w) => w.surface === kerb);
  if (kerbs.length === 0) return 1;
  return kerbs.some((w) => !smoothKerb(w)) ? 1 : flatBuzz;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function noise(seed: number, t: number): number {
  const knot = Math.floor(t);
  const f = t - knot;
  const w = f * f * (3 - 2 * f);
  const a = hash(seed * 1013 + knot);
  const b = hash(seed * 1013 + knot + 1);
  return a + (b - a) * w;
}

function unevenness(side: number, travel: number): number {
  return waves.reduce(
    (sum, { length, height }, i) =>
      sum + height * noise(side + i * 2, travel / length),
    0,
  );
}

class Corner {
  height = 0;
  hop = 0;
  private lift = 0;
  private level = 0;
  private hit = 0;
  private on = 0;
  private hitting = 0;

  touch(wheel: RumbleWheel, pace: number): void {
    const on = climbOf(wheel);
    const change = on - this.on;
    this.on = on;
    if (change === 0) return;
    if (change > 0) this.hitting = smoothKerb(wheel) ? flatLipHit : lipHit;
    this.hit += change * pace * this.hitting * (change > 0 ? 1 : lipDrop);
  }

  step(
    wheel: RumbleWheel,
    side: number,
    travel: number,
    left: number,
    dt: number,
  ): number {
    const before = this.height;
    this.level +=
      (roughness(wheel) - this.level) * (1 - Math.exp(-dt / settleTime));
    this.hit *= Math.exp(-dt / hitTime);
    if (climbOf(wheel) > 0)
      this.lift += (((wheel.lift ?? 0) - this.lift) * dt) / Math.max(left, dt);
    else this.lift *= Math.exp(-dt / settleTime);
    this.hop =
      (this.level > quiet ? this.level * unevenness(side, travel) : 0) +
      this.hit;
    this.height = this.lift + this.hop;
    return (this.height - before) / dt;
  }

  remember(): Restore {
    const { height, hop, lift, level, hit, on, hitting } = this;
    return rememberFields(this, { height, hop, lift, level, hit, on, hitting });
  }
}

class Sway {
  value = 0;
  velocity = 0;

  push(acceleration: number, dt: number): void {
    this.velocity += acceleration * dt;
    this.value += this.velocity * dt;
  }

  remember(): Restore {
    const { value, velocity } = this;
    return rememberFields(this, { value, velocity });
  }
}

export class Rumble {
  private amount = 0;
  private travel = 0;
  private readonly heave = new Sway();
  private readonly pitch = new Sway();
  private readonly roll = new Sway();
  private readonly wheels = corners.map(() => new Corner());

  hop(wheel: number): number {
    return this.wheels[wheel]?.hop ?? 0;
  }

  update(
    wheels: RumbleWheel[],
    speed: number,
    dt: number,
    now: number,
    tyreRough = 0,
  ): Shake {
    const target = rumbleTarget(wheels, speed, tyreRough);
    const time = target > this.amount ? attack : release;
    this.amount +=
      (target - this.amount) * (1 - Math.exp(-Math.max(0, dt) / time));
    const pace = Math.min(1, Math.abs(speed) / strikeSpeed);
    wheels.forEach((wheel, i) => {
      this.wheels[i]?.touch(wheel, pace);
    });
    const span = Math.min(Math.max(0, dt), longestStep);
    const steps = Math.ceil(span / substep);
    for (let k = 0; k < steps; k++)
      this.carry(wheels, speed, span / steps, steps - k);
    const buzz = this.amount * Math.min(1, pace * 2) * buzzShare(wheels);
    return {
      amount: this.amount,
      heave: this.heave.value,
      pitch: this.pitch.value,
      roll: this.roll.value,
      buzzYaw: buzz * buzzYaw * noise(11, now * buzzHertz),
      buzzPitch: buzz * buzzPitch * noise(13, now * buzzHertz),
    };
  }

  private carry(
    wheels: RumbleWheel[],
    speed: number,
    dt: number,
    stepsLeft: number,
  ): void {
    const { heave, pitch, roll } = this;
    this.travel += speed * dt;
    let lift = 0;
    let nose = 0;
    let lean = 0;
    const calm = wheels.some((wheel) => climbOf(wheel) > 0) ? 0 : roadDamper;
    corners.forEach(({ along, across, spring, damper }, i) => {
      const wheel = wheels[i];
      const corner = this.wheels[i];
      if (!wheel || !corner) return;
      const rise = corner.step(
        wheel,
        across > 0 ? 1 : 2,
        this.travel + along,
        stepsLeft * dt,
        dt,
      );
      const above = heave.value + along * pitch.value + across * roll.value;
      const rising =
        heave.velocity + along * pitch.velocity + across * roll.velocity;
      const force =
        spring * (corner.height - above) +
        damper * (rise - rising) -
        calm * rising;
      lift += force;
      nose += force * along;
      lean += force * across;
    });
    heave.push(lift / body.mass, dt);
    pitch.push(nose / body.pitch, dt);
    roll.push(lean / body.roll, dt);
  }

  remember(): Restore {
    const { amount, travel, heave, pitch, roll, wheels } = this;
    return rememberFields(this, {
      amount,
      travel,
      heave,
      pitch,
      roll,
      wheels,
    });
  }
}
