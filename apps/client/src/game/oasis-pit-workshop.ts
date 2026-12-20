import { teamFinish } from "./oasis-pit-kit.ts";
import { piece } from "./oasis-pit-loggia.ts";
import { type Block, kinds, type Point } from "./oasis-pit-plan.ts";
import { graphicFace } from "./oasis-pit-signs.ts";
import { box } from "./training-layout.ts";

function team(block: Block, bay: number, [u, w, h]: Point, [a, b, c]: Point) {
  box(
    block.mesh,
    block.at(u, w, h),
    [a / 2, c / 2, b / 2],
    block.axes(),
    teamFinish(bay, 0.49),
  );
}

function workstation(
  block: Block,
  signs: Block,
  x: number,
  w: number,
  h: number,
  width: number,
) {
  piece(block, [x, w, h], [width + 0.1, 0.146, width * 0.348 + 0.1], "pylon");
  const p = (s: number, t: number) =>
    block.at(x + s * width * 0.5, w - 0.076, h + t * width * 0.174);
  graphicFace(signs.mesh, [p(1, -1), p(-1, -1), p(-1, 1), p(1, 1)], "timing");
}

function cabinet(block: Block, bay: number, x: number, w: number) {
  for (const side of [-1, 1])
    piece(block, [x + side * 0.614, w, 0.132], [0.12, 0.56, 0.23], "pylon");
  piece(block, [x, w, 0.65], [1.54, 0.75, 0.96], "doorDark");
  team(block, bay, [x, w, 1.14], [1.61, 0.792, 0.075]);
  for (let row = 0; row < 6; row++) {
    const y = 0.267 + row * 0.148;
    piece(block, [x, w - 0.39, y], [1.48, 0.033, 0.13], "plaque", kinds.metal);
    piece(
      block,
      [x, w - 0.422, y + 0.042],
      [1.21, 0.052, 0.023],
      "rail",
      kinds.metal,
    );
  }
  for (const d of [-0.47, -0.11, 0.25]) {
    piece(block, [x + d, w, 1.23], [0.28, 0.34, 0.12], "steel");
    piece(block, [x + d, w, 1.31], [0.26, 0.32, 0.073], "boxLine");
  }
}

function hose(block: Block, from: Point, to: Point, slack: number) {
  const at = (t: number): Point => [
    from[0] + t * (to[0] - from[0]) + Math.sin(t * Math.PI) * 0.13,
    from[1] + t * (to[1] - from[1]),
    from[2] + t * (to[2] - from[2]) - 4 * t * (1 - t) * slack,
  ];
  for (let i = 0; i < 8; i++)
    block.beam(at(i / 8), at((i + 1) / 8), 0.037, "pylon");
}

function portal(block: Block, signs: Block, x: number, bay: number) {
  for (const sign of [-1, 1]) {
    const u = x + sign * 2.66;
    piece(block, [u, 6.12, 3.58], [0.25, 6.48, 0.31], "rail", kinds.metal);
    piece(block, [u, 6.12, 3.405], [0.21, 6.32, 0.06], "lamp");
    for (const w of [3.13, 8.95]) {
      piece(block, [u, w, 4.9], [0.1, 0.11, 2.93], "steel", kinds.metal);
      block.beam([u, w, 4.66], [u - sign * 0.91, w, 3.72], 0.096, "steel");
    }
    const a = x + sign * 1.41;
    hose(block, [u, 3.13, 3.67], [a, 5.22, 3.43], 0.59);
    hose(block, [u, 8.98, 3.67], [u, 6.21, 3.57], 0.71);
    piece(block, [a, 5.22, 3.44], [0.13, 0.16, 0.48], "rail");
    workstation(block, signs, a, 5.22, 2.87, 2.07);
  }
  for (const w of [3.13, 5.22, 8.95]) {
    piece(block, [x, w, 3.68], [5.77, 0.24, 0.24], "doorDark");
    team(block, bay, [x, w - 0.122, 3.71], [5.65, 0.05, 0.14]);
    piece(block, [x, w, 3.534], [5.67, 0.205, 0.063], "lamp");
  }
  for (let i = -1; i <= 1; i++)
    workstation(block, signs, x + i * 1.15, 10.46, 1.3, 0.98);
}

function blanket(block: Block, x: number, z: number, y: number, bay: number) {
  block.drum([x, z], [y, y + 0.37], [0.366, 0.366], "pylon");
  block.drum(
    [x, z],
    [y + 0.33, y + 0.38],
    [0.381, 0.335],
    bay % 2 ? "capRed" : "boxLine",
  );
  block.drum([x, z], [y + 0.38, y + 0.386], [0.335, 0.01], "plaque");
  piece(block, [x, z - 0.361, y + 0.21], [0.208, 0.031, 0.106], "white");
}

