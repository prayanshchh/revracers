import type * as THREE from "three/webgpu";
import { float, floor, fract, fwidth, smoothstep, step, vec2 } from "three/tsl";

type FloatNode = THREE.Node<"float">;

const middle = 0.56;
const reachAcross = 0.29;
const reachAlong = 0.16;

function disc(x: FloatNode, y: FloatNode, size: number): FloatNode {
  return vec2(x, y).length().sub(size);
}

function heart(side: FloatNode, up: FloatNode): FloatNode {
  const lobes = disc(side.sub(0.45), up.sub(0.35), 0.53);
  const point = side.sub(up.add(1).mul(0.73)).max(up.sub(0.35));
  return lobes.min(point);
}

function stem(side: FloatNode, up: FloatNode): FloatNode {
  const foot = up.negate().sub(0.4).max(0).mul(0.45);
  return side.sub(foot.add(0.09)).max(up.add(0.2)).max(up.negate().sub(1));
}

function spade(side: FloatNode, up: FloatNode): FloatNode {
  return heart(side, up.sub(0.15).div(-0.85)).min(stem(side, up));
}

function club(side: FloatNode, up: FloatNode): FloatNode {
  return disc(side, up.sub(0.5), 0.44)
    .min(disc(side.sub(0.48), up.add(0.14), 0.44))
    .min(stem(side, up));
}

export function cardSuit(across: FloatNode, block: FloatNode) {
  const side = fract(block).sub(0.5).div(reachAlong).abs();
  const up = across.sub(middle).div(reachAcross);
  const turn = fract(floor(block).mul(0.25));
  const second = step(0.5, turn);
  const onWhite = step(0.5, fract(turn.mul(2)));
  const red = second.mix(heart(side, up), side.add(up.abs()).sub(1));
  const black = second.mix(club(side, up), spade(side, up));
  const inside = onWhite.mix(red, black);
  const soft = fwidth(up).add(fwidth(side)).max(1e-3);
  return {
    onWhite,
    shape: float(1).sub(smoothstep(soft.negate(), soft, inside)),
  };
}
