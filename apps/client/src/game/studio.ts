import * as THREE from "three/webgpu";
import {
  abs,
  add,
  clamp,
  float,
  length,
  mix,
  mul,
  positionWorld,
  pow,
  screenUV,
  sin,
  smoothstep,
  sub,
  time,
  uniform,
  vec3,
} from "three/tsl";
import { carFile } from "./car-files.ts";
import { CarOrbit, handleCar } from "./car-orbit.ts";
import { carEnvironment } from "./carpaint.ts";
import { disposeDisplay, finishAll, renderDisplay } from "./display.ts";
import { GltfCar, gltfToSdCar } from "./gltf.ts";
import { teamModel } from "./grid.ts";
import { downloadsFromNow, savingData } from "./asset-store.ts";
import { picturesLoaded } from "./preload.ts";
import { teams } from "./teams.ts";
import { disposeTyres } from "./tyre-paint.ts";
import { Underfloor } from "./underfloor.ts";

const hiResDelayMs = 350;
const studioCompound = 1;
const fov = 24;
const domeRadius = 300;
const floorSize = 400;
const floorOpacity = 0.86;
const framingEase = 2.4;
const slideEase = 7;
const slideDistance = 2.6;
const mirrorEvery = 8;
const reflectionFades = { from: 0.85, to: 0.45 };
const underLight = 2.4;
const underLightFull = -2;

export interface StudioFraming {
  eye: [number, number, number];
  target: [number, number, number];
  shiftX: number;
  shiftY: number;
}

export const framings = {
  empty: { eye: [10, 0, 1], target: [0, 0, 0.6], shiftX: 0, shiftY: 0 },
  team: {
    eye: [7.5, 0.12, 1.0],
    target: [0.3, 0, 0.42],
    shiftX: 0.17,
    shiftY: 0.002,
  },
  confirm: {
    eye: [6.9, 5.2, 1.9],
    target: [0, 0, 0.42],
    shiftX: -0.2,
    shiftY: -0.03,
  },
  hub: {
    eye: [8.2, -7.1, 2.1],
    target: [0, 0, 0.42],
    shiftX: -0.2,
    shiftY: -0.02,
  },
} satisfies Record<string, StudioFraming>;

const flowColours = {
  shadow: vec3(0.035, 0.008, 0.016),
  deep: vec3(0.27, 0.02, 0.07),
  crimson: vec3(0.72, 0.09, 0.2),
  rose: vec3(0.93, 0.42, 0.47),
  light: vec3(1.0, 0.86, 0.86),
};

function streaks(v: THREE.Node<"float">, u: THREE.Node<"float">) {
  const drift = time.mul(0.03);
  const spread = u.mul(u).add(0.05).sqrt();
  const warp = sin(u.mul(1.7).add(drift))
    .mul(0.05)
    .add(sin(u.mul(3.3).sub(drift.mul(0.7))).mul(0.018));
  const fan = v.add(warp).div(spread.mul(0.85).add(0.32));
  const band = (frequency: number, phase: number, power: number) =>
    pow(sin(fan.mul(frequency).add(phase)).mul(0.5).add(0.5), float(power));
  const wide = band(5.5, 0.6, 1.6);
  const mid = band(13, 1.7, 3);
  const fine = band(29, 0.9, 7);
  const glints = band(71, 2.3, 22);
  const reach = smoothstep(0.02, 0.8, spread);
  const body = mix(flowColours.deep, flowColours.crimson, wide);
  const rose = mix(
    body,
    flowColours.rose,
    mid.mul(0.8).mul(reach.mul(0.55).add(0.45)),
  );
  return mix(
    rose,
    flowColours.light,
    clamp(
      add(mul(fine, 0.55), mul(glints, 0.75)).mul(reach.mul(0.8).add(0.2)),
      0,
      1,
    ),
  );
}

