import {
  type Block,
  type Core,
  kinds,
  plan,
  type Point,
  type Span,
} from "./oasis-pit-plan.ts";
import { Vector3 } from "three";
import type { Builder } from "./training-layout.ts";

const { storeys: level } = plan;
const tiles = {
  fascia: 0,
  partner: 1,
  event: 2,
  timing: 3,
  laneBlue: 4,
  laneGreen: 5,
  clock: 6,
  speed: 7,
};
type Graphic = keyof typeof tiles;

export function graphicUv(tile: Graphic, u: number, v: number): number[] {
  const padding = 2;
  return [
    u,
    1 - ((tiles[tile] + 1) * 256 - padding - v * (256 - 2 * padding)) / 2048,
  ];
}

export function graphicFace(
  mesh: Builder,
  corners: [Point, Point, Point, Point],
  tile: Graphic,
  end = 1,
) {
  const a = new Vector3(...corners[0]);
  const normal = new Vector3(...corners[1])
    .sub(a)
    .cross(new Vector3(...corners[3]).sub(a))
    .normalize()
    .toArray();
  const uv = [
    [0, 0],
    [end, 0],
    [end, 1],
    [0, 1],
  ] as const;
  const first = mesh.count;
  corners.forEach((p, k) => {
    const [u, v] = uv[k] ?? [0, 0];
    mesh.vertex(p, normal, [graphicUv(tile, u, v)]);
  });
  mesh.quad(first, first + 1, first + 2, first + 3);
}

function print(
  block: Block,
  [u0, u1]: [number, number],
  [h0, h1]: [number, number],
  w: number,
  tile: Graphic,
) {
  graphicFace(
    block.mesh,
    [
      block.at(u1, w, h0),
      block.at(u0, w, h0),
      block.at(u0, w, h1),
      block.at(u1, w, h1),
    ],
    tile,
  );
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

export function eventPrint(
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
