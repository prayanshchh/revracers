import * as THREE from "three/webgpu";
import { attribute, positionLocal, sin, time } from "three/tsl";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clone as cloneRig } from "three/examples/jsm/utils/SkeletonUtils.js";
import { wearCap } from "./crew-cap.ts";
import { gltfLoader } from "./gltf-loader.ts";
import { teamKit } from "./pit-crew.ts";
import { surface } from "./road.ts";
import type { CrewSpot } from "./street-pit.ts";

const kitMaterials = new Set(["crew suit", "crew shell", "crew cap"]);
const poseShare = 0.4;
const figureError = 0.01;
const keptAttributes = ["position", "normal", "uv", "uv1"] as const;
const seatedPose = "seated";
const seatedClip = "interact";
const cappedPose = "capped";
const seatedPelvis = 0.8;
const kneeSpread = 0.14;
const plainTeams = 4;

type Pose = Map<
  string,
  { geometry: THREE.BufferGeometry; source: THREE.Material }
>;

function attributeOf(
  geometry: THREE.BufferGeometry,
  name: string,
): THREE.BufferAttribute | undefined {
  return geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
}

function skinned(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const name of keptAttributes) {
    const attribute = attributeOf(mesh.geometry, name);
    if (attribute) geometry.setAttribute(name, attribute.clone());
  }
  if (mesh.geometry.index) geometry.setIndex(mesh.geometry.index.clone());
  if (mesh instanceof THREE.SkinnedMesh) {
    const position = geometry.getAttribute("position");
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      mesh.applyBoneTransform(i, point.fromBufferAttribute(position, i));
      position.setXYZ(i, point.x, point.y, point.z);
    }
  }
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeVertexNormals();
  return geometry;
}

function lighter(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const source = geometry.index
    ? Uint32Array.from(geometry.index.array)
    : Uint32Array.from({ length: position.count }, (_, i) => i);
  const flat = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    flat[i * 3] = position.getX(i);
    flat[i * 3 + 1] = position.getY(i);
    flat[i * 3 + 2] = position.getZ(i);
  }
  const [indices] = MeshoptSimplifier.simplify(
    source,
    flat,
    3,
    0,
    figureError,
    ["ErrorAbsolute"],
  );
  const [remap, unique] = MeshoptSimplifier.compactMesh(indices);
  const out = new THREE.BufferGeometry();
  for (const name of [...keptAttributes, "gesture"]) {
    const attribute = attributeOf(geometry, name);
    if (!attribute) continue;
    const size = attribute.itemSize;
    const values = new Float32Array(unique * size);
    for (let i = 0; i < attribute.count; i++) {
      const to = remap[i];
      if (to === undefined || to >= unique) continue;
      for (let c = 0; c < size; c++)
        values[to * size + c] = attribute.getComponent(i, c);
    }
    out.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  return out;
}

function aim(
  rig: THREE.Object3D,
  bone: string,
  tip: string,
  to: THREE.Vector3,
) {
  const from = rig.getObjectByName(bone);
  const end = rig.getObjectByName(tip);
  const parent = from?.parent;
  if (!from || !end || !parent) return;
  const now = end
    .getWorldPosition(new THREE.Vector3())
    .sub(from.getWorldPosition(new THREE.Vector3()))
    .normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(now, to.normalize());
  const world = turn.multiply(from.getWorldQuaternion(new THREE.Quaternion()));
  const base = parent.getWorldQuaternion(new THREE.Quaternion());
  from.quaternion.copy(base.invert().multiply(world));
  from.updateMatrixWorld(true);
}

function sit(rig: THREE.Object3D) {
  rig.position.set(0, 0, 0);
  rig.updateMatrixWorld(true);
  for (const [side, out] of [
    ["l", 1],
    ["r", -1],
  ] as const) {
    const spread = new THREE.Vector3(out * kneeSpread, -0.12, 1);
    aim(rig, `thigh_${side}`, `calf_${side}`, spread);
    aim(rig, `calf_${side}`, `foot_${side}`, new THREE.Vector3(0, -1, -0.16));
    aim(rig, `foot_${side}`, `ball_${side}`, new THREE.Vector3(0, -0.35, 1));
  }
  const pelvis = rig.getObjectByName("pelvis");
  if (!pelvis) return;
  const at = pelvis.getWorldPosition(new THREE.Vector3());
  rig.position.set(-at.x, seatedPelvis - at.y, -at.z);
}

