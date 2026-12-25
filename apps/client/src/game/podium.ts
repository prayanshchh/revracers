import * as THREE from "three/webgpu";
import type { CameraPose } from "./buildup-shots.ts";
import type { Celebrant } from "./celebrant.ts";
import { mix, type V3 } from "./crew-motion.ts";
import { lightHour, sessionLight } from "./daylight.ts";
import { numberOn } from "./car-number.ts";
import { CarShine } from "./car-shine.ts";
import type { Engine } from "./engine.ts";
import { carField, carStride, carWheel, frameIndex } from "./frame-layout.ts";
import type { PhotoAnchor } from "./photo-mode.ts";
import { type Act, actLength } from "./podium-act.ts";
import { PodiumCard, type PodiumPlace } from "./podium-card.ts";
import {
  type CastModels,
  loadCast,
  releaseCast,
  Wardrobe,
  wornHelmet,
} from "./podium-cast.ts";
import { Confetti, surveyed } from "./podium-effects.ts";
import { StageLight } from "./podium-light.ts";
import { otherTimes, Parc, podiumTimes, winTimes } from "./podium-parc.ts";
import type { WinnerResult } from "./podium-result.ts";
import { Show } from "./podium-show.ts";
import {
  findSite,
  parcSpots,
  parkedPose,
  type Site,
  stageSize,
} from "./podium-site.ts";
import { type Point, themeOf } from "./podium-scenery.ts";
import { gpuIdle, lightHolders, showOnly, showWhole } from "./preload.ts";
import { releasePaint } from "./podium-stage.ts";
import { fetchJson, type Scene } from "./scene.ts";

interface PodiumContext {
  engine: Engine;
  scene: Scene;
  renderer: THREE.WebGPURenderer;
  draw: () => void;
  root: HTMLElement;
  crewUrl: string;
  headsUrl: string;
  officialsUrl: string;
  mapUrl: string;
  track: string;
  place: string;
}

export interface Ceremony {
  places: PodiumPlace[];
  result: WinnerResult | null;
}

interface Part {
  acts: Act[];
  parked: boolean;
}

interface Numbered {
  car: number;
  shell: THREE.Object3D;
  mesh: THREE.Mesh;
}

interface Rehearsal {
  scenes: (() => () => void)[];
  pending: Promise<void>[];
  over: () => void;
}

interface Supplies {
  cast: CastModels;
  outline: Point[];
}

interface Built {
  key: string;
  world: THREE.Group;
  light: StageLight;
  shine: CarShine;
  confetti: Confetti;
  parc: Parc;
  show: Show;
  parts: Part[];
  numbers: Numbered[];
}

const restLift = 0.06;
const restHub = { front: 0.3, rear: 0.306 };
const carGain = { day: 1.2, night: 2.3 };
const fullOvercast = 0.4;
const showLift = 0.3;
const hiddenDepth = 1000;
const fadeOut = 0.4;
const longestStep = 0.1;
const rehearsalTime = 8;
const confettiColours = ["#ffffff", "#ffd21f", "#e10600"];
const up = new THREE.Vector3(0, 0, 1);
const stillFields = [
  carField.speed,
  carField.steer,
  carField.brake,
  carField.rearFlap,
  carField.energySignal,
];
const stillFrame = [
  frameIndex.speed,
  frameIndex.steer,
  frameIndex.brake,
  frameIndex.accel,
  frameIndex.rearFlap,
  frameIndex.energySignal,
];

function settleWheels(data: Float64Array, from: number, stride: number): void {
  for (let i = 0; i < 4; i++) {
    const at = from + i * stride;
    data[at + 2] = i < 2 ? restHub.front : restHub.rear;
    data[at + carWheel.yaw] = 0;
  }
}

async function outlineOf(url: string): Promise<Point[]> {
  const { track } = await fetchJson<{ track: { points: number[] } }>(url);
  const { points } = track;
  return Array.from({ length: Math.floor(points.length / 9) }, (_, i) => [
    points[i * 9] ?? 0,
    -(points[i * 9 + 2] ?? 0),
  ]);
}

function discard({ world, numbers, shine }: Built): void {
  shine.dispose();
  const drop = (node: THREE.Object3D) => {
    if (!(node instanceof THREE.Mesh)) return;
    const mesh = node as THREE.Mesh;
    mesh.dispatchEvent({ type: "dispose" });
    if (mesh.parent?.name === wornHelmet) return;
    mesh.geometry.dispose();
    for (const material of [mesh.material].flat()) material.dispose();
  };
  world.traverse(drop);
  for (const { mesh } of numbers) drop(mesh);
  releasePaint();
}

const nextFrame = () => new Promise(requestAnimationFrame);

