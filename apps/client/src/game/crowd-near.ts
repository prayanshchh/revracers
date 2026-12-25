import * as THREE from "three/webgpu";
import {
  float,
  Fn,
  mix,
  normalize,
  renderGroup,
  smoothstep,
  transformNormalToView,
  uniform,
  varying,
  vec3,
  vec4,
} from "three/tsl";
import type { SphereTest } from "./cell-set.ts";
import { fanStride, type CastModels } from "./crowd-models.ts";
import {
  type Cloths,
  fanPoint,
  hiddenProp,
  painted,
  printed,
  surfaceOf,
} from "./crowd-paint.ts";
import { aroundUp, type CrowdSignals, skinned } from "./crowd-pose.ts";
import { CrowdRigs } from "./crowd-rigs.ts";
import { tripleAt } from "./crowd-rows.ts";
import { skyIrradiance, SkyLitMaterial } from "./sky-ambient.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const nearCell = 14;
const nearLimit = 1536;
const widest = 30;
const usualLens = 1.75;
const zoomMost = 5;
const margin = 2.6;
const detailed = [12, 20] as const;
const levels = detailed.length + 1;
const bounceFill = 0.5;
const lampFill = 0.22;
const bounceFacing = 0.75;
const footShade = 0.5;

export const crowdLamps = uniform(0).setGroup(renderGroup);
export const crowdTint = uniform(new THREE.Color(1, 1, 1)).setGroup(
  renderGroup,
);
export const nearEye = uniform(new THREE.Vector3()).setGroup(renderGroup);
export const nearReach = uniform(0).setGroup(renderGroup);

export function fillLight(): THREE.Node<"vec3"> {
  return Fn(() => skyIrradiance(float(bounceFacing)))()
    .mul(bounceFill / Math.PI)
    .add(crowdLamps.mul(lampFill));
}

export interface FigureInputs {
  signals: CrowdSignals;
  rise: { start: number; count: number };
  reach: number;
  cloths: Cloths;
  prints: THREE.Texture;
}

function figureMaterial(
  { reach, cloths, prints }: FigureInputs,
  rigs: CrowdRigs,
  small: boolean,
): SkyLitMaterial {
  const material = new SkyLitMaterial({
    roughness: 0.86,
    metalness: 0,
  });
  material.cloth = true;
  material.small = small;
  const point = fanPoint(reach);
  const figure = rigs.figure();
  const { place, normal } = skinned(point, figure);
  const gone = hiddenProp(point, figure.prop);
  const local = place.mul(gone.oneMinus()).mul(figure.scale).toVar();
  material.positionNode = aroundUp(local, figure.heading).add(figure.spot);
  material.normalNode = normalize(
    varying(transformNormalToView(aroundUp(normal, figure.heading))),
  );
  const outfit = rigs.outfit(point.kind);
  const surface = surfaceOf(
    point,
    outfit.kind,
    mix(
      float(1),
      mix(float(footShade), float(1), smoothstep(0.1, 0.85, local.y)),
      mix(float(0.4), float(1), figure.seat.mul(figure.risen.oneMinus())),
    ),
  );
  const paint = painted(surface, cloths, outfit.pattern);
  const ink = printed(prints, paint, outfit.prints);
  const dressed = outfit.shirt
    .mul(paint.shirt)
    .add(outfit.second.mul(paint.second))
    .add(outfit.trousers.mul(paint.trousers))
    .add(outfit.cap.mul(paint.cap))
    .add(paint.rest);
  const colour = mix(dressed, outfit.ink, ink.mul(0.92))
    .mul(surface.shade)
    .mul(crowdTint);
  material.colorNode = vec4(colour, 1);
  material.emissiveNode = colour
    .mul(fillLight())
    .add(vec3(0.5, 0.6, 0.75).mul(paint.screen).mul(crowdLamps).mul(0.9));
  return material;
}

