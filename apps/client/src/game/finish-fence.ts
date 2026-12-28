import {
  float,
  fract,
  fwidth,
  materialColor,
  mix,
  mx_noise_float,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import {
  type Coat,
  type Colour,
  type Surface,
  type Value,
  emission,
} from "./finish-coat.ts";
import { coverMirrorMask } from "./mirror-mask.ts";
import { screenBump } from "./track-surface.ts";
import { swept, weave } from "./nearby-blur.ts";
import { cageCell } from "./cage-fence.ts";

const wire = 0.0056;
const farWire = 2.1;
const [cellWide = 1, cellTall = 1] = cageCell;
const steepness = Math.hypot(1 / cellWide, 1 / cellTall);
const halfWire = (wire / 2) * steepness;
export const rustTone = vec3(0.24, 0.105, 0.045);

function strand(cells: Value) {
  const away = fract(cells).sub(0.5);
  const still = fwidth(cells).mul(0.75).clamp(0.0001, 1);
  const step = weave(
    () => fwidth(cells).add(swept(cells)).mul(0.75).clamp(0.0001, 1),
    () => still,
  );
  const half = mix(
    float(halfWire),
    float(halfWire * farWire),
    smoothstep(0.12, 0.8, still),
  );
  const reach = step.mul(0.5);
  const near = away.abs();
  const share = near
    .add(reach)
    .min(half)
    .sub(near.sub(reach).max(half.negate()))
    .div(step)
    .clamp(0, 1);
  return { away, share, step };
}

export function meshWire(m: Surface, { run }: Coat) {
  const cell = uv();
  const edge = uv(1).x;
  const rise = uv(1).y;
  const tone = uv(2).x;
  const rust = uv(2).y;
  const a = strand(cell.x.add(cell.y));
  const b = strand(cell.x.sub(cell.y));
  const close = smoothstep(0.16, 0.035, a.step.max(b.step));
  const node = vec2(a.away, b.away).length();
  const knot = smoothstep(halfWire * 2.5, halfWire * 1.7, node).mul(close);
  const lace = smoothstep(0.02, 0.008, edge.sub(0.035).abs())
    .mul(smoothstep(0.45, 0.75, fract(rise.mul(6.5))))
    .mul(smoothstep(0.03, 0.008, fwidth(edge)));
  const cover = float(1).sub(
    a.share.oneMinus().mul(b.share.oneMinus()).mul(knot.oneMinus()),
  );
  m.alphaTest = 0;
  m.opacityNode = cover.max(lace).clamp(0, 1);
  coverMirrorMask(m);
  const round = a.away.abs().min(b.away.abs()).div(halfWire).clamp(0, 1);
  const twist = float(1)
    .sub(round.mul(0.34))
    .sub(knot.mul(0.28))
    .add(lace.mul(0.2));
  const zinc = tone
    .mul(run.mul(0.34).add(1))
    .mul(mix(float(0.94), twist, close))
    .mul(smoothstep(-0.1, 0.35, rise).mul(0.22).add(0.78));
  const bitten = rust
    .mul(smoothstep(0.3, 0.02, rise.min(edge.mul(2.4))).add(knot.mul(0.2)))
    .clamp(0, 0.75);
  const base = (m.colorNode ?? materialColor) as Colour;
  m.colorNode = mix(base.mul(zinc), rustTone.mul(zinc), bitten);
  m.roughness = 0.52;
  if (m.emissiveNode) m.emissiveNode = emission(m).mul(zinc);
}

export function fenceSteel(m: Surface, { grit, run }: Coat) {
  const foot = uv().x;
  const left = uv().y;
  const tone = uv(1).x;
  const rust = uv(1).y;
  const grain = mx_noise_float(vec2(foot.mul(9), tone.mul(97).add(run.mul(3))));
  const close = smoothstep(0.05, 0.008, fwidth(foot.add(left)));
  const ends = smoothstep(0.34, 0.01, foot.add(grain.mul(0.13)))
    .max(smoothstep(0.1, 0.005, left.add(grain.mul(0.06))))
    .max(smoothstep(0.28, 0.75, grain).mul(0.16));
  const eaten = ends.mul(rust).mul(1.5).clamp(0, 0.85);
  const weld = smoothstep(0.014, 0.004, left.sub(0.02).abs()).mul(close);
  const spangle = grit.mul(0.5).mul(close).add(run.mul(0.42));
  const splash = smoothstep(0.45, 0, foot).mul(0.2);
  const zinc = tone.mul(spangle.add(1)).sub(weld.mul(0.2)).sub(splash);
  const base = (m.colorNode ?? materialColor) as Colour;
  m.colorNode = mix(base.mul(zinc), rustTone.mul(spangle.add(1)), eaten);
  m.roughnessNode = spangle.mul(0.3).add(0.56).add(eaten.mul(0.3));
  m.metalness = 0.22;
  m.normalNode = screenBump(weld.mul(0.004).add(grit.mul(0.0025)), 1);
  if (m.emissiveNode)
    m.emissiveNode = emission(m).mul(zinc).mul(eaten.mul(0.6).oneMinus());
}
