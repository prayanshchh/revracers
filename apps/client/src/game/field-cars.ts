import * as THREE from "three/webgpu";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CarEnvironment } from "./carpaint.ts";
import {
  type CarLamps,
  carLamps,
  fitLamps,
  lampMaterial,
  PastLamps,
  setLamps,
} from "./lamps.ts";
import { detailFor, detailLevels } from "./detail-level.ts";
import { carField, carStride, carWheel, tyreField } from "./frame-layout.ts";
import {
  armMaterial,
  contactShadow,
  gltfToSdCar,
  makeDamageable,
  wheelRest,
} from "./gltf.ts";
import {
  type DamageLook,
  newLook,
  setLookSpeed,
  partCount,
  partIndex,
  tyreState,
  type WheelSlump,
  wheelGone,
  wheelSlump,
} from "./car-damage.ts";
import {
  type CarPieces,
  type WheelPiece,
  capNose,
  zonePieces,
} from "./debris.ts";
import { teamModel } from "./grid.ts";
import { RearFlap } from "./rear-flap.ts";
import { simplified, simplifiedBody, Simplifier } from "./simplify.ts";
import type { Simplify } from "./simplify-jobs.ts";
import type { TyreMount } from "./tyre-stones.ts";
import { compounds } from "./tyres.ts";
import {
  deflatedSag,
  setTreadFinish,
  spinBlur,
  treadOf,
  type TyreLook,
  tyreLook,
} from "./tyre-paint.ts";

const wheelCount = 4;
const drawDistance = 900;
const wheelDistance = 220;
const shadowDistance = 90;
const shortestFrame = 1 / 240;
const longestFrame = 1 / 20;
const wheelParts = new Set(["tyre", "rim"]);
const referenceHeight = 2160;

function matrix(): THREE.Group {
  const object = new THREE.Group();
  object.matrixAutoUpdate = false;
  return object;
}

interface WheelShape {
  meshes: THREE.Mesh[];
  centre: THREE.Vector3;
  radius: number;
  width: number;
}

interface Template {
  body: THREE.Object3D;
  wheels: WheelShape[];
  levels: THREE.Object3D[];
  pieces: CarPieces;
  axleMid: number;
  wheelHeight: number;
}

interface WheelNode {
  pivot: THREE.Group;
  spin: THREE.Group;
}

interface FieldCar {
  root: THREE.Group;
  model: THREE.Group;
  body: THREE.Object3D;
  levels: THREE.Object3D[];
  detail: number;
  wheels: WheelNode[];
  look: TyreLook;
  looks: TyreLook[];
  slumps: WheelSlump[];
  radius: number;
  casters: THREE.Mesh[];
  shadowOn: boolean;
  compound: number;
  placed: boolean;
  axleMid: number;
  wheelHeight: number;
  damage: DamageLook;
  pieces: CarPieces;
  wheelPieces: WheelPiece[];
  lost: boolean[];
  spinning: boolean;
  staticWheels: THREE.Object3D[];
  lamps: CarLamps;
  pastLamps: PastLamps;
  flaps: RearFlap[];
  team: string;
  lift: { heave: number; pitch: number };
  off: boolean[];
}

const scratch = new THREE.Matrix4();
const sdToGltf = gltfToSdCar.clone().invert();
const staticWheelsName = "static-wheels";
const noSlump = wheelSlump(0, true, true);
const lifted = new THREE.Matrix4();

function wheelOf(x: number, y: number): number {
  return (x > 0 ? 0 : 2) + (y > 0 ? 1 : 0);
}

const readers = ["getX", "getY", "getZ", "getW"] as const;

function splitWheels(geometry: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = source.getAttribute("position");
  const picks: number[][] = Array.from({ length: wheelCount }, () => []);
  for (let v = 0; v < position.count; v += 3) {
    let x = 0;
    let y = 0;
    for (let k = 0; k < 3; k++) {
      x += position.getX(v + k);
      y += position.getY(v + k);
    }
    picks[wheelOf(x, y)]?.push(v, v + 1, v + 2);
  }
  return picks.map((list) => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes)) {
      const size = attribute.itemSize;
      const array = new Float32Array(list.length * size);
      list.forEach((vertex, i) => {
        for (let k = 0; k < size; k++)
          array[i * size + k] = attribute[readers[k] ?? "getX"](vertex);
      });
      part.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    return part;
  });
}