function backdrop() {
  const u = screenUV.x.mul(2).sub(1);
  const v = float(0.5).sub(screenUV.y);
  const lit = streaks(v.mul(1.15).sub(0.1), u);
  const crown = smoothstep(0.12, 0.42, v.sub(u.mul(u).mul(0.13)).sub(0.13));
  const horizonBand = smoothstep(0.015, 0.14, abs(v.add(0.1)));
  const below = smoothstep(-0.08, -0.26, v);
  const floorTone = mix(flowColours.deep.mul(0.75), flowColours.shadow, below);
  const sky = mix(lit, flowColours.shadow, crown);
  const shaded = mix(flowColours.shadow, sky, horizonBand.mul(0.92).add(0.08));
  return mix(shaded, floorTone, smoothstep(-0.085, -0.13, v));
}

function floorColour() {
  const depth = clamp(screenUV.y.sub(0.56).mul(2.3), 0, 1);
  const glow = sub(1, length(positionWorld.xy).div(16)).clamp(0, 1);
  const base = mix(
    flowColours.crimson.mul(0.62),
    flowColours.deep.mul(0.22),
    depth,
  );
  return base.add(flowColours.rose.mul(glow.mul(glow).mul(0.2)));
}

function floorOpacityNode(
  cover: THREE.Node<"float">,
  presence: THREE.Node<"float">,
) {
  const reach = smoothstep(46, 12, length(positionWorld.xy));
  return reach.mul(mix(float(floorOpacity), float(1), cover)).mul(presence);
}

function surfaceMaterial(
  colorNode: THREE.Node<"vec3">,
  options: THREE.MeshBasicNodeMaterialParameters = {},
): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial(options);
  material.colorNode = colorNode;
  return material;
}

const heroPaint = ["albedo.jpg", "orm.jpg", "bump.jpg", "wheel-face.jpg"];

interface Hero {
  team: string;
  car: GltfCar;
}

