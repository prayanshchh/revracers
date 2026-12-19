import {
  type Block,
  kinds,
  type PaintName,
  type Point,
} from "./oasis-pit-plan.ts";

export function piece(
  block: Block,
  [x, z, y]: Point,
  [a, b, c]: Point,
  coat: PaintName,
  kind = kinds.plain,
) {
  block.box(
    [x - a / 2, x + a / 2],
    [z - b / 2, z + b / 2],
    [y - c / 2, y + c / 2],
    coat,
    kind,
  );
}

function fan(block: Block, x: number, z: number, h: number) {
  piece(block, [x, z, h], [1.28, 0.58, 0.85], "plant", kinds.metal);
  piece(block, [x, z - 0.3, h], [1.14, 0.04, 0.71], "plaque");
  for (let i = -3; i <= 3; i++)
    piece(
      block,
      [x, z - 0.33, h + i * 0.09],
      [1.19, 0.046, 0.03],
      "rail",
      kinds.metal,
    );
  for (const s of [-1, 1])
    piece(block, [x + s * 0.41, z, h - 0.45], [0.09, 0.68, 0.11], "steel");
}

export function orders(
  block: Block,
  x: number,
  w: number,
  h: number,
  direction: number,
) {
  const z = w + direction * 0.08;
  piece(block, [x, z, h / 2], [0.74, 0.81, h], "sandstone", kinds.stone);
  for (const [rise, wide, height] of [
    [0.27, 0.94, 0.54],
    [0.61, 0.81, 0.13],
    [h - 1.4, 0.88, 0.135],
    [h - 1.23, 1.04, 0.2],
  ] as const)
    piece(
      block,
      [x, z, rise],
      [wide, wide, height],
      "sandstoneShade",
      kinds.stone,
    );
  for (const offset of [-0.23, 0, 0.23])
    piece(
      block,
      [x + offset, z + direction * 0.435, (h - 0.72) / 2],
      [0.074, 0.068, h - 2.02],
      "cream",
      kinds.stone,
    );
  piece(
    block,
    [x, z + direction * 0.52, 2.43],
    [0.24, 0.21, 0.67],
    "doorDark",
    kinds.metal,
  );
  piece(block, [x, z + direction * 0.615, 2.43], [0.16, 0.05, 0.48], "lamp");
}

function archBand(block: Block, x: number, z: number, half: number, h: number) {
  const point = (k: number, r: number, w: number): Point => {
    const a = (Math.PI * k) / 14;
    return [
      x + (half + r) * Math.cos(a),
      w,
      h - 1.56 + (1.03 + r) * Math.sin(a),
    ];
  };
  for (let k = 0; k < 14; k++) {
    const a = point(k, 0, z),
      b = point(k + 1, 0, z);
    block.quad([a, b, [b[0], z, h], [a[0], z, h]], "sandstone", kinds.stone);
    block.quad(
      [a, point(k, 0, z + 0.47), point(k + 1, 0, z + 0.47), b],
      "sandstoneShade",
      kinds.stone,
    );
    const r = k === 6 || k === 7 ? 0.29 : 0.18;
    block.quad(
      [
        point(k, 0, z - 0.012),
        point(k, r, z - 0.012),
        point(k + 1, r, z - 0.012),
        point(k + 1, 0, z - 0.012),
      ],
      k % 2 ? "cream" : "soffit",
      kinds.stone,
    );
  }
}

function shutters(block: Block, x: number, z: number, y: number, side: number) {
  piece(block, [x, z, y], [0.8, 0.12, 2.62], "doorDark", kinds.metal);
  for (let j = 0; j < 9; j++)
    piece(
      block,
      [x, z + side * 0.087, y - 1.11 + j * 0.27],
      [0.73, 0.09, 0.172],
      "trunk",
    );
}

function cases(block: Block, x: number, z: number) {
  for (let i = 0; i < 2; i++) {
    const u = x + i * 1.07;
    piece(block, [u, z, 0.45], [1.03, 0.65, 0.71], i ? "coreRed" : "doorDark");
    for (const s of [-1, 1]) {
      piece(
        block,
        [u, z, 0.44 + s * 0.343],
        [1.05, 0.68, 0.045],
        "rail",
        kinds.metal,
      );
      piece(
        block,
        [u + s * 0.46, z, 0.43],
        [0.05, 0.69, 0.7],
        "steel",
        kinds.metal,
      );
      piece(block, [u + s * 0.37, z, 0.083], [0.12, 0.5, 0.14], "pylon");
    }
    piece(block, [u, z, 0.48], [0.26, 0.67, 0.1], "mullion");
  }
}