function wheelStation(block: Block, x: number, z: number, bay: number) {
  piece(block, [x, z, 0.14], [1.8, 0.93, 0.16], "steel", kinds.metal);
  for (const s of [-1, 1]) {
    const u = x + s * 0.84;
    piece(block, [u, z, 0.077], [0.087, 0.76, 0.15], "pylon");
    piece(block, [u, z, 1.07], [0.062, 0.84, 1.88], "doorDark");
    for (let j = 0; j < 4; j++)
      blanket(block, x + s * 0.39, z, 0.22 + j * 0.4, bay + j);
  }
  team(block, bay, [x, z, 1.94], [1.84, 0.93, 0.23]);
  piece(block, [x, z - 0.456, 1.84], [1.62, 0.082, 0.065], "lamp");
}

function extinguisher(block: Block, x: number, z: number) {
  block.drum([x, z], [0.025, 0.68], [0.139, 0.139], "capRed");
  block.drum([x, z], [0.674, 0.76], [0.139, 0.044], "capRed");
  block.drum([x, z], [0.31, 0.53], [0.142, 0.142], "white");
  piece(block, [x, z, 0.797], [0.23, 0.076, 0.082], "pylon");
  hose(block, [x, z, 0.79], [x + 0.17, z, 0.33], 0.05);
}

function service(block: Block, x: number, bay: number) {
  const z = -1.14;
  cabinet(block, bay, x, z);
  extinguisher(block, x - 1.03, z);
  for (const a of [-0.47, 0.44]) {
    piece(block, [x + a, z - 0.19, 1.44], [0.09, 0.11, 0.327], "pylon");
    piece(
      block,
      [x + a, z - 0.19, 1.64],
      [0.13, 0.43, 0.159],
      "steel",
      kinds.metal,
    );
    team(block, bay, [x + a, z - 0.19, 1.646], [0.141, 0.21, 0.17]);
    hose(block, [x + a, z, 1.62], [x + a * 2.34, z + 0.96, 0.063], 0.3);
  }
  const u = x + 1.33;
  piece(block, [u, z, 0.127], [0.42, 1.76, 0.168], "doorDark");
  piece(block, [u, z - 0.84, 0.235], [0.64, 0.106, 0.15], "steel", kinds.metal);
  block.beam([u, z + 0.48, 0.18], [u, z + 0.89, 1.45], 0.078, "capRed");
  piece(block, [u, z + 0.88, 1.46], [0.61, 0.091, 0.085], "pylon");
  for (const l of [-1, 1]) {
    piece(
      block,
      [u + l * 0.22, z + 0.42, 0.137],
      [0.09, 0.23, 0.235],
      "plaque",
    );
    block.beam(
      [u, z + 0.46, 0.133],
      [u + l * 0.21, z - 0.742, 0.192],
      0.051,
      "boxLine",
    );
  }
  piece(block, [x, -1.82, 0.046], [3.54, 0.25, 0.066], "pylon");
  piece(block, [x, -1.82, 0.086], [3.54, 0.11, 0.023], "boxLine");
}

export function workshop(block: Block, signs: Block, u: number, bay: number) {
  portal(block, signs, u, bay);
  for (const s of [-1, 1]) {
    const x = u + s * 3.51;
    wheelStation(block, x, 8.31, bay);
    cabinet(block, bay, x, 10.82);
    piece(block, [x + s * 1.07, 8.81, 1.45], [0.107, 4.28, 2.83], "white");
    team(block, bay, [x + s * 1.07, 8.81, 2.71], [0.134, 4.29, 0.13]);
    for (const z of [0.94, 4.89, 8.02]) {
      piece(block, [u + s * 4.17, z, 3.07], [1.49, 0.215, 0.206], "doorDark");
      piece(block, [u + s * 4.17, z, 2.95], [1.46, 0.211, 0.05], "lamp");
      piece(block, [u + s * 4.17, z, 4.74], [0.052, 0.056, 3.19], "steel");
    }
    team(block, bay, [u + s * 1.87, 5.46, 0.033], [0.157, 8.64, 0.017]);
    piece(block, [u + s * 1.71, 5.46, 0.035], [0.055, 8.64, 0.02], "white");
    piece(block, [u + s * 0.778, 5.6, 0.069], [0.17, 3.15, 0.113], "steel");
  }
  const desk = u - 2.85;
  piece(block, [desk, 7.54, 1.31], [0.112, 0.146, 2.54], "steel", kinds.metal);
  piece(block, [desk, 7.51, 0.135], [0.74, 0.54, 0.18], "plaque");
  workstation(block, signs, desk, 7.45, 2.426, 1.49);
  team(block, bay, [desk, 7.46, 2.046], [1.57, 0.162, 0.16]);
  for (const s of [-1, 1]) {
    piece(block, [u + s * 4.32, 6.69, 1.37], [0.61, 0.082, 2.63], "doorDark");
    team(block, bay, [u + s * 4.32, 6.62, 1.93], [0.64, 0.074, 1.07]);
  }
  service(block, u + 1.98, bay);
  wheelStation(block, u - 2.66, -1.1, bay);
  team(block, bay, [u, 9.74, 0.032], [3.77, 0.12, 0.016]);
}
