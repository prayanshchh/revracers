import * as THREE from "three/webgpu";
import { diffuseColor, materialReference, mix, vec3 } from "three/tsl";
import { assetSaved, fetchAhead } from "./asset-store.ts";
import { frameIndex } from "./frame-layout.ts";
import {
  type CarEnvironment,
  lampGlow,
  resin,
  useEnvironment,
} from "./carpaint.ts";
import { distantWear } from "./car-wear.ts";
import { contactShadow, gltfToSdCar, wheelRest } from "./gltf.ts";
import { gltfLoader } from "./gltf-loader.ts";
import { gridFile } from "./car-files.ts";
import { mergedMesh, placedCopy } from "./merge.ts";
import { picturesLoaded, releaseOnceUploaded } from "./preload.ts";
import { lampMaterial, lampMaterials } from "./lamps.ts";
import { flapName } from "./rear-flap.ts";
import { carFile, gridTeamOrder, teams } from "./teams.ts";
import { markTyres, tyreAttribute, tyreMaterial } from "./tyre-paint.ts";

const leaveAfterLap = 2;
const headingProbe = 2;
const envStrength = 1;
const atlasMaterials = new Set(["body", "cockpit", "helmet"]);
const lampParts = new Set([...lampMaterials, "rain-lens"]);
const textured = ["position", "normal", "uv"] as const;
const plain = ["position", "normal"] as const;
const tyred = ["position", "normal", tyreAttribute] as const;

export interface GridSlot {
  distance: number;
  offset: number;
}

export interface GarageSlot extends GridSlot {
  team: string;
}

type TrackPoint = (
  distance: number,
  lateral: number,
) => [number, number, number];

const maxAnisotropy = 16;

function textureOf(url: string, sRgb: boolean): THREE.Texture {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
  map.flipY = false;
  map.colorSpace = sRgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.anisotropy = maxAnisotropy;
  return map;
}

function flatMaterial(
  source: THREE.MeshStandardMaterial,
  env: CarEnvironment,
  name: string,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    name,
    roughness: source.roughness,
    metalness: source.metalness,
    vertexColors: true,
  });
  useEnvironment(material, env, envStrength);
  if (name === lampMaterial) lampGlow(material);
  return material;
}

class AtlasMaterial extends THREE.MeshStandardNodeMaterial {
  tintNode: THREE.Node<"vec3"> | null = null;

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    if (this.tintNode) diffuseColor.rgb.assign(this.tintNode);
  }
}

function surfaceOf(inPlace: boolean) {
  const orm = materialReference(
    "roughnessMap",
    "texture",
  ) as unknown as THREE.Node<"vec4">;
  const colour = diffuseColor.rgb.mul(mix(vec3(1), resin, orm.b));
  const worn = inPlace
    ? distantWear(colour, orm.g)
    : { colour, roughness: orm.g };
  return { ...worn, metalness: orm.b.mul(0), occlusion: orm.r };
}

const atlasSurfaces = new Map<boolean, ReturnType<typeof surfaceOf>>();

function sharedSurface(inPlace: boolean): ReturnType<typeof surfaceOf> {
  const made = atlasSurfaces.get(inPlace) ?? surfaceOf(inPlace);
  atlasSurfaces.set(inPlace, made);
  return made;
}

function atlasMaterial(
  team: string,
  env: CarEnvironment,
  single: boolean,
  inPlace: boolean,
): THREE.MeshStandardNodeMaterial {
  const material = new AtlasMaterial({
    name: `${team} atlas`,
    map: textureOf(gridFile(team, "albedo-lod.jpg", single), true),
    roughnessMap: textureOf(gridFile(team, "orm-lod.jpg", single), false),
  });
  useEnvironment(material, env, envStrength);
  const surface = sharedSurface(inPlace);
  material.tintNode = surface.colour;
  material.roughnessNode = surface.roughness;
  material.metalnessNode = surface.metalness;
  material.aoNode = surface.occlusion;
  return material;
}

interface TeamPart {
  geometry: THREE.BufferGeometry;
  source: THREE.MeshStandardMaterial;
  flap: boolean;
}

function inFlap(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (node.name === flapName) return true;
  return false;
}