function bicycle(block: Block, u: number, w: number) {
  const wheel = (x: number, k: number): Point => [
    x + 0.34 * Math.cos((k * Math.PI) / 9),
    w,
    0.374 + 0.34 * Math.sin((k * Math.PI) / 9),
  ];
  for (const x of [u - 0.57, u + 0.57]) {
    for (let k = 0; k < 18; k++) {
      block.beam(wheel(x, k), wheel(x, k + 1), 0.045, "pylon");
      if (k % 3 === 0) block.beam([x, w, 0.374], wheel(x, k), 0.013, "steel");
    }
    for (const d of [-0.19, 0.39])
      block.beam([x, w, 0.374], [u + d, w, 0.83], 0.043, "capRed");
  }
  block.beam([u - 0.18, w, 0.83], [u + 0.39, w, 0.83], 0.042, "capRed");
  block.beam([u - 0.17, w, 0.95], [u + 0.015, w, 0.045], 0.034, "steel");
  piece(block, [u - 0.17, w, 0.96], [0.23, 0.14, 0.08], "plaque");
  block.beam([u + 0.39, w, 0.83], [u + 0.35, w, 1.04], 0.037, "rail");
  piece(block, [u + 0.35, w, 1.04], [0.075, 0.51, 0.055], "plaque");
}

function marker(block: Block, u: number, w: number, side: number) {
  piece(
    block,
    [u, w - side * 0.21, 3.35],
    [0.63, 0.43, 0.4],
    "steel",
    kinds.metal,
  );
  piece(block, [u, w, 3.01], [1.02, 0.18, 1.71], "coreRed");
  for (const sign of [-1, 1])
    piece(
      block,
      [u + sign * 0.2, w + side * 0.092, 3.06],
      [0.128, 0.052, 0.75],
      "signWhite",
    );
  piece(block, [u, w + side * 0.092, 3.06], [0.413, 0.052, 0.133], "signWhite");
  piece(block, [u, w + side * 0.13, 3.87], [1.12, 0.38, 0.076], "lamp");
}

export function colonnade(
  block: Block,
  x: number,
  w: number,
  width: number,
  index: number,
) {
  const floor = 4.2;
  const u = x - width / 2;
  orders(block, u, w, floor, -1);
  archBand(block, x, w - 0.36, width / 2 - 0.32, floor - 0.14);
  for (const h of [floor, 2 * floor]) {
    piece(
      block,
      [x, w - 0.23, h - 0.135],
      [width, 0.93, 0.19],
      "sandstoneShade",
      kinds.stone,
    );
    piece(
      block,
      [x, w - 0.27, h + 0.018],
      [width, 1.08, 0.13],
      "cream",
      kinds.stone,
    );
    for (const d of [-1, 0, 1])
      piece(
        block,
        [x + d * 1.36, w + 1.48, h - 2.12],
        [0.084, 0.16, 3.49],
        "steel",
        kinds.metal,
      );
    piece(
      block,
      [x, w + 1.48, h - 1.21],
      [width - 0.55, 0.16, 0.071],
      "mullion",
    );
  }
  for (let n = -4; n <= 4; n++)
    piece(
      block,
      [x + n * 0.4, w + 0.085, floor + 0.55],
      [0.038, 0.074, 1.1],
      "doorDark",
      kinds.metal,
    );
  piece(block, [x, w + 0.077, floor + 1.11], [width, 0.13, 0.089], "trunk");
  for (const s of [-1, 1]) shutters(block, x + s * 1.57, w + 1.23, 6.22, -1);
  if (index % 4 === 0) {
    marker(block, u, w - 0.84, -1);
    fan(block, x + 0.44, w + 0.7, 9.96);
  }
  if (index % 5 === 1) bicycle(block, x, w - 0.76);
  if (index % 6 === 2) cases(block, x - 0.47, w + 0.45);
}

