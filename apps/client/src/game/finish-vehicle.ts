import {
  float,
  fwidth,
  materialColor,
  mix,
  normalLocal,
  smoothstep,
  uv,
  vec3,
} from "three/tsl";
import type { Coat, Colour, Surface, Value } from "./finish-coat.ts";

const dust = vec3(0.3, 0.26, 0.2);
const trim = vec3(0.018, 0.018, 0.019);
const head = vec3(0.62, 0.65, 0.68);
const tail = vec3(0.3, 0.012, 0.01);

function band(v: Value, from: number, to: number) {
  const soft = fwidth(v).add(0.004);
  return smoothstep(float(from).sub(soft), float(from).add(soft), v).mul(
    smoothstep(float(to).add(soft), float(to).sub(soft), v),
  );
}

function seam(v: Value, at: number) {
  const soft = fwidth(v);
  return smoothstep(soft.add(0.007), 0, v.sub(at).abs()).mul(
    smoothstep(0.05, 0.012, soft),
  );
}

export function bodywork(m: Surface, { run }: Coat) {
  const rise = uv().x;
  const own = uv().y;
  const along = uv(1).x;
  const out = uv(1).y.abs();
  const flat = smoothstep(0.55, 0.85, normalLocal.y.abs());
  const side = band(out, 0.8, 1.2).mul(flat.oneMinus());
  const doors = seam(along, 0.86)
    .add(seam(along, -0.12))
    .add(seam(along, -0.98))
    .mul(band(rise, 0.36, 0.98))
    .mul(side);
  const handles = band(along, -0.04, 0.12)
    .add(band(along, -0.92, -0.76))
    .mul(band(rise, 0.83, 0.86))
    .mul(side);
  const lamps = band(out, 0.48, 0.84).mul(band(rise, 0.62, 0.78));
  const front = lamps.mul(band(along, 1.8, 2.4));
  const back = lamps.mul(band(along, -2.4, -1.8));
  const sill = smoothstep(0.36, 0.33, rise);
  const splash = smoothstep(0.8, 0.3, rise)
    .mul(run.mul(0.3).add(0.4))
    .add(flat.mul(0.09))
    .mul(own.mul(0.8).add(0.3))
    .clamp(0, 0.4);
  const paint = (m.colorNode ?? materialColor) as Colour;
  const coat = paint.mul(own.mul(0.34).add(0.78));
  const dusty = mix(coat, dust, splash);
  const cut = dusty.mul(doors.mul(0.62).add(handles.mul(0.5)).oneMinus());
  const lit = mix(mix(cut, head, front), tail, back);
  m.colorNode = mix(lit, trim, sill);
  m.roughnessNode = mix(
    float(0.24),
    float(0.78),
    splash.mul(1.7).add(sill),
  ).clamp(0.2, 0.8);
}
