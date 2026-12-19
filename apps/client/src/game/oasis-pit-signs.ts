import {
  type Block,
  type Core,
  kinds,
  plan,
  type Span,
} from "./oasis-pit-plan.ts";

const { storeys: level } = plan;
const tiles = { fascia: 0, partner: 1, event: 2, timing: 3 };

function print(
  block: Block,
  [u0, u1]: [number, number],
  [h0, h1]: [number, number],
  w: number,
  tile: keyof typeof tiles,
) {
  const first = block.mesh.count;
  const v0 = 1 - (tiles[tile] + 1) / 4 + 2 / 1024;
  const v1 = 1 - tiles[tile] / 4 - 2 / 1024;
  const normal = [-block.inward[0], 0, -block.inward[1]];
  for (const [u, h, x, y] of [
    [u1, h0, 0, v0],
    [u0, h0, 1, v0],
    [u0, h1, 1, v1],
    [u1, h1, 0, v1],
  ] as const)
    block.mesh.vertex(block.at(u, w, h), normal, [[x, y]]);
  block.mesh.quad(first, first + 1, first + 2, first + 3);
}

export function fasciaPrint(sign: Block, { u0, u1 }: Span) {
  const count = Math.max(1, Math.round((u1 - u0) / 5.7));
  const tile = (u1 - u0) / count;
  for (let i = 0; i < count; i++)
    print(
      sign,
      [u0 + i * tile, u0 + (i + 1) * tile],
      [level.cap + 0.23, level.fascia - 0.15],
      -0.29,
      "fascia",
    );
}

export function podiumPrint(
  signs: Block,
  span: [number, number],
  height: [number, number],
  face: number,
) {
  print(signs, span, height, face, "event");
}

export function coreSigns(
  block: Block,
  signs: Block,
  core: Core,
  index: number,
) {
  const centre = (core.u0 + core.u1) / 2;
  if (index % 3 !== 1 || core.end) {
    const span: [number, number] = [core.u0 + 0.54, core.u1 - 0.54];
    const height: [number, number] = [level.fascia + 0.25, level.core - 0.8];
    block.box(span, [-0.63, -0.49], height, "steel", kinds.metal);
    print(signs, span, height, -0.64, "partner");
  }
  if (core.end) return;

  const span: [number, number] = [centre - 4.4, centre + 4.4];
  const base = level.core + 0.55;
  const top = base + 4.3;
  block.box(span, [0.52, 0.91], [base, top], "doorDark");
  print(
    signs,
    [span[0] + 0.08, span[1] - 0.08],
    [base + 0.08, top - 0.08],
    0.5,
    index % 2 === 0 ? "event" : "timing",
  );
  for (const u of [centre - 2.9, centre + 2.9]) {
    block.beam(
      [u, 0.78, base + 1.5],
      [u, 0.78, level.core],
      0.13,
      "steel",
      kinds.metal,
    );
    block.beam(
      [u, 0.9, top - 0.24],
      [u, 4.2, level.core],
      0.11,
      "steel",
      kinds.metal,
    );
  }
}
