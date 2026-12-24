import * as THREE from "three/webgpu";
import {
  type MastStyle,
  parkMasts,
  type PitSpan,
  type TrackPoint,
} from "./floodlights.ts";
import { type Solid, standingPoles } from "./mast-sites.ts";

const footprints =
  /^(road$|pit lane|pit apron|paddock (?!people)|stand |landmark |roofs|rooftops|columns|walls$|tower |billboard |gantry |prop |banner |hoarding|armco|wall )/;
const ground = /^(terrain|verges)$/;

function solidOf(mesh: THREE.Mesh, fromWorld: THREE.Matrix4): Solid {
  const at = mesh.geometry.getAttribute("position");
  const position = new Float32Array(at.count * 3);
  const point = new THREE.Vector3();
  const place = fromWorld.clone().multiply(mesh.matrixWorld);
  for (let i = 0; i < at.count; i++)
    point
      .fromBufferAttribute(at, i)
      .applyMatrix4(place)
      .toArray(position, i * 3);
  const index = mesh.geometry.index
    ? Uint32Array.from(mesh.geometry.index.array)
    : Uint32Array.from({ length: at.count }, (_, i) => i);
  return { name: nameOf(mesh), position, index };
}

function nameOf(mesh: THREE.Object3D): string {
  return mesh.name.replaceAll("_", " ");
}

export function parkMastsOf(
  road: THREE.Object3D,
  pitLane: PitSpan | null,
): MastStyle {
  const place = (centerline: TrackPoint[]) => {
    road.updateMatrixWorld(true);
    const fromWorld = road.matrixWorld.clone().invert();
    const solids: Solid[] = [];
    road.traverse((mesh) => {
      const name = nameOf(mesh);
      if (
        mesh instanceof THREE.Mesh &&
        !(mesh instanceof THREE.InstancedMesh) &&
        (footprints.test(name) || ground.test(name))
      )
        solids.push(solidOf(mesh as THREE.Mesh, fromWorld));
    });
    return standingPoles({ centerline, pitLane }, solids, {
      style: parkMasts,
      footprints,
      ground,
      clearance: 1,
      apart: 9,
    });
  };
  return { ...parkMasts, place };
}