function byMaterial(root: THREE.Object3D): THREE.Object3D[][] {
  const groups = new Map<unknown, THREE.Object3D[]>();
  root.traverse((object) => {
    if (!("material" in object)) return;
    const group = groups.get(object.material) ?? [];
    group.push(object);
    groups.set(object.material, group);
  });
  return [...groups.values()];
}

function shotAt({ shots }: Act, time: number): { index: number; at: number } {
  let index = 0;
  let at = time;
  while (index < shots.length - 1 && at >= (shots[index]?.length ?? 0)) {
    at -= shots[index]?.length ?? 0;
    index += 1;
  }
  return { index, at };
}

function timesFor(places: PodiumPlace[]) {
  const mine = places.findIndex((place) => place.player);
  if (mine === 0) return winTimes;
  return mine > 0 ? podiumTimes : otherTimes;
}

export class PodiumCeremony {
  readonly frame = new Float64Array(frameIndex.size);
  readonly cars: Float64Array;
  private readonly card: PodiumCard;
  private supplies: Promise<Supplies> | null = null;
  private site: Site | null = null;
  private built: Built | null = null;
  private places: PodiumPlace[] = [];
  private readonly toStage = new THREE.Matrix4();
  private readonly scratch = new THREE.Vector3();
  private part = 0;
  private act = 0;
  private time = 0;
  private rehearsal: Rehearsal | null = null;
  private held = false;
  private drawn = 0;
  private look: { film: number; lift: number } | null = null;
  private lastWall = 0;
  private playing = false;
  private busy = false;
  private done: () => void = () => undefined;

  constructor(private readonly ctx: PodiumContext) {
    this.cars = new Float64Array(ctx.engine.carCount * carStride);
    this.card = new PodiumCard(ctx.root, () => {
      this.skip();
    });
  }

  get active(): boolean {
    return this.playing;
  }

  get focusCar(): number {
    return this.places[0]?.car ?? 0;
  }

  get anchor(): PhotoAnchor {
    const matrix = new THREE.Matrix4();
    const act = this.current();
    if (!this.site || !act) return { matrix, label: "Podium" };
    const { forward } = this.site;
    const into = this.built?.parts[this.part]?.parked
      ? new THREE.Vector3(-forward, 0, 0)
      : new THREE.Vector3(0, 1, 0);
    matrix
      .makeBasis(into, new THREE.Vector3().crossVectors(up, into), up)
      .setPosition(...act.centre)
      .premultiply(this.site.toWorld);
    return { matrix, label: "Podium" };
  }

  close(): boolean {
    if (this.busy || this.playing) return false;
    if (this.built) discard(this.built);
    this.built = null;
    const { supplies } = this;
    this.supplies = null;
    void supplies?.then(({ cast }) => {
      releaseCast(cast);
    }, reportError);
    return true;
  }

  photoOpened(): void {
    this.card.hide(true);
  }

  photoClosed(): void {
    this.card.hide(false);
    this.lastWall = performance.now() / 1000;
  }

  prepare(): Promise<Supplies> {
    const { crewUrl, headsUrl, officialsUrl, mapUrl } = this.ctx;
    this.supplies ??= Promise.all([
      loadCast(crewUrl, headsUrl, officialsUrl),
      outlineOf(mapUrl),
    ]).then(([cast, outline]) => ({ cast, outline }));
    return this.supplies;
  }

  async play({ places, result }: Ceremony, done: () => void): Promise<boolean> {
    if (this.playing || this.busy || places.length === 0) return false;
    this.busy = true;
    let built: Built;
    try {
      built = await this.build(places);
      this.built = built;
      await this.compile(built);
      await this.card.open(places, result);
    } catch (error) {
      reportError(error);
      this.supplies = null;
      this.built?.world.removeFromParent();
      this.card.close();
      return false;
    } finally {
      this.busy = false;
    }
    this.done = done;
    this.places = places;
    this.playing = true;
    this.held = true;
    this.drawn = 0;
    this.lastWall = performance.now() / 1000;
    built.world.visible = true;
    this.dress(built);
    this.park(built);
    this.cue(0, 0);
    return true;
  }

  private async compile(built: Built): Promise<void> {
    const { scene, renderer } = this.ctx;
    const { world, numbers } = built;
    world.visible = false;
    scene.scene.add(world);
    world.updateMatrixWorld(true);
    const catcher = scene.shellOf(0);
    const shadowed = catcher ? [catcher] : [];
    const lit = lightHolders(scene.scene);
    const scenes = [
      ...numbers.map((entry) => () => this.rehearseCar(built, entry)),
      ...byMaterial(world).map(
        (group) => () => showOnly(scene.scene, [...group, ...shadowed], lit),
      ),
    ];
    await new Promise<void>((over) => {
      this.rehearsal = { scenes, pending: [], over };
    });
    await gpuIdle(renderer);
  }

