import type * as THREE from "three/webgpu";
import { float, fract, fwidth, mix, smoothstep, uv } from "three/tsl";

type FloatNode = THREE.Node<"float">;

const capPhase = 0.75;
const usualBlock = 2.4;

export interface KerbEndPaint {
  cap: FloatNode;
  block: FloatNode;
  phase: FloatNode;
}

export function kerbEndPaint(brush: FloatNode): KerbEndPaint {
  const past = uv(2).x.add(brush);
  const block = uv(2).y.add(brush.div(usualBlock));
  const edge = fwidth(past).max(1e-4);
  const cap = smoothstep(edge.negate(), edge, past);
  return {
    cap,
    block,
    phase: mix(fract(block.mul(0.5)), float(capPhase), cap),
  };
}
