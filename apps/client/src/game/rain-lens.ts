import * as THREE from "three/webgpu";
import { rememberFields, type Restore } from "./session-state.ts";

const width = 512;
const height = 288;
const limit = 300;
const referenceAspect = width / height;

interface Bead {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
  adhesion: number;
  bias: number;
  tail: number;
}

function move(bead: Bead, wind: number, dt: number) {
  const drag = wind * wind;
  const free = Math.min(
    1,
    Math.max(0, bead.radius * (0.27 + drag * 0.82) - bead.adhesion),
  );
  const acceleration = 1 - Math.exp(-dt * 9);
  const lift = 0.046 - drag * 0.42;
  const lateral = (bead.x - 0.5) * drag * 1.9;
  const slip = Math.sin(bead.age * 11 + bead.bias * 16) * 0.024;
  bead.vx +=
    ((lateral + slip + bead.bias * 0.04) * free - bead.vx) * acceleration;
  bead.vy +=
    ((lift + (bead.y - 0.5) * drag * 0.56) * free - bead.vy) * acceleration;
  bead.x += bead.vx * dt;
  bead.y += bead.vy * dt;
  bead.age += dt;
}

function collect(drop: Bead, smaller: Bead, aspect: number) {
  const dx = (drop.x - smaller.x) * height * aspect;
  const dy = (drop.y - smaller.y) * height;
  if (dx * dx + dy * dy > (drop.radius + smaller.radius) ** 2) return;
  const volume = smaller.radius ** 3;
  const total = drop.radius ** 3 + volume;
  drop.x += (smaller.x - drop.x) * (volume / total);
  drop.y += (smaller.y - drop.y) * (volume / total);
  drop.radius = Math.min(7, Math.cbrt(total));
  drop.life = Math.max(drop.life, drop.age + 0.8);
  smaller.life = 0;
}

function stamp(data: Uint8Array, bead: Bead, aspect: number) {
  const x = bead.x * width;
  const y = bead.y * height;
  const speed = Math.hypot(bead.vx * aspect, bead.vy);
  const ux = speed > 0 ? (bead.vx * aspect) / speed : 0;
  const uy = speed > 0 ? bead.vy / speed : 1;
  const stretch = Math.min(1.9, 1 + speed * 0.8);
  const radius = bead.radius * 1.52 + 1.47;
  const sx = aspect / referenceAspect;
  const extent = radius * stretch * 1.2;
  const peak =
    Math.min(1, bead.age * 19, (bead.life - bead.age) * 2.5) *
    Math.min(0.94, 0.21 + bead.radius * 0.19);
  const from = Math.max(0, Math.floor(x - extent / sx));
  const to = Math.min(width, Math.ceil(x + extent / sx));
  for (
    let j = Math.max(0, Math.floor(y - extent));
    j < Math.min(height, y + extent);
    j++
  ) {
    for (let i = from; i < to; i++) {
      const dx = ((i - x) * sx) / radius;
      const dy = (j - y) / radius;
      const along = (dx * ux + dy * uy) / stretch;
      const cross =
        (dx * uy - dy * ux) * (1 - along * 0.21) +
        bead.bias * along * along * 0.13;
      const d = cross * cross + along * along;
      if (d >= 1) continue;
      const offset = (j * width + i) * 4;
      const opacity = peak * (1 - d) ** 1.65 * 255;
      if (opacity <= (data[offset + 3] ?? 0)) continue;
      data[offset] = 128 + (ux * along + uy * cross) * 126;
      data[offset + 1] = 128 + (uy * along - ux * cross) * 126;
      data[offset + 2] = Math.min(255, bead.radius * 55);
      data[offset + 3] = opacity;
    }
  }
}

export class RainLens {
  private readonly pixels = new Uint8Array(width * height * 4);
  readonly texture = new THREE.DataTexture(this.pixels, width, height);
  private readonly beads: Bead[] = [];
  private lastTime: number | null = null;
  private credit = 0;
  private seed = 1;

  constructor() {
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private create(x: number, y: number, radius: number, life: number) {
    this.beads.push({
      x,
      y,
      radius,
      life,
      vx: 0,
      vy: 0,
      age: 0,
      tail: 0,
      bias: this.random() * 2 - 1,
      adhesion: 0.59 + this.random() * 0.8,
    });
  }

  private deposit(amount: number, wind: number, dt: number, aspect: number) {
    this.credit +=
      (amount ** 1.7 * (69 + wind * 105) * dt * aspect) / referenceAspect;
    while (this.credit >= 1 && this.beads.length < limit) {
      this.credit--;
      const x = this.random();
      const y = this.random();
      if (Math.hypot(x - 0.5, y - 0.46) < this.random() * 0.32) continue;
      const radius = 0.63 + 4.72 * this.random() ** 3.25;
      this.create(
        x,
        y,
        radius,
        (1.7 + this.random() * 4.5) / (1 + wind * 1.45),
      );
    }
    this.credit %= 1;
  }

  private slide(bead: Bead, wind: number, dt: number, aspect: number) {
    move(bead, wind, dt);
    if (bead.radius < 1.7) return;
    for (const other of this.beads) {
      if (other.life > 0 && other !== bead && other.radius <= bead.radius)
        collect(bead, other, aspect);
    }
    const speed = Math.hypot(bead.vx * aspect, bead.vy) * height;
    bead.tail += speed * dt;
    if (bead.tail > 9 && this.beads.length < limit) {
      const delay = bead.tail / speed;
      bead.tail = 0;
      this.create(
        bead.x - bead.vx * delay,
        bead.y - bead.vy * delay,
        bead.radius * 0.22,
        0.35 + this.random() * 0.7,
      );
      bead.radius *= 0.97;
    }
  }

  private advance(dt: number, wind: number, aspect: number) {
    for (const bead of this.beads) {
      if (bead.life > 0) this.slide(bead, wind, dt, aspect);
    }
    let count = 0;
    for (const bead of this.beads) {
      if (
        bead.age >= bead.life ||
        Math.abs(bead.x - 0.5) > 0.55 ||
        Math.abs(bead.y - 0.5) > 0.55
      )
        continue;
      this.beads[count++] = bead;
      stamp(this.pixels, bead, aspect);
    }
    this.beads.length = count;
  }

  update(time: number, amount: number, wind: number, aspect: number) {
    const elapsed = this.lastTime === null ? 0 : time - this.lastTime;
    this.lastTime = time;
    if (elapsed === 0) return this.beads.length > 0;
    if (elapsed < 0 || elapsed > 0.5) {
      this.beads.length = 0;
      this.credit = 0;
      this.seed = 1;
      return false;
    }
    if (amount === 0 && !this.beads.length) return false;
    const dt = Math.min(0.1, elapsed);
    this.deposit(amount, wind, dt, aspect);
    this.pixels.fill(0);
    this.advance(dt, wind, aspect);
    this.texture.needsUpdate = true;
    return this.beads.length > 0;
  }

  remember(): Restore {
    const { lastTime, credit, seed, beads, pixels } = this;
    const restore = rememberFields(this, {
      lastTime,
      credit,
      seed,
      beads,
      pixels,
    });
    return () => {
      restore();
      this.texture.needsUpdate = true;
    };
  }
}
