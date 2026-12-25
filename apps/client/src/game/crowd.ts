import * as THREE from "three/webgpu";
import crowdFile from "../../../../content/tracks/hill-country/crowd.bin?url";
import clothUrl from "../../../../content/scenery/crowd/fans.webp?url";
import maskUrl from "../../../../content/scenery/crowd/fans-mask.webp?url";
import fansFile from "../../../../content/scenery/crowd/fans.bin?url";
import clothFile from "../../../../content/scenery/crowd/cloth.bin?url";
import type { SphereTest } from "./cell-set.ts";
import { readFans, poseBook, poseColumns } from "./crowd-asset.ts";
import { castOf } from "./crowd-cast.ts";
import { castModels, actRow, fanStride } from "./crowd-models.ts";
import { CrowdMood, LapFinder } from "./crowd-mood.ts";
import {
  crowdLamps,
  crowdTint,
  type FigureInputs,
  NearCrowd,
} from "./crowd-near.ts";
import {
  bannerMeshes,
  flagMeshes,
  giantMeshes,
  readCloth,
} from "./crowd-flags.ts";
import { populated, type Scheme } from "./crowd-placing.ts";
import { actTable } from "./crowd-pose.ts";
import { printAtlas } from "./crowd-prints.ts";
import { campChairs, sunUmbrellas } from "./crowd-shade.ts";
import {
  bakeSheets,
  crowdEye,
  spriteMaterial,
  spriteReach,
} from "./crowd-sprites.ts";
import { type Awning, StandMap, standLife } from "./crowd-stands.ts";
import type { StandPlan } from "./grandstand.ts";
import { instancedGeometry } from "./merge.ts";
import { packedFile } from "./packed-files.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { alphaTestedOrder } from "./road.ts";
import type { Scatter } from "./scatter-culler.ts";
import type { Station } from "./training-layout.ts";
import type { Aim, Blocked } from "./venue-crowd.ts";
import { rememberFields, type Restore } from "./session-state.ts";

export { crowdLamps, crowdTint };
export { placedCrowd } from "./crowd-rows.ts";
export type { Scheme } from "./crowd-placing.ts";

const crowdUrl = packedFile(crowdFile);
const fansUrl = packedFile(fansFile);
const wavesUrl = packedFile(clothFile);
export const crowdData = crowdUrl;
export const crowdAtlas = [clothUrl, maskUrl, fansUrl, wavesUrl];
export const crowdFiles = [...crowdAtlas, crowdUrl];

const tileSize = 80;

export interface CrowdSource {
  rows: Float32Array;
  list: Station[];
  length: number;
  aim?: Aim;
  blocked?: Blocked;
  awnings?: Awning[];
  plans: StandPlan[];
  seatAhead: number;
}

function joined(rows: Float32Array, more: number[]): Float32Array {
  const all = new Float32Array(rows.length + more.length);
  all.set(rows);
  all.set(more, rows.length);
  return all;
}

function sorted(people: Float32Array): [Float32Array, [number, number][]] {
  const tiles = new Map<string, number[]>();
  for (let i = 0; i < people.length; i += fanStride) {
    const key = [people[i], people[i + 2]]
      .map((at) => Math.floor((at ?? 0) / tileSize))
      .join("|");
    const list = tiles.get(key) ?? [];
    list.push(i);
    tiles.set(key, list);
  }
  const result = new Float32Array(people.length);
  const spans: [number, number][] = [];
  let at = 0;
  for (const list of tiles.values()) {
    spans.push([at, list.length]);
    for (const from of list) {
      result.set(people.subarray(from, from + fanStride), at * fanStride);
      at += 1;
    }
  }
  return [result, spans];
}

function spriteMeshes(
  people: Float32Array,
  spans: [number, number][],
  material: THREE.Material,
): THREE.Mesh[] {
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const rows = new THREE.InstancedInterleavedBuffer(people, fanStride);
  const at = new THREE.Vector3();
  return spans.map(([from, count]) => {
    const geometry = instancedGeometry(plane, count);
    Object.entries({
      fanSpot: 0,
      fanMood: 4,
      fanWear: 8,
      fanRole: 12,
    }).forEach(([name, offset]) => {
      geometry.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(rows, 4, offset),
      );
    });
    const box = new THREE.Box3();
    for (let i = from; i < from + count; i++)
      box.expandByPoint(at.fromArray(people, i * fanStride));
    box.expandByScalar(spriteReach);
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh: THREE.Mesh & { firstInstance?: number } = new THREE.Mesh(
      geometry,
      material,
    );
    mesh.firstInstance = from;
    mesh.renderOrder = alphaTestedOrder;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  });
}

