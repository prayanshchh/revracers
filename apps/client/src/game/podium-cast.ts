import * as THREE from "three/webgpu";
import { clone as cloneRig } from "three/examples/jsm/utils/SkeletonUtils.js";
import { Celebrant } from "./celebrant.ts";
import { gltfLoader } from "./gltf-loader.ts";
import { helmetPaint } from "./helmet-paint.ts";
import {
  crewKit,
  helmeted,
  kitted,
  offDuty,
  type Outfit,
} from "./crew-dress.ts";
import type { PodiumPlace } from "./podium-card.ts";
import type { StageLight } from "./podium-light.ts";
import { numberFor } from "./podium-scenery.ts";
import { canvasTexture, lettering } from "./podium-stage.ts";
import { surface } from "./road.ts";

const crewHelmet = new Set(["crew shell", "crew visor"]);
const crewHead = new Set([...crewHelmet, "crew skin"]);
const noParts = new Set<string>();
const helmetSeat = {
  car: new THREE.Vector3(0, 0.71, 0.08),
  head: new THREE.Vector3(0, 1.716, 0.024),
  size: 0.96,
  lowest: 0.62,
};
const anisotropy = 4;
const hoodCloth = 0x24262b;
const youngFaces = new Set(["m003", "m014", "m024", "m027"]);
export const wornHelmet = "worn helmet";
const kneePads = {
  size: 2048,
  at: [
    [578, 1883],
    [1602, 1573],
  ],
  half: [116, 90],
  above: 6,
  thigh: 246,
  hem: [1.16, 1.12, 1.08, 1.04, 1],
} as const;

export interface CastModels {
  crew: THREE.Object3D;
  heads: THREE.Object3D;
  officials: THREE.Object3D;
}

interface Face {
  code: string;
  skin: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  material: THREE.Material;
}

type Part = [THREE.BufferGeometry, THREE.Material];

interface Clothes {
  materials: Outfit;
  cap: THREE.Material;
}

export async function loadCast(
  crewUrl: string,
  headsUrl: string,
  officialsUrl: string,
): Promise<CastModels> {
  const load = (url: string) =>
    gltfLoader()
      .loadAsync(url)
      .then((gltf) => gltf.scene as THREE.Object3D);
  const [crew, heads, guests] = await Promise.all([
    load(crewUrl),
    load(headsUrl),
    load(officialsUrl),
  ]);
  return { crew, heads, officials: guests };
}

export function releaseCast({ crew, heads, officials }: CastModels): void {
  for (const model of [crew, heads, officials])
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const { geometry, material } = object as THREE.Mesh;
      geometry.dispose();
      for (const map of [material].flat().flatMap(Object.values))
        if (map instanceof THREE.Texture) map.dispose();
    });
}

function rigOf(body: THREE.Object3D): THREE.SkinnedMesh {
  const skins: THREE.SkinnedMesh[] = [];
  body.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh)
      skins.push(object as THREE.SkinnedMesh);
  });
  const [found] = skins;
  if (!found) throw new Error("podium figure has no skeleton");
  return found;
}

function meshNamed(root: THREE.Object3D, name: string): THREE.Mesh {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof THREE.Mesh)) throw new Error(`no ${name}`);
  return mesh as THREE.Mesh;
}

function suitOf(body: THREE.Object3D): THREE.Mesh {
  const meshes: THREE.Mesh[] = [];
  body.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object as THREE.Mesh);
  });
  const suit = meshes.find(
    (mesh) => (mesh.material as THREE.Material).name === "crew suit",
  );
  if (!suit) throw new Error("podium figure has no suit");
  return suit;
}

function skinned(
  source: THREE.BufferGeometry,
  skeleton: THREE.Skeleton,
): THREE.BufferGeometry {
  const bone = (name: string) =>
    skeleton.bones.findIndex((entry) => entry.name === name);
  const head = bone("Head");
  const neck = bone("neck_01");
  const rest = new THREE.Matrix4();
  const inverse = skeleton.boneInverses[head];
  if (inverse) rest.copy(inverse).invert();
  const at = new THREE.Vector3().setFromMatrixPosition(rest);
  const geometry = source.clone().translate(at.x, at.y, at.z);
  const share = source.getAttribute("_neck") as
    THREE.BufferAttribute | undefined;
  const count = geometry.getAttribute("position").count;
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const low = share?.getX(i) ?? 0;
    index.set([head, neck, 0, 0], i * 4);
    weight.set([1 - low, low, 0, 0], i * 4);
  }
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  return geometry;
}

function withoutKneePads(kit: THREE.Texture): THREE.Texture {
  const { size, at, half, above } = kneePads;
  const source = kit.image as CanvasImageSource;
  const plain = canvasTexture(size, size, (ctx, w, h) => {
    ctx.drawImage(source, 0, 0, w, h);
    const [long, wide] = half;
    for (const [x, y] of at) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, y, long, wide, 0, 0, Math.PI * 2);
      ctx.clip();
      const left = x - long;
      const strip = [left - above, y - wide, above, wide * 2] as const;
      ctx.drawImage(source, ...strip, left, y - wide, long * 2, wide * 2);
      ctx.restore();
    }
  });
  plain.flipY = false;
  return plain;
}