function bake(
  model: THREE.Object3D,
  clip: THREE.AnimationClip,
  capped: boolean,
  settle?: (rig: THREE.Object3D) => void,
): Pose {
  const rig = cloneRig(model);
  if (capped) wearCap(rig);
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  const pose: Pose = new Map();
  for (const share of [poseShare, 0.77]) {
    mixer.setTime(clip.duration * share);
    settle?.(rig);
    rig.updateMatrixWorld(true);
    rig.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (object instanceof THREE.SkinnedMesh) object.skeleton.update();
      const source = object.material as THREE.Material;
      const sample = skinned(object as THREE.Mesh);
      const start = pose.get(source.name);
      if (!start) {
        pose.set(source.name, { source, geometry: sample });
        return;
      }
      const end = sample.getAttribute("position");
      const base = start.geometry.getAttribute("position");
      const delta = new Float32Array(3 * base.count);
      for (let i = 0; i < base.count; i++)
        for (let axis = 0; axis < 3; axis++)
          delta[i * 3 + axis] =
            end.getComponent(i, axis) - base.getComponent(i, axis);
      start.geometry.setAttribute(
        "gesture",
        new THREE.BufferAttribute(delta, 3),
      );
      start.geometry = lighter(start.geometry);
    });
  }
  return pose;
}

function teamMaterial(
  source: THREE.Material,
  map: THREE.Texture | null,
  anisotropy: number,
): THREE.Material {
  const copy = (source as THREE.MeshStandardMaterial).clone();
  if (map) copy.map = map;
  const made = surface(copy, anisotropy);
  const phase = attribute("phase", "float");
  const cycle = time.mul(phase.mul(0.12).add(1.6)).add(phase);
  const weight = sin(cycle).mul(0.5).add(0.5);
  made.positionNode = positionLocal.add(
    attribute("gesture", "vec3").mul(weight),
  );
  return made;
}

const outfit = ({ pose, garage }: CrewSpot) =>
  garage ? pose : `${pose} ${cappedPose}`;

type Parts = Map<
  string,
  { source: THREE.Material; pieces: THREE.BufferGeometry[] }
>;

function crewParts(
  teams: string[],
  spots: CrewSpot[],
  poses: Map<string, Pose>,
  kit: boolean,
): Parts {
  const parts: Parts = new Map();
  const place = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3(1, 1, 1);
  for (const spot of spots) {
    const pose = teams.includes(spot.team)
      ? poses.get(outfit(spot))
      : undefined;
    if (!pose) continue;
    const [x = 0, y = 0, z = 0] = spot.position;
    place.compose(
      new THREE.Vector3(x, y, z),
      turn.setFromAxisAngle(axis, spot.heading),
      scale,
    );
    for (const [name, { geometry, source }] of pose) {
      if (kitMaterials.has(name) !== kit) continue;
      const entry = parts.get(name) ?? { source, pieces: [] };
      const piece = geometry.clone().applyMatrix4(place);
      const offsets = piece.getAttribute("gesture") as THREE.BufferAttribute;
      offsets.applyMatrix3(new THREE.Matrix3().setFromMatrix4(place));
      const phase = new Float32Array(offsets.count).fill(spot.s % 6.28);
      piece.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
      entry.pieces.push(piece);
      parts.set(name, entry);
    }
  }
  return parts;
}

export async function paddockCrew(
  url: string,
  spots: CrewSpot[],
  anisotropy: number,
): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = "paddock crew";
  if (spots.length === 0) return group;
  const names = [...new Set(spots.map((spot) => spot.team))];
  const [gltf, kits] = await Promise.all([
    gltfLoader().loadAsync(url),
    Promise.all(names.map((team) => teamKit(team, anisotropy))),
    MeshoptSimplifier.ready,
  ]);
  const poses = new Map<string, Pose>();
  for (const spot of spots) {
    const key = outfit(spot);
    const seated = spot.pose === seatedPose;
    const name = seated ? seatedClip : spot.pose;
    const clip = poses.has(key)
      ? undefined
      : gltf.animations.find((each) => each.name === name);
    if (clip)
      poses.set(
        key,
        bake(gltf.scene, clip, !spot.garage, seated ? sit : undefined),
      );
  }
  const dress = (teams: string[], map: THREE.Texture | null) => {
    const parts = crewParts(teams, spots, poses, map !== null);
    for (const { source, pieces } of parts.values()) {
      const merged = mergeGeometries(pieces);
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(
        merged,
        teamMaterial(source, map, anisotropy),
      );
      mesh.name = `paddock crew ${teams.join(" ")}`;
      group.add(mesh);
    }
  };
  names.forEach((team, index) => {
    const map = kits[index];
    if (map) dress([team], map);
  });
  for (let from = 0; from < names.length; from += plainTeams)
    dress(names.slice(from, from + plainTeams), null);
  return group;
}
