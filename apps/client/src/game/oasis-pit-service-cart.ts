import { type Block, kinds, type Point } from "./oasis-pit-plan.ts";

function wheel(block: Block, u: number, w: number, side: number) {
  const radius = 0.27;
  const face = w + side * 0.095;
  const centre: Point = [u, face, radius];
  const at = (k: number, edge: number, r: number): Point => {
    const angle = (k / 12) * Math.PI * 2;
    return [u + r * Math.cos(angle), edge, radius + r * Math.sin(angle)];
  };
  for (let k = 0; k < 12; k++) {
    block.quad(
      [
        at(k, face, radius),
        at(k + 1, face, radius),
        at(k + 1, w, radius),
        at(k, w, radius),
      ],
      "doorDark",
    );
    block.quad(
      [at(k, face, radius), at(k + 1, face, radius), centre, centre],
      "doorDark",
    );
    const hub = face + side * 0.006;
    block.quad(
      [
        at(k, hub, 0.13),
        at(k + 1, hub, 0.13),
        [u, hub, radius],
        [u, hub, radius],
      ],
      "steel",
      kinds.metal,
    );
  }
}

export function serviceCart(block: Block, u: number, w: number) {
  block.box(
    [u - 1.46, u + 1.46],
    [w - 0.69, w + 0.69],
    [0.31, 0.53],
    "doorDark",
  );
  block.box([u + 0.55, u + 1.33], [w - 0.62, w + 0.62], [0.51, 0.94], "cream");
  block.box([u - 1.37, u - 0.3], [w - 0.61, w + 0.61], [0.53, 0.77], "steel");
  block.box(
    [u - 0.28, u + 0.23],
    [w - 0.57, w + 0.57],
    [0.73, 0.86],
    "doorDark",
  );
  block.box(
    [u - 0.34, u - 0.19],
    [w - 0.57, w + 0.57],
    [0.85, 1.22],
    "doorDark",
  );
  for (const side of [-1, 1]) {
    const edge = w + side * 0.61;
    for (const axle of [-0.91, 0.9]) wheel(block, u + axle, edge, side);
    block.beam(
      [u + 0.95, edge, 0.89],
      [u + 0.65, edge, 1.92],
      0.052,
      "steel",
      kinds.metal,
    );
    block.beam(
      [u - 0.44, edge, 0.72],
      [u - 0.55, edge, 1.92],
      0.052,
      "steel",
      kinds.metal,
    );
    block.box(
      [u + 1.33, u + 1.36],
      [edge - 0.09, edge + 0.09],
      [0.57, 0.7],
      "signWhite",
    );
    block.box(
      [u - 1.39, u - 1.36],
      [edge - 0.075, edge + 0.075],
      [0.59, 0.69],
      "capRed",
    );
  }
  block.box([u - 0.74, u + 0.86], [w - 0.72, w + 0.72], [1.91, 2.02], "cream");
  block.box(
    [u - 1.28, u - 0.47],
    [w - 0.48, w + 0.48],
    [0.76, 1.17],
    "plant",
    kinds.metal,
  );
  block.beam(
    [u + 0.61, w - 0.35, 0.88],
    [u + 0.29, w - 0.35, 1.24],
    0.055,
    "steel",
  );
}