function smoothKnees(relief: THREE.Texture | null): THREE.Texture | null {
  if (!relief) return null;
  const { size, at, half, thigh, hem } = kneePads;
  const cloth = relief.image as ImageBitmap;
  const plain = canvasTexture(cloth.width, cloth.height, (ctx, w) => {
    const [long, wide] = half;
    ctx.drawImage(cloth, 0, 0);
    ctx.scale(w / size, w / size);
    for (const [x, y] of at)
      hem.forEach((reach, i) => {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(x, y, long * reach, wide * reach, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = 1 / (hem.length - i);
        ctx.drawImage(cloth, thigh, 0, size, size);
        ctx.restore();
      });
  });
  plain.flipY = false;
  plain.colorSpace = THREE.NoColorSpace;
  return plain;
}

function onSkeleton(
  { geometry, skeleton: own }: THREE.SkinnedMesh,
  skeleton: THREE.Skeleton,
): THREE.BufferGeometry {
  const worn = geometry.clone();
  const places = own.bones.map(({ name }) =>
    Math.max(
      0,
      skeleton.bones.findIndex((bone) => bone.name === name),
    ),
  );
  const joints = geometry.getAttribute("skinIndex");
  const index = new Uint16Array(joints.count * 4);
  for (let i = 0; i < index.length; i++)
    index[i] = places[joints.getComponent(i >> 2, i & 3)] ?? 0;
  return worn.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
}

const capCloth =
  (colour: string) =>
  (ctx: CanvasRenderingContext2D, w: number, h: number): void => {
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgb(0 0 0 / 22%)";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgb(0 0 0 / 34%)";
    ctx.lineWidth = 2;
    for (let seam = 0; seam < 6; seam++) {
      const x = (w * seam) / 6;
      ctx.strokeRect(x, -4, w / 6, h * 0.75);
    }
    ctx.fillStyle = "#fff";
    const badge = { x: w / 2, y: h * 0.55, size: h * 0.1, width: w * 0.15 };
    lettering(ctx, "REVRACERS", badge);
  };

export interface Helmet {
  from: THREE.Object3D;
  paint: THREE.Material;
}

function wearHelmet(skeleton: THREE.Skeleton, { from, paint }: Helmet): void {
  const index = skeleton.bones.findIndex((bone) => bone.name === "Head");
  const inverse = skeleton.boneInverses[index];
  const helmet = new THREE.Group();
  helmet.name = wornHelmet;
  const middle = new THREE.Vector3();
  from.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mesh = object as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox?.getCenter(middle);
    if (middle.y < helmetSeat.lowest) return;
    const shell = (mesh.material as THREE.Material).name === "helmet";
    const part = new THREE.Mesh(mesh.geometry, shell ? paint : mesh.material);
    part.userData = mesh.userData;
    helmet.add(part);
  });
  const { car, head, size } = helmetSeat;
  helmet.matrixAutoUpdate = false;
  helmet.matrix
    .makeScale(size, size, size)
    .setPosition(car.clone().multiplyScalar(-size).add(head));
  if (inverse) helmet.matrix.premultiply(inverse);
  skeleton.bones[index]?.add(helmet);
}

function wear(rig: THREE.SkinnedMesh, parts: Part[]): void {
  for (const [geometry, material] of parts) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    rig.parent?.add(mesh);
    mesh.bind(rig.skeleton, rig.bindMatrix);
  }
}

export class Wardrobe {
  private readonly outfits = new Map<string, Clothes>();
  private readonly faces: Face[];
  private readonly guests: Part[][];
  private readonly relaxed: ReturnType<typeof offDuty>;
  private readonly hood: THREE.Material;

  private constructor(
    private readonly models: CastModels,
    private readonly light: StageLight,
  ) {
    const suit = suitOf(models.crew);
    this.relaxed = offDuty(suit.geometry);
    const cloth = suit.material as THREE.MeshStandardMaterial;
    cloth.map = smoothKnees(cloth.map);
    cloth.normalMap = smoothKnees(cloth.normalMap);
    this.faces = this.facesNamed("head-", "cap-");
    this.guests = this.suited();
    this.hood = this.tailor(
      new THREE.MeshStandardMaterial({
        name: "fireproof hood",
        color: hoodCloth,
        roughness: 0.96,
      }),
    );
  }