function wheelShapes(model: THREE.Object3D): WheelShape[] {
  model.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (
      object.type === "Mesh" &&
      wheelParts.has((mesh.material as THREE.Material).name)
    )
      parts.push(mesh);
  });
  const shapes = Array.from({ length: wheelCount }, () => ({
    meshes: [] as THREE.Mesh[],
    box: new THREE.Box3(),
  }));
  for (const mesh of parts) {
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(
      scratch.multiplyMatrices(gltfToSdCar, mesh.matrixWorld),
    );
    splitWheels(geometry).forEach((part, i) => {
      part.computeBoundingBox();
      if (part.boundingBox) shapes[i]?.box.union(part.boundingBox);
      shapes[i]?.meshes.push(
        new THREE.Mesh(part, mesh.material as THREE.Material),
      );
    });
    mesh.removeFromParent();
  }
  return shapes.map(({ meshes, box }) => {
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    for (const mesh of meshes)
      mesh.geometry
        .translate(-centre.x, -centre.y, -centre.z)
        .applyMatrix4(sdToGltf);
    return {
      meshes,
      centre,
      radius: Math.max(size.x, size.z) / 2,
      width: size.y,
    };
  });
}

interface Weld {
  merged: THREE.BufferGeometry;
  welded: THREE.BufferGeometry;
  levels: Map<number, Promise<THREE.BufferGeometry>>;
}

const welds: Weld[] = [];

function sameValues(
  a: THREE.BufferGeometry,
  b: THREE.BufferGeometry,
  name: string,
): boolean {
  const first = a.getAttribute(name).array;
  const second = b.getAttribute(name).array;
  if (first.length !== second.length) return false;
  for (let i = 0; i < first.length; i++)
    if (first[i] !== second[i]) return false;
  return true;
}

function sameShape(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  const names = Object.keys(a.attributes);
  return (
    !a.index &&
    !b.index &&
    names.length === Object.keys(b.attributes).length &&
    names.every(
      (name) =>
        b.hasAttribute(name) &&
        a.getAttribute(name).itemSize === b.getAttribute(name).itemSize &&
        sameValues(a, b, name),
    )
  );
}

function weldOf(merged: THREE.BufferGeometry): Weld {
  const known = welds.find((weld) => sameShape(weld.merged, merged));
  if (known) return known;
  const weld = { merged, welded: mergeVertices(merged), levels: new Map() };
  welds.push(weld);
  return weld;
}

async function weldedWheels(
  merged: THREE.BufferGeometry,
  error: number,
  run: Simplify,
): Promise<THREE.BufferGeometry> {
  const weld = weldOf(merged);
  const known = weld.levels.get(error);
  const level = known ?? simplified(weld.welded, error, run);
  if (!known) {
    weld.levels.set(error, level);
    level.catch(() => weld.levels.delete(error));
  }
  return (await level).clone();
}

function staticWheels(
  wheels: WheelShape[],
  error: number,
  run: Simplify,
): Promise<THREE.Mesh[]> {
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const shape of wheels)
    for (const mesh of shape.meshes) {
      const material = mesh.material as THREE.Material;
      const placed = mesh.geometry
        .clone()
        .applyMatrix4(gltfToSdCar)
        .translate(shape.centre.x, shape.centre.y, shape.centre.z);
      groups.set(material, [...(groups.get(material) ?? []), placed]);
    }
  return Promise.all(
    Array.from(groups, async ([material, parts]) => {
      const merged = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      const mesh = new THREE.Mesh(
        await weldedWheels(merged, error, run),
        material,
      );
      mesh.name = staticWheelsName;
      return mesh;
    }),
  );
}

function detailModels(
  body: THREE.Object3D,
  wheels: WheelShape[],
  run: Simplify,
): Promise<THREE.Object3D[]> {
  return Promise.all(
    detailLevels.map(async ({ error, spinning }) => {
      const [simple, fixed] = await Promise.all([
        simplifiedBody(body, error, run),
        spinning ? [] : staticWheels(wheels, error, run),
      ]);
      const level = new THREE.Group();
      level.add(simple);
      if (fixed.length > 0) level.add(...fixed);
      return level;
    }),
  );
}

