import * as THREE from "three/webgpu";
import {
  float,
  frontFacing,
  mix,
  normalMap,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { carFile } from "./car-files.ts";
import {
  type CarEnvironment,
  laid,
  useEnvironment,
  weave,
} from "./carpaint.ts";
import type { GltfCar } from "./gltf.ts";
import { gltfLoader } from "./gltf-loader.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { MatteLighting } from "./sky-ambient.ts";
import { belowFloor, hidesUnderfloor } from "./underfloor-shape.ts";
import { disposeMeshes } from "./dispose-meshes.ts";

const reflection = 1.45;
const skidMetal = 0.35;
const shadedShine = 0.07;
const floorShine = 0.7;
const carbonColour = new THREE.Color(0.018, 0.018, 0.02);
const resinColour = new THREE.Color(0.24, 0.15, 0.075);
const titaniumColour = new THREE.Color(0.42, 0.41, 0.39);
const voidColour = new THREE.Color(0.004, 0.004, 0.005);

class ShelteredMaterial extends THREE.MeshPhysicalNodeMaterial {
  gloss: THREE.Node<"float"> = float(shadedShine);

  override setupLightingModel(): THREE.PhysicalLightingModel {
    return new MatteLighting(this.gloss);
  }
}

interface Maps {
  paint: THREE.Texture;
  surface: THREE.Texture;
  relief: THREE.Texture;
}

async function picture(
  name: string,
  sRgb: boolean,
  anisotropy: number,
): Promise<THREE.Texture> {
  const map = await new THREE.TextureLoader().loadAsync(
    carFile("shared", name),
  );
  map.flipY = false;
  map.colorSpace = sRgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.anisotropy = anisotropy;
  return releaseOnceUploaded(map);
}

function floorMaterial(
  maps: Maps,
  surroundings: CarEnvironment,
): THREE.MeshPhysicalNodeMaterial {
  const material = new ShelteredMaterial({
    name: "underfloor",
    side: THREE.DoubleSide,
    alphaTest: 0.5,
  });
  useEnvironment(material, surroundings, reflection);
  const surface = texture(maps.surface, uv());
  const relief = texture(maps.relief, uv());
  const below = frontFacing.select(float(1), float(0));
  const metal = smoothstep(0.65, 0.9, surface.b);
  const carbon = float(1).sub(smoothstep(0.1, 0.35, surface.b));
  const pattern = weave();
  const paint = texture(maps.paint, uv()).rgb;
  material.colorNode = mix(
    laid(vec3(...carbonColour.toArray()), pattern.tone),
    paint.mul(mix(float(1), pattern.tone, carbon)),
    below,
  );
  material.roughnessNode = mix(
    pattern.gloss.mul(0.42),
    surface.g.mul(mix(float(1), pattern.gloss, carbon.mul(0.6))),
    below,
  );
  material.metalnessNode = metal.mul(skidMetal).mul(below);
  material.aoNode = mix(float(1), surface.r, below);
  material.opacityNode = relief.b;
  material.gloss = mix(float(shadedShine), float(floorShine), below);
  const tilt = relief.rg.mul(2).sub(1).mul(below);
  const upright = float(1).sub(tilt.dot(tilt)).max(0.05).sqrt();
  material.normalNode = normalMap(
    vec3(tilt, upright).mul(0.5).add(0.5),
    vec2(1, 1),
  );
  return material;
}

function carbonMaterial(
  surroundings: CarEnvironment,
): THREE.MeshPhysicalNodeMaterial {
  const material = new ShelteredMaterial({
    name: "carbon",
    side: THREE.DoubleSide,
  });
  useEnvironment(material, surroundings, reflection * 0.6);
  const pattern = weave();
  material.colorNode = laid(vec3(...carbonColour.toArray()), pattern.tone);
  material.roughnessNode = pattern.gloss.mul(0.42);
  return material;
}

function plainMaterial(
  surroundings: CarEnvironment,
  color: THREE.Color,
  roughness: number,
  metalness: number,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    color,
    roughness,
    metalness,
    side: THREE.DoubleSide,
  });
  useEnvironment(material, surroundings, reflection);
  return material;
}

function openFloor(
  geometry: THREE.BufferGeometry,
  gone: typeof hidesUnderfloor,
): void {
  const index = geometry.getIndex();
  if (!index) return;
  const at = geometry.getAttribute("position");
  const hidden = new Uint8Array(at.count);
  for (let i = 0; i < at.count; i++)
    if (gone(at.getZ(i), at.getX(i), at.getY(i))) hidden[i] = 1;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.some((corner) => !hidden[corner])) kept.push(...corners);
  }
  geometry.setIndex(kept);
}

export class Underfloor {
  private constructor(
    readonly root: THREE.Object3D,
    private readonly maps: Maps,
  ) {}

  static async load(
    surroundings: CarEnvironment,
    anisotropy: number,
  ): Promise<Underfloor> {
    const [model, paint, surface, relief] = await Promise.all([
      gltfLoader().loadAsync(carFile("shared", "underfloor.glb")),
      picture("underfloor.jpg", true, anisotropy),
      picture("underfloor-orm.jpg", false, anisotropy),
      picture("underfloor-normal.jpg", false, anisotropy),
    ]);
    const maps = { paint, surface, relief };
    const materials: Record<string, THREE.Material> = {
      underfloor: floorMaterial(maps, surroundings),
      carbon: carbonMaterial(surroundings),
      resin: plainMaterial(surroundings, resinColour, 0.7, 0),
      titanium: plainMaterial(surroundings, titaniumColour, 0.6, 0.4),
      void: plainMaterial(surroundings, voidColour, 0.9, 0),
    };
    model.scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const { name } = part.material as THREE.Material;
      const material = materials[name];
      if (!material) throw new Error(`no underfloor material ${name}`);
      part.material = material;
    });
    return new Underfloor(model.scene, maps);
  }

  fit(car: GltfCar): void {
    const cut = (
      name: string,
      material: string,
      gone: typeof hidesUnderfloor,
    ) => {
      car.shell.getObjectByName(name)?.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        if ((part.material as THREE.Material).name === material)
          openFloor(part.geometry as THREE.BufferGeometry, gone);
      });
    };
    cut("chassis", "body", hidesUnderfloor);
    cut("driver-suit", "suit", belowFloor);
    car.shell.add(this.root);
  }

  dispose(): void {
    disposeMeshes(this.root);
    this.maps.paint.dispose();
    this.maps.surface.dispose();
    this.maps.relief.dispose();
  }
}
