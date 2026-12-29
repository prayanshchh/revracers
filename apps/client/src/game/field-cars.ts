import * as THREE from "three/webgpu";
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
import {
  carField,
  carStride,
  carWheel,
  tyreField,
  tyreLoad,
} from "./frame-layout.ts";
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
import { EmptySeats } from "./empty-seat.ts";
import { teamModel } from "./grid.ts";
import { RearFlap } from "./rear-flap.ts";
import {
  FieldWheels,
  rimColour,
  wheelCount,
  type WheelShape,
} from "./field-wheels.ts";
import { simplifiedBody, Simplifier } from "./simplify.ts";
import type { Simplify } from "./simplify-jobs.ts";
import type { TyreMount } from "./tyre-stones.ts";
import { compounds } from "./tyres.ts";
import { TyreFlex } from "./tyre-flex.ts";
import { FieldBounce } from "./field-bounce.ts";
import { type KerbRide, type WheelSpot, wheelSpot } from "./kerb-ride.ts";
import {
  deflatedSag,
  setTreadFinish,
  spinBlur,
  treadOf,
  type TyreLook,
  tyreLook,
} from "./tyre-paint.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const drawDistance = 900;
const wheelDistance = 220;
const shadowDistance = 90;
const plainLens = 2.2;
const shortestFrame = 1 / 240;
const longestFrame = 1 / 20;
const carReach = 4;
const wheelParts = new Set(["tyre", "rim"]);
const referenceHeight = 2160;

function matrix(): THREE.Group {
  const object = new THREE.Group();
  object.matrixAutoUpdate = false;
  return object;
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
  flexes: TyreFlex[];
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
  lamps: CarLamps;
  pastLamps: PastLamps;
  flaps: RearFlap[];
  team: string;
  lift: { heave: number; pitch: number };
  off: boolean[];
}

const scratch = new THREE.Matrix4();
const sdToGltf = gltfToSdCar.clone().invert();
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