async function loadTemplate(
  team: string,
  env: CarEnvironment,
  run: Simplify,
): Promise<Template> {
  const model = await teamModel(team, env);
  const wheels = wheelShapes(model);
  makeDamageable(model, newLook(), (mesh) => {
    const name = (mesh.material as THREE.Material).name;
    return (
      name.endsWith("atlas") || name === "carbon-part" || name === armMaterial
    );
  });
  const pieces = zonePieces(model);
  capNose(model, pieces);
  const body = matrix();
  body.matrix.copy(gltfToSdCar);
  body.add(model);
  const mean = (pick: (shape: WheelShape) => number) =>
    wheels.reduce((sum, shape) => sum + pick(shape), 0) / wheels.length;
  return {
    body,
    wheels,
    levels: await detailModels(body, wheels, run),
    pieces,
    axleMid: mean((shape) => shape.centre.x),
    wheelHeight: mean((shape) => shape.centre.z),
  };
}

export class FieldCars {
  readonly root = new THREE.Group();
  private readonly cars: FieldCar[] = [];
  private readonly compoundColours = compounds.map(
    (compound) => new THREE.Color(compound.colour),
  );
  private readonly eye = new THREE.Vector3();
  private updatedAt = 0;
  private lampTime = 0;
  private viewHeight = referenceHeight;

  static async load(teams: string[], env: CarEnvironment): Promise<FieldCars> {
    const field = new FieldCars();
    const unique = [...new Set(teams)];
    const simplifier = new Simplifier();
    const templates = new Map(
      await Promise.all(
        unique.map(
          async (team) =>
            [team, await loadTemplate(team, env, simplifier.run)] as [
              string,
              Template,
            ],
        ),
      ).finally(() => {
        simplifier.close();
      }),
    );
    for (const team of teams) {
      const template = templates.get(team);
      if (!template) throw new Error(`no field model for ${team}`);
      field.cars.push(field.build(template, team));
    }
    return field;
  }