export class Studio {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 900);
  private readonly stand = new THREE.Group();
  private readonly lods = new Map<string, THREE.Object3D>();
  private readonly mirrored = new Map<string, THREE.Object3D>();
  private readonly env: ReturnType<typeof carEnvironment>;
  private hero: Hero | null = null;
  private lastTyres: THREE.Object3D[] = [];
  private selected = "";
  private request?: AbortController;
  private timer = 0;
  private running = false;
  private framing: StudioFraming = framings.empty;
  private readonly eye = new THREE.Vector3(...framings.empty.eye);
  private readonly target = new THREE.Vector3(...framings.empty.target);
  private readonly goal = new THREE.Vector3();
  private shift = { x: 0, y: 0 };
  private slide = 0;
  private lastFrame = 0;
  private mirrorTick = 0;
  private readonly arriving = new Map<string, Promise<void>>();
  private teamsShare: (() => number) | null = null;
  private showCar = false;
  private disposed = false;
  private readonly orbit = new CarOrbit();
  private readonly floorCover = uniform(0);
  private readonly floorPresence = uniform(1);
  private readonly under = new THREE.DirectionalLight(0xffe9ec, 0);
  private hands?: ReturnType<typeof handleCar>;
  private underfloor: Underfloor | null = null;
  private underfloorAsked = false;
  private wasHeld = false;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    this.env = carEnvironment(renderer);
    this.camera.up.set(0, 0, 1);
    this.scene.add(this.stand, ...this.stage(), ...this.lights());
    this.stand.visible = false;
  }

  private stage(): THREE.Object3D[] {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(domeRadius, 32, 16),
      surfaceMaterial(backdrop(), { side: THREE.BackSide, depthWrite: false }),
    );
    dome.renderOrder = -10;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSize, floorSize),
      surfaceMaterial(floorColour(), {
        transparent: true,
        depthWrite: false,
      }),
    );
    floor.material.opacityNode = floorOpacityNode(
      this.floorCover,
      this.floorPresence,
    );
    floor.renderOrder = -1;
    return [dome, floor];
  }

  private lights(): THREE.Object3D[] {
    const sky = new THREE.HemisphereLight(0xfff4f4, 0x3a0a14, 1.6);
    sky.position.set(0, 0, 1);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(6, 2, 7);
    const fill = new THREE.DirectionalLight(0xffc4cc, 1.5);
    fill.position.set(8, -5, 2);
    const rim = new THREE.DirectionalLight(0xff4d6d, 2.2);
    rim.position.set(-7, 4, 3);
    this.under.position.set(5, -3, -7);
    return [sky, key, fill, rim, this.under];
  }

  private teamReady(team: string): Promise<void> {
    this.teamsShare ??= downloadsFromNow();
    const known = this.arriving.get(team);
    if (known) return known;
    const preview = this.arriving.size === 0 || savingData();
    const arriving = teamModel(
      team,
      this.env,
      preview ? "preview" : "grid",
    ).then(
      (model) => {
        if (!this.arriving.has(team)) {
          this.releaseModels([model]);
          return;
        }
        finishAll(model);
        this.lods.set(team, this.placed(model, 1));
        this.mirrored.set(team, this.placed(model.clone(), -1));
      },
      () => undefined,
    );
    this.arriving.set(team, arriving);
    return arriving;
  }

  private preloadTeams(): void {
    if (this.framing !== framings.team || savingData()) return;
    for (const team of teams) void this.teamReady(team.id);
  }

  teamsLoaded(): number {
    return this.teamsShare?.() ?? 0;
  }

  private placed(model: THREE.Object3D, scaleZ: number): THREE.Object3D {
    const axes = new THREE.Group();
    axes.matrixAutoUpdate = false;
    axes.matrix.copy(gltfToSdCar);
    axes.add(model);
    const holder = new THREE.Group();
    holder.scale.z = scaleZ;
    holder.add(axes);
    return holder;
  }

  frame(framing: StudioFraming): void {
    if (framing !== this.framing) this.orbit.home();
    this.framing = framing;
  }

  async select(team: string, enter = true): Promise<void> {
    this.request?.abort();
    this.request = new AbortController();
    const { signal } = this.request;
    window.clearTimeout(this.timer);
    await this.teamReady(team);
    if (signal.aborted) return;
    this.preloadTeams();
    this.showCar = true;
    if (this.hero?.team === team) return;
    if (team !== this.selected) {
      this.selected = team;
      this.dropHero();
      this.mountLod(team);
      if (enter) this.slide = 1;
    }
    this.timer = window.setTimeout(() => {
      this.mountHero(team, signal).catch(() => undefined);
    }, hiResDelayMs);
  }

  hideCar(): void {
    window.clearTimeout(this.timer);
    this.request?.abort();
    this.showCar = false;
  }

  private mountLod(team: string): void {
    this.stand.clear();
    const lod = this.lods.get(team);
    const reflection = this.mirrored.get(team);
    if (lod) this.stand.add(lod);
    if (reflection) this.stand.add(reflection);
  }

  private async mountHero(team: string, signal: AbortSignal): Promise<void> {
    const car = await GltfCar.load(
      team,
      this.renderer,
      this.env,
      "studio",
      signal,
    );
    await picturesLoaded(heroPaint.map((name) => carFile(team, name)));
    if (signal.aborted) {
      car.dispose();
      return;
    }
    this.dropHero();
    this.hero = { team, car };
    const lod = this.lods.get(team);
    if (lod) this.stand.remove(lod);
    car.root.matrixAutoUpdate = true;
    car.setDraw(true, true, true);
    finishAll(car.root);
    car.setCompound(studioCompound);
    this.stand.add(car.root);
    this.underfloor?.fit(car);
    car.warmMirrors(this.renderer, this.scene);
  }

  private async fetchUnderfloor(): Promise<void> {
    if (this.underfloorAsked) return;
    this.underfloorAsked = true;
    try {
      const anisotropy = this.renderer.getMaxAnisotropy();
      const underfloor = await Underfloor.load(this.env, anisotropy);
      await this.renderer.compileAsync(
        underfloor.root,
        this.camera,
        this.scene,
      );
      if (this.disposed) {
        underfloor.dispose();
        return;
      }
      this.underfloor = underfloor;
      if (this.hero) underfloor.fit(this.hero.car);
    } catch {
      this.underfloorAsked = false;
    }
  }

  private dropHero(): void {
    if (!this.hero) return;
    this.underfloor?.root.removeFromParent();
    this.stand.remove(this.hero.car.root);
    for (const tyre of this.lastTyres) tyre.dispatchEvent({ type: "dispose" });
    this.lastTyres = this.hero.car.dispose();
    this.hero = null;
  }

  start(surface: HTMLElement, covered: () => boolean): void {
    if (this.running) return;
    this.running = true;
    this.hands = handleCar(this.orbit, surface, () => this.showCar);
    this.resize();
    window.addEventListener("resize", this.resize);
    this.lastFrame = performance.now();
    void this.renderer.setAnimationLoop(() => {
      this.move();
      if (!covered()) this.draw();
    });
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.hands?.release();
    window.removeEventListener("resize", this.resize);
    void this.renderer.setAnimationLoop(null);
  }

  private readonly resize = (): void => {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private ease(dt: number): void {
    const blend = 1 - Math.exp(-framingEase * dt);
    this.eye.lerp(this.goal.fromArray(this.framing.eye), blend);
    this.target.lerp(this.goal.fromArray(this.framing.target), blend);
    this.shift.x += (this.framing.shiftX - this.shift.x) * blend;
    this.shift.y += (this.framing.shiftY - this.shift.y) * blend;
    this.slide *= Math.exp(-slideEase * dt);
  }

  private move(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.ease(dt);
    this.stand.visible = this.showCar;
    this.stand.position.y = this.slide * slideDistance;
    const held = this.hands?.held() ?? false;
    if (held && !this.wasHeld) void this.fetchUnderfloor();
    this.wasHeld = held;
    this.orbit.step(dt, held);
    this.stand.rotation.z = this.orbit.yaw;
    const sway = Math.sin(now / 5200) * 0.12;
    this.camera.position.copy(this.eye);
    this.orbit.place(this.camera.position, this.target);
    this.camera.position.y += sway;
    this.clearFloor(this.camera.position.z);
    this.camera.lookAt(this.target);
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    this.camera.setViewOffset(
      width,
      height,
      this.shift.x * width,
      this.shift.y * height,
      width,
      height,
    );
    this.mirrorTick += 1;
  }

  private clearFloor(height: number): void {
    const { from, to } = reflectionFades;
    const { smoothstep: ramp } = THREE.MathUtils;
    this.floorCover.value = 1 - ramp(height, to, from);
    this.floorPresence.value = ramp(height, 0, to);
    this.under.intensity = underLight * (1 - ramp(height, underLightFull, to));
    for (const reflection of this.mirrored.values())
      reflection.visible = height > to;
  }

  private draw(): void {
    if (this.mirrorTick % mirrorEvery === 0)
      this.hero?.car.renderAuxiliary(
        this.renderer,
        this.scene,
        this.mirrorTick / mirrorEvery,
      );
    renderDisplay(this.renderer, this.scene, this.camera);
  }

  private releaseModels(models: Iterable<THREE.Object3D>): void {
    const seen = new Set<unknown>();
    const release = (resource: { dispose: () => void }) => {
      if (seen.has(resource)) return;
      seen.add(resource);
      resource.dispose();
    };
    for (const model of models)
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        release(object.geometry as THREE.BufferGeometry);
        const material = object.material as THREE.MeshStandardMaterial;
        if (material.map) release(material.map);
        if (material.roughnessMap) release(material.roughnessMap);
        release(material);
      });
  }

  dispose(): void {
    this.disposed = true;
    this.underfloor?.dispose();
    this.stop();
    this.hideCar();
    this.arriving.clear();
    this.dropHero();
    this.stand.clear();
    this.releaseModels([this.scene, ...this.lods.values()]);
    this.lods.clear();
    this.mirrored.clear();
    disposeTyres(this.env);
    this.env.dispose();
    disposeDisplay();
  }
}
