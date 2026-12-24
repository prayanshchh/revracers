import * as THREE from "three/webgpu";
import {
  attribute,
  sin,
  time,
  uv,
  dFdx,
  dFdy,
  positionView,
  positionLocal,
  mix,
  vec3,
  float,
  smoothstep,
  vec2,
} from "three/tsl";
import { calmed, weatherAt } from "./facade-life.ts";
import { geometryOf } from "./street-shell.ts";

export type Tint = [number, number, number];
export const honey: Tint = [2.1, 0.83, 0.18];
export const pearl: Tint = [1.65, 1.22, 0.83];
export const brass: Tint = [0.52, 0.23, 0.056];
export const slate: Tint = [0.022, 0.044, 0.115];
export const basalt: Tint = [0.012, 0.009, 0.02];

export type Frame = (x: number, y: number, depth?: number) => THREE.Vector3;

export function facade(x: number, y: number, z: number, facing: number): Frame {
  const dx = Math.cos(facing),
    dz = -Math.sin(facing);
  return (u, v, d = 0) =>
    new THREE.Vector3(x + u * dz + d * dx, y + v, z - u * dx + d * dz);
}

export class Ornaments {
  private readonly positions: number[] = [];
  private readonly tint: number[] = [];
  private readonly pulse: number[] = [];
  private readonly indices: number[] = [];

  quad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    colour: Tint,
    phase?: number,
  ) {
    const index = this.positions.length / 3;
    for (const v of [a, b, c, d]) {
      this.positions.push(v.x, v.y, v.z);
      this.tint.push(...colour);
      this.pulse.push(phase ?? 0, phase === undefined ? 0 : 0.36);
    }
    this.indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
  }

  panel(
    at: Frame,
    x: number,
    y: number,
    width: number,
    height: number,
    depth: number,
    colour: Tint,
    phase?: number,
  ) {
    const l = x - width / 2,
      r = x + width / 2,
      b = y - height / 2,
      t = y + height / 2;
    this.quad(
      at(l, b, depth),
      at(r, b, depth),
      at(r, t, depth),
      at(l, t, depth),
      colour,
      phase,
    );
  }

  tube(
    a: THREE.Vector3,
    b: THREE.Vector3,
    width: number,
    colour: Tint,
    phase?: number,
  ) {
    const axis = b.clone().sub(a);
    if (axis.lengthSq() < 0.00001) return;
    axis.normalize();
    const side = axis
      .clone()
      .cross(
        Math.abs(axis.y) > 0.9
          ? new THREE.Vector3(1, 0, 0)
          : new THREE.Vector3(0, 1, 0),
      )
      .setLength(width / 2);
    const top = axis.clone().cross(side);
    const corners = [
      top.clone().add(side),
      top.clone().sub(side),
      side.clone().add(top).negate(),
      side.clone().sub(top),
    ];
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % 4] ?? p;
      const shade = [1, 0.77, 0.47, 0.82][i] ?? 1;
      this.quad(
        a.clone().add(p),
        a.clone().add(q),
        b.clone().add(q),
        b.clone().add(p),
        [colour[0] * shade, colour[1] * shade, colour[2] * shade],
        phase,
      );
    });
  }

  curve(
    steps: number,
    at: (t: number) => THREE.Vector3,
    width: number,
    colour: Tint,
    pulse?: number,
  ) {
    const points = Array.from({ length: steps + 1 }, (_, j) => at(j / steps));
    const heading = (j: number) => {
      const a = points[j];
      const b = points[j + 1];
      return a && b ? b.clone().sub(a).normalize() : null;
    };
    const overlap = (j: number, dir: THREE.Vector3) =>
      Math.min(
        width / 2,
        (width / 2) * Math.tan((heading(j)?.angleTo(dir) ?? 0) / 2),
      );
    for (let j = 1; j <= steps; j++) {
      const a = points[j - 1];
      const b = points[j];
      const dir = heading(j - 1);
      if (!a || !b || !dir) continue;
      this.tube(
        a.clone().addScaledVector(dir, -overlap(j - 2, dir)),
        b.clone().addScaledVector(dir, overlap(j, dir)),
        width,
        colour,
        pulse === undefined ? undefined : pulse + j * 0.56,
      );
    }
  }

  tier(
    at: Frame,
    y: number,
    r: number,
    top: number,
    next: number,
    count: number,
    colour: Tint,
    rib?: Tint,
  ) {
    const ring = (k: number, h: number, rad: number) => {
      const theta = ((k + 0.5) * 2 * Math.PI) / count;
      return at(Math.sin(theta) * rad, h, Math.cos(theta) * rad);
    };
    for (let i = 0; i < count; i++) {
      const a = ring(i, y, r),
        b = ring(i + 1, y, r),
        c = ring(i + 1, top, next),
        d = ring(i, top, next);
      const shade = 0.79 + 0.21 * Math.cos((i * 2 * Math.PI) / count + 0.72);
      this.quad(a, b, c, d, [
        colour[0] * shade,
        colour[1] * shade,
        colour[2] * shade,
      ]);
      if (rib) this.tube(a, d, 0.23, rib);
    }
  }

  mesh(name: string, glow: THREE.Node<"float">) {
    const geometry = geometryOf(
      {
        position: [this.positions, 3],
        neonTint: [this.tint, 3],
        uv: [this.pulse, 2],
      },
      this.indices,
    );
    const material = new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide,
    });
    const chase = sin(uv().x.sub(time.mul(4)))
      .sub(1)
      .mul(uv().y)
      .add(1);
    const tint = attribute("neonTint", "vec3");
    const surface = dFdx(positionView).cross(dFdy(positionView));
    const facing = surface
      .div(surface.length().max(0.0000001))
      .dot(positionView.normalize())
      .abs();
    const glint = float(1).sub(facing).pow(3);
    const peak = tint.r.max(tint.g).max(tint.b);
    const lit = smoothstep(0.52, 1.65, peak);
    const tube = smoothstep(1.3, 1.75, peak);
    const edge = mix(
      vec3(0.022, 0.032, 0.074),
      vec3(0.18, 0.082, 0.03),
      tint.r.min(1),
    ).mul(glint);
    const along = positionLocal.x.add(positionLocal.z);
    const soil = weatherAt(vec2(along.mul(0.071), positionLocal.y.mul(0.043)));
    const streaks = smoothstep(0.45, 0.8, soil.g).mul(0.42).oneMinus();
    const metal = tint.mul(soil.r.mul(0.7).add(0.55)).mul(streaks).add(edge);
    const lamp = weatherAt(vec2(along.mul(0.19), positionLocal.y.mul(0.17)));
    const steady = weatherAt(vec2(along.mul(0.013), 0.37)).r;
    const lamped = calmed(tint, 0.16).mul(
      mix(
        lamp.b.mul(0.35).add(soil.a.mul(0.75)).add(0.42),
        steady.mul(0.5).add(0.68),
        tube,
      ),
    );
    material.colorNode = mix(metal, lamped, lit)
      .mul(chase)
      .mul(glow.mul(0.92).add(0.15));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    return mesh;
  }
}
