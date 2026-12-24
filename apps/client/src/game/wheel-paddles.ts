import * as THREE from "three/webgpu";

const hingeAcross = 0.036;
const travel = THREE.MathUtils.degToRad(4.2);
const paddleMaterial = "wheel-metal";

function half(source: THREE.BufferGeometry, side: number) {
  const index = source.getIndex();
  const position = source.getAttribute("position");
  if (!index) return null;
  const kept: number[] = [];
  for (let i = 0; i + 2 < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.every((corner) => position.getX(corner) * side > 0))
      kept.push(...corners);
  }
  const geometry = source.clone();
  geometry.setIndex(kept);
  return geometry;
}

function lever(source: THREE.Mesh, side: number): THREE.Group | null {
  const geometry = half(source.geometry, side);
  if (!geometry) return null;
  const pivot = new THREE.Group();
  pivot.position.x = hingeAcross * side;
  const paddle = new THREE.Mesh(geometry, source.material);
  paddle.name = source.name;
  paddle.position.x = -hingeAcross * side;
  pivot.add(paddle);
  return pivot;
}

export class Paddles {
  private readonly axis: THREE.Vector3;
  private readonly left: THREE.Group;
  private readonly right: THREE.Group;

  private constructor(
    left: THREE.Group,
    right: THREE.Group,
    axis: THREE.Vector3,
  ) {
    this.left = left;
    this.right = right;
    this.axis = axis;
  }

  static take(wheel: THREE.Object3D, up: THREE.Vector3): Paddles | null {
    let source: THREE.Mesh | null = null;
    wheel.traverse((object) => {
      if (
        object instanceof THREE.Mesh &&
        (object.material as THREE.Material).name === paddleMaterial
      )
        source = object as THREE.Mesh;
    });
    const found = source as THREE.Mesh | null;
    const left = found && lever(found, 1);
    const right = found && lever(found, -1);
    if (!left || !right) return null;
    found.parent?.add(left, right);
    found.removeFromParent();
    found.geometry.dispose();
    return new Paddles(left, right, up);
  }

  pull(left: number, right: number): void {
    this.left.quaternion.setFromAxisAngle(this.axis, left * travel);
    this.right.quaternion.setFromAxisAngle(this.axis, -right * travel);
  }
}
