import * as THREE from "three/webgpu";
import { positionGeometry, screenUV, vec4 } from "three/tsl";

const sprayScale = 0.25;

type DepthAt = (at: THREE.Node<"vec2">) => THREE.Node<"float">;

function sceneDepth(depthAt: DepthAt): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3),
  );
  const material = new THREE.NodeMaterial();
  material.vertexNode = vec4(positionGeometry.xy, 0, 1);
  material.depthNode = depthAt(screenUV);
  material.depthFunc = THREE.AlwaysDepth;
  material.colorWrite = false;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export class SprayLight extends THREE.PassNode {
  private readonly twin: THREE.InstancedMesh;

  constructor(
    private readonly puffs: THREE.InstancedMesh,
    camera: THREE.Camera,
    depthAt: DepthAt,
  ) {
    const scene = new THREE.Scene();
    super(THREE.PassNode.COLOR, scene, camera, { samples: 0 });
    this.twin = new THREE.InstancedMesh(puffs.geometry, puffs.material, 1);
    this.twin.instanceMatrix = puffs.instanceMatrix;
    this.twin.frustumCulled = false;
    scene.add(sceneDepth(depthAt), this.twin);
    this.setResolutionScale(sprayScale);
  }

  get shown(): boolean {
    return this.puffs.visible;
  }

  override updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.shown) return;
    this.twin.count = this.puffs.count;
    super.updateBefore(frame);
  }
}