function detailModels(
  body: THREE.Object3D,
  run: Simplify,
): Promise<THREE.Object3D[]> {
  return Promise.all(
    detailLevels.map(async ({ error }) => {
      const level = new THREE.Group();
      level.add(await simplifiedBody(body, error, run));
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
    levels: await detailModels(body, run),
    pieces,
    axleMid: mean((shape) => shape.centre.x),
    wheelHeight: mean((shape) => shape.centre.z),
  };
}

async function fieldParts(
  teams: string[],
  env: CarEnvironment,
  run: Simplify,
): Promise<{ templates: Template[]; wheels: FieldWheels | null }> {
  const loads = new Map<string, Promise<Template>>();
  for (const team of teams)
    if (!loads.has(team)) loads.set(team, loadTemplate(team, env, run));
  const templates = await Promise.all(
    teams.flatMap((team) => loads.get(team) ?? []),
  );
  const [first] = templates;
  const rims = templates.flatMap(({ wheels: [shape] }) =>
    shape ? [rimColour(shape)] : [],
  );
  const wheels = first
    ? await FieldWheels.make(first.wheels, rims, env, run)
    : null;
  return { templates, wheels };
}

export class FieldCars {
  readonly root = new THREE.Group();
  private readonly cars: FieldCar[] = [];
  private readonly compoundColours = compounds.map(
    (compound) => new THREE.Color(compound.colour),
  );
  private readonly eye = new THREE.Vector3();
  private updatedAt = 0;
  private clock = 0;
  pace = 1;
  private lampTime = 0;
  private viewHeight = referenceHeight;
  private readonly bounds = new THREE.Sphere(new THREE.Vector3(), carReach);
  private tyreDust: ArrayLike<number> = [];
  private ride: KerbRide | null = null;
  private readonly bounce = new FieldBounce();
  private readonly seats = new EmptySeats();
  private readonly spot: WheelSpot = {
    x: 0,
    y: 0,
    forward: [1, 0],
    right: [0, 1],
  };

  private constructor(private readonly wheels: FieldWheels | null) {
    if (wheels) this.root.add(...wheels.meshes);
  }

  useTyreDust(film: ArrayLike<number>): void {
    this.tyreDust = film;
  }

  useRide(ride: KerbRide): void {
    this.ride = ride;
  }

  private kerbLift(
    data: Float64Array,
    at: number,
    wheel: number,
    seconds: number,
  ): number {
    if (!this.ride) return 0;
    const from = at + carWheel.from + wheel * carWheel.stride;
    wheelSpot(data, at, data[from] ?? 0, data[from + 1] ?? 0, this.spot);
    const lift = this.ride.lift(at / carStride, wheel, this.spot, seconds);
    return (
      lift +
      this.bounce.planted(
        at / carStride,
        data[from] ?? 0,
        data[from + 1] ?? 0,
        data[from + 2] ?? 0,
      )
    );
  }

  static async load(teams: string[], env: CarEnvironment): Promise<FieldCars> {
    const simplifier = new Simplifier();
    const { templates, wheels } = await fieldParts(
      teams,
      env,
      simplifier.run,
    ).finally(() => {
      simplifier.close();
    });
    const field = new FieldCars(wheels);
    for (const [i, team] of teams.entries()) {
      const template = templates[i];
      if (template) field.cars.push(field.build(template, team));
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
      });
    const lamps = carLamps();
    for (const part of [body, ...levels]) fitLamps(part, lamps);
    for (const level of levels) level.visible = false;
    model.add(body, ...levels, contact);
    root.add(model);
    const looks = template.wheels.map((_, i) => tyreLook(i));
    const wheels = template.wheels.map((shape) => this.buildWheel(shape, root));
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
      flexes: looks.map(() => new TyreFlex()),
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

  private buildWheel(shape: WheelShape, root: THREE.Group): WheelNode {
    const spin = matrix();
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
    this.flexTyres(car, data, at);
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
          w(2) - slump.drop - sag + this.kerbLift(data, at, i, seconds),
        )
        .multiply(scratch.makeRotationZ(w(5) + slump.toe));
      wheel.pivot.matrix.multiply(scratch.makeRotationX(w(3) + slump.camber));
    });
  }

  private flexTyres(car: FieldCar, data: Float64Array, at: number): void {
    const first = (at / carStride) * wheelCount;
    car.looks.forEach((look, i) => {
      const piece = car.wheelPieces[i];
      const flex = car.flexes[i];
      if (!piece || !flex) return;
      look.dust = this.tyreDust[first + i] ?? 0;
      flex.step(
        data,
        at + carField.tyreLoads + i * tyreLoad.stride,
        this.clock,
        piece.width,
      );
      flex.apply(look, piece.radius, this.bounce.hop(at / carStride, i));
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
    car.looks.forEach((look, i) => {
      const at = partCount + i * tyreState;
      setTreadFinish(look, state, at);
      look.deflated = deflatedSag(state[at + tyreField.leak] ?? 0);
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
    return car.wheels.map(({ spin }, i) => ({
      spin,
      wheel: this.looseWheel(spin, car.wheelPieces[i]),
      radius: car.radius,
      width: car.wheelPieces[i]?.width ?? 0.3,
    }));
  }

  private looseWheel(
    spin: THREE.Object3D,
    piece: WheelPiece | undefined,
  ): THREE.Group {
    const wheel = matrix();
    wheel.matrix.copy(spin.matrix);
    for (const part of piece?.parts ?? []) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.matrix);
      mesh.userData = { ...part.userData };
      wheel.add(mesh);
    }
    return wheel;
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
    car.off = [...off];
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

  shellOf(index: number): THREE.Object3D | null {
    return this.cars[index - 1]?.body ?? null;
  }

  emptySeats(cars: number[]): void {
    this.seats.restore();
    for (const index of cars) {
      const car = this.cars[index - 1];
      if (car) this.seats.clear([car.body, ...car.levels]);
    }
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
  }

  commitWheels(
    view: { intersectsSphere(sphere: THREE.Sphere): boolean },
    camera: THREE.Camera,
  ): void {
    const { wheels } = this;
    if (!wheels) return;
    wheels.begin(this.eye.setFromMatrixPosition(camera.matrixWorld));
    this.cars.forEach((car, i) => {
      if (!car.root.visible) return;
      this.bounds.center.setFromMatrixPosition(car.root.matrixWorld);
      if (!car.shadowOn && !view.intersectsSphere(this.bounds)) return;
      const gone = car.lost.map((lost, k) => lost || car.off[k] === true);
      if (car.spinning || gone.includes(true))
        wheels.spin(
          i,
          car.wheels.map(({ spin }, k) => (gone[k] ? null : spin)),
          car.looks,
          car.shadowOn,
        );
      else wheels.carry(i, car.detail - 1, car.model, car.look, car.shadowOn);
    });
    wheels.commit();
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
    const closer = Math.min(1, plainLens / Math.max(lens, 1e-6));
    const now = performance.now();
    const passed = ((now - this.updatedAt) / 1000) * this.pace;
    const seconds = THREE.MathUtils.clamp(passed, shortestFrame, longestFrame);
    this.updatedAt = now;
    this.clock += passed;
    this.cars.forEach((car, i) => {
      this.updateCar(car, data, (i + 1) * carStride, seconds, spread, closer);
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
    closer: number,
  ): void {
    const distance = this.distanceOf(data, at);
    const apparent = distance * closer;
    const shown =
      (data[at + carField.visible] ?? 0) !== 0 && distance < drawDistance;
    car.root.visible = shown;
    if (!shown) return;
    if (!car.placed) this.place(car, data, at);
    this.lift(car, data, at, seconds);
    this.setShadow(car, apparent < shadowDistance);
    this.setCompound(car, data[at + carField.compound] ?? 1);
    this.setMotion(car, data, at);
    this.setDetail(car, detailFor(car.detail, distance * spread));
    if (this.wheelsMove(car, apparent))
      this.updateWheels(car, data, at, seconds);
    this.updateFlaps(car, data[at + carField.rearFlap] ?? 0);
  }

  private lift(
    car: FieldCar,
    data: Float64Array,
    at: number,
    seconds: number,
  ): void {
    car.root.matrix.fromArray(data, at);
    if (car.lift.heave !== 0 || car.lift.pitch !== 0)
      car.root.matrix.multiply(
        lifted.makeRotationY(-car.lift.pitch).setPosition(0, 0, car.lift.heave),
      );
    if (this.ride)
      car.root.matrix.multiply(
        this.bounce.shake(
          at / carStride,
          this.ride,
          data[at + carField.speed] ?? 0,
          seconds,
          this.clock,
        ),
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

  remember(): Restore {
    const { updatedAt, clock, lampTime, pace, bounce, tyreDust } = this;
    const restore = rememberFields(this, {
      updatedAt,
      clock,
      lampTime,
      pace,
      bounce,
      tyreDust,
      wheels: this.wheels,
    });
    const cars = this.cars.map((car) => {
      const { root, model, body, levels, detail, wheels, casters } = car;
      const { look, looks, flexes, slumps, lift, off, lost, spinning } = car;
      const { shadowOn, compound, placed, axleMid, wheelHeight } = car;
      const { damage, lamps, pastLamps, flaps } = car;
      const shapes = { root, model, body, levels, detail, wheels, casters };
      const rolling = {
        look,
        looks,
        flexes,
        slumps,
        lift,
        off,
        lost,
        spinning,
      };
      const set = { shadowOn, compound, placed, axleMid, wheelHeight };
      const worn = { damage, lamps, pastLamps, flaps };
      return rememberFields(car, { ...shapes, ...rolling, ...set, ...worn });
    });
    return () => {
      this.seats.restore();
      restore();
      for (const back of cars) back();
    };
  }
}
