import * as THREE from "three/webgpu";
import {
  attribute,
  Fn,
  int,
  mat3,
  normalLocal,
  positionGeometry,
  varying,
  vec4,
} from "three/tsl";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type CarEnvironment, useEnvironment } from "./carpaint.ts";
import { detailLevels } from "./detail-level.ts";
import { gltfToSdCar } from "./gltf.ts";
import { instancedGeometry } from "./merge.ts";
import type { Restore } from "./session-state.ts";
import { simplified } from "./simplify.ts";
import type { Simplify } from "./simplify-jobs.ts";
import {
  elementOf,
  placedTyres,
  tyreAttribute,
  type TyreLook,
  TyreLooks,
} from "./tyre-paint.ts";

export const wheelCount = 4;

function groundOf(place: THREE.Matrix4, look: TyreLook): void {
  const [, , lean, , , , upY, , , , upZ] = place.elements;
  const across = Math.hypot(upY, upZ);
  look.down.set(-upY, -upZ).normalize();
  look.tilt = look.slope - lean / Math.max(across, 1e-6);
}
const exactWeld = 1e-6;
const maxAnisotropy = 16;
const wheelAttribute = "wheel";
const carAttribute = "car";
const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
const partNames = ["tyre", "rim"] as const;
type PartName = (typeof partNames)[number];
type Parts<T> = Record<PartName, T>;
const keptAttributes: Parts<string[]> = {
  tyre: ["position", "normal", tyreAttribute],
  rim: ["position", "normal"],
};

export interface WheelShape {
  meshes: THREE.Mesh[];
  centre: THREE.Vector3;
  radius: number;
  width: number;
}

function partOf({ meshes }: WheelShape, name: PartName): THREE.Mesh {
  const mesh = meshes.find(
    ({ material }) => (material as THREE.Material).name === name,
  );
  if (!mesh) throw new Error(`a wheel has no ${name}`);
  return mesh;
}

export function rimColour(shape: WheelShape): THREE.Vector4 {
  const colours = partOf(shape, "rim").geometry.getAttribute("color");
  return new THREE.Vector4(
    colours.getX(0),
    colours.getY(0),
    colours.getZ(0),
    1,
  );
}

function numbered(
  geometry: THREE.BufferGeometry,
  name: PartName,
  wheel: number,
): THREE.BufferGeometry {
  for (const key of Object.keys(geometry.attributes))
    if (!keptAttributes[name].includes(key)) geometry.deleteAttribute(key);
  const { count } = geometry.getAttribute("position");
  return geometry.setAttribute(
    wheelAttribute,
    new THREE.BufferAttribute(new Float32Array(count).fill(wheel), 1),
  );
}

function spinningWheels(
  shapes: WheelShape[],
  name: PartName,
): THREE.BufferGeometry {
  const wheels = shapes.map((shape, i) =>
    numbered(partOf(shape, name).geometry.clone(), name, i),
  );
  return mergeVertices(mergeGeometries(wheels), exactWeld);
}

async function fixedWheels(
  shapes: WheelShape[],
  name: PartName,
  error: number,
  run: Simplify,
): Promise<THREE.BufferGeometry> {
  const placed = shapes.map((shape) =>
    partOf(shape, name)
      .geometry.clone()
      .applyMatrix4(gltfToSdCar)
      .translate(shape.centre.x, shape.centre.y, shape.centre.z),
  );
  const welded = mergeVertices(mergeGeometries(placed));
  return numbered(await simplified(welded, error, run), name, 0);
}

class Batch {
  readonly meshes: THREE.Mesh[];
  private readonly cars: THREE.InstancedBufferAttribute;
  private readonly near: number[] = [];
  private readonly far: number[] = [];
  private count = 0;
  private shadowed = 0;

  constructor(
    shapes: Parts<THREE.BufferGeometry>,
    materials: Parts<THREE.Material>,
    capacity: number,
  ) {
    this.cars = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity),
      1,
    ).setUsage(THREE.DynamicDrawUsage);
    this.meshes = partNames.map((name) => {
      const geometry = instancedGeometry(shapes[name], 0);
      geometry.setAttribute(carAttribute, this.cars);
      const mesh = new THREE.Mesh(geometry, materials[name]);
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        geometry.instanceCount =
          camera instanceof THREE.OrthographicCamera
            ? this.shadowed
            : this.count;
      };
      return mesh;
    });
  }

  clear(): void {
    this.near.length = 0;
    this.far.length = 0;
  }

  add(car: number, shadowed: boolean): void {
    (shadowed ? this.near : this.far).push(car);
  }

  commit(origin: THREE.Vector3): void {
    this.shadowed = this.near.length;
    this.count = this.shadowed + this.far.length;
    for (let i = 0; i < this.count; i++) {
      const car = this.near[i] ?? this.far[i - this.shadowed] ?? 0;
      if (this.cars.getX(i) === car) continue;
      this.cars.setX(i, car);
      this.cars.needsUpdate = true;
    }
    for (const mesh of this.meshes) {
      mesh.matrixWorld.makeTranslation(origin);
      mesh.visible = this.count > 0;
      mesh.castShadow = this.shadowed > 0;
    }
  }
}