async function teamParts(team: string, preview = false): Promise<TeamPart[]> {
  const gltf = await gltfLoader().loadAsync(gridFile(team, "lod.glb", preview));
  const parts: TeamPart[] = [];
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if ((object.material as THREE.Material).name === "tyre")
      markTyres(object.geometry as THREE.BufferGeometry, true);
    parts.push({
      geometry: object.geometry as THREE.BufferGeometry,
      source: object.material as THREE.MeshStandardMaterial,
      flap: inFlap(object),
    });
  });
  return parts;
}

class Batches {
  private readonly groups = new Map<
    string,
    { material: THREE.Material; parts: THREE.BufferGeometry[] }
  >();

  constructor(private readonly materials = new Map<string, THREE.Material>()) {}

  add(
    key: string,
    material: () => THREE.Material,
    part: THREE.BufferGeometry,
  ): void {
    const shared = this.materials.get(key) ?? material();
    this.materials.set(key, shared);
    const group = this.groups.get(key) ?? { material: shared, parts: [] };
    group.parts.push(part);
    this.groups.set(key, group);
  }

  meshes(): THREE.Mesh[] {
    return Array.from(this.groups.values(), ({ material, parts }) =>
      mergedMesh(parts, material),
    );
  }
}

function addParts(
  batches: Batches,
  team: string,
  parts: TeamPart[],
  matrix: THREE.Matrix4,
  env: CarEnvironment,
  single = false,
  inCarSpace = false,
): void {
  for (const { geometry, source } of parts) {
    if (atlasMaterials.has(source.name))
      batches.add(
        team,
        () => atlasMaterial(team, env, single, inCarSpace),
        placedCopy(geometry, matrix, textured),
      );
    else if (source.name === "tyre")
      batches.add(
        "tyre",
        () => tyreMaterial(env, maxAnisotropy),
        placedCopy(geometry, matrix, tyred),
      );
    else {
      const name = lampParts.has(source.name) ? lampMaterial : source.name;
      batches.add(
        name,
        () => flatMaterial(source, env, name),
        tinted(placedCopy(geometry, matrix, plain), source.color),
      );
    }
  }
}

function teamPictures(team: string, single: boolean): string[] {
  return [
    gridFile(team, "albedo-lod.jpg", single),
    gridFile(team, "orm-lod.jpg", single),
    carFile("shared", "tyre.png"),
  ];
}

export async function teamModel(
  team: string,
  env: CarEnvironment,
  use: "field" | "preview" | "grid" = "field",
): Promise<THREE.Object3D> {
  const single =
    use === "preview" && !(await assetSaved(gridFile(team, "lod.glb")));
  const pictures = teamPictures(team, single);
  fetchAhead(pictures);
  const parts = await teamParts(team, single);
  const materials = new Map<string, THREE.Material>();
  const batches = new Batches(materials);
  const flapBatches = new Batches(materials);
  const placed = new THREE.Matrix4();
  addParts(
    batches,
    team,
    parts.filter((part) => !part.flap),
    placed,
    env,
    single,
    true,
  );
  addParts(
    flapBatches,
    team,
    parts.filter((part) => part.flap),
    placed,
    env,
    single,
    true,
  );
  const model = new THREE.Group();
  model.add(...batches.meshes());
  const flap = new THREE.Group();
  flap.name = flapName;
  const flapMeshes = flapBatches.meshes();
  if (flapMeshes.length > 0) flap.add(...flapMeshes);
  model.add(flap);
  if (use !== "field") await picturesLoaded(pictures);
  return model;
}

function tinted(
  part: THREE.BufferGeometry,
  colour: THREE.Color,
): THREE.BufferGeometry {
  const count = part.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  part.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return part;
}

export class GridCars {
  readonly root = new THREE.Group();
  private placed = false;
  private garaged = false;
  playerSlot = 0;
  private readonly batches = new Batches();

  private constructor(
    private readonly teamsInOrder: string[],
    private readonly parts: Map<string, TeamPart[]>,
    private readonly slots: GridSlot[],
    private readonly point: TrackPoint,
    private readonly env: CarEnvironment,
  ) {
    this.root.visible = false;
  }

  private static async allParts(): Promise<Map<string, TeamPart[]>> {
    return new Map(
      await Promise.all(
        teams.map(
          async (team) =>
            [team.id, await teamParts(team.id)] as [string, TeamPart[]],
        ),
      ),
    );
  }

