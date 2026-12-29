import * as THREE from "three/webgpu";
import { texture } from "three/tsl";

const size = 256;
let shared: THREE.DataTexture | undefined;

function roll(x: number, y: number, salt: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

function value(x: number, y: number, cells: number, salt: number) {
  const px = (x / size) * cells;
  const py = (y / size) * cells;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const at = (dx: number, dy: number) =>
    roll((ix + dx) % cells, (iy + dy) % cells, salt);
  const tx = smooth(px - ix);
  const ty = smooth(py - iy);
  const low = at(0, 0) + (at(1, 0) - at(0, 0)) * tx;
  const high = at(0, 1) + (at(1, 1) - at(0, 1)) * tx;
  return low + (high - low) * ty;
}

function layered(x: number, y: number, cells: number, salt: number) {
  let sum = 0;
  let weight = 0;
  for (let octave = 0; octave < 4; octave++) {
    const share = 0.55 ** octave;
    sum += share * value(x, y, cells * 2 ** octave, salt + octave);
    weight += share;
  }
  return Math.min(1, Math.max(0, (sum / weight - 0.5) * 1.7 + 0.5));
}

function spots(x: number, y: number, cells: number, salt: number) {
  const px = (x / size) * cells;
  const py = (y / size) * cells;
  let best = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = Math.floor(px) + dx;
      const cy = Math.floor(py) + dy;
      const wx = (cx + cells) % cells;
      const wy = (cy + cells) % cells;
      const radius = 0.18 + 0.5 * roll(wx, wy, salt + 2) ** 2;
      const reach = Math.hypot(
        cx + 0.2 + 0.6 * roll(wx, wy, salt) - px,
        cy + 0.2 + 0.6 * roll(wx, wy, salt + 1) - py,
      );
      best = Math.max(best, 1 - reach / radius);
    }
  return best;
}

export function noiseTexels(): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      [
        layered(x, y, 4, 3),
        layered(x, y, 9, 17),
        spots(x, y, 14, 31),
        layered(x, y, 32, 53),
      ].forEach((v, channel) => {
        data[(y * size + x) * 4 + channel] = Math.round(v * 255);
      });
  return data;
}

type Read = (map: THREE.Texture, at: THREE.Node<"vec2">) => THREE.Node<"vec4">;

export function groundNoise(
  at: THREE.Node<"vec2">,
  read: Read = texture,
): THREE.Node<"vec4"> {
  if (!shared) {
    shared = new THREE.DataTexture(noiseTexels(), size, size, THREE.RGBAFormat);
    shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
    shared.minFilter = THREE.LinearMipmapLinearFilter;
    shared.magFilter = THREE.LinearFilter;
    shared.generateMipmaps = true;
    shared.anisotropy = 8;
    shared.needsUpdate = true;
  }
  return read(shared, at);
}