export class FieldWheels {
  readonly meshes: THREE.Mesh[];
  private readonly origin = new THREE.Vector3();
  private readonly batches: Batch[];

  private constructor(
    private readonly spinning: Batch,
    private readonly fixed: (Batch | undefined)[],
    private readonly places: THREE.Matrix4[],
    private readonly looks: TyreLooks,
    private readonly condition: THREE.Texture,
  ) {
    this.batches = [spinning, ...fixed.flatMap((batch) => batch ?? [])];
    this.meshes = this.batches.flatMap((batch) => batch.meshes);
  }

  static async make(
    shapes: WheelShape[],
    rims: THREE.Vector4[],
    env: CarEnvironment,
    run: Simplify,
  ): Promise<FieldWheels> {
    const [first] = shapes;
    if (!first) throw new Error("a car has no wheels");
    const places = rims.flatMap(() =>
      Array.from({ length: wheelCount }, () => nowhere.clone()),
    );
    const looks = new TyreLooks(places.length);
    const car = int(attribute<"float">(carAttribute, "float"));
    const wheel = int(attribute<"float">(wheelAttribute, "float"));
    const slot = car.mul(wheelCount).add(wheel);
    const stand = elementOf(places, "mat4", slot);
    const place = (position: THREE.Node<"vec3">) =>
      Fn(() => {
        const at = stand.toVar();
        normalLocal.assign(mat3(at).mul(normalLocal));
        return at.mul(vec4(position, 1)).xyz;
      })();
    const tyre = placedTyres(
      env,
      maxAnisotropy,
      looks.at(varying(slot)),
      place,
    );
    const painted = partOf(first, "rim")
      .material as THREE.MeshStandardNodeMaterial;
    const rim = painted.clone();
    useEnvironment(rim, env, painted.envMapIntensity);
    rim.vertexColors = false;
    rim.positionNode = place(positionGeometry);
    rim.colorNode = elementOf(rims, "vec4", varying(car)).xyz;
    const materials = { tyre: tyre.material, rim };
    const batch = (tyres: THREE.BufferGeometry, hubs: THREE.BufferGeometry) =>
      new Batch({ tyre: tyres, rim: hubs }, materials, rims.length);
    const fixed = await Promise.all(
      detailLevels.map(async ({ error, spinning }) =>
        spinning
          ? undefined
          : batch(
              await fixedWheels(shapes, "tyre", error, run),
              await fixedWheels(shapes, "rim", error, run),
            ),
      ),
    );
    return new FieldWheels(
      batch(spinningWheels(shapes, "tyre"), spinningWheels(shapes, "rim")),
      fixed,
      places,
      looks,
      tyre.condition,
    );
  }

  remember(): Restore {
    return () => {
      for (const batch of this.batches) batch.clear();
      for (const place of this.places) place.copy(nowhere);
      this.commit();
    };
  }

  begin(eye: THREE.Vector3): void {
    this.origin.copy(eye).round();
    for (const batch of this.batches) batch.clear();
  }

  spin(
    car: number,
    wheels: readonly (THREE.Object3D | null)[],
    looks: readonly TyreLook[],
    shadowed: boolean,
  ): void {
    this.spinning.add(car, shadowed);
    wheels.forEach((wheel, i) => {
      const look = looks[i];
      if (look) this.put(car * wheelCount + i, wheel, look, true);
    });
  }

  carry(
    car: number,
    level: number,
    body: THREE.Object3D,
    look: TyreLook,
    shadowed: boolean,
  ): void {
    this.fixed[level]?.add(car, shadowed);
    this.put(car * wheelCount, body, look, false);
  }

  private put(
    slot: number,
    object: THREE.Object3D | null,
    look: TyreLook,
    spinning: boolean,
  ): void {
    const place = this.places[slot];
    if (!place) return;
    if (!object) {
      place.copy(nowhere);
      return;
    }
    place.copy(object.matrixWorld);
    if (spinning) groundOf(place.multiply(gltfToSdCar), look);
    this.looks.set(slot, look, Boolean(this.condition.image));
    const { x, y, z } = this.origin;
    const at = place.elements;
    at[12] -= x;
    at[13] -= y;
    at[14] -= z;
  }

  commit(): void {
    for (const batch of this.batches) batch.commit(this.origin);
  }
}