  static async load(
    player: string,
    slots: GridSlot[],
    point: TrackPoint,
    env: CarEnvironment,
  ): Promise<GridCars> {
    return new GridCars(
      gridTeamOrder(player).slice(1),
      await GridCars.allParts(),
      slots,
      point,
      env,
    );
  }

  static async garages(
    slots: GarageSlot[],
    point: TrackPoint,
    env: CarEnvironment,
  ): Promise<GridCars> {
    const cars = new GridCars([], await GridCars.allParts(), [], point, env);
    const contacts: THREE.BufferGeometry[] = [];
    for (const slot of slots) {
      const at = new THREE.Vector3(...point(slot.distance, slot.offset));
      const out = new THREE.Vector3(
        ...point(slot.distance, slot.offset - headingProbe),
      );
      cars.park(slot.team, at, out.sub(at).normalize(), contacts);
    }
    cars.build(contacts);
    cars.placed = true;
    cars.garaged = true;
    cars.root.visible = true;
    return cars;
  }

  private park(
    team: string,
    at: THREE.Vector3,
    forward: THREE.Vector3,
    contacts: THREE.BufferGeometry[],
  ): void {
    const left = new THREE.Vector3(0, 0, 1).cross(forward).normalize();
    const up = forward.clone().cross(left);
    const matrix = new THREE.Matrix4().makeBasis(forward, left, up);
    matrix.setPosition(at);
    this.addCar(team, matrix);
    const contact = contactShadow(wheelRest);
    contact.updateMatrix();
    contacts.push(
      placedCopy(
        contact.geometry,
        new THREE.Matrix4().multiplyMatrices(matrix, contact.matrix),
        textured,
      ),
    );
  }

  private addCar(team: string, matrix: THREE.Matrix4): void {
    const placed = new THREE.Matrix4().multiplyMatrices(matrix, gltfToSdCar);
    addParts(this.batches, team, this.parts.get(team) ?? [], placed, this.env);
  }

  private build(contacts: THREE.BufferGeometry[]): void {
    const meshes = this.batches.meshes();
    for (const mesh of meshes) mesh.castShadow = true;
    const contact = contactShadow(wheelRest);
    const shadows = mergedMesh(contacts, contact.material as THREE.Material);
    shadows.renderOrder = contact.renderOrder;
    this.root.add(...meshes, shadows);
  }

  private locate(player: THREE.Vector3) {
    let best = { slot: 0, side: 1, gap: Infinity };
    this.slots.forEach((slot, index) => {
      for (const side of [1, -1]) {
        const [x, y] = this.point(slot.distance, slot.offset * side);
        const gap = Math.hypot(x - player.x, y - player.y);
        if (gap < best.gap) best = { slot: index, side, gap };
      }
    });
    return best;
  }

  private place(player: THREE.Vector3): void {
    const { slot, side } = this.locate(player);
    this.playerSlot = slot;
    const own = this.slots[slot];
    if (!own) return;
    const ownPoint = new THREE.Vector3(
      ...this.point(own.distance, own.offset * side),
    );
    const ahead = new THREE.Vector3(
      ...this.point(own.distance + headingProbe, own.offset * side),
    )
      .sub(ownPoint)
      .normalize();
    const along = player.clone().sub(ownPoint).dot(ahead);
    const others = this.slots.filter((_, index) => index !== slot);
    const contacts: THREE.BufferGeometry[] = [];
    this.teamsInOrder.forEach((team, index) => {
      const target = others[index];
      if (!target) return;
      const lateral = target.offset * side;
      const distance = target.distance + along;
      const at = new THREE.Vector3(...this.point(distance, lateral));
      const forward = new THREE.Vector3(
        ...this.point(distance + headingProbe, lateral),
      )
        .sub(at)
        .normalize();
      this.park(team, at, forward, contacts);
    });
    this.build(contacts);
    this.placed = true;
  }

  update(frame: Float64Array): void {
    if (this.garaged) return;
    const pose = frameIndex.posMat;
    const player = new THREE.Vector3(
      frame[pose + 12] ?? 0,
      frame[pose + 13] ?? 0,
      frame[pose + 14] ?? 0,
    );
    if (!this.placed) this.place(player);
    const lap = frame[frameIndex.laps] ?? 0;
    this.root.visible = lap < leaveAfterLap;
  }
}
