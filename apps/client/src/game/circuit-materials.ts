import * as THREE from "three/webgpu";
import {
  float,
  fract,
  materialColor,
  materialReference,
  materialRoughness,
  mix,
  normalLocal,
  smoothstep,
  vec3,
  vec4,
  renderGroup,
  uniform,
  uv,
} from "three/tsl";
import {
  type Coat,
  type Colour,
  type Surface,
  type Value,
  emission,
  shade,
  joint,
  finishCoat,
  dampness,
} from "./finish-coat.ts";
import { footSoil, guardRail, wallConcrete } from "./finish-barrier.ts";
import { smearedTexture, weave } from "./nearby-blur.ts";
import { hoarding } from "./finish-boards.ts";
import { bodywork } from "./finish-vehicle.ts";
import { plaster, sheetSteel, tentCloth } from "./finish-cabin.ts";
import { fenceSteel, meshWire } from "./finish-fence.ts";
import {
  bladeTufts,
  castConcrete,
  decking,
  earthRing,
  glaze,
  masonry,
  metal,
  padding,
  sheeting,
  steelwork,
} from "./finish-structure.ts";

const fallingRain = uniform(0).setGroup(renderGroup);
const clock = uniform(0).setGroup(renderGroup);

export function setCircuitRain(water: number, rain: number, time: number) {
  dampness.value = Math.min(1, Math.max(water * 2.8, rain));
  fallingRain.value = rain;
  clock.value = time;
}

function wetCoat(
  m: Surface,
  { plane, grit, run, graze }: Coat,
  porous: boolean,
) {
  const uprights = normalLocal.y.abs().oneMinus();
  const exposure = normalLocal.y.mul(0.5).add(0.56).min(1);
  const saturation = dampness
    .mul(exposure)
    .mul(run.mul(0.67).add(0.86).clamp(0, 1));
  const x = plane.x.mul(7.2).add(run.mul(0.51));
  const thread = joint(x, 0.037).mul(uprights);
  const phase = plane.y
    .mul(0.74)
    .add(clock.mul(0.49))
    .add(x.floor().mul(0.618))
    .add(grit.mul(0.04));
  const bead = thread.mul(smoothstep(0.68, 1, fract(phase))).mul(fallingRain);
  const wet = saturation.add(bead).min(1);
  const rough = (m.roughnessNode ?? materialRoughness) as Value;
  m.roughnessNode = mix(rough, rough.min(porous ? 0.33 : 0.16), wet);
  shade(
    m,
    float(1)
      .sub(wet.mul(porous ? 0.34 : 0.13))
      .add(graze.mul(wet).mul(0.25)),
  );
  m.emissiveNode = emission(m).add(vec3(0.12, 0.145, 0.17).mul(bead));
}

function markings(m: Surface, { grit, run }: Coat) {
  const flake = smoothstep(-0.25, -0.42, grit);
  shade(
    m,
    grit.mul(0.59).add(run.mul(0.34)).add(0.97).sub(flake.mul(0.51)).max(0.08),
  );
}

const porous = new Set<(material: Surface, coat: Coat) => void>([
  wallConcrete,
  masonry,
  plaster,
  decking,
  castConcrete,
  padding,
  earthRing,
  bladeTufts,
]);

const dryCoated = new Set<(material: Surface, coat: Coat) => void>([
  markings,
  meshWire,
  footSoil,
]);

const finishes: [RegExp, (material: Surface, coat: Coat) => void][] = [
  [/vehicle (?:white|silver|black|blue)$/, bodywork],
  [
    /(?:(?:real|wall|aged|oasis) boards|(?:wall|aged) wraps|(?:barrier|pit) print|stand signs)$/,
    hoarding,
  ],
  [/(?:debris|mesh) fence$/, meshWire],
  [/stand column$/, castConcrete],
  [/stand steelwork$/, steelwork],
  [/stand pads$/, padding],
  [/stand soil$/, earthRing],
  [/stand grass$/, bladeTufts],
  [/stand aisle$/, decking],
  [/fence steel$/, fenceSteel],
  [/wall concrete$/, wallConcrete],
  [/(?:guard rail|armco steel)$/, guardRail],
  [/barrier soil$/, footSoil],
  [/(?:concrete|stand deck|paddock floor|service white|render)$/, masonry],
  [/cabin (?:steel|blue)$/, sheetSteel],
  [/marquee red$/, tentCloth],
  [/plaster$/, plaster],
  [
    /(?:steel|metal|stand frame|stand rails|prop crane|prop dark|gloss)$/,
    metal,
  ],
  [/(?:glass|paddock panels)$/, glaze],
  [
    /(?:canopy|cladding|roof|fabric|landmark paint|stand skirt|paddock fascia|paddock back)$/,
    sheeting,
  ],
  [
    /(?:road paint|pit strip|pit red|pit yellow|pit decals|track marks|city ground|lot asphalt)$/,
    markings,
  ],
];

const besideTrack =
  /(?:(?:real|wall|aged|oasis) boards|(?:wall|aged) wraps|barrier print|wall concrete|guard rail|armco steel)$/;

const printed =
  /(?:(?:real|wall|aged|oasis) boards|(?:wall|aged) wraps|barrier print)$/;
const printTaps = 4;

function smearPrint(m: Surface): void {
  if (!m.map || m.colorNode || !printed.test(m.name)) return;
  const { map } = m;
  const ink = materialReference("color", "color") as unknown as Colour;
  m.colorNode = weave(
    () => smearedTexture(map, uv(), printTaps).mul(vec4(ink, 1)),
    () => materialColor as unknown as THREE.Node<"vec4">,
  );
}

const seeThrough = /(?:debris|mesh) fence$/;

export function finishCircuit(root: THREE.Object3D, map: THREE.Texture): void {
  const seen = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const m of [
      object.material as THREE.Material | THREE.Material[],
    ].flat()) {
      if (seeThrough.test(m.name)) object.renderOrder = 1;
      if (!(m instanceof THREE.MeshStandardNodeMaterial) || seen.has(m))
        continue;
      seen.add(m);
      if (m.userData["worn"]) continue;
      const entry = finishes.find(([pattern]) => pattern.test(m.name));
      if (!entry) continue;
      const beside = besideTrack.test(m.name);
      if (beside) smearPrint(m);
      const coat = finishCoat(map, beside);
      const finish = entry[1];
      finish(m, coat);
      if (!dryCoated.has(finish)) wetCoat(m, coat, porous.has(finish));
    }
  });
}
