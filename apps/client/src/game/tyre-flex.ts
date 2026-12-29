import { tyreLoad } from "./frame-layout.ts";
import type { TyreLook } from "./tyre-paint.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const verticalRate = 400000;
const stiffening = 9000;
const lateralRate = 1500000;
const alongRate = 2000000;
const largestLean = 0.01;
const largestShear = 0.006;
const squashLag = 0.004;
const shearLag = 0.02;
const slopeLag = 0.012;
const longestStep = 0.1;

function deflectionOf(load: number): number {
  const pressed = Math.max(0, load);
  return pressed / verticalRate / (1 + pressed / stiffening);
}

function limited(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

function follow(value: number, target: number, seconds: number, lag: number) {
  return target + (value - target) * Math.exp(-seconds / lag);
}

export class TyreFlex {
  private deflection = 0;
  private lean = 0;
  private shear = 0;
  private slope = 0;
  private radius = Number.POSITIVE_INFINITY;
  private reach = Number.NaN;
  private clock = Number.NaN;

  step(data: ArrayLike<number>, at: number, clock: number, width: number) {
    const load = data[at + tyreLoad.load] ?? 0;
    const deflection = deflectionOf(load);
    const lean = limited(
      (data[at + tyreLoad.lateral] ?? 0) / lateralRate,
      largestLean,
    );
    const shear = limited(
      (data[at + tyreLoad.longitudinal] ?? 0) / alongRate,
      largestShear,
    );
    const slope = (data[at + tyreLoad.rise] ?? 0) / Math.max(width, 0.1);
    const ground = data[at + tyreLoad.ground] ?? 0;
    if (load > 0) this.radius = Math.min(this.radius, ground);
    const reach = load > 0 ? ground : this.radius;
    const seconds = clock - this.clock;
    this.clock = clock;
    const fresh = !(seconds >= 0 && seconds <= longestStep);
    const settle = (value: number, target: number, lag: number) =>
      fresh ? target : follow(value, target, seconds, lag);
    this.deflection = settle(this.deflection, deflection, squashLag);
    this.lean = settle(this.lean, lean, shearLag);
    this.shear = settle(this.shear, shear, shearLag);
    this.slope = settle(this.slope, slope, slopeLag);
    this.reach = Number.isFinite(this.reach)
      ? settle(this.reach, reach, squashLag)
      : reach;
  }

  apply(look: TyreLook, radius: number, hop = 0): void {
    const flatten = look.deflated + Math.max(0, this.deflection - hop);
    look.flex.set(flatten, this.lean, this.shear, radius);
    look.slope = this.slope;
    const lowered = Number.isFinite(this.reach) ? this.reach - radius : 0;
    look.sag = flatten + Math.max(0, lowered);
  }

  remember(): Restore {
    const { deflection, lean, shear, slope, radius, reach, clock } = this;
    return rememberFields(this, {
      deflection,
      lean,
      shear,
      slope,
      radius,
      reach,
      clock,
    });
  }
}
