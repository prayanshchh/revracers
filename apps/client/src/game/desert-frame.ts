import { Vector3 } from "three";
import { type Paint, painted } from "./street-pit.ts";
import { box, type Builder, up } from "./training-layout.ts";

export const pearl = { colour: [0.79, 0.81, 0.81], glow: 0.22 };
export const charcoal = { colour: [0.026, 0.029, 0.043], glow: 0.17 };
export const bronze = { colour: [0.57, 0.32, 0.15], glow: 0.23 };
export const wine = { colour: [0.38, 0.011, 0.065], glow: 0.48 };
export const lagoon = { colour: [0.017, 0.077, 0.115], glow: 0.48 };
export const amber = { colour: [1, 0.72, 0.38], glow: 2.2 };

export type Point = [number, number, number];

export class Frame {
  constructor(
    private mesh: Builder,
    private origin: Point,
    private dx: number,
    private dz: number,
  ) {}

  at(x: number, h: number, z: number): Point {
    return [
      this.origin[0] + this.dx * x - this.dz * z,
      this.origin[1] + h,
      this.origin[2] + this.dz * x + this.dx * z,
    ];
  }

  bar(
    x: number,
    h: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    paint: Paint,
  ) {
    const finish = painted(paint);
    if (paint === lagoon) finish[0] = [h, height];
    box(
      this.mesh,
      this.at(x, h, z),
      [width / 2, height / 2, depth / 2],
      [[this.dx, 0, this.dz], up, [-this.dz, 0, this.dx]],
      finish,
    );
  }

  beam(start: Point, end: Point, size: number, paint: Paint, thickness = size) {
    const a = new Vector3(...this.at(...start));
    const b = new Vector3(...this.at(...end));
    const axis = b.clone().sub(a).normalize();
    const normal = new Vector3(-axis.z, 0, axis.x).normalize();
    const rise = normal.clone().cross(axis);
    box(
      this.mesh,
      a.clone().lerp(b, 0.5).toArray(),
      [a.distanceTo(b) / 2, thickness / 2, size / 2],
      [axis.toArray(), rise.toArray(), normal.toArray()],
      painted(paint),
    );
  }
}