  rehearse(): void {
    const { rehearsal } = this;
    if (!rehearsal) return;
    const { scene, renderer, draw } = this.ctx;
    const { scenes, pending, over } = rehearsal;
    const until = performance.now() + rehearsalTime;
    do {
      const show = scenes.shift();
      if (show) pending.push(scene.rehearse(renderer, draw, show));
    } while (scenes.length > 0 && performance.now() < until);
    if (scenes.length > 0) return;
    this.rehearsal = null;
    void Promise.all(pending).then(over);
  }

  private rehearseCar(
    { shine }: Built,
    { car, shell, mesh }: Numbered,
  ): () => void {
    const { scene } = this.ctx;
    const away: THREE.Object3D[] = [];
    shell.add(mesh);
    shine.lift(shell, this.gain());
    scene.emptySeats([car]);
    shell.traverseAncestors((object) => {
      if (!object.visible) away.push(object);
      object.visible = true;
    });
    const hide = showWhole(shell);
    return () => {
      hide();
      for (const object of away) object.visible = false;
      scene.emptySeats([]);
      shine.restore();
      mesh.removeFromParent();
    };
  }

  private open(): void {
    if (this.drawn === 1)
      void gpuIdle(this.ctx.renderer).then(() => {
        this.held = false;
      });
    this.drawn += 1;
  }

  private async build(places: PodiumPlace[]): Promise<Built> {
    const { engine, scene, place, track } = this.ctx;
    const key = JSON.stringify(places);
    if (this.built?.key === key) return this.built;
    if (this.built) discard(this.built);
    this.built = null;
    const light = new StageLight();
    const { cast, outline } = await this.prepare();
    const wardrobe = await Wardrobe.open(cast, light, places);
    const numbers = await this.numbered(places);
    if (!scene.pit) throw new Error("no pit lane to build the podium in");
    await nextFrame();
    this.site ??= findSite(engine, scene.pit);
    const { site } = this;
    this.toStage.copy(site.toWorld).invert();
    const world = new THREE.Group();
    world.name = "podium";
    world.matrixAutoUpdate = false;
    world.matrix.copy(site.toWorld);
    const ground = surveyed(site.ground);
    const confetti = new Confetti(
      light,
      [...places.map((entry) => entry.colour), ...confettiColours],
      (x, y) =>
        Math.abs(x) < stageSize.half - 1 && y > site.stageFront
          ? -Infinity
          : ground(x, y),
    );
    const point = (body: Celebrant, bone: string): V3 =>
      body.point(bone, this.toStage, this.scratch);
    const setting = { theme: themeOf(track), place, outline };
    const kit = { site, light, wardrobe, confetti, setting, point };
    const times = timesFor(places);
    const [winner] = places;
    if (!winner) throw new Error("no winner");
    const helmet = await wardrobe.helmet(scene.driverHelmet, winner);
    await nextFrame();
    const parc = new Parc(kit, winner, helmet, times);
    await nextFrame();
    const show = new Show(kit, places, times !== otherTimes);
    world.add(parc.root, show.root, confetti.mesh);
    const { climb, card, team } = parc.acts;
    const parts: Part[] = [
      { acts: [climb, card], parked: true },
      ...(winner.player ? [{ acts: [team], parked: true }] : []),
      { acts: [show.acts.podium, show.acts.spray], parked: false },
    ];
    const shine = new CarShine(light);
    return {
      key,
      world,
      light,
      shine,
      confetti,
      parc,
      show,
      parts,
      numbers,
    };
  }

  private async numbered(places: PodiumPlace[]): Promise<Numbered[]> {
    const made: Numbered[] = [];
    for (const { car, teamId, number } of places) {
      await nextFrame();
      const shell = this.ctx.scene.shellOf(car);
      const mesh = shell && (await numberOn(shell, teamId, String(number)));
      if (mesh) made.push({ car, shell, mesh });
    }
    return made;
  }

  private dress({ numbers, shine }: Built): void {
    for (const { shell, mesh } of numbers) {
      shell.add(mesh);
      shine.lift(shell, this.gain());
    }
    const { atmosphere } = this.ctx.scene;
    this.look = { film: atmosphere.film, lift: atmosphere.lift };
    atmosphere.film = 0;
    atmosphere.lift = Math.min(atmosphere.lift, showLift);
  }

  private undress({ numbers, shine }: Built): void {
    shine.restore();
    Object.assign(this.ctx.scene.atmosphere, this.look);
    for (const { mesh } of numbers) mesh.removeFromParent();
  }

