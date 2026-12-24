import * as THREE from "three/webgpu";

interface FanClip {
  name: string;
  start: number;
  count: number;
  stance: number;
}

export interface FanBody {
  name: string;
  skeleton: number;
  vertex: number;
  vertices: number;
  levels: [number, number][];
}

type Crown = [number, number, number, number, number];

interface Skeleton {
  joints: number[][];
  fix: number[][];
  crown: Crown;
}

interface Header {
  reach: number;
  rootScale: number;
  rate: number;
  frames: number;
  vertices: number;
  bodies: FanBody[];
  clips: FanClip[];
  skeletons: Skeleton[];
  sections: Record<string, [number, number]>;
}

export interface FanAsset extends Header {
  place: Int16Array;
  facing: Int8Array;
  chart: Uint16Array;
  bones: Uint8Array;
  index: Uint16Array;
  turns: Float32Array;
  roots: Float32Array;
}

export const boneCount = 20;
export const headBone = 5;
export const handBones = { left: 9, right: 13 } as const;
const footBone = 16;
const parents = [
  -1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 0, 17, 18,
];
const texelsPerBone = 2;
const pivots = 2;
export const poseColumns = boneCount * texelsPerBone + pivots;
const childSeat = 0.02;

function summed(
  source: Int16Array,
  channels: number,
  frames: number,
  scale: number,
): Float32Array {
  const values = new Float32Array(source.length);
  for (let channel = 0; channel < channels; channel++) {
    let level = 0;
    for (let frame = 0; frame < frames; frame++) {
      level += source[channel * frames + frame] ?? 0;
      level = ((level + 32768) & 65535) - 32768;
      values[frame * channels + channel] = level / scale;
    }
  }
  return values;
}

export function readFans(buffer: ArrayBuffer): FanAsset {
  const size = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, size)),
  ) as Header;
  const part = (name: string): [ArrayBuffer, number, number] => {
    const [at, count] = header.sections[name] ?? [0, 0];
    return [buffer, 4 + size + at, count];
  };
  return {
    ...header,
    place: new Int16Array(...part("place")),
    facing: new Int8Array(...part("facing")),
    chart: new Uint16Array(...part("chart")),
    bones: new Uint8Array(...part("bones")),
    index: new Uint16Array(...part("index")),
    turns: summed(
      new Int16Array(...part("turns")),
      boneCount * 4,
      header.frames,
      32767,
    ),
    roots: summed(
      new Int16Array(...part("roots")),
      3,
      header.frames,
      header.rootScale,
    ),
  };
}

export interface PoseBook {
  map: THREE.DataTexture;
  rows: number;
  first: number[];
  bones(skeleton: number, row: number): THREE.Matrix4[];
}

class Puppet {
  readonly turns = Array.from(
    { length: boneCount },
    () => new THREE.Quaternion(),
  );
  readonly places = Array.from(
    { length: boneCount },
    () => new THREE.Vector3(),
  );
  readonly shifts = Array.from(
    { length: boneCount },
    () => new THREE.Vector3(),
  );
  private readonly joints: THREE.Vector3[];
  private readonly offsets: THREE.Vector3[];
  private readonly fixes: THREE.Quaternion[];
  private readonly stride: number;
  private readonly seat: number;

  constructor(skeleton: Skeleton, adult: Skeleton) {
    const joint = (kind: Skeleton, bone: number) =>
      new THREE.Vector3().fromArray(kind.joints[bone] ?? [0, 0, 0]);
    const leg = (kind: Skeleton) => joint(kind, 0).y - joint(kind, footBone).y;
    this.joints = skeleton.joints.map((_, bone) => joint(skeleton, bone));
    this.offsets = this.joints.map((at, bone) =>
      at.clone().sub(this.joints[parents[bone] ?? 0] ?? at),
    );
    this.fixes = skeleton.fix.map((turn) =>
      new THREE.Quaternion().fromArray(turn),
    );
    this.stride = leg(skeleton) / leg(adult);
    this.seat = this.stride < 0.9 ? childSeat : 0;
  }

