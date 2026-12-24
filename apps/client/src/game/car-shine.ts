import * as THREE from "three/webgpu";
import { float } from "three/tsl";
import type { StageLight } from "./podium-light.ts";

const painted = /^(body|car number)$|atlas$/;
const coat = 0.22;
const gloss = 0.45;

function gleaming(object: THREE.Object3D): THREE.Mesh | null {
  if (!(object instanceof THREE.Mesh)) return null;
  const mesh = object as THREE.Mesh;
  const material = mesh.material as THREE.MeshStandardMaterial;
  return material.envMap ? mesh : null;
}

function dullCoat(made: THREE.Material): void {
  if (!(made instanceof THREE.MeshPhysicalNodeMaterial)) return;
  made.specularIntensityNode = float(gloss);
  if (made.clearcoatNode)
    made.clearcoatNode = float(made.clearcoatNode as THREE.Node<"float">).mul(
      coat,
    );
  else made.clearcoat *= coat;
}

export class CarShine {
  private readonly plain = new Map<THREE.MeshStandardNodeMaterial, number>();
  private readonly own = new Map<THREE.Mesh, THREE.Material>();
  private readonly shown = new Map<
    THREE.Material,
    THREE.MeshStandardNodeMaterial
  >();

  constructor(private readonly light: StageLight) {}

  private paint(source: THREE.MeshStandardNodeMaterial, gain: number) {
    const made = this.shown.get(source) ?? source.clone();
    made.envMapIntensity = source.envMapIntensity * gain;
    if (this.shown.has(source)) return made;
    dullCoat(made);
    this.shown.set(source, this.light.lit(made));
    return made;
  }

  lift(shell: THREE.Object3D, gain: number): void {
    shell.traverse((object) => {
      const mesh = gleaming(object);
      if (!mesh) return;
      const material = mesh.material as THREE.MeshStandardNodeMaterial;
      if (painted.test(material.name)) {
        this.own.set(mesh, material);
        mesh.material = this.paint(material, gain);
        return;
      }
      const own = this.plain.get(material) ?? material.envMapIntensity;
      this.plain.set(material, own);
      material.envMapIntensity = own * gain;
    });
  }

  restore(): void {
    for (const [mesh, material] of this.own) mesh.material = material;
    for (const [material, own] of this.plain) material.envMapIntensity = own;
    this.own.clear();
    this.plain.clear();
  }

  dispose(): void {
    for (const material of this.shown.values()) material.dispose();
    this.shown.clear();
  }
}
