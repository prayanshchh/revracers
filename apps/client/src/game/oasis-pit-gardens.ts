import { type Block, kinds, type Point } from "./oasis-pit-plan.ts";
import { piece } from "./oasis-pit-loggia.ts";

function seed(n: number) {
  const v = Math.sin(n * 84.632 + 12.16) * 4397.2;
  return v - Math.floor(v);
}

function spray(
  block: Block,
  [u, w, h]: Point,
  angle: number,
  high: number,
  size: number,
  tone: number,
) {
  const x = Math.cos(angle),
    z = Math.sin(angle);
  const first = block.mesh.count;
  for (const t of [0, 0.54, 1]) {
    const bend = t * t * size * 0.36;
    for (const s of [-1, 1]) {
      const v = size * (0.37 + 0.13 * t) * s;
      block.mesh.vertex(
        block.at(u + x * v - z * bend, w + z * v + x * bend, h + t * high),
        [
          block.along[0] * z - block.inward[0] * x,
          0.46,
          block.along[1] * z - block.inward[1] * x,
        ],
        [
          [s > 0 ? 1 : 0, t],
          [2, tone],
        ],
      );
    }
  }
  block.mesh.grid(3, 2, first);
}

export function border(
  block: Block,
  leaf: Block,
  span: [number, number],
  z: number,
) {
  const [lo, hi] = span;
  const centre = (lo + hi) / 2;
  const width = hi - lo;
  piece(
    block,
    [centre, z, 0.28],
    [width, 1.65, 0.24],
    "sandstoneShade",
    kinds.stone,
  );
  piece(block, [centre, z, 0.41], [width - 0.13, 1.51, 0.05], "trunk");
  for (const side of [-1, 1]) {
    piece(
      block,
      [centre, z + side * 0.803, 0.42],
      [width, 0.126, 0.138],
      "cream",
      kinds.stone,
    );
    piece(
      block,
      [centre + side * (width / 2 - 0.05), z, 0.42],
      [0.124, 1.49, 0.138],
      "cream",
      kinds.stone,
    );
  }
  for (let x = lo + 0.41; x < hi - 0.2; x += 0.47) {
    const i = x * 1.33 + z;
    const top = 0.61 + 0.52 * seed(i) + 0.22 * Math.sin(x * 3.7);
    for (let n = 0; n < 7; n++) {
      const a = n * 2.4 + seed(x) * 4;
      const shift = n < 4 ? 0.39 : 0.19;
      spray(
        leaf,
        [x + Math.cos(a) * 0.2, z + shift * Math.sin(a), 0.37],
        a,
        top * (0.74 + 0.31 * seed(i + n)),
        0.93 + 0.37 * seed(i * n),
        seed(i + 2.31 * n),
      );
    }
  }
}

export function crown(block: Block, u: number, w: number, h: number) {
  for (let j = 0; j < 6; j++) {
    for (let i = 0; i < 9; i++) {
      const a = ((i + j * 0.5) * Math.PI * 2) / 9;
      const y = h - 1.25 + j * 0.24;
      const p = (da: number, r: number, dy: number): Point => [
        u + r * Math.cos(a + da),
        w + r * Math.sin(a + da),
        y + dy,
      ];
      block.quad(
        [
          p(0, 0.24, -0.26),
          p(-0.37, 0.32, 0.06),
          p(0, 0.44, 0.29),
          p(0.37, 0.32, 0.06),
        ],
        i % 3 ? "trunk" : "sandstoneShade",
        kinds.bark,
      );
    }
  }
}

export function drains(
  floor: Block,
  first: number,
  last: number,
  edge: number,
) {
  const span: [number, number] = [first, last];
  floor.box(
    span,
    [edge - 0.13, edge + 0.13],
    [0.027, 0.072],
    "plaque",
    kinds.metal,
  );
  for (const k of [-1, 1]) {
    const z = edge + k * 0.117;
    floor.box(
      span,
      [z - 0.014, z + 0.014],
      [0.045, 0.078],
      "rail",
      kinds.metal,
    );
    floor.box(
      span,
      [edge + 0.47 * k - 0.06, edge + 0.47 * k + 0.06],
      [0.034, 0.044],
      "sandstoneShade",
      kinds.stone,
    );
  }
  for (let u = first; u < last - 0.1; u += 0.92) {
    piece(
      floor,
      [u, edge + 0.27, 0.078],
      [0.91, 0.25, 0.104],
      seed(u) < 0.28 ? "sandstoneShade" : "sandstone",
      kinds.stone,
    );
    piece(floor, [u, edge, 0.079], [0.03, 0.24, 0.02], "rail", kinds.metal);
  }
}
