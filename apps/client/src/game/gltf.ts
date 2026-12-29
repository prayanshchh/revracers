import * as THREE from "three/webgpu";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { float, smoothstep, uv, vec3 } from "three/tsl";
import { carMaterials, carTextures, disposeMaps } from "./carpaint.ts";
import { bakeWear, dirtyCars } from "./car-wear.ts";
import { Driver, steeringColumn } from "./driver.ts";
import { carLamps, fitLamps, PastLamps, setLamps } from "./lamps.ts";
import {
  damageable,
  frontWingPieces,
  showFrontWing,
  type DamageLook,
  newLook,
  partCount,
  partIndex,
  tyreState,
  setLookSpeed,
  tagDamageZones,
  type WheelSlump,
  wheelGone,
  wheelSlump,
  zeroZones,
} from "./car-damage.ts";
import {
  type CarPieces,
  type WheelPiece,
  capNose,
  gltfWheelPiece,
  zonePieces,
} from "./debris.ts";
import type {
  CarEnvironment,
  CarMaterials,
  CarTextures,
  DashReadout,
} from "./carpaint.ts";
import { frameIndex, tyreLoad } from "./frame-layout.ts";
import { gltfLoader } from "./gltf-loader.ts";
import { gridFile } from "./car-files.ts";
import { mergedMesh, placedCopy } from "./merge.ts";
import { bounceMatrix } from "./rumble.ts";
import { RearFlap } from "./rear-flap.ts";
import { setTyreShadows, shadowOnlyLayer, type TyreShadow } from "./road.ts";
import { carFile } from "./teams.ts";
import type { WingParts } from "./pit-props.ts";
import type { TyreMount } from "./tyre-stones.ts";
import { compounds, type WheelTyre } from "./tyres.ts";
import { TyreFlex } from "./tyre-flex.ts";
import { type KerbRide, type WheelSpot, wheelSpot } from "./kerb-ride.ts";
import {
  deflatedSag,
  markTyres,
  setTreadFinish,
  spinBlur,
  type TyreLook,
  treadOf,
  tyreLook,
  tyreMaterial,
} from "./tyre-paint.ts";
import { rememberFields, type Restore } from "./session-state.ts";

export const gltfToSdWorld = new THREE.Matrix4().set(
  1,
  0,
  0,
  0,
  0,
  0,
  -1,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  0,
  1,
);
export const gltfToSdCar = new THREE.Matrix4().set(
  0,
  0,
  1,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  0,
  1,
);
const wheelNames = ["wheel-fr", "wheel-fl", "wheel-rr", "wheel-rl"] as const;
const lostWheelRadius = 0.36;
const lostWheelWidth = 0.42;
const lostWheelShadowDrop = 100;
const mirrorInterval = 2;
const rearPixels = [800, 200] as const;
const rearFov = 17.8;
const rearSeat = [-3.3, 0.8] as const;
const rearDistance = 700;
const hudOnlyInterval = 2;

export interface MirrorView {
  intersectsSphere(sphere: THREE.Sphere): boolean;
}

const everywhere: MirrorView = { intersectsSphere: () => true };
export const wheelRest = [
  new THREE.Vector3(0.78, 0, 1.7),
  new THREE.Vector3(-0.78, 0, 1.7),
  new THREE.Vector3(0.75, 0, -1.7),
  new THREE.Vector3(-0.75, 0, -1.7),
];
const shortestFrame = 1 / 240;
const longestFrame = 1 / 20;
const contactMargin = 0.5;
const contactDarkness = 0.55;
const contactLift = 0.02;
const steeringWheelRotation = 2.0;
const cockpitOnly =
  /^(wheel-(face|screen|bezel|rotary|metal)|btn-|grip|led-(green|wheel-red|purple))/;

export interface TrackFrame {
  origin: number[];
  heading: number;
}

export function placeOnTrack(
  object: THREE.Object3D,
  frame: TrackFrame,
  sdStart: [number, number, number],
): THREE.Object3D {
  const [ox = 0, oy = 0, oz = 0] = frame.origin;
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.matrix
    .makeTranslation(sdStart[0], sdStart[1], sdStart[2])
    .multiply(new THREE.Matrix4().makeRotationZ(-frame.heading))
    .multiply(new THREE.Matrix4().makeTranslation(-ox, oz, -oy))
    .multiply(gltfToSdWorld);
  root.add(object);
  return root;
}

