import * as THREE from "three/webgpu";
import { clone as cloneRig } from "three/examples/jsm/utils/SkeletonUtils.js";
import { Celebrant } from "./celebrant.ts";
import { gltfLoader } from "./gltf-loader.ts";
import {
  crewKit,
  helmeted,
  outfit,
  type Outfit,
  wearOutfit,
} from "./crew-dress.ts";

const anisotropy = 4;

export function loadCrewModel(url: string): Promise<THREE.Object3D> {
  return gltfLoader()
    .loadAsync(url)
    .then((gltf) => gltf.scene);
}

export class Wardrobe {
  private readonly kits: THREE.Texture[] = [];
  private readonly sets = new Map<string, Outfit>();

  private constructor(private readonly model: THREE.Object3D) {}

  static async open(
    model: Promise<THREE.Object3D>,
    teams: string[],
  ): Promise<Wardrobe> {
    const wardrobe = new Wardrobe(await model);
    await Promise.all([...new Set(teams)].map((team) => wardrobe.stock(team)));
    return wardrobe;
  }

  private async stock(team: string): Promise<void> {
    const kit = await crewKit(team, anisotropy);
    this.kits.push(kit);
    this.sets.set(team, outfit(this.model, kit, anisotropy));
  }

  figure(team: string, seed: number): Celebrant {
    const body = helmeted(cloneRig(this.model));
    const worn = this.sets.get(team);
    if (worn) wearOutfit(body, worn);
    return new Celebrant(body, seed);
  }

  dispose(): void {
    for (const worn of this.sets.values())
      for (const material of worn.values()) material.dispose();
    for (const kit of this.kits) kit.dispose();
  }
}