  private suited(): Part[][] {
    const { skeleton } = rigOf(this.models.crew);
    const people = new Map<string, Part[]>();
    this.models.officials.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      const mesh = object as THREE.SkinnedMesh;
      const source = mesh.material as THREE.MeshStandardMaterial;
      const material = this.tailor(source);
      material.alphaTest = source.alphaTest;
      const [, code = ""] = mesh.name.split("-");
      const parts = people.get(code) ?? [];
      parts.push([onSkeleton(mesh, skeleton), material]);
      people.set(code, parts);
    });
    return [...people.values()];
  }

  private facesNamed(prefix: string, capPrefix: string): Face[] {
    const { crew, heads } = this.models;
    const { skeleton } = rigOf(crew);
    const codes: string[] = [];
    heads.traverse((object) => {
      if (object.name.startsWith(prefix))
        codes.push(object.name.slice(prefix.length));
    });
    return codes.sort().map((code) => {
      const skin = meshNamed(heads, prefix + code);
      const cap = meshNamed(heads, capPrefix + code);
      return {
        code,
        skin: skinned(skin.geometry, skeleton),
        cap: skinned(cap.geometry, skeleton),
        material: this.tailor(skin.material as THREE.MeshStandardMaterial),
      };
    });
  }

  static async open(
    models: CastModels,
    light: StageLight,
    teams: { teamId: string; colour: string }[],
  ): Promise<Wardrobe> {
    const wardrobe = new Wardrobe(models, light);
    const wanted = new Map(teams.map((team) => [team.teamId, team.colour]));
    await Promise.all(
      [...wanted].map(async ([team, colour]) => {
        const kit = await crewKit(team, anisotropy);
        wardrobe.stock(team, colour, withoutKneePads(kit));
      }),
    );
    return wardrobe;
  }

  private tailor(source: THREE.MeshStandardMaterial): THREE.Material {
    return this.light.lit(surface(source, anisotropy));
  }

  private stock(team: string, colour: string, kit: THREE.Texture): void {
    const materials: Outfit = new Map();
    this.models.crew.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const source = object.material as THREE.MeshStandardMaterial;
      if (materials.has(source.name)) return;
      materials.set(
        source.name,
        this.light.lit(kitted(source, kit, anisotropy)),
      );
    });
    const map = canvasTexture(1024, 512, capCloth(colour));
    map.flipY = false;
    const cap = this.tailor(
      new THREE.MeshStandardMaterial({
        name: "podium cap",
        map,
        roughness: 0.85,
      }),
    );
    this.outfits.set(team, { materials, cap });
  }

  async helmet(
    from: THREE.Object3D | null,
    place: PodiumPlace,
  ): Promise<Helmet | null> {
    const meshes: THREE.Mesh[] = [];
    from?.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object as THREE.Mesh);
    });
    const like = meshes
      .map((mesh) => mesh.material as THREE.MeshStandardMaterial)
      .find((material) => material.name === "helmet");
    if (!from || !like) return null;
    return { from, paint: this.light.lit(await helmetPaint(place, like)) };
  }

  driverFaces(names: string[]): number[] {
    const young = this.faces.flatMap(({ code }, i) =>
      youngFaces.has(code) ? [i] : [],
    );
    const taken = new Set<number>();
    return names.map((name) => {
      const from = numberFor(name);
      const pick =
        young
          .map((_, i) => young[(from + i) % young.length] ?? 0)
          .find((face) => !taken.has(face)) ?? 0;
      taken.add(pick);
      return pick;
    });
  }

  private headOf(team: string, face: number): Part[] {
    const worn = this.faces[face % this.faces.length];
    const cap = this.outfits.get(team)?.cap;
    if (!worn) return [];
    const parts: Part[] = [
      [worn.skin, worn.material],
      [this.relaxed.hands, worn.material],
    ];
    if (cap) parts.push([worn.cap, cap]);
    return parts;
  }

  private hooded(body: THREE.Object3D): void {
    body.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const { name } = object.material as THREE.Material;
      if (name === "crew skin") object.material = this.hood;
    });
  }

  private fit(body: THREE.Object3D, head: number | Helmet | null): void {
    if (head === null) helmeted(body);
    else if (typeof head === "number")
      suitOf(body).geometry = this.relaxed.suit;
  }

  official(which: number, seed: number): Celebrant {
    const body = cloneRig(this.models.crew);
    const rig = rigOf(body);
    const worn: THREE.Object3D[] = [];
    body.traverse((object) => {
      if (object instanceof THREE.Mesh) worn.push(object);
    });
    wear(rig, this.guests[which % this.guests.length] ?? []);
    for (const object of worn) object.removeFromParent();
    return new Celebrant(body, seed);
  }

  figure(team: string, seed: number, head: number | Helmet | null): Celebrant {
    const body = cloneRig(this.models.crew);
    const outfit = this.outfits.get(team);
    const bare = typeof head === "number";
    const hidden = bare ? crewHead : head ? crewHelmet : noParts;
    const gone: THREE.Object3D[] = [];
    body.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !outfit) return;
      const { name } = object.material as THREE.Material;
      if (hidden.has(name)) gone.push(object);
      object.material =
        outfit.materials.get(name) ?? (object.material as THREE.Material);
    });
    const rig = rigOf(body);
    if (head && !bare) this.hooded(body);
    this.fit(body, head);
    if (bare) wear(rig, this.headOf(team, head));
    if (head && !bare) wearHelmet(rig.skeleton, head);
    for (const object of gone) object.removeFromParent();
    return new Celebrant(body, seed);
  }
}
