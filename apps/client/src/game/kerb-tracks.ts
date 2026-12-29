import * as THREE from "three/webgpu";
import { floor, fract, smoothstep, uniform, vec2 } from "three/tsl";
import { groundNoise } from "./ground-noise.ts";
import { smearedTexture } from "./nearby-blur.ts";
import type { KerbTrace } from "./kerb-shape.ts";

type Share = THREE.Node<"float">;
type Sample = (at: THREE.Node<"vec2">) => THREE.Node<"vec4">;

interface Wheel {
  centre: number;
  half: number;
  dark: number;
  least: number;
}

const wheels: Wheel[] = [
  { centre: 0.13, half: 0.07, dark: 0.85, least: 0.3 },
  { centre: 0.27, half: 0.1, dark: 0.85, least: 0.7 },
  { centre: 0.4, half: 0.05, dark: 0.9, least: 0.45 },
  { centre: 0.57, half: 0.08, dark: 0.55, least: 0 },
  { centre: 0.74, half: 0.04, dark: 0.45, least: 0 },
];
const strayLane = 1.4;
const endFade = 6;
const leftAtEnds = 0.4;
const shortKerb = 0.34;
const usualWidth = 1.5;

export function kerbSpan(trace: KerbTrace | undefined): {
  from: number;
  to: number;
  fade: number;
  width: number;
} {
  const first = trace?.rows[0]?.along ?? 0;
  const last = trace?.rows.at(-1)?.along ?? 0;
  const from = Math.min(first, last);
  const to = Math.max(first, last);
  return {
    from,
    to,
    fade: Math.max(0.5, Math.min(endFade, (to - from) * shortKerb)),
    width: Math.max(
      ...(trace?.rows ?? []).map((row) => row.inner.distanceTo(row.outer)),
      0,
    ),
  };
}

const span = uniform(new THREE.Vector4());
span.onObjectUpdate(({ object }) => {
  if (!(object instanceof THREE.Mesh)) return;
  const { userData } = object.geometry as THREE.BufferGeometry;
  const { from, to, fade, width } = kerbSpan(
    userData["kerb"] as KerbTrace | undefined,
  );
  span.value.set(from, to, fade, width / usualWidth);
});

export function acrossUsualKerb(across: Share): Share {
  return across.mul(span.w);
}

export function awayFromEnds(metres: Share): Share {
  const reach = metres.sub(span.x).min(span.y.sub(metres));
  return smoothstep(0, span.z, reach)
    .mul(1 - leftAtEnds)
    .add(leftAtEnds);
}

const smearedGround: Sample = (at) => groundNoise(at, smearedTexture);

function brushed(across: Share, metres: Share, sample: Sample): Share {
  const strands = sample(vec2(across.mul(1.9), metres.div(11)));
  const long = sample(vec2(across.mul(6.3), metres.div(7.7)));
  const gritty = sample(vec2(across.mul(2.9), metres.div(1.3)));
  return smoothstep(
    0.34,
    0.56,
    strands.a.mul(0.5).add(long.a.mul(0.32)).add(gritty.g.mul(0.18)),
  );
}

export function wheelTracks(across: Share, metres: Share): Share {
  const streaks = brushed(across, metres, smearedGround);
  return wheels
    .map(({ centre, half, dark, least }, i) => {
      const drift = groundNoise(
        vec2(metres.div(58), i * 0.217 + 0.09),
        smearedTexture,
      );
      const off = across.sub(drift.r.sub(0.5).mul(0.24).add(centre)).abs();
      return smoothstep(half, half * 0.62, off)
        .mul(smoothstep(0.27, 0.47, drift.g).max(least))
        .mul(dark);
    })
    .reduce((dark, track) => dark.max(track))
    .mul(streaks.mul(0.82).add(0.18));
}

export function strayTracks(
  lateral: Share,
  along: Share,
  sample: Sample,
): Share {
  const lane = lateral.div(strayLane);
  const drift = sample(vec2(along.div(71), floor(lane).mul(0.217).add(0.13)));
  const off = fract(lane)
    .sub(0.5)
    .sub(drift.r.sub(0.5).mul(0.5))
    .abs()
    .mul(strayLane);
  return smoothstep(0.15, 0.06, off)
    .mul(smoothstep(0.27, 0.38, drift.a))
    .mul(brushed(lateral.div(1.5), along, sample).mul(0.7).add(0.3));
}