  strike(asset: FanAsset, frame: number, risen: number): void {
    const root = this.places[0];
    if (!root) return;
    root.fromArray(asset.roots, frame * 3);
    const lift = 1 + (this.stride - 1) * risen;
    root.y = root.y * lift - this.seat * (1 - risen);
    this.turns.forEach((turn, bone) => {
      const fix = this.fixes[bone];
      turn.fromArray(asset.turns, (frame * boneCount + bone) * 4).normalize();
      if (fix) turn.multiply(fix);
      const place = this.places[bone];
      const parent = parents[bone] ?? 0;
      const from = this.places[parent];
      const spin = this.turns[parent];
      const offset = this.offsets[bone];
      if (!place || !from || !spin || !offset) return;
      if (bone > 0) place.copy(offset).applyQuaternion(spin).add(from);
      const joint = this.joints[bone];
      const shift = this.shifts[bone];
      if (joint && shift)
        shift.copy(joint).applyQuaternion(turn).negate().add(place);
    });
  }
}

function writeBone(
  data: Float32Array,
  at: number,
  { x, y, z, w }: THREE.Quaternion,
  shift: THREE.Vector3,
): void {
  data[at] = x;
  data[at + 1] = y;
  data[at + 2] = z;
  data[at + 3] = w;
  data[at + 4] = 0.5 * (shift.x * w + shift.y * z - shift.z * y);
  data[at + 5] = 0.5 * (shift.y * w + shift.z * x - shift.x * z);
  data[at + 6] = 0.5 * (shift.z * w + shift.x * y - shift.y * x);
  data[at + 7] = -0.5 * (shift.x * x + shift.y * y + shift.z * z);
}

export function poseBook(asset: FanAsset): PoseBook {
  const { clips, skeletons } = asset;
  const adult = skeletons[0] as Skeleton;
  const width = skeletons.length * poseColumns;
  const rows = asset.frames + clips.length;
  const values = new Float32Array(width * rows * 4);
  const puppets = skeletons.map((skeleton) => new Puppet(skeleton, adult));
  const first: number[] = [];
  const frameOf: { frame: number; risen: number }[] = [];
  for (const { start, count, stance } of clips) {
    first.push(frameOf.length);
    for (let k = 0; k <= count; k++) {
      const last = stance === 3 ? Math.min(k, count - 1) : k % count;
      const risen = stance === 3 ? last / (count - 1) : stance === 1 ? 1 : 0;
      frameOf.push({ frame: start + last, risen });
    }
  }
  const before = new THREE.Quaternion();
  puppets.forEach((puppet, kind) => {
    frameOf.forEach(({ frame, risen }, row) => {
      puppet.strike(asset, frame, risen);
      const line = (row * width + kind * poseColumns) * 4;
      puppet.turns.forEach((turn, bone) => {
        const at = line + bone * texelsPerBone * 4;
        const shift = puppet.shifts[bone];
        if (!shift) return;
        const above = at - width * 4;
        if (row > 0 && !first.includes(row)) {
          before.fromArray(values, above);
          if (before.dot(turn) < 0)
            turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
        }
        writeBone(values, at, turn, shift);
      });
      const spare = line + boneCount * texelsPerBone * 4;
      [puppet.places[0], puppet.places[headBone - 1]].forEach((place, k) => {
        place?.toArray(values, spare + k * 4);
      });
    });
  });
  const map = new THREE.DataTexture(
    Uint16Array.from(values, (value) => THREE.DataUtils.toHalfFloat(value)),
    width,
    rows,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  return {
    map,
    rows,
    first,
    bones: (skeleton, row) =>
      Array.from({ length: boneCount }, (_, bone) => {
        const at =
          (row * width + skeleton * poseColumns + bone * texelsPerBone) * 4;
        const [x = 0, y = 0, z = 0, w = 1, dx = 0, dy = 0, dz = 0, dw = 0] =
          values.subarray(at, at + 8);
        const shift = new THREE.Vector3(
          2 * (dx * w - dw * x + dz * y - dy * z),
          2 * (dy * w - dw * y + dx * z - dz * x),
          2 * (dz * w - dw * z + dy * x - dx * y),
        );
        return new THREE.Matrix4().compose(
          shift,
          new THREE.Quaternion(x, y, z, w),
          new THREE.Vector3(1, 1, 1),
        );
      }),
  };
}