  private build(template: Template, team: string): FieldCar {
    const root = matrix();
    root.visible = false;
    const model = new THREE.Group();
    const contact = contactShadow(wheelRest);
    const body = template.body.clone();
    const levels = template.levels.map((level) => level.clone());
    const damage = newLook();
    const look = tyreLook();
    for (const part of [body, ...levels])
      part.traverse((object) => {
        if ((object.userData as { damage?: DamageLook }).damage)
          object.userData = { ...object.userData, damage };
        const material = (object as THREE.Mesh).material as
          THREE.Material | undefined;
        if (material?.name === "tyre") object.userData = { tyre: look };
      });
    const lamps = carLamps();
    for (const part of [body, ...levels]) fitLamps(part, lamps);
    for (const level of levels) level.visible = false;
    const staticWheels: THREE.Object3D[] = [];
    for (const level of levels)
      level.traverse((object) => {
        if (object.name === staticWheelsName) staticWheels.push(object);
      });
    model.add(body, ...levels, contact);
    root.add(model);
    const looks = template.wheels.map((_, i) => tyreLook(i));
    const wheels = template.wheels.map((shape, i) =>
      this.buildWheel(shape, root, looks[i] ?? look),
    );
    const casters: THREE.Mesh[] = [];
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (object.type !== "Mesh" || mesh === contact) return;
      if ((mesh.material as THREE.Material).name !== lampMaterial)
        casters.push(mesh);
    });
    for (const mesh of casters) mesh.castShadow = true;
    this.root.add(root);
    return {
      root,
      model,
      body,
      levels,
      detail: 0,
      wheels,
      look,
      looks,
      slumps: looks.map(() => wheelSlump(0, true, true)),
      radius:
        template.wheels.reduce((sum, shape) => sum + shape.radius, 0) /
        template.wheels.length,
      casters,
      shadowOn: true,
      compound: -1,
      placed: false,
      axleMid: template.axleMid,
      wheelHeight: template.wheelHeight,
      damage,
      pieces: template.pieces,
      lost: looks.map(() => false),
      spinning: true,
      staticWheels,
      wheelPieces: template.wheels.map((shape, i) => ({
        parts: shape.meshes.map((mesh) => ({
          geometry: mesh.geometry,
          material: mesh.material as THREE.Material,
          matrix: gltfToSdCar.clone(),
          userData:
            (mesh.material as THREE.Material).name === "tyre"
              ? { tyre: looks[i] ?? look }
              : {},
        })),
        radius: shape.radius,
        width: shape.width,
      })),
      lamps,
      pastLamps: new PastLamps(),
      flaps: [body, ...levels].flatMap((part) => RearFlap.find(part) ?? []),
      team,
      lift: { heave: 0, pitch: 0 },
      off: looks.map(() => false),
    };
  }

  private buildWheel(
    shape: WheelShape,
    root: THREE.Group,
    look: TyreLook,
  ): WheelNode {
    const spin = matrix();
    for (const mesh of shape.meshes) {
      const copy = mesh.clone();
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(gltfToSdCar);
      if ((mesh.material as THREE.Material).name === "tyre")
        copy.userData = { tyre: look };
      spin.add(copy);
    }
    const pivot = matrix();
    pivot.matrix.makeTranslation(shape.centre);
    pivot.add(spin);
    root.add(pivot);
    return { pivot, spin };
  }

  private place(car: FieldCar, data: Float64Array, at: number): void {
    const w = (i: number, k: number) =>
      data[at + carWheel.from + i * carWheel.stride + k] ?? 0;
    const mean = (k: number) =>
      [0, 1, 2, 3].reduce((sum, i) => sum + w(i, k), 0) / wheelCount;
    car.model.position.set(mean(0) - car.axleMid, 0, mean(2) - car.wheelHeight);
    car.placed = true;
  }

  private updateWheels(
    car: FieldCar,
    data: Float64Array,
    at: number,
    seconds: number,
  ): void {
    const blur = spinBlur(
      (data[at + carField.speed] ?? 0) / car.radius,
      seconds,
    );
    car.look.blur = blur;
    for (const look of car.looks) look.blur = blur;
    car.wheels.forEach((wheel, i) => {
      const w = (k: number) =>
        data[at + carWheel.from + i * carWheel.stride + k] ?? 0;
      const slump = car.slumps[i] ?? noSlump;
      const look = car.looks[i];
      const sag = look?.sag ?? 0;
      look?.down.set(-Math.cos(w(4)), Math.sin(w(4)));
      wheel.spin.matrix.makeRotationY(w(4));
      wheel.pivot.matrix
        .makeTranslation(
          w(0) + slump.back,
          w(1) + slump.out,
          w(2) - slump.drop - sag,
        )
        .multiply(scratch.makeRotationZ(w(5) + slump.toe));
      wheel.pivot.matrix.multiply(scratch.makeRotationX(w(3) + slump.camber));
    });
  }

  private setCompound(car: FieldCar, compound: number): void {
    if (compound === car.compound) return;
    car.compound = compound;
    const colour = this.compoundColours[compound] ?? this.compoundColours[1];
    for (const look of [car.look, ...car.looks]) {
      if (colour) look.compound.copy(colour);
      look.tread = treadOf(compound);
    }
  }

  setDamageState(index: number, state: ArrayLike<number>): void {
    const car = this.cars[index - 1];
    if (!car) return;
    car.slumps = car.slumps.map((_, i) =>
      wheelSlump(state[partIndex.suspension + i] ?? 0, i % 2 === 1, i < 2),
    );
    car.lost = car.lost.map((_, i) =>
      wheelGone(state[partIndex.suspension + i] ?? 0),
    );
    this.showWheels(car);
    car.looks.forEach((look, i) => {
      const at = partCount + i * tyreState;
      setTreadFinish(look, state, at);
      look.sag = deflatedSag(state[at + tyreField.leak] ?? 0);
      look.shred = Math.min(1, Math.max(0, state[at + tyreField.shred] ?? 0));
      look.flat = Math.min(1, Math.max(0, state[at + tyreField.flat] ?? 0));
    });
    car.look.scrub = car.looks[0]?.scrub ?? 0;
  }

  private setShadow(car: FieldCar, on: boolean): void {
    if (car.shadowOn === on) return;
    car.shadowOn = on;
    for (const mesh of car.casters) mesh.castShadow = on;
  }

  teamOf(index: number): string | null {
    return this.cars[index - 1]?.team ?? null;
  }

  crewMounts(index: number): TyreMount[] | null {
    const car = this.cars[index - 1];
    if (!car) return null;
    return car.wheels.map((wheel, i) => ({
      spin: wheel.spin,
      radius: car.radius,
      width: car.wheelPieces[i]?.width ?? 0.3,
    }));
  }

  setPitService(
    index: number,
    heave: number,
    pitch: number,
    off: boolean[],
  ): void {
    const car = this.cars[index - 1];
    if (!car) return;
    car.lift.heave = heave;
    car.lift.pitch = pitch;
    const changed = off.some((gone, i) => gone !== car.off[i]);
    car.off = [...off];
    car.wheels.forEach((wheel, i) => {
      wheel.spin.visible = !car.off[i];
    });
    if (changed) this.showWheels(car);
  }

  damageOf(index: number): DamageLook | null {
    return this.cars[index - 1]?.damage ?? null;
  }

  piecesOf(index: number): CarPieces | null {
    return this.cars[index - 1]?.pieces ?? null;
  }

  wheelPiecesOf(index: number): WheelPiece[] {
    return this.cars[index - 1]?.wheelPieces ?? [];
  }

  hide(hidden: boolean): void {
    this.root.visible = !hidden;
  }

  resize(height: number): void {
    this.viewHeight = Math.max(1, height);
  }

  private setDetail(car: FieldCar, detail: number): void {
    if (detail === car.detail) return;
    car.detail = detail;
    car.body.visible = detail === 0;
    car.levels.forEach((level, i) => {
      level.visible = detail === i + 1;
    });
    car.spinning = detail === 0 || detailLevels[detail - 1]?.spinning === true;
    this.showWheels(car);
  }

  private showWheels(car: FieldCar): void {
    const missing = car.lost.includes(true) || car.off.includes(true);
    for (const wheels of car.staticWheels) wheels.visible = !missing;
    car.wheels.forEach((wheel, i) => {
      wheel.pivot.visible = (car.spinning || missing) && car.lost[i] !== true;
    });
  }

  stepLamps(data: Float64Array, time: number): void {
    const seconds = time - this.lampTime;
    this.lampTime = time;
    this.cars.forEach((car, i) => {
      const at = (i + 1) * carStride;
      setLamps(
        car.lamps,
        data[at + carField.brake] ?? 0,
        data[at + carField.energySignal] ?? 0,
        seconds,
      );
    });
  }

  showPast(data: Float64Array, camera: THREE.Camera, time: number): void {
    this.cars.forEach((car, i) => {
      const at = (i + 1) * carStride;
      car.pastLamps.show(
        car.lamps,
        data[at + carField.brake] ?? 0,
        data[at + carField.energySignal] ?? 0,
        time,
      );
    });
    this.update(data, camera);
  }

  showPresent(data: Float64Array, camera: THREE.Camera): void {
    for (const car of this.cars) car.pastLamps.restore(car.lamps);
    this.update(data, camera);
  }

  update(data: Float64Array, camera: THREE.Camera): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const lens = camera.projectionMatrix.elements[5];
    const spread = 2 / (Math.max(lens, 1e-6) * this.viewHeight);
    const now = performance.now();
    const seconds = THREE.MathUtils.clamp(
      (now - this.updatedAt) / 1000,
      shortestFrame,
      longestFrame,
    );
    this.updatedAt = now;
    this.cars.forEach((car, i) => {
      this.updateCar(car, data, (i + 1) * carStride, seconds, spread);
    });
  }

  private distanceOf(data: Float64Array, at: number): number {
    return Math.hypot(
      (data[at + 12] ?? 0) - this.eye.x,
      (data[at + 13] ?? 0) - this.eye.y,
      (data[at + 14] ?? 0) - this.eye.z,
    );
  }

  private updateCar(
    car: FieldCar,
    data: Float64Array,
    at: number,
    seconds: number,
    spread: number,
  ): void {
    const distance = this.distanceOf(data, at);
    const shown =
      (data[at + carField.visible] ?? 0) !== 0 && distance < drawDistance;
    car.root.visible = shown;
    if (!shown) return;
    if (!car.placed) this.place(car, data, at);
    this.lift(car, data, at);
    this.setShadow(car, distance < shadowDistance);
    this.setCompound(car, data[at + carField.compound] ?? 1);
    this.setMotion(car, data, at);
    this.setDetail(car, detailFor(car.detail, distance * spread));
    if (this.wheelsMove(car, distance))
      this.updateWheels(car, data, at, seconds);
    this.updateFlaps(car, data[at + carField.rearFlap] ?? 0);
  }

  private lift(car: FieldCar, data: Float64Array, at: number): void {
    car.root.matrix.fromArray(data, at);
    if (car.lift.heave !== 0 || car.lift.pitch !== 0)
      car.root.matrix.multiply(
        lifted.makeRotationY(-car.lift.pitch).setPosition(0, 0, car.lift.heave),
      );
    car.root.matrixWorldNeedsUpdate = true;
  }

  private wheelsMove(car: FieldCar, distance: number): boolean {
    return (
      (car.spinning && distance < wheelDistance) ||
      car.lost.includes(true) ||
      car.off.includes(true)
    );
  }

  private setMotion(car: FieldCar, data: Float64Array, at: number): void {
    setLookSpeed(car.damage, data[at + carField.speed] ?? 0);
  }

  private updateFlaps(car: FieldCar, opening: number): void {
    for (const flap of car.flaps) flap.update(opening);
  }
}