export class Crowd {
  readonly root = new THREE.Group();
  readonly scattered: Scatter[] = [];
  private readonly inverse = new THREE.Matrix4();
  private readonly places: THREE.Vector3[] = [];

  private constructor(
    private readonly near: NearCrowd,
    private readonly mood: CrowdMood,
  ) {
    this.root.name = "crowd";
  }

  static async load(
    renderer: THREE.WebGPURenderer,
    source: Promise<CrowdSource>,
    scheme: Scheme,
  ): Promise<Crowd> {
    const loader = new THREE.TextureLoader();
    const picture = async (url: string, colorSpace: string) => {
      const map = releaseOnceUploaded(await loader.loadAsync(url));
      map.flipY = false;
      map.colorSpace = colorSpace;
      map.anisotropy = 4;
      return map;
    };
    const bytes = (url: string) =>
      fetch(url).then((response) => response.arrayBuffer());
    const [body, mask, buffer, waves, ground] = await Promise.all([
      picture(clothUrl, THREE.SRGBColorSpace),
      picture(maskUrl, THREE.NoColorSpace),
      bytes(fansUrl),
      bytes(wavesUrl),
      source,
    ]);
    const { rows, list, length, plans } = ground;
    const asset = readFans(buffer);
    const book = poseBook(asset);
    const cast = castOf(scheme.climate);
    const models = castModels(asset, book, cast);
    const laps = new LapFinder(list, length);
    const mood = new CrowdMood(laps);
    const [start] = list;
    const life = standLife(plans, scheme.sheets, [
      start?.x ?? 0,
      start?.z ?? 0,
    ]);
    const placed = populated(joined(rows, life.rows), laps, scheme, {
      ...ground,
      giants: life.giants,
      stands: new StandMap(plans, ground.awnings),
    });
    const [people, spans] = sorted(placed.people);
    const inputs: FigureInputs = {
      signals: {
        poses: book.map,
        rows: book.rows,
        width: asset.skeletons.length * poseColumns,
        table: actTable(asset, book),
        mood: mood.map,
      },
      rise: actRow(book, asset, "rise"),
      reach: asset.reach,
      cloths: { body, mask },
      prints: printAtlas(),
    };
    const sheets = bakeSheets(renderer, asset, book, cast, models, inputs);
    const near = new NearCrowd(renderer, people, models, inputs);
    const crowd = new Crowd(near, mood);
    crowd.root.add(
      ...spriteMeshes(people, spans, spriteMaterial(sheets, inputs)),
      near.root,
      ...flagMeshes(readCloth(waves), placed.flags),
      ...bannerMeshes(life.banners, scheme.home),
      ...giantMeshes(life.giants),
    );
    for (const item of [
      campChairs(placed.chairs),
      sunUmbrellas(placed.umbrellas),
    ])
      if (item) crowd.scattered.push(item);
    for (const { mesh } of crowd.scattered) crowd.root.add(mesh);
    return crowd;
  }

  update(
    camera: THREE.PerspectiveCamera,
    player: THREE.Vector3,
    cars: Float64Array | null,
    carStride: number,
    now: number,
  ): void {
    this.root.updateWorldMatrix(true, false);
    this.inverse.copy(this.root.matrixWorld).invert();
    this.near.look(camera, this.inverse);
    crowdEye.value.copy(this.near.eye);
    const count = 1 + Math.max(0, (cars?.length ?? 0) / carStride - 1);
    while (this.places.length < count) this.places.push(new THREE.Vector3());
    this.places.length = count;
    this.places.forEach((place, k) => {
      if (k === 0) place.copy(player);
      else place.fromArray(cars ?? [], k * carStride + 12);
      place.applyMatrix4(this.inverse);
    });
    this.mood.update(this.places, now);
  }

  bake(): void {
    this.root.updateWorldMatrix(true, false);
    this.near.bake(this.root.matrixWorld);
  }

  cull(forward: SphereTest): void {
    this.near.update(forward);
  }

  focus(mirror: boolean): void {
    this.near.focus(mirror);
  }

  remember(): Restore {
    const { near, mood } = this;
    return rememberFields(this, { near, mood });
  }
}