interface Wheel {
  pivot: THREE.Object3D;
  spin: THREE.Object3D;
  tyre: THREE.Object3D | null;
  rest: THREE.Vector3;
  suspension: THREE.Matrix4;
  restZ: number | null;
  look: TyreLook;
  flatSpin: number;
  slump: WheelSlump;
  flex: TyreFlex;
}

type CarUse = "school" | "studio" | "race";

async function carModels(
  team: string,
  use: CarUse,
): Promise<[GLTF, GLTF | null, GLTF | null]> {
  const loader = gltfLoader();
  if (use === "school")
    return [await loader.loadAsync(carFile(team, "lite/car.bin")), null, null];
  return Promise.all([
    loader.loadAsync(carFile(team, "car.glb")),
    use === "race"
      ? loader.loadAsync(gridFile(team, "lod.glb"))
      : Promise.resolve(null),
    loader.loadAsync(carFile("shared", "driver.glb")),
  ]);
}

export function contactShadow(wheels: THREE.Vector3[]): THREE.Mesh {
  const along = wheels.map((w) => w.z);
  const across = wheels.map((w) => w.x);
  const length = Math.max(...along) - Math.min(...along) + contactMargin * 2;
  const width = Math.max(...across) - Math.min(...across) + contactMargin;
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 16,
  });
  const centred = uv().sub(0.5).mul(2);
  material.colorNode = vec3(0);
  material.opacityNode = float(1)
    .sub(smoothstep(0.35, 1, centred.length()))
    .mul(contactDarkness);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(length, width),
    material,
  );
  shadow.position.set(
    (Math.max(...along) + Math.min(...along)) / 2,
    0,
    contactLift,
  );
  shadow.renderOrder = 1;
  return shadow;
}

const worldDown = new THREE.Vector3(0, 0, -1);
const towardGround = new THREE.Vector3();
const meshToWorld = new THREE.Matrix4();

function groundIn(mesh: THREE.Object3D, out: THREE.Vector2): number {
  meshToWorld.copy(mesh.matrixWorld).invert();
  towardGround.copy(worldDown).transformDirection(meshToWorld);
  const across = Math.hypot(towardGround.y, towardGround.z);
  out.set(towardGround.y, towardGround.z).normalize();
  return towardGround.x / Math.max(across, 1e-6);
}

function shadowCaster(model: THREE.Object3D, look: DamageLook): THREE.Object3D {
  model.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.Mesh)
      parts.push(
        placedCopy(
          object.geometry as THREE.BufferGeometry,
          object.matrixWorld,
          ["position"],
        ),
      );
  });
  const material = new THREE.MeshBasicNodeMaterial({
    shadowSide: THREE.BackSide,
  });
  const caster = mergedMesh(parts, material);
  if (tagDamageZones(caster.geometry)) {
    damageable(material);
    caster.userData = { ...caster.userData, damage: look };
  }
  caster.castShadow = true;
  caster.layers.set(shadowOnlyLayer);
  return caster;
}

function withinChassis(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (node.name === "chassis") return true;
  return false;
}

export const armMaterial = "titanium";

export function makeDamageable(
  model: THREE.Object3D,
  look: DamageLook,
  breakable: (mesh: THREE.Mesh) => boolean,
  zoned = new Set<THREE.Material>(),
): Set<THREE.Material> {
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object as THREE.Mesh);
  });
  const fresh = new Set<THREE.Material>();
  for (const mesh of meshes) {
    const material = mesh.material as THREE.Material;
    if (
      breakable(mesh) &&
      tagDamageZones(mesh.geometry, material.name === armMaterial) &&
      !zoned.has(material)
    )
      fresh.add(material);
  }
  for (const material of fresh) zoned.add(material);
  for (const mesh of meshes) {
    if (!zoned.has(mesh.material as THREE.Material)) continue;
    zeroZones(mesh.geometry);
    mesh.userData = { ...mesh.userData, damage: look };
  }
  for (const material of fresh) damageable(material as THREE.NodeMaterial);
  return zoned;
}

