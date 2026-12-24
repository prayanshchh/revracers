import * as THREE from "three/webgpu";
import {
  float,
  Fn,
  fract,
  instancedArray,
  instanceIndex,
  Loop,
  mix,
  step,
  storage,
  uint,
  varying,
  vec3,
  vec4,
} from "three/tsl";
import { roles } from "./crowd-acts.ts";
import { boneCount, poseColumns } from "./crowd-asset.ts";
import { fanStride } from "./crowd-models.ts";
import { lumaOf } from "./crowd-paint.ts";
import {
  behaviour,
  blendedBone,
  blendedPivot,
  type CrowdSignals,
  type Rig,
  unpacked,
} from "./crowd-pose.ts";

type Scalar = THREE.Node<"float">;
type Triple = THREE.Node<"vec3">;
type Quad = THREE.Node<"vec4">;

const slots = {
  state: poseColumns,
  path: poseColumns + 1,
  shirt: poseColumns + 2,
  second: poseColumns + 3,
  trousers: poseColumns + 4,
  cap: poseColumns + 5,
  ink: poseColumns + 6,
} as const;
const texels = poseColumns + Object.keys(slots).length;
const bonesPerRig = poseColumns / 2;
const kindSteps = 16;

interface Figure extends Rig {
  prop: Scalar;
  risen: Scalar;
  spot: Triple;
  heading: Scalar;
  scale: Scalar;
  seat: Scalar;
}

interface Outfit {
  kind: Scalar;
  shirt: Triple;
  second: Triple;
  trousers: Triple;
  cap: Triple;
  ink: Triple;
  pattern: Scalar;
  prints: Scalar;
}

export class CrowdRigs {
  readonly rows: Float32Array;
  private readonly source: THREE.BufferAttribute;
  private readonly pass: THREE.ComputeNode;
  private readonly at: (index: THREE.Node<"uint">) => Quad;

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    limit: number,
    signals: CrowdSignals,
    rise: { start: number; count: number },
  ) {
    this.rows = new Float32Array(limit * fanStride);
    const people = instancedArray(this.rows, "vec4");
    const rigs = instancedArray(limit * texels, "vec4");
    this.source = people.value;
    const read = storage(
      rigs.value,
      "vec4",
      limit * texels,
    ).toReadOnly() as unknown as {
      element: (index: THREE.Node<"uint">) => Quad;
    };
    this.at = (index) => read.element(index);
    this.pass = Fn(() => {
      const base = instanceIndex.mul(texels).toVar();
      const row = (k: number) =>
        people.element(instanceIndex.mul(fanStride / 4).add(k)).toVar();
      const [spot, mood, wear, role] = [row(0), row(1), row(2), row(3)];
      const rig = role.x.floor().toVar();
      const mind = behaviour({ mood, role }, signals, rise);
      const rows = {
        rowA: mind.rowA.toVar(),
        rowB: mind.rowB.toVar(),
        blend: mind.blend.toVar(),
      };
      Loop(boneCount, ({ i }) => {
        const column = i.mul(2);
        const [turn, shift] = blendedBone(
          signals,
          rig.add(float(column)),
          rows,
        );
        const at = base.add(uint(column)).toVar();
        rigs.element(at).assign(turn);
        rigs.element(at.add(1)).assign(shift);
      });
      for (let k = boneCount * 2; k < poseColumns; k++)
        rigs
          .element(base.add(k))
          .assign(blendedPivot(signals, rig.add(k), rows));
      const put = (slot: keyof typeof slots, value: Quad) => {
        rigs.element(base.add(slots[slot])).assign(value);
      };
      const torso = mind.yaw.mul(mind.lean).toVar();
      put("state", vec4(mind.prop, mind.risen, torso, mind.yaw.sub(torso)));
      put("path", vec4(spot.xyz.add(mind.stroll), mind.heading));
      const shirt = unpacked(wear.x).toVar();
      const second = unpacked(wear.y).toVar();
      const bright = step(0.3, lumaOf(shirt));
      const contrast = step(0.16, lumaOf(shirt).sub(lumaOf(second)).abs());
      const seat = step(role.z.sub(roles.seat).abs(), 0.5);
      put("shirt", vec4(shirt, spot.w));
      put("second", vec4(second, fract(role.x).mul(64)));
      put("trousers", vec4(unpacked(wear.z), role.y));
      put("cap", vec4(unpacked(wear.w), seat));
      put(
        "ink",
        vec4(mix(mix(vec3(0.85), vec3(0.02), bright), second, contrast), 0),
      );
    })().compute(limit);
  }

  figure(): Figure {
    const base = instanceIndex.mul(texels);
    const read = (at: number) => this.at(base.add(at)).toVar();
    const state = read(slots.state);
    const path = read(slots.path);
    return {
      bone: (index) => {
        const at = base.add(uint(index.mod(bonesPerRig)).mul(2)).toVar();
        return [this.at(at).toVar(), this.at(at.add(1)).toVar()];
      },
      pivot: (index) => read(boneCount * 2 + index).xyz,
      prop: state.x,
      risen: state.y,
      torso: state.z,
      head: state.w,
      spot: path.xyz,
      heading: path.w,
      scale: read(slots.shirt).w,
      seat: read(slots.cap).w,
    };
  }

  outfit(kind: Scalar): Outfit {
    const tag = varying(instanceIndex.mul(kindSteps).add(uint(kind))).toVar();
    const base = tag.div(kindSteps).mul(texels).toVar();
    const read = (slot: keyof typeof slots) =>
      this.at(base.add(slots[slot])).toVar();
    const [shirt, second, trousers] = [
      read("shirt"),
      read("second"),
      read("trousers"),
    ];
    return {
      kind: float(tag.mod(kindSteps)),
      shirt: shirt.xyz,
      second: second.xyz,
      trousers: trousers.xyz,
      cap: read("cap").xyz,
      ink: read("ink").xyz,
      pattern: second.w,
      prints: trousers.w,
    };
  }

  pose(count: number): void {
    if (count === 0) return;
    this.source.clearUpdateRanges();
    this.source.addUpdateRange(0, count * fanStride);
    this.source.needsUpdate = true;
    this.pass.count = count;
    void this.renderer.compute(this.pass);
  }
}
