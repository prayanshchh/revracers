import * as THREE from "three/webgpu";
import { expect, test, vi } from "vitest";
import type { GltfCar } from "../../apps/client/src/game/gltf.ts";
import { pretendRenderer } from "../support/pretend-gpu.ts";

vi.stubGlobal("document", { querySelector: () => null });
const { GltfCar: Car } = await import("../../apps/client/src/game/gltf.ts");

function carOn(sharedTyres: THREE.Material): GltfCar {
  const car = new Car();
  const body = new THREE.MeshBasicNodeMaterial();
  for (const material of [body, sharedTyres, sharedTyres])
    car.root.add(new THREE.Mesh(new THREE.PlaneGeometry(), material));
  return Object.assign(car, { sharedTyres });
}

test("the renderer lets go of a disposed car and keeps drawing the car that shares its tyres", async () => {
  const { renderer, records } = await pretendRenderer();
  const tyres = new THREE.MeshBasicNodeMaterial();
  const [old, next] = [carOn(tyres), carOn(tyres)];
  const scene = new THREE.Scene().add(old.root, next.root);
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const held = () =>
    records()
      .filter(({ object }) => !(object instanceof THREE.QuadMesh))
      .map(({ object }) => {
        let top = object;
        while (top.parent) top = top.parent;
        return top;
      });
  renderer.render(scene, camera);
  expect(held()).toHaveLength(6);
  scene.remove(old.root);
  const worn = old.dispose();
  expect(held()).not.toContain(old.root);
  for (const tyre of worn) tyre.dispatchEvent({ type: "dispose" });
  renderer.render(scene, camera);
  expect(held()).toEqual([scene, scene, scene]);
});