interface Cell {
  away: number;
  sphere: THREE.Sphere;
  middle: THREE.Vector3;
  radius: number;
  people: Uint32Array;
}

function computes(renderer: THREE.WebGPURenderer): boolean {
  return (renderer.backend as { device?: GPUDevice }).device !== undefined;
}

function gridOf(people: Float32Array): Cell[] {
  const lists = new Map<string, number[]>();
  for (let i = 0; i * fanStride < people.length; i++) {
    const key = [people[i * fanStride], people[i * fanStride + 2]]
      .map((at) => Math.floor((at ?? 0) / nearCell))
      .join("|");
    const list = lists.get(key) ?? [];
    list.push(i);
    lists.set(key, list);
  }
  const box = new THREE.Box3();
  const at = new THREE.Vector3();
  return [...lists.values()].map((list) => {
    box.makeEmpty();
    for (const i of list)
      box.expandByPoint(at.fromArray(people, i * fanStride));
    box.max.y += 2.2;
    box.expandByScalar(1);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    return {
      away: 0,
      sphere,
      middle: sphere.center.clone(),
      radius: sphere.radius,
      people: Uint32Array.from(list),
    };
  });
}

type Ranged = THREE.Mesh<THREE.InstancedBufferGeometry> & {
  firstInstance?: number;
};

export class NearCrowd {
  readonly root = new THREE.Group();
  limit = nearLimit;
  private readonly cells: Cell[];
  private readonly meshes: Ranged[] = [];
  private readonly bins: Uint32Array;
  private readonly chosen: Uint32Array;
  private readonly slot: Uint16Array;
  private readonly rigs: CrowdRigs | null;
  private readonly close: Cell[] = [];
  readonly eye = new THREE.Vector3(0, 1e6, 0);
  private readonly gaze = new THREE.Vector3(0, 0, 1);
  private narrow = 0;
  private reach = widest;
  private zoom = 1;
  private used = 0;
  private count = 0;

  constructor(
    renderer: THREE.WebGPURenderer,
    private readonly people: Float32Array,
    private readonly models: CastModels,
    inputs: FigureInputs,
  ) {
    this.cells = gridOf(people);
    this.chosen = new Uint32Array(nearLimit * 4);
    this.slot = new Uint16Array(nearLimit * 4);
    this.bins = new Uint32Array(models.draws.length * levels + 1);
    this.rigs = computes(renderer)
      ? new CrowdRigs(renderer, nearLimit, inputs.signals, inputs.rise)
      : null;
    if (this.rigs) this.dress(inputs, this.rigs);
  }

  private dress(inputs: FigureInputs, rigs: CrowdRigs): void {
    const { models } = this;
    for (let level = 0; level < levels; level++) {
      const material = figureMaterial(inputs, rigs, level > 0);
      for (const draws of models.draws) {
        const geometry = new THREE.InstancedBufferGeometry();
        for (const [name, attribute] of Object.entries(models.attributes))
          geometry.setAttribute(name, attribute);
        geometry.setAttribute(
          "position",
          models.attributes["fanPlace"] as THREE.BufferAttribute,
        );
        geometry.setIndex(models.index);
        const draw = draws[level] ?? { first: 0, count: 0 };
        geometry.setDrawRange(draw.first, draw.count);
        geometry.instanceCount = 1;
        const mesh: Ranged = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.meshes.push(mesh);
        this.root.add(mesh);
      }
    }
  }

  look(camera: THREE.PerspectiveCamera, inverse: THREE.Matrix4): void {
    const [wide, , , , , tall] = camera.projectionMatrix.elements;
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    this.gaze
      .setFromMatrixColumn(camera.matrixWorld, 2)
      .negate()
      .transformDirection(inverse);
    this.narrow = Math.cos(Math.atan(Math.hypot(1 / wide, 1 / tall)));
    const zoom = Math.min(zoomMost, Math.max(1, tall / usualLens));
    if (Math.abs(zoom - this.zoom) > 0.05 * this.zoom)
      this.reach = Math.max(this.reach, widest * zoom);
    this.zoom = zoom;
  }

