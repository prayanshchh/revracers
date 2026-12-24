import * as THREE from "three/webgpu";
import { float, renderGroup, texture, uniform, vec2, vec4 } from "three/tsl";
import { seeded } from "./random.ts";

type Octaves = readonly (readonly [cells: number, weight: number])[];

const tilePixels = 256;
const bending: Octaves = [
  [3, 1],
  [6, 0.4],
  [12, 0.12],
];
const thinning: Octaves = [
  [3, 1],
  [6, 0.62],
  [12, 0.45],
  [24, 0.34],
  [48, 0.27],
];
const tileOctaves = [bending, bending, thinning, thinning];
const spread = 3;
const wideTiles = 0.64;
const wideBeat = 720;
const wideCreep = 3300;
const fineTiles = 2.7;
const fineBeat = 240;
const fineCreep = 1100;
const leanBeat = 1800;

export interface CloudPace {
  drift: number;
  second: number;
  veil: number;
  lean: number;
}

export interface Living {
  wide: THREE.Node<"vec4">;
  fine: THREE.Node<"vec4">;
}

interface Step {
  low: number;
  high: number;
  share: number;
}

function addLattice(
  field: Float32Array,
  cells: number,
  weight: number,
  random: () => number,
): void {
  const corners = Float32Array.from({ length: cells * cells }, random);
  const steps = Array.from({ length: tilePixels }, (_, pixel): Step => {
    const at = (pixel / tilePixels) * cells;
    const low = Math.floor(at);
    return {
      low,
      high: (low + 1) % cells,
      share: THREE.MathUtils.smootherstep(at - low, 0, 1),
    };
  });
  const lines = Array.from({ length: cells }, (_, line) => {
    const row = corners.subarray(line * cells, (line + 1) * cells);
    return Float32Array.from(steps, ({ low, high, share }) => {
      const from = row[low] ?? 0;
      return from + ((row[high] ?? 0) - from) * share;
    });
  });
  steps.forEach(({ low, high, share }, y) => {
    const top = lines[low];
    const bottom = lines[high];
    if (!top || !bottom) return;
    const row = field.subarray(y * tilePixels, (y + 1) * tilePixels);
    for (let x = 0; x < tilePixels; x++) {
      const from = top[x] ?? 0;
      const value = Math.fround(from + ((bottom[x] ?? 0) - from) * share);
      row[x] = (row[x] ?? 0) + (value - 0.5) * weight;
    }
  });
}

function layered(octaves: Octaves, random: () => number): Float32Array {
  const field = new Float32Array(tilePixels * tilePixels);
  for (const [cells, weight] of octaves)
    addLattice(field, cells, weight, random);
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < field.length; i++) {
    const value = field[i] ?? 0;
    sum += value;
    squares += value * value;
  }
  const mean = sum / field.length;
  const scale = 1 / (spread * Math.sqrt(squares / field.length - mean * mean));
  for (let i = 0; i < field.length; i++)
    field[i] = ((field[i] ?? 0) - mean) * scale;
  return field;
}

function lifeMap(): THREE.DataTexture {
  const random = seeded(20261223);
  const data = new Uint8Array(tilePixels * tilePixels * tileOctaves.length);
  tileOctaves.forEach((octaves, channel) => {
    const field = layered(octaves, random);
    for (let i = 0; i < field.length; i++) {
      const level = Math.min(1, Math.max(0, (field[i] ?? 0) * 0.5 + 0.5));
      data[i * tileOctaves.length + channel] = Math.round(level * 255);
    }
  });
  const map = new THREE.DataTexture(data, tilePixels, tilePixels);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export class CloudLife {
  readonly turns = uniform(new THREE.Vector4()).setGroup(renderGroup);
  readonly spin = uniform(new THREE.Vector2(1, 0)).setGroup(renderGroup);
  readonly beat = uniform(new THREE.Vector4(1, 0, 1, 0)).setGroup(renderGroup);
  readonly creep = uniform(new THREE.Vector2()).setGroup(renderGroup);
  private readonly map = lifeMap();

  constructor(private readonly pace: CloudPace) {}

  show(time: number): void {
    const { drift, second, veil, lean } = this.pace;
    const angle = (seconds: number) => (2 * Math.PI * time) / seconds;
    this.turns.value.set(
      (time * drift) % 1,
      (time * second) % 1,
      (time * veil) % 1,
      lean * Math.sin(angle(leanBeat)),
    );
    this.spin.value.set(Math.cos(angle(1 / drift)), Math.sin(angle(1 / drift)));
    this.beat.value.set(
      Math.cos(angle(wideBeat)),
      Math.sin(angle(wideBeat)),
      Math.cos(angle(fineBeat)),
      Math.sin(angle(fineBeat)),
    );
    this.creep.value.set((time / wideCreep) % 1, (time / fineCreep) % 1);
  }

  read(place: THREE.Node<"vec2">): Living {
    const { beat, creep, spin } = this;
    const at = vec2(
      place.x.mul(spin.x).add(place.y.mul(spin.y)),
      place.y.mul(spin.x).sub(place.x.mul(spin.y)),
    ).toVar();
    return {
      wide: this.field(at.mul(wideTiles).add(vec2(0, creep.x)), beat.xy),
      fine: this.field(at.mul(fineTiles).add(vec2(0, creep.y)), beat.zw),
    };
  }

  carried(offset: THREE.Node<"vec2">): THREE.Node<"vec2"> {
    const { spin } = this;
    return vec2(
      offset.x.mul(spin.x).sub(offset.y.mul(spin.y)),
      offset.y.mul(spin.x).add(offset.x.mul(spin.y)),
    );
  }

  private field(
    at: THREE.Node<"vec2">,
    beat: THREE.Node<"vec2">,
  ): THREE.Node<"vec4"> {
    const seen = texture(this.map, at).level(float(0)).mul(2).sub(1).toVar();
    return vec4(
      seen.x.mul(beat.x).add(seen.y.mul(beat.y)),
      seen.y.mul(beat.x).sub(seen.x.mul(beat.y)),
      seen.z.mul(beat.x).add(seen.w.mul(beat.y)),
      seen.w.mul(beat.x).sub(seen.z.mul(beat.y)),
    );
  }
}
