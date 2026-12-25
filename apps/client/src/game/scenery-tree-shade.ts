import * as THREE from "three/webgpu";
import {
  cameraProjectionMatrix,
  float,
  floor,
  fract,
  mix,
  modelViewMatrix,
  normalWorld,
  positionGeometry,
  positionView,
  screenSize,
  select,
  smoothstep,
  transformNormalToView,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { skyIrradiance } from "./sky-ambient.ts";
import type { Restore } from "./session-state.ts";

export type ShadeGround = "flat" | ((x: number, z: number) => number);

const rootDepth = 0.1;
const lift = 0.035;
const liftFar = 0.0007;
const liftGrowth = 1.5e-6;
const layerDepth = 0.002;
const refinements = 2;
const pieces = 3;
const farRows: ShadeRow[] = [
  { rows: [0, 0], palm: [0.3, 0.3] },
  { rows: [0.58, 0.49], palm: [0.26, 0.24] },
  { rows: [0.74, 0.65], palm: [0.97, 0.95] },
  { rows: [1, 1], palm: [0.97, 0.95] },
];
const nearRows: ShadeRow[] = [
  { rows: [0, 0], palm: [0.3, 0.3] },
  { rows: [1 / 3, 1 / 3], palm: [0.28, 0.26] },
  { rows: [0.58, 0.49], palm: [0.26, 0.24] },
  { rows: [2 / 3, 0.65], palm: [0.65, 0.95] },
  { rows: [0.74, 2 / 3], palm: [0.97, 0.95] },
  { rows: [1, 1], palm: [0.97, 0.95] },
];
const sideAt = 0.6;
const sideReach = 0.4;
const sunDrift = 0.01;
const slices = 16;
const wallSoft = 0.4;
const contactRange = 120;
const seenHeights = 250;
const stackFrom = 1.3;
const stackTo = 2;

type DirectInput = Parameters<THREE.LightingModel["direct"]>[0];

type ShadeRows = THREE.InstancedBufferAttribute | THREE.InterleavedBuffer;

interface ShadeRow {
  rows: [number, number];
  palm: [number, number];
}

export interface ShadeCopy {
  from: ShadeRows;
  to: ShadeRows;
  width: number;
}

type ShadeSlot =
  THREE.InstancedBufferAttribute | THREE.InterleavedBufferAttribute;

export interface ShadeCard {
  place: THREE.Node<"vec4">;
  position: THREE.Node<"vec3">;
  row: THREE.Node<"float">;
}

export interface ShadeTree {
  place: THREE.Node<"vec4">;
  lean: THREE.Node<"vec2">;
  aside: THREE.Node<"float">;
  metres: (row: number) => THREE.Node<"float">;
}

export interface ShadeSun {
  eye: THREE.Node<"vec3">;
  toward: THREE.Node<"vec3">;
  level: THREE.Node<"float">;
}

class SunShareLighting extends THREE.LightingModel {
  constructor(private readonly facing: THREE.Node<"float">) {
    super();
  }

  override direct({ lightColor, reflectedLight }: DirectInput): void {
    (
      reflectedLight.directDiffuse as unknown as ReturnType<typeof vec3>
    ).addAssign((lightColor as THREE.Node<"vec3">).mul(this.facing));
  }

  override finish(builder: THREE.NodeBuilder): void {
    const { outgoingLight } = builder.context as {
      outgoingLight: ReturnType<typeof vec3>;
    };
    const sky = skyIrradiance(float(1));
    outgoingLight.assign(sky.div(sky.add(outgoingLight).max(1e-5)));
  }
}

function sampleTurn(samples: number): THREE.Node<"float"> {
  const clip = varying(
    cameraProjectionMatrix.mul(vec4(positionView, 1)).yw,
  ).setInterpolation(
    THREE.InterpolationSamplingType.PERSPECTIVE,
    THREE.InterpolationSamplingMode.SAMPLE,
  );
  const row = clip.x.div(clip.y).mul(-0.5).add(0.5).mul(screenSize.y);
  return floor(fract(row).mul(samples))
    .add(samples - 1)
    .mod(samples);
}

function spreadLight(
  total: THREE.Node<"vec3">,
  turn: THREE.Node<"float">,
  most: number,
): THREE.Node<"vec3"> {
  const even = total.div(most).min(1);
  const stacked = total
    .sub(most - 1)
    .add(turn)
    .clamp(0, 1);
  return mix(even, stacked, smoothstep(stackFrom, stackTo, total.y));
}

export type ShadeLook = "perSample" | "rest" | "perPixel";

class GroundShadeMaterial extends THREE.NodeMaterial {
  constructor(
    private readonly sun: ShadeSun,
    private readonly fromEye: THREE.Node<"vec3">,
    private readonly layer: THREE.Node<"float">,
    private readonly facing: THREE.Node<"float">,
    private readonly look: ShadeLook,
  ) {
    super();
    this.lights = true;
    this.fog = false;
    this.side = THREE.DoubleSide;
    this.transparent = true;
    this.depthFunc = THREE.LessDepth;
    this.depthWrite = look !== "rest";
    this.alphaToCoverage = look === "perPixel";
    this.blending = THREE.CustomBlending;
    this.blendSrc = THREE.ZeroFactor;
    this.blendDst = THREE.SrcColorFactor;
    this.blendSrcAlpha = THREE.ZeroFactor;
    this.blendDstAlpha = THREE.OneFactor;
    this.positionNode = fromEye.add(sun.eye);
    this.normalNode = transformNormalToView(vec3(0, 1, 0));
  }

  override setupLightingModel(): THREE.LightingModel {
    return new SunShareLighting(this.facing);
  }

  override setupPositionView(): THREE.Node<"vec3"> {
    return modelViewMatrix
      .mul(vec4(this.fromEye, 0))
      .xyz.add(modelViewMatrix.mul(vec4(this.sun.eye, 1)).xyz);
  }

  override setupModelViewProjection(): THREE.Node<"vec4"> {
    const clip = cameraProjectionMatrix.mul(vec4(positionView, 1));
    const nearer = this.layer.mul(layerDepth).add(1);
    return vec4(clip.xy, clip.z.mul(nearer), clip.w);
  }

  override setupOutput(
    builder: THREE.NodeBuilder,
    output: THREE.Node<"vec4">,
  ): THREE.Node<"vec4"> {
    const { currentSamples } = builder.renderer as unknown as {
      currentSamples: number;
    };
    const near = positionView.length().lessThan(contactRange);
    (this.look === "perPixel" ? near : near.not()).discard();
    const all = Math.max(currentSamples, 1);
    if (this.look === "perPixel") {
      const covered = output.a.mul(all).sub(0.02).ceil().div(all).toVar();
      covered.lessThanEqual(0).discard();
      return vec4(
        mix(vec3(1), output.rgb, output.a.div(covered).min(1)),
        covered,
      );
    }
    if (all === 1)
      return this.look === "rest"
        ? vec4(1)
        : vec4(mix(vec3(1), output.rgb, output.a), 1);
    return this.spread(output, all);
  }

  private spread(
    output: THREE.Node<"vec4">,
    currentSamples: number,
  ): THREE.Node<"vec4"> {
    const rest = this.look === "rest";
    const turn = sampleTurn(currentSamples);
    const most = currentSamples - 1;
    const apart = turn.greaterThanEqual(most);
    const share = output.a.mul(currentSamples).sub(turn).clamp(0, 1).toVar();
    share
      .lessThan(0.02)
      .or(rest ? apart.not() : apart)
      .discard();
    const total = output.rgb.mul(currentSamples);
    const factor = rest
      ? total.sub(most).max(0)
      : spreadLight(total, turn, most);
    return vec4(mix(vec3(1), factor, share), 1);
  }
}

export class ShadeLevels {
  readonly levels: THREE.InstancedBufferAttribute;
  private readonly settledFor = new THREE.Vector3();
  private next = 0;
  private batch: number;

  constructor(
    private readonly height: (x: number, z: number) => number,
    private readonly place: ShadeSlot,
    private readonly frame: ShadeSlot,
  ) {
    this.levels = new THREE.InstancedBufferAttribute(
      new Float32Array(place.count * 4),
      4,
    );
    this.batch = place.count;
  }

  follow(sun: THREE.Vector3, high: boolean): boolean {
    const { count } = this.place;
    if (this.settledFor.distanceTo(sun) > sunDrift) {
      this.settledFor.copy(sun);
      this.next = 0;
    }
    if (this.next >= count) return false;
    const end = Math.min(count, this.next + this.batch);
    for (; this.next < end; this.next++) this.settle(this.next, sun, high);
    this.batch = Math.ceil(count / slices);
    this.levels.needsUpdate = true;
    return true;
  }

  private settle(tree: number, sun: THREE.Vector3, high: boolean): void {
    const { place, frame, height } = this;
    const [x, z] = [place.getX(tree), place.getZ(tree)];
    const foot = place.getY(tree) + rootDepth;
    const raised = foot - height(x, z);
    const size = high ? frame.getY(tree) : frame.getX(tree);
    const drop = high ? frame.getW(tree) : frame.getZ(tree);
    const level = Math.max(sun.y, 0.05);
    const flat = Math.hypot(sun.x, sun.z);
    const [dx, dz] = [-sun.x / flat, -sun.z / flat];
    let ground = foot;
    let reach = 0;
    for (let piece = 1; piece <= pieces; piece++) {
      const metres = (piece / pieces - drop) * size * place.getW(tree);
      for (let step = 0; step < refinements; step++) {
        reach = (metres - (ground - foot) * flat) / level;
        ground = height(x + dx * reach, z + dz * reach) + raised;
      }
      this.levels.setComponent(tree, piece - 1, ground);
    }
    const side = place.getW(tree) * sideReach;
    const [mx, mz] = [x + dx * reach * sideAt, z + dz * reach * sideAt];
    const left = height(mx - dz * side, mz + dx * side);
    const right = height(mx + dz * side, mz - dx * side);
    this.levels.setW(tree, (left - right) / (2 * side));
  }

  remember(): Restore {
    const settledFor = this.settledFor.clone();
    return () => {
      if (this.settledFor.equals(settledFor)) return;
      this.next = 0;
      this.batch = this.place.count;
    };
  }
}

type Metres = (height: number, sun: THREE.Vector3) => number;

interface ShadeReach {
  from: Metres;
  to: Metres;
  regather: number;
}

export interface ShadePart {
  reach: ShadeReach;
  rows: ShadeRow[];
  looks: ShadeLook[];
}

const shadeLength: Metres = (height, sun) =>
  (height * 1.1) / Math.max(sun.y, 0.05);

const nearReach: ShadeReach = {
  from: () => 0,
  to: (height, sun) => contactRange + shadeLength(height, sun),
  regather: 8,
};

const farReach: ShadeReach = {
  from: (height, sun) => contactRange - shadeLength(height, sun),
  to: (height) => height * seenHeights,
  regather: 40,
};

export const shadeParts: ShadePart[] = [
  { reach: farReach, rows: farRows, looks: ["perPixel"] },
  { reach: nearReach, rows: nearRows, looks: ["perSample", "rest"] },
];

export class NearRows {
  count = 0;
  private readonly middle = new THREE.Vector3(Infinity, 0, 0);

  constructor(
    private readonly pairs: ShadeCopy[],
    private readonly place: ShadeSlot,
    private readonly reach: ShadeReach,
  ) {}

  gather(eye: THREE.Vector3, sun: THREE.Vector3, renewed: boolean): void {
    const { place, middle } = this;
    const { from, to: until, regather } = this.reach;
    if (!renewed && middle.distanceTo(eye) < regather) return;
    middle.copy(eye);
    this.count = 0;
    for (let tree = 0; tree < place.count; tree++) {
      const height = place.getW(tree);
      const east = place.getX(tree) - eye.x;
      const south = place.getZ(tree) - eye.z;
      const gap = Math.hypot(east, south);
      const within =
        gap >= from(height, sun) - regather &&
        gap < until(height, sun) + regather;
      if (within) this.copy(tree);
    }
    for (const { to, width } of this.pairs) {
      to.clearUpdateRanges();
      to.addUpdateRange(0, Math.max(this.count, 1) * width);
      to.needsUpdate = true;
    }
  }

  private copy(tree: number): void {
    for (const { from, to, width } of this.pairs)
      for (let at = 0; at < width; at++)
        to.array[this.count * width + at] = from.array[tree * width + at] ?? 0;
    this.count++;
  }

  remember(): Restore {
    return () => {
      this.middle.x = Infinity;
    };
  }
}

export function heldRow(
  { place, lean, aside, metres }: ShadeTree,
  { toward, level }: ShadeSun,
  levels: THREE.Node<"vec4"> | null,
  held: THREE.Node<"vec4">,
): THREE.Node<"float"> {
  const foot = place.y.add(rootDepth);
  const side = vec2(toward.z, toward.x.negate()).normalize().dot(held.xy);
  const climb = toward.xz.div(level).dot(held.xy);
  const pace = lean.sub(toward.xz.normalize().div(level)).dot(held.xy);
  const away = select(held.z.lessThan(0).and(pace.lessThan(0)), -1, 1);
  const spots = [foot, levels?.x, levels?.y, levels?.z].map((ground, piece) =>
    metres(piece / pieces)
      .mul(pace)
      .add((ground ?? foot).sub(foot).mul(climb))
      .mul(away),
  );
  const slope = levels ? levels.w.mul(aside) : float(0);
  const room = held.z
    .abs()
    .sub(side.mul(aside).add(slope.add(rootDepth).mul(climb)).mul(away));
  const [first = float(0), ...later] = spots;
  let from = first;
  let row: THREE.Node<"float"> = float(0);
  for (const spot of later) {
    const gap = spot.sub(from);
    const share = room.sub(from).div(gap).clamp(0, 1);
    row = row.add(select(gap.greaterThan(1e-3), share, 1));
    from = spot;
  }
  return row.div(pieces);
}

function landed(
  { place, position, row }: ShadeCard,
  sun: ShadeSun,
  levels: THREE.Node<"vec4"> | null,
): THREE.Node<"vec3"> {
  const foot = place.y.add(rootDepth);
  const piece = row.mul(pieces);
  const across = vec2(sun.toward.z, sun.toward.x.negate()).normalize();
  const ground = levels
    ? mix(
        mix(
          mix(foot, levels.x, piece.min(1)),
          levels.y,
          piece.sub(1).clamp(0, 1),
        ),
        levels.z,
        piece.sub(2).clamp(0, 1),
      ).add(position.xz.sub(place.xz).dot(across).mul(levels.w))
    : foot;
  const flat = vec2(sun.toward.x, sun.toward.z).div(sun.level);
  const at = position.xz.sub(flat.mul(position.y.sub(ground))).sub(sun.eye.xz);
  const level = ground.sub(sun.eye.y);
  const far = vec3(at.x, level, at.y).length();
  const extra = levels ? far.mul(far.mul(liftGrowth).min(liftFar)) : float(0);
  return vec3(at.x, level.add(lift).add(extra), at.y);
}

function facingSun(
  { place }: ShadeCard,
  { toward, level }: ShadeSun,
  levels: THREE.Node<"vec4">,
): THREE.Node<"float"> {
  const flat = toward.xz.length();
  const rise = levels.z.sub(place.y.add(rootDepth));
  const run = place.w.sub(rise).max(0.1).mul(flat).div(level);
  const along = rise.div(run);
  return level
    .add(flat.mul(along))
    .max(0)
    .div(vec3(along, 1, levels.w).length());
}

export function shadeStrip(rows: ShadeRow[]): THREE.BufferGeometry {
  const strip = new THREE.PlaneGeometry(1, 1, 1, rows.length - 1);
  const { position, uv } = strip.attributes;
  rows.forEach(({ rows: [low, high], palm }, i) => {
    for (const corner of [i * 2, i * 2 + 1]) {
      position?.setY(corner, low).setZ(corner, high);
      uv?.setXY(corner, ...palm);
    }
  });
  return strip;
}

export function stripRow(high: THREE.Node<"float">): {
  row: THREE.Node<"float">;
  palm: THREE.Node<"float">;
} {
  const widths = uv();
  return {
    row: mix(positionGeometry.y, positionGeometry.z, high),
    palm: mix(widths.x, widths.y, high),
  };
}

export function groundShade(
  card: ShadeCard,
  cover: THREE.Node<"float">,
  sun: ShadeSun,
  levels: THREE.Node<"vec4"> | null,
  held: THREE.Node<"vec4">,
  look: ShadeLook,
): THREE.NodeMaterial {
  const fromEye = landed(card, sun, levels);
  const facing = varying(levels ? facingSun(card, sun, levels) : sun.level);
  const material = new GroundShadeMaterial(sun, fromEye, held.w, facing, look);
  const away = fromEye.xz.add(sun.eye.xz).sub(card.place.xz);
  const along = away.dot(held.xy);
  const reach = select(held.z.lessThan(0), along.abs(), along);
  const room = varying(held.z.abs().sub(reach));
  const heights = card.place.xyz.sub(sun.eye).length().div(card.place.w);
  const seen = varying(
    smoothstep(seenHeights * 0.8, seenHeights, heights).oneMinus(),
  );
  const normalKnownBeforeShadows = normalWorld.length();
  material.colorNode = vec3(normalKnownBeforeShadows);
  material.opacityNode = cover.mul(smoothstep(0, wallSoft, room)).mul(seen);
  return material;
}