export function courtyard(
  block: Block,
  x: number,
  width: number,
  z: number,
  wall: number,
  index: number,
) {
  const pier = x - width / 2;
  orders(block, pier, z, 6.85, 1);
  piece(
    block,
    [x, z + 0.1, 6.48],
    [width, 1.18, 0.2],
    "sandstoneShade",
    kinds.stone,
  );
  piece(block, [x, z + 0.13, 6.72], [width, 1.46, 0.15], "cream", kinds.stone);
  doors(block, x, wall);
  piece(
    block,
    [x, z - 0.15, 4.13],
    [width - 0.91, 1.71, 0.16],
    index % 3 ? "carpet" : "pitGreen",
  );
  piece(
    block,
    [x, z + 0.66, 3.99],
    [width - 0.91, 0.102, 0.26],
    index % 3 ? "coreRed" : "pitGreen",
  );
  for (const s of [-1, 1])
    block.beam(
      [x + s * (width / 2 - 0.54), z + 0.6, 4.12],
      [x + s * (width / 2 - 0.49), z + 0.07, 5.15],
      0.041,
      "steel",
    );
  if (index % 4 === 0) marker(block, pier, z + 0.69, 1);
  if (index % 3 === 1) cases(block, x - 0.51, z - 0.58);
  if (index % 4 === 3) bicycle(block, x, z + 0.44);
  if (index % 3 === 2) {
    piece(block, [pier + 0.84, z + 0.26, 0.54], [0.61, 0.62, 1.04], "pitGreen");
    piece(block, [pier + 0.84, z + 0.26, 1.07], [0.68, 0.68, 0.084], "steel");
  }
}

function doors(block: Block, x: number, wall: number) {
  for (const lift of [0, 6.85]) {
    const h = lift ? 3.1 : 5.17;
    for (const d of [-1, 0, 1])
      piece(
        block,
        [x + d * 1.1, wall + 0.105, lift + h / 2],
        [0.085, 0.115, h],
        "steel",
        kinds.metal,
      );
    for (const y of [1.11, 2.64])
      piece(
        block,
        [x, wall + 0.11, lift + y],
        [2.26, 0.113, 0.083],
        "rail",
        kinds.metal,
      );
    for (const s of [-1, 1])
      shutters(block, x + s * 1.56, wall + 0.07, lift + 1.56, 1);
  }
  for (const s of [-1, 1])
    piece(
      block,
      [x + s * 0.091, wall + 0.21, 1.23],
      [0.047, 0.14, 0.64],
      "rail",
      kinds.metal,
    );
}

export function lounge(block: Block, x: number, z: number, n: number) {
  if (n === 7 || n === 8) return;
  piece(
    block,
    [x, z - 0.18, 0.21],
    [3.5, 0.44, 0.4],
    "sandstoneShade",
    kinds.stone,
  );
  piece(
    block,
    [x, z - 0.11, 2.93],
    [3.49, 0.26, 0.59],
    n % 2 ? "coreRed" : "trunk",
  );
  for (const side of [-1, 1]) {
    const u = x + side * 1.38;
    piece(
      block,
      [u, z - 0.19, 1.56],
      [0.27, 0.35, 2.67],
      "sandstone",
      kinds.stone,
    );
    piece(block, [u, z - 0.41, 2.01], [0.17, 0.17, 0.53], "lamp");
    for (const h of [1.74, 2.27])
      piece(block, [u, z - 0.4, h], [0.24, 0.27, 0.066], "steel");
  }
  for (let i = 0; i < 9; i++)
    piece(
      block,
      [x - 1.41 + i * 0.108, z - 0.155, 1.53],
      [0.062, 0.155, 2.36],
      "trunk",
    );
  piece(
    block,
    [x + 0.32, z - 0.54, 0.435],
    [1.91, 0.72, 0.52],
    "soffit",
    kinds.stone,
  );
  piece(block, [x + 0.32, z - 0.55, 0.71], [1.94, 0.76, 0.16], "carpet");
  for (let i = 0; i < 3; i++)
    piece(
      block,
      [x - 0.32 + i * 0.64, z - 0.28, 0.98],
      [0.59, 0.22, 0.52],
      "cream",
    );
}