export class GltfCar {
  readonly root = new THREE.Group();
  readonly damage = newLook();
  wheelPieces: WheelPiece[] = [];
  private pieces: CarPieces | null = null;
  private readonly loadedParts = new Set<THREE.Object3D>();
  private readonly lamps = carLamps();
  private readonly pastLamps = new PastLamps();
  private flap: RearFlap | null = null;
  private rearTime = 0;
  private readonly model = new THREE.Group();
  private readonly wheels: Wheel[] = [];
  private steeringWheel: THREE.Object3D | null = null;
  private driver: Driver | null = null;
  private driverHead: THREE.Object3D | null = null;
  private seatEmpty = false;
  private visualAxleMid = 0;
  private visualWheelHeight = 0;
  private offsetReady = false;
  private contacts: TyreShadow[] = [];
  private readonly pitLift = { heave: 0, pitch: 0 };
  private readonly pitTurn = new THREE.Matrix4();
  private readonly body = { heave: 0, pitch: 0, roll: 0 };
  private hops: number[] = [];
  private wheelsOff: boolean[] = [false, false, false, false];
  private wingHidden = false;
  private readonly bounce = new THREE.Matrix4();
  private readonly unbounce = new THREE.Matrix4();
  private ride: KerbRide | null = null;
  private readonly spot: WheelSpot = {
    x: 0,
    y: 0,
    forward: [1, 0],
    right: [0, 1],
  };
  private readonly basisY = new THREE.Vector3();
  private readonly basisZ = new THREE.Vector3();
  private readonly compoundColour = new THREE.Color(compounds[1].colour);
  private sharedTyres: THREE.Material | null = null;
  private compoundShown = -1;
  private readonly radii: number[] = [];
  private readonly widths: number[] = [];
  private tyreDust: ArrayLike<number> = [];
  private materials: CarMaterials | null = null;
  private carScene: THREE.Object3D | null = null;
  private readonly axes = new THREE.Group();
  private later: string | null = null;
  private zoned = new Set<THREE.Material>();
  private textures: CarTextures | null = null;
  private mirrorsShown = false;
  private rearShown = false;
  private onboard = true;
  private wheelShown = true;
  private readonly glass: THREE.Object3D[] = [];
  private readonly cockpitParts: THREE.Object3D[] = [];
  private readonly rear = this.addRearView();
  private readonly viewMatrix = new THREE.Matrix4();
  focusMirror: (view: MirrorView | null) => void = () => undefined;
  private dash: Pick<DashReadout, "fuel" | "tyres"> = {
    fuel: 1,
    tyres: [0, 0, 0, 0],
  };

