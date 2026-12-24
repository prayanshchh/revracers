import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  mix,
  normalLocal,
  positionLocal,
  uv,
  vec2,
} from "three/tsl";
import { kinds } from "./desert-lookout-kit.ts";
import {
  banded,
  floodwash,
  gleaming,
  only,
  paved,
  sheeted,
} from "./desert-lookout-finish.ts";
import { weatherAt } from "./facade-life.ts";
import { dampness } from "./finish-coat.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";

function rained() {
  return dampness.mul(normalLocal.y.mul(0.5).add(0.5)).toVar();
}

export function paddockFinish(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout paddock";
  const tint = attribute<"vec3">("tint", "vec3");
  const kind = uv(1).x;
  const at = uv();
  const paving = only(kind, kinds.paving);
  const lit = only(kind, kinds.lit);
  const wet = rained();
  const face = mix(
    mix(sheeted(tint, kind, at), banded(at).mul(tint), only(kind, kinds.slab)),
    paved(at, tint, paving),
    paving,
  )
    .mul(wet.mul(0.36).oneMinus())
    .mul(lit.mul(0.55).mul(cityGlow).oneMinus())
    .toVar();
  material.colorNode = face;
  material.roughnessNode = mix(
    float(0.74).sub(paving.mul(0.2)),
    float(0.24),
    wet,
  );
  material.emissiveNode = gleaming(tint, lit)
    .mul(cityGlow)
    .add(face.mul(floodwash()).mul(lit.mul(0.62).oneMinus()));
  return material;
}

export function climberFinish(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "lookout climbers";
  const { x, y, z } = positionLocal;
  const mottled = weatherAt(vec2(x.add(z), y).mul(1.3))
    .r.mul(2.1)
    .add(0.12);
  const wet = rained();
  const face = attribute<"vec3">("tint", "vec3")
    .mul(mottled)
    .mul(wet.mul(0.36).oneMinus())
    .toVar();
  material.colorNode = face;
  material.roughnessNode = mix(float(0.74), float(0.24), wet);
  material.emissiveNode = face.mul(floodwash());
  return material;
}