  private park({ parts }: Built): void {
    const { engine } = this.ctx;
    const { site, places } = this;
    if (!site || parts.length === 0) return;
    this.frame.set(engine.frame());
    this.cars.set(engine.cars());
    for (const field of stillFrame) this.frame[field] = 0;
    settleWheels(this.frame, frameIndex.wheels, 7);
    this.frame[frameIndex.posMat + 14] = -hiddenDepth;
    for (let i = 0; i < engine.carCount; i++)
      this.cars[i * carStride + carField.visible] = 0;
    const spots = parcSpots(site);
    places.forEach(({ car }, k) => {
      const spot = spots[k];
      if (!spot) return;
      const pose = parkedPose(site, spot, restLift);
      if (car === 0) {
        pose.toArray(this.frame, frameIndex.posMat);
        return;
      }
      const at = car * carStride;
      pose.toArray(this.cars, at);
      this.cars[at + carField.visible] = 1;
      for (const field of stillFields) this.cars[at + field] = 0;
      settleWheels(this.cars, at + carWheel.from, carWheel.stride);
    });
  }

  key(event: KeyboardEvent, down: boolean): void {
    event.preventDefault();
    if (down && !event.repeat && ["Enter", " ", "Escape"].includes(event.key))
      this.skip();
  }

  private skip(): void {
    if (this.playing && !this.held) this.cue(this.part + 1, 0);
  }

  private current(): Act | undefined {
    return this.built?.parts[this.part]?.acts[this.act];
  }

  private reveal(): void {
    if (!this.built) return;
    const parked = this.built.parts[this.part]?.parked === true;
    this.built.parc.root.visible = parked;
    if (parked) this.built.show.empty();
  }

  private cue(part: number, act: number): void {
    const { built } = this;
    const next = built?.parts[part];
    if (!built || !next) {
      this.finish();
      return;
    }
    this.part = part;
    this.act = act;
    this.time = 0;
    if (act === 0) {
      built.confetti.clear();
      this.ctx.scene.emptySeats(
        this.places
          .slice(0, next.parked ? 1 : this.places.length)
          .map((place) => place.car),
      );
      this.reveal();
    }
    next.acts[act]?.begin();
  }

  private advance(): void {
    const act = this.current();
    if (!act || this.time <= actLength(act)) return;
    const acts = this.built?.parts[this.part]?.acts ?? [];
    if (this.act + 1 < acts.length) this.cue(this.part, this.act + 1);
    else this.cue(this.part + 1, 0);
  }

  update(wallNow: number): CameraPose | null {
    const dt = Math.max(0, Math.min(longestStep, wallNow - this.lastWall));
    this.lastWall = wallNow;
    if (this.held) this.open();
    else {
      this.time += dt;
      this.advance();
    }
    return this.playing ? this.film(dt) : null;
  }

  private film(dt: number): CameraPose | null {
    const { built, site } = this;
    const act = this.current();
    if (!built || !site || !act) return null;
    const { exposure, sunDirection } = this.ctx.scene.atmosphere;
    built.light.set(this.night(), this.dull(), exposure, sunDirection);
    act.update(this.time, dt);
    built.confetti.update(dt);
    built.world.updateMatrixWorld(true);
    const { index, at } = shotAt(act, this.time);
    if (!this.held) this.card.show(this.closing() ? "veil" : act.screen(index));
    const view = act.shots[index]?.view(at);
    if (!view) return null;
    const out = (point: V3): V3 =>
      this.scratch
        .set(...point)
        .applyMatrix4(site.toWorld)
        .toArray();
    return { eye: out(view.eye), target: out(view.target), fov: view.fov };
  }

  private closing(): boolean {
    const parts = this.built?.parts ?? [];
    const acts = parts.at(-1)?.acts ?? [];
    const act = acts.at(-1);
    if (!act || this.current() !== act) return false;
    return actLength(act) - this.time < fadeOut;
  }

  private gain(): number {
    return mix(carGain.day, carGain.night, this.night());
  }

  private night(): number {
    const { timeOfDay } = this.ctx.engine.trackLocal();
    return sessionLight(lightHour(timeOfDay / 3600)).lamps;
  }

  private dull(): number {
    const { environmentIntensity } = this.ctx.scene.scene;
    return Math.min(1, (1 - environmentIntensity) / fullOvercast);
  }

  private finish(): void {
    if (!this.playing) return;
    this.playing = false;
    this.card.close();
    if (this.built) {
      this.ctx.scene.scene.remove(this.built.world);
      this.undress(this.built);
    }
    this.ctx.scene.emptySeats([]);
    this.ctx.scene.setCinematic(null);
    this.done();
  }
}