  bake(world: THREE.Matrix4): void {
    for (const cell of this.cells) cell.sphere.applyMatrix4(world);
  }

  focus(mirror: boolean): void {
    nearReach.value = mirror ? 0 : this.used;
    this.root.visible = !mirror;
  }

  update(forward: SphereTest): void {
    if (!this.rigs) return;
    this.approach(forward);
    let wanted = this.gather();
    for (let again = 0; again < 6 && wanted > this.limit; again++) {
      this.reach *= Math.max(0.7, Math.sqrt((this.limit * 0.86) / wanted));
      wanted = this.gather();
    }
    this.lay(this.rigs);
    this.used = this.reach;
    nearReach.value = this.used;
    nearEye.value.copy(this.eye);
    if (wanted < this.limit * 0.7) this.reach *= 1.02;
    this.reach = Math.min(widest * this.zoom, this.reach);
  }

  private approach(forward: SphereTest): void {
    const { cells, close, eye } = this;
    close.length = 0;
    for (const cell of cells) {
      cell.away = cell.middle.distanceTo(eye) - cell.radius;
      if (cell.away < this.reach && forward.intersectsSphere(cell.sphere))
        close.push(cell);
    }
    close.sort((a, b) => a.away - b.away);
  }

  private gather(): number {
    this.count = 0;
    this.bins.fill(0);
    let wanted = 0;
    for (const cell of this.close)
      if (cell.away < this.reach) wanted += this.pick(cell);
    return wanted;
  }

  private pick({ people: here }: Cell): number {
    const { eye, gaze, narrow, people, bins, chosen, slot } = this;
    const reach = Math.fround(this.reach * this.reach);
    const [first, second] = detailed.map((far) => (far * this.zoom) ** 2) as [
      number,
      number,
    ];
    const casts = this.meshes.length / levels;
    let wanted = 0;
    for (const i of here) {
      const at = i * fanStride;
      const [x, y, z] = tripleAt(people, at);
      const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z];
      const away = dx * dx + dy * dy + dz * dz;
      if (away >= reach) continue;
      const ahead = dx * gaze.x + dy * gaze.y + dz * gaze.z + margin;
      if (ahead < 0 || ahead * ahead < away * narrow * narrow) continue;
      wanted += 1;
      if (this.count >= chosen.length) continue;
      const cast = Math.floor(people[at + 12] as number);
      const level = Number(away >= first) + Number(away >= second);
      const bin = level * casts + cast;
      chosen[this.count] = i;
      slot[this.count] = bin;
      bins[bin] = (bins[bin] as number) + 1;
      this.count += 1;
    }
    return wanted;
  }

  private lay(rigs: CrowdRigs): void {
    const { bins, people, meshes, models } = this;
    const { rows } = rigs;
    let from = 0;
    meshes.forEach((mesh, bin) => {
      const size = bins[bin] as number;
      const fits = Math.min(size, Math.max(0, nearLimit - from));
      mesh.firstInstance = from;
      mesh.geometry.instanceCount = fits;
      mesh.visible = fits > 0;
      bins[bin] = from;
      from += size;
    });
    for (let k = 0; k < this.count; k++) {
      const bin = this.slot[k] as number;
      const at = bins[bin] as number;
      bins[bin] = at + 1;
      if (at >= nearLimit) continue;
      const source = (this.chosen[k] as number) * fanStride;
      const row = at * fanStride;
      for (let c = 0; c < fanStride; c++)
        rows[row + c] = people[source + c] as number;
      const cast = Math.floor(rows[row + 12] as number);
      rows[row + 12] =
        (rows[row + 12] as number) - cast + (models.rigs[cast] as number);
    }
    rigs.pose(Math.min(from, nearLimit));
  }

  remember(): Restore {
    const { reach, zoom, used } = this;
    return rememberFields(this, { reach, zoom, used });
  }
}
