import * as THREE from "three/webgpu";
import { frameIndex } from "./frame-layout.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const lensSlot = frameIndex.camera + 16;
const cameraListSlot = frameIndex.camera + 21;
const carCameraList = -1;
const gravity = 9.81;
const hardestCorner = 4.5;
const pullSmoothing = 0.025;
const headRate = 24;
const longestStep = 0.25;
const jumpSlack = 2;

interface CameraMount {
  shift: number;
  lean: number;
}

const mounts: Record<string, CameraMount> = {
  chase: { shift: 0.012, lean: 0.001 },
  airbox: { shift: 0.007, lean: 0.0035 },
  rollHoop: { shift: 0.001, lean: 0.0005 },
  eyes: { shift: 0.007, lean: 0.004 },
  nose: { shift: 0.0015, lean: 0.0008 },
};

const mountOfLens = new Map([
  [52, mounts["chase"]],
  [50, mounts["airbox"]],
  [42.9, mounts["rollHoop"]],
  [43, mounts["eyes"]],
  [60, mounts["nose"]],
]);

export function onCarCamera(frame: Float64Array): boolean {
  return frame[cameraListSlot] === carCameraList;
}

function mountOf(frame: Float64Array): CameraMount | null {
  return onCarCamera(frame)
    ? (mountOfLens.get(frame[lensSlot] ?? 0) ?? null)
    : null;
}

function capped(value: number, limit: number): number {
  return limit * Math.tanh(value / limit);
}

class Settling {
  value = 0;
  private velocity = 0;

  constructor(private readonly rate: number) {}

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
  private readonly swing = new Settling(headRate);
  private swinging = 0;
  private time = -Infinity;
  private speed = 0;
  private heading = 0;
  private readonly at = new THREE.Vector3();
  private readonly place = new THREE.Vector3();
  private readonly offset = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();

  move(frame: Float64Array, view: THREE.Matrix4): void {
    const mount = mountOf(frame);
    this.follow(frame);
    if (mount && this.strength !== 0) this.lean(mount, view);
  }

  private follow(frame: Float64Array): void {
    const read = (slot: number) => frame[slot] ?? 0;
    const pose = frameIndex.posMat;
    const time = read(frameIndex.time);
    const speed = read(frameIndex.speed);
    const heading = Math.atan2(read(pose + 1), read(pose));
    this.place.fromArray(frame, pose + 12);
    const dt = time - this.time;
    if (this.jumped(speed, dt)) this.settle();
    else if (dt > 0) this.feel(speed, heading, dt);
    else return;
    this.at.copy(this.place);
    Object.assign(this, { time, speed, heading });
  }

  private jumped(speed: number, dt: number): boolean {
    const reach = Math.max(Math.abs(speed), Math.abs(this.speed)) * dt * 1.5;
    const moved = this.place.distanceTo(this.at);
    return dt < 0 || dt > longestStep || moved > reach + jumpSlack;
  }

  private settle(): void {
    this.swing.rest();
    this.swinging = 0;
  }

  private feel(speed: number, heading: number, dt: number): void {
    const turned = Math.atan2(
      Math.sin(heading - this.heading),
      Math.cos(heading - this.heading),
    );
    const across = (speed * turned) / dt / gravity;
    const share = 1 - Math.exp(-dt / pullSmoothing);
    this.swinging += (capped(across, hardestCorner) - this.swinging) * share;
    this.swing.step(this.swinging, dt);
  }

  private lean(mount: CameraMount, view: THREE.Matrix4): void {
    const swing = this.swing.value * this.strength;
    this.offset
      .makeTranslation(swing * mount.shift, 0, 0)
      .multiply(this.turn.makeRotationZ(swing * mount.lean));
    view.premultiply(this.offset.invert());
  }

  remember(): Restore {
    const { swing, swinging, time, speed, heading, at } = this;
    return rememberFields(this, { swing, swinging, time, speed, heading, at });
  }
}
