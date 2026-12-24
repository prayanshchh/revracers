import * as THREE from "three/webgpu";
import { float, materialColor, mix, texture } from "three/tsl";
import { gridFile } from "./car-files.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { surface } from "./road.ts";

export const kitMaterials = new Set(["crew suit", "crew shell", "crew cap"]);
const foldShade = 0.72;
const soiled = 0.42;
const atlas = 2048;
const tiles = {
  glove: [1536, 896, 256, 256],
  radio: [1792, 1216, 128, 128],
  cord: [1920, 1216, 128, 128],
} as const;
const cheek = [0.633, 0.461] as const;
const skinPatch = 0.05;
const kits = new Map<string, Promise<THREE.Texture>>();
const brightGloves = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

export type Outfit = Map<string, THREE.Material>;

export async function crewKit(
  team: string,
  anisotropy: number,
): Promise<THREE.Texture> {
  const kit = await new THREE.TextureLoader().loadAsync(
    gridFile(team, "crew.webp"),
  );
  kit.flipY = false;
  kit.colorSpace = THREE.SRGBColorSpace;
  kit.anisotropy = anisotropy;
  releaseOnceUploaded(kit);
  return kit;
}

export function teamKit(
  team: string,
  anisotropy: number,
): Promise<THREE.Texture> {
  const key = `${team} ${String(anisotropy)}`;
  const known = kits.get(key);
  if (known) return known;
  const loading = crewKit(team, anisotropy);
  kits.set(key, loading);
  return loading;
}

export function kitted(
  source: THREE.MeshStandardMaterial,
  kit: THREE.Texture | null,
  anisotropy: number,
): THREE.MeshStandardNodeMaterial {
  if (!kit || !kitMaterials.has(source.name))
    return surface(source, anisotropy);
  const wear = source.map;
  const copy = source.clone();
  copy.map = kit;
  const material = surface(copy, anisotropy);
  if (!wear) return material;
  wear.colorSpace = THREE.NoColorSpace;
  wear.anisotropy = anisotropy;
  const worn = texture(wear);
  material.colorNode = materialColor
    .mul(mix(float(1), worn.r, foldShade))
    .mul(worn.b.mul(soiled).oneMinus());
  material.roughnessNode = worn.g;
  return material;
}

export function helmeted(body: THREE.Object3D): THREE.Object3D {
  const faces: THREE.Object3D[] = [];
  body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if ((object.material as THREE.Material).name === "crew skin")
      faces.push(object);
  });
  for (const face of faces) face.removeFromParent();
  return body;
}

export function outfit(
  model: THREE.Object3D,
  kit: THREE.Texture,
  anisotropy: number,
): Outfit {
  const made: Outfit = new Map();
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const source = object.material as THREE.MeshStandardMaterial;
    if (!made.has(source.name))
      made.set(source.name, kitted(source, kit, anisotropy));
  });
  return made;
}

export function wearOutfit(body: THREE.Object3D, worn: Outfit): void {
  body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const current = object.material as THREE.Material;
    object.material = worn.get(current.name) ?? current;
  });
}

type Tile = keyof typeof tiles;

function within(uv: THREE.BufferAttribute, i: number, tile: Tile): boolean {
  const [left, top, wide, high] = tiles[tile];
  const x = uv.getX(i) * atlas - left;
  const y = uv.getY(i) * atlas - top;
  return x > 0 && x < wide && y > 0 && y < high;
}

function withBrightGloves(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const known = brightGloves.get(source);
  if (known) return known;
  const uv = (source.getAttribute("uv") as THREE.BufferAttribute).clone();
  for (let i = 0; i < uv.count; i++)
    if (within(uv, i, "glove")) uv.setX(i, uv.getX(i) + tiles.glove[2] / atlas);
  const bright = sharing(source, source.index).setAttribute("uv", uv);
  brightGloves.set(source, bright);
  return bright;
}

function sharing(
  source: THREE.BufferGeometry,
  index: THREE.BufferAttribute | null,
): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes))
    out.setAttribute(name, attribute);
  return out.setIndex(index);
}

function facesOf(
  source: THREE.BufferGeometry,
  wanted: (vertex: number) => boolean,
): THREE.BufferAttribute {
  const corners = source.index?.array ?? [];
  const kept: number[] = [];
  for (let i = 0; i + 2 < corners.length; i += 3) {
    const [a = 0, b = 0, c = 0] = corners.slice(i, i + 3);
    if (wanted(a)) kept.push(a, b, c);
  }
  return new THREE.Uint32BufferAttribute(kept, 1);
}

export function offDuty(suit: THREE.BufferGeometry): {
  suit: THREE.BufferGeometry;
  hands: THREE.BufferGeometry;
} {
  const uv = suit.getAttribute("uv") as THREE.BufferAttribute;
  const hand = (i: number) => within(uv, i, "glove");
  const packed = (i: number) => within(uv, i, "radio") || within(uv, i, "cord");
  const skin = uv.clone();
  const [left, top, wide, high] = tiles.glove;
  for (let i = 0; i < uv.count; i++)
    skin.setXY(
      i,
      cheek[0] + ((uv.getX(i) * atlas - left) / wide - 0.5) * skinPatch,
      cheek[1] + ((uv.getY(i) * atlas - top) / high - 0.5) * skinPatch,
    );
  return {
    suit: sharing(
      suit,
      facesOf(suit, (i) => !hand(i) && !packed(i)),
    ),
    hands: sharing(suit, facesOf(suit, hand)).setAttribute("uv", skin),
  };
}

export function brightenGloves(body: THREE.Object3D): void {
  body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if ((object.material as THREE.Material).name !== "crew suit") return;
    object.geometry = withBrightGloves(object.geometry as THREE.BufferGeometry);
  });
}
