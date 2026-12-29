import * as THREE from "three/webgpu";

const turnPerHeight = Math.PI * 1.6;
const tiltPerHeight = Math.PI * 0.6;
const lowest = -1.2;
const highest = 0.75;
const nearest = 0.6;
const farthest = 1.25;
const zoomPerPixel = 0.0012;
const zoomEase = 10;
const homeEase = 2.4;
const spinFade = 2.6;
const fastestSpin = 7;
const restingMs = 80;
const linePixels = 16;
const halfLength = 2.75;
const halfWidth = 1;
const roomPerMetre = 4.3;
const turnedAt = 0.6;

const clamp = THREE.MathUtils.clamp;

function roomyReach(angle: number): number {
  const along = Math.abs(Math.cos(angle));
  const across = Math.abs(Math.sin(angle));
  const wide = halfLength * across + halfWidth * along;
  const deep = halfLength * along + halfWidth * across;
  return wide * roomPerMetre + deep / 2;
}

export class CarOrbit {
  yaw = 0;
  private tilt = 0;
  private zoom = 1;
  private zoomGoal = 1;
  private spin = 0;
  private lastTurn = 0;
  private homing = false;
  private readonly arm = new THREE.Vector3();

  grab(now: number): void {
    this.homing = false;
    this.spin = 0;
    this.lastTurn = now;
  }

  drag(dx: number, dy: number, now: number): void {
    const turn = dx * turnPerHeight;
    const seconds = Math.max(0.004, (now - this.lastTurn) / 1000);
    this.lastTurn = now;
    this.yaw += turn;
    this.tilt += dy * tiltPerHeight;
    this.spin = clamp(
      THREE.MathUtils.lerp(this.spin, turn / seconds, 0.5),
      -fastestSpin,
      fastestSpin,
    );
  }

  release(now: number): void {
    if (now - this.lastTurn > restingMs) this.spin = 0;
  }

  scroll(pixels: number): void {
    this.homing = false;
    this.zoomGoal = clamp(
      this.zoomGoal * Math.exp(pixels * zoomPerPixel),
      nearest,
      farthest,
    );
  }

  home(): void {
    this.homing = true;
    this.spin = 0;
    this.zoomGoal = 1;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
  }

  step(dt: number, held: boolean): void {
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-zoomEase * dt));
    if (this.homing) {
      const left = Math.exp(-homeEase * dt);
      this.yaw *= left;
      this.tilt *= left;
    } else if (!held) {
      this.yaw += this.spin * dt;
      this.spin *= Math.exp(-spinFade * dt);
    }
  }

  place(eye: THREE.Vector3, target: THREE.Vector3): void {
    const arm = this.arm.subVectors(eye, target);
    const reach = arm.length();
    const base = Math.asin(arm.z / reach);
    const height = clamp(base + this.tilt, lowest, highest);
    this.tilt = height - base;
    const heading = Math.atan2(arm.y, arm.x);
    const turned = Math.abs(Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)));
    const room = THREE.MathUtils.lerp(
      reach,
      Math.max(reach, roomyReach(this.yaw - heading)),
      THREE.MathUtils.smoothstep(turned, 0, turnedAt),
    );
    const flat = Math.cos(height);
    arm.set(
      Math.cos(heading) * flat,
      Math.sin(heading) * flat,
      Math.sin(height),
    );
    eye.copy(target).addScaledVector(arm, room * this.zoom);
  }
}

export function handleCar(
  orbit: CarOrbit,
  surface: HTMLElement,
  shown: () => boolean,
): { held: () => boolean; release: () => void } {
  const listening = new AbortController();
  const { signal } = listening;
  let pointer: number | null = null;
  let x = 0;
  let y = 0;
  const open = (event: Event) =>
    shown() &&
    (event.target === surface || event.target === surface.firstElementChild);
  const drop = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    surface.classList.remove("turning");
    orbit.release(event.timeStamp);
  };
  surface.addEventListener(
    "pointerdown",
    (event) => {
      if (pointer !== null || event.button !== 0 || !open(event)) return;
      pointer = event.pointerId;
      x = event.clientX;
      y = event.clientY;
      surface.setPointerCapture(pointer);
      surface.classList.add("turning");
      orbit.grab(event.timeStamp);
    },
    { signal },
  );
  surface.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== pointer) return;
      const size = surface.clientHeight;
      orbit.drag(
        (event.clientX - x) / size,
        (event.clientY - y) / size,
        event.timeStamp,
      );
      x = event.clientX;
      y = event.clientY;
    },
    { signal },
  );
  surface.addEventListener("pointerup", drop, { signal });
  surface.addEventListener("pointercancel", drop, { signal });
  surface.addEventListener("lostpointercapture", drop, { signal });
  surface.addEventListener(
    "wheel",
    (event) => {
      if (!open(event)) return;
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE;
      orbit.scroll(event.deltaY * (lines ? linePixels : 1));
    },
    { signal, passive: false },
  );
  return {
    held: () => pointer !== null,
    release: () => {
      listening.abort();
      surface.classList.remove("turning");
    },
  };
}