  private addRearView(): {
    target: THREE.RenderTarget;
    camera: THREE.PerspectiveCamera;
    view: THREE.Frustum;
  } {
    const target = new THREE.RenderTarget(rearPixels[0], rearPixels[1], {
      type: THREE.HalfFloatType,
    });
    const camera = new THREE.PerspectiveCamera(
      rearFov,
      rearPixels[0] / rearPixels[1],
      0.3,
      rearDistance,
    );
    camera.position.set(rearSeat[0], 0, rearSeat[1]);
    camera.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(1, 0, 0),
      ),
    );
    this.model.add(camera);
    return { target, camera, view: new THREE.Frustum() };
  }

  get rearView(): THREE.Texture {
    return this.rear.target.texture;
  }
  private readonly flatDown = new THREE.Vector2();
  private posedAt = 0;

  static async load(
    team: string,
    renderer: THREE.WebGPURenderer,
    env: CarEnvironment,
    use: CarUse,
    signal?: AbortSignal,
  ): Promise<GltfCar> {
    const lite = use === "school";
    bakeWear(renderer);
    const car = new GltfCar();
    const anisotropy = renderer.getMaxAnisotropy();
    const [gltf, lod, driver] = await carModels(team, use);
    signal?.throwIfAborted();
    car.textures = carTextures(team, anisotropy, lite);
    const materials = carMaterials(car.textures, env, car.rearView);
    car.materials = materials;
    const tyres = tyreMaterial(env, anisotropy, lite);
    car.sharedTyres = tyres;
    car.dress(gltf.scene, materials, tyres);
    if (use !== "studio") {
      car.zoned = makeDamageable(gltf.scene, car.damage, withinChassis);
      gltf.scene.traverse((part) => car.loadedParts.add(part));
    }
    fitLamps(gltf.scene, car.lamps);
    car.flap = RearFlap.find(gltf.scene);
    const axes = car.axes;
    axes.matrixAutoUpdate = false;
    axes.matrix.copy(gltfToSdCar);
    axes.add(gltf.scene);
    if (lod) axes.add(shadowCaster(lod.scene, car.damage));
    car.carScene = gltf.scene;
    car.later = lite ? team : null;
    car.model.add(axes);
    car.root.matrixAutoUpdate = false;
    car.root.add(car.model);
    car.fitWheels(gltf.scene, tyres);
    car.measureWheels();
    car.steeringWheel = gltf.scene.getObjectByName("steering-wheel") ?? null;
    if (driver) car.seat(driver, materials, tyres);
    car.driverHead = gltf.scene.getObjectByName("driver-head") ?? null;
    if (use !== "studio") car.prepareRaceWheels();
    return car;
  }

  private prepareRaceWheels(): void {
    this.wheelPieces = this.wheels.map((wheel, i) =>
      gltfWheelPiece(
        wheel.pivot,
        this.radii[i] ?? lostWheelRadius,
        lostWheelWidth,
      ),
    );
    this.visualAxleMid =
      ((this.wheels[0]?.rest.z ?? 0) + (this.wheels[2]?.rest.z ?? 0)) / 2;
    this.visualWheelHeight =
      this.wheels.reduce((sum, w) => sum + w.rest.y, 0) / this.wheels.length;
    const size = new THREE.Vector3();
    this.contacts = this.wheels.map((wheel, i) => ({
      centre: new THREE.Vector3(),
      axis: new THREE.Vector3(),
      radius: this.radii[i] ?? lostWheelRadius,
      halfWidth:
        new THREE.Box3().setFromObject(wheel.tyre ?? wheel.spin).getSize(size)
          .x / 2,
    }));
  }

  private seat(
    model: GLTF,
    materials: CarMaterials,
    tyres: THREE.Material,
  ): void {
    this.dress(model.scene, materials, tyres);
    const driver = new Driver(model, materials.folds);
    if (this.steeringWheel) driver.hold(this.steeringWheel);
    this.axes.add(driver.root);
    this.driver = driver;
  }

  private dress(
    model: THREE.Object3D,
    materials: CarMaterials,
    tyres: THREE.Material,
  ): void {
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const source = object.material as THREE.MeshStandardMaterial;
      object.receiveShadow = true;
      if (source.name === "tyre") {
        markTyres(object.geometry as THREE.BufferGeometry, false);
        object.material = tyres;
        return;
      }
      if (source.name.startsWith("mirror-")) this.glass.push(object);
      if (cockpitOnly.test(source.name)) {
        this.cockpitParts.push(object);
        object.visible = this.wheelShown;
      }
      object.material = materials.build(
        source,
        object.parent?.name.startsWith("links-"),
      );
    });
  }

  debrisPieces(): CarPieces {
    const { carScene } = this;
    if (!carScene) return new Map();
    if (!this.pieces) {
      const skip = new Set<THREE.Object3D>(this.glass);
      carScene.traverse((part) => {
        if (!this.loadedParts.has(part)) skip.add(part);
      });
      this.pieces = zonePieces(carScene, skip);
      capNose(carScene, this.pieces);
    }
    return this.pieces;
  }

  async finish(): Promise<void> {
    const team = this.later;
    const { materials, sharedTyres, carScene } = this;
    if (!team || !materials || !sharedTyres || !carScene) return;
    this.later = null;
    const loader = gltfLoader();
    const [cockpit, lod, driver] = await Promise.all([
      loader.loadAsync(carFile(team, "lite/cockpit.bin")),
      loader.loadAsync(carFile(team, "lite/lod.bin")),
      loader.loadAsync(carFile("shared", "lite/driver.bin")),
    ]);
    const wheel = cockpit.scene.getObjectByName("steering-wheel");
    const holder = carScene.getObjectByName("car") ?? carScene;
    if (wheel) {
      this.dress(wheel, materials, sharedTyres);
      makeDamageable(wheel, this.damage, withinChassis, this.zoned);
      holder.add(wheel);
      this.steeringWheel = wheel;
    }
    this.seat(driver, materials, sharedTyres);
    this.axes.add(shadowCaster(lod.scene, this.damage));
  }

  dispose(): THREE.Object3D[] {
    const tyres: THREE.Object3D[] = [];
    this.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      (object.geometry as THREE.BufferGeometry).dispose();
      if (object.material === this.sharedTyres) tyres.push(object);
      else (object.material as THREE.Material).dispose();
    });
    for (const tyre of tyres) tyre.removeFromParent();
    if (this.textures) disposeMaps(this.textures);
    this.driver?.dispose();
    this.rear.target.dispose();
    return tyres;
  }

  private fitWheels(model: THREE.Object3D, tyres: THREE.Material): void {
    for (const name of wheelNames) {
      const pivot = model.getObjectByName(name);
      const spin = model.getObjectByName(`${name}-spin`);
      if (!pivot || !spin) throw new Error(`car model has no ${name}`);
      const look = {
        ...tyreLook(this.wheels.length),
        compound: this.compoundColour,
      };
      let tyre: THREE.Object3D | null = null;
      spin.traverse((part) => {
        if ((part as THREE.Mesh).material !== tyres) return;
        part.userData = { ...part.userData, tyre: look };
        tyre ??= part;
      });
      const suspension = new THREE.Matrix4();
      const links = model.getObjectByName(name.replace("wheel-", "links-"));
      links?.traverse((part) => {
        part.userData = { ...part.userData, suspension, damage: this.damage };
      });
      this.wheels.push({
        pivot,
        suspension,
        spin,
        tyre,
        rest: pivot.position.clone(),
        restZ: null,
        look,
        flatSpin: 0,
        slump: wheelSlump(0, true, true),
        flex: new TyreFlex(),
      });
    }
  }

  private measureWheels(): void {
    const size = new THREE.Vector3();
    for (const wheel of this.wheels) {
      new THREE.Box3().setFromObject(wheel.spin).getSize(size);
      this.radii.push(Math.max(size.y, size.z) / 2);
      this.widths.push(size.x);
    }
  }

  tyreMounts(): TyreMount[] {
    return this.wheels.map((wheel, i) => ({
      spin: wheel.spin,
      wheel: wheel.spin,
      radius: this.radii[i] ?? 0,
      width: this.widths[i] ?? 0,
    }));
  }

  setCompound(index: number): void {
    if (index === this.compoundShown) return;
    this.compoundShown = index;
    this.compoundColour.set((compounds[index] ?? compounds[1]).colour);
    for (const wheel of this.wheels) wheel.look.tread = treadOf(index);
  }

  wheelRadii(): number[] {
    return this.radii;
  }

  setDraw(
    current: boolean,
    driver: boolean,
    onboard: boolean,
    rear = false,
    wheel = onboard,
  ): void {
    this.root.visible = current;
    this.mirrorsShown = current && onboard;
    this.rearShown = current && rear;
    if (wheel !== this.wheelShown)
      for (const part of this.cockpitParts) part.visible = wheel;
    this.wheelShown = wheel;
    this.onboard = onboard;
    this.showDriver(driver, driver || onboard);
  }

  private showDriver(head: boolean, body: boolean): void {
    if (this.driverHead) this.driverHead.visible = head && !this.seatEmpty;
    this.driver?.show(body && !this.seatEmpty);
  }

  get shell(): THREE.Object3D {
    return this.axes;
  }

  get helmet(): THREE.Object3D | null {
    return this.driverHead;
  }

  emptySeat(empty: boolean): void {
    this.seatEmpty = empty;
  }

  useRide(ride: KerbRide): void {
    this.ride = ride;
  }

  private kerbLift(frame: Float64Array, i: number, seconds: number): number {
    if (!this.ride) return 0;
    const at = frameIndex.wheels + i * 7;
    wheelSpot(
      frame,
      frameIndex.posMat,
      frame[at] ?? 0,
      frame[at + 1] ?? 0,
      this.spot,
    );
    return this.ride.lift(0, i, this.spot, seconds);
  }

  watchButtons(mode: number, overtake: boolean): void {
    this.driver?.watchButtons(mode, overtake);
  }

  setRumble(
    { heave, pitch, roll }: Record<"heave" | "pitch" | "roll", number>,
    hops: number[],
  ): void {
    Object.assign(this.body, { heave, pitch, roll });
    this.hops = hops;
    this.driver?.shake(Math.abs(heave) + Math.abs(pitch) + Math.abs(roll));
  }

  bodyBounce(share: number, out: THREE.Matrix4): THREE.Matrix4 {
    return bounceMatrix(this.body, share, out);
  }

  wingParts(): WingParts | null {
    const meshes = frontWingPieces(this.debrisPieces());
    return this.carScene && meshes.length > 0
      ? { meshes, frame: this.carScene }
      : null;
  }

  hideFrontWing(hidden: boolean): void {
    if (!hidden && !this.wingHidden) return;
    this.wingHidden = hidden;
    showFrontWing(this.damage, !hidden);
  }

  setPitService(heave: number, pitch: number, wheelsOff: boolean[]): void {
    this.pitLift.heave = heave;
    this.pitLift.pitch = pitch;
    this.wheelsOff = wheelsOff;
  }

  private updateTyreShadows(): void {
    this.root.updateMatrixWorld(true);
    this.wheels.forEach((wheel, i) => {
      const contact = this.contacts[i];
      if (!contact) return;
      wheel.pivot.matrixWorld.extractBasis(
        contact.axis,
        this.basisY,
        this.basisZ,
      );
      contact.axis.normalize();
      contact.centre.setFromMatrixPosition(wheel.pivot.matrixWorld);
      if (!wheel.pivot.visible) contact.centre.z -= lostWheelShadowDrop;
    });
    setTyreShadows(
      this.pitLift.heave === 0 && this.pitLift.pitch === 0,
      this.contacts,
    );
  }

  private orientTyres(): void {
    for (const wheel of this.wheels) {
      if (!wheel.tyre) continue;
      wheel.look.tilt =
        wheel.look.slope + groundIn(wheel.tyre, wheel.look.down);
      if (wheel.look.flat <= 0) continue;
      const turning = wheel.spin.rotation.x;
      wheel.spin.rotation.x = wheel.flatSpin;
      wheel.spin.updateMatrixWorld(true);
      groundIn(wheel.tyre, this.flatDown);
      wheel.look.flatTurn =
        Math.atan2(this.flatDown.y, this.flatDown.x) / (Math.PI * 2);
      wheel.spin.rotation.x = turning;
      wheel.spin.updateMatrixWorld(true);
    }
  }

  setDash(dash: Pick<DashReadout, "fuel" | "tyres">): void {
    this.dash = dash;
  }

  private drawMirror(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    mirror: { target: THREE.RenderTarget; camera: THREE.PerspectiveCamera },
    view: MirrorView,
  ): void {
    for (const glass of this.glass) glass.visible = false;
    this.focusMirror(view);
    renderer.setRenderTarget(mirror.target);
    renderer.render(scene, mirror.camera);
    this.focusMirror(null);
    for (const glass of this.glass) glass.visible = true;
  }

  warmMirrors(renderer: THREE.WebGPURenderer, scene: THREE.Scene): void {
    this.root.updateWorldMatrix(true, true);
    const previous = renderer.getRenderTarget();
    this.drawMirror(renderer, scene, this.rear, everywhere);
    renderer.setRenderTarget(previous);
  }

  compileMirrors(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
  ): Promise<void> {
    this.root.updateWorldMatrix(true, true);
    const previous = renderer.getRenderTarget();
    const culled: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (!object.frustumCulled) return;
      culled.push(object);
      object.frustumCulled = false;
    });
    for (const glass of this.glass) glass.visible = false;
    renderer.setRenderTarget(this.rear.target);
    const pending = renderer.compileAsync(scene, this.rear.camera);
    renderer.setRenderTarget(previous);
    for (const glass of this.glass) glass.visible = true;
    for (const object of culled) object.frustumCulled = true;
    return pending.then(() => undefined);
  }

  private viewOf(mirror: {
    camera: THREE.PerspectiveCamera;
    view: THREE.Frustum;
  }): THREE.Frustum {
    const { camera, view } = mirror;
    camera.updateWorldMatrix(true, false);
    return view.setFromProjectionMatrix(
      this.viewMatrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
      camera.coordinateSystem,
      camera.reversedDepth,
    );
  }

  get rearViewShown(): boolean {
    return this.rearShown;
  }

  mirrorViews(): THREE.Frustum[] {
    return this.mirrorsShown || this.rearShown ? [this.viewOf(this.rear)] : [];
  }

  get mirrorEvery(): number {
    return mirrorInterval * (this.mirrorsShown ? 1 : hudOnlyInterval);
  }

  renderAuxiliary(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    tick: number,
  ): void {
    if (!this.mirrorsShown && !this.rearShown) return;
    if (tick % this.mirrorEvery !== 0) return;
    this.root.updateWorldMatrix(true, true);
    const previous = renderer.getRenderTarget();
    this.drawMirror(renderer, scene, this.rear, this.viewOf(this.rear));
    renderer.setRenderTarget(previous);
  }

  setDamageState(state: ArrayLike<number>): void {
    this.wheels.forEach((wheel, i) => {
      const bend = state[partIndex.suspension + i] ?? 0;
      wheel.slump = wheelSlump(bend, i % 2 === 1, i < 2);
      wheel.pivot.visible = !wheelGone(bend);
      setTreadFinish(wheel.look, state, partCount + i * tyreState);
    });
  }

  setTyreCondition(wheels: WheelTyre[]): void {
    const unit = (value: number) => THREE.MathUtils.clamp(value, 0, 1);
    this.wheels.forEach((wheel, i) => {
      const state = wheels[i];
      if (!state) return;
      const look = wheel.look;
      look.wear = unit(state.wear);
      look.flat = unit(state.flat);
      look.shred = unit(state.shred);
      look.deflated = deflatedSag(state.leak);
      look.dirt = unit(state.dirt);
      look.gravel = unit(state.gravel);
      wheel.flatSpin = state.flatAt;
    });
  }

  update(frame: Float64Array): void {
    this.driver?.follow(frame);
    this.pose(frame);
    dirtyCars(
      (frame[frameIndex.laps] ?? 0) - 1,
      frame[frameIndex.curLapTime] ?? 0,
    );
    this.updateDash(frame);
    this.updateRear(frame);
  }

  private updateRear(frame: Float64Array): void {
    const time = frame[frameIndex.time] ?? 0;
    setLamps(
      this.lamps,
      frame[frameIndex.brake] ?? 0,
      frame[frameIndex.energySignal] ?? 0,
      time - this.rearTime,
    );
    this.rearTime = time;
    this.flap?.update(frame[frameIndex.rearFlap] ?? 0);
  }

  showPastLamps(frame: Float64Array): void {
    this.pastLamps.show(
      this.lamps,
      frame[frameIndex.brake] ?? 0,
      frame[frameIndex.energySignal] ?? 0,
      frame[frameIndex.time] ?? 0,
    );
  }

  showLiveLamps(): void {
    this.pastLamps.restore(this.lamps);
  }

  get drawn(): [boolean, boolean, boolean, boolean, boolean] {
    return [
      this.root.visible,
      this.driverHead?.visible ?? true,
      this.onboard,
      this.rearShown,
      this.wheelShown,
    ];
  }

  pose(frame: Float64Array): void {
    setLookSpeed(this.damage, frame[frameIndex.speed] ?? 0);
    this.root.matrix.fromArray(frame, frameIndex.posMat);
    if (this.pitLift.heave !== 0 || this.pitLift.pitch !== 0)
      this.root.matrix.multiply(
        this.pitTurn
          .makeRotationY(-this.pitLift.pitch)
          .setPosition(0, 0, this.pitLift.heave),
      );
    this.root.matrix.multiply(this.bodyBounce(1, this.bounce));
    this.unbounce.copy(this.bounce).invert();
    this.root.matrixWorldNeedsUpdate = true;
    const wheel = (i: number, k: number) =>
      frame[frameIndex.wheels + i * 7 + k] ?? 0;
    const now = performance.now();
    const seconds = THREE.MathUtils.clamp(
      (now - this.posedAt) / 1000,
      shortestFrame,
      longestFrame,
    );
    this.posedAt = now;
    this.flexTyres(frame);
    if (!this.offsetReady) {
      this.model.position.x =
        (wheel(0, 0) + wheel(1, 0) + wheel(2, 0) + wheel(3, 0)) / 4 -
        this.visualAxleMid;
      this.model.position.z =
        (wheel(0, 2) + wheel(1, 2) + wheel(2, 2) + wheel(3, 2)) / 4 -
        this.visualWheelHeight;
      this.offsetReady = true;
    }
    this.wheels.forEach((w, i) => {
      w.restZ ??= wheel(i, 2);
      const { slump } = w;
      const back = this.unbounce.elements;
      const planted =
        back[2] * wheel(i, 0) +
        back[6] * wheel(i, 1) +
        (back[10] - 1) * wheel(i, 2) +
        back[14];
      w.pivot.position.set(
        w.rest.x + slump.out,
        w.rest.y +
          (wheel(i, 2) - w.restZ) +
          planted +
          this.kerbLift(frame, i, seconds) -
          w.look.sag -
          slump.drop,
        w.rest.z + slump.back,
      );
      w.pivot.rotation.set(0, 0, 0);
      w.pivot.rotateY(wheel(i, 5) + slump.toe);
      w.pivot.rotateZ(wheel(i, 3) + slump.camber);
      const centre = w.pivot.position;
      w.suspension
        .makeRotationFromQuaternion(w.pivot.quaternion)
        .setPosition(
          centre.x - w.rest.x,
          centre.y - w.rest.y,
          centre.z - w.rest.z,
        );
      w.spin.rotation.set(wheel(i, 4), 0, 0);
      w.look.blur = spinBlur(wheel(i, 6), seconds);
      w.spin.visible = !this.wheelsOff[i];
    });
    this.updateTyreShadows();
    this.orientTyres();
    const turned = -(frame[frameIndex.steer] ?? 0) * steeringWheelRotation;
    this.steeringWheel?.quaternion.setFromAxisAngle(steeringColumn, turned);
    this.driver?.pose(frame, turned);
  }

  useTyreDust(film: ArrayLike<number>): void {
    this.tyreDust = film;
  }

  private flexTyres(frame: Float64Array): void {
    const time = frame[frameIndex.time] ?? 0;
    this.wheels.forEach((wheel, i) => {
      wheel.look.dust = this.tyreDust[i] ?? 0;
      wheel.flex.step(
        frame,
        frameIndex.tyreLoads + i * tyreLoad.stride,
        time,
        this.widths[i] ?? 0,
      );
      wheel.flex.apply(wheel.look, this.radii[i] ?? 0, this.hops[i]);
    });
  }

  private updateDash(frame: Float64Array): void {
    if (!this.materials) return;
    const rpm = frame[frameIndex.rpm] ?? 0;
    const redLine = frame[frameIndex.rpmRedLine] ?? 1;
    const rev = THREE.MathUtils.clamp(rpm / Math.max(redLine, 1), 0, 1);
    this.materials.rev.value = Math.max(0, (rev - 0.6) / 0.4);
    this.materials.heat.value =
      [0, 1, 2, 3].reduce(
        (sum, i) => sum + (frame[frameIndex.brakeTemp + i] ?? 0),
        0,
      ) / 4;
    if (!this.onboard) return;
    this.materials.screen.update(frame[frameIndex.time] ?? 0, {
      kph: (frame[frameIndex.speed] ?? 0) * 3.6,
      gear: frame[frameIndex.gear] ?? 0,
      rev,
      lap: frame[frameIndex.laps] ?? 0,
      lapTime: Math.max(frame[frameIndex.curLapTime] ?? 0, 0),
      ...this.dash,
    });
  }

  remember(): Restore {
    const {
      damage,
      lamps,
      pastLamps,
      flap,
      wheels,
      driver,
      pitLift,
      body,
      hops,
      rearTime,
      seatEmpty,
      wheelsOff,
      wingHidden,
      compoundShown,
      compoundColour,
      dash,
      onboard,
    } = this;
    const restore = rememberFields(this, {
      damage,
      lamps,
      pastLamps,
      flap,
      wheels,
      driver,
      pitLift,
      body,
      hops,
      rearTime,
      seatEmpty,
      wheelsOff,
      wingHidden,
      compoundShown,
      compoundColour,
      dash,
      onboard,
    });
    return () => {
      restore();
      for (const wheel of this.wheels) wheel.restZ = null;
      this.offsetReady = false;
    };
  }
}
