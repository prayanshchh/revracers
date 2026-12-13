import * as THREE from "three/webgpu";
import {
  float,
  fract,
  fwidth,
  materialColor,
  materialRoughness,
  renderGroup,
  uniform,
  mix,
  normalLocal,
  normalViewGeometry,
  positionLocal,
  positionViewDirection,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { screenBump } from "./track-surface.ts";
import { realBoards } from "./trackside-boards.ts";
import { wraps } from "./trackside-plan.ts";

type Surface = THREE.MeshStandardNodeMaterial;
type Value = THREE.Node<"float">;

function emission(material: Surface) {
  return (material.emissiveNode ?? vec3(0)) as THREE.Node<"vec3">;
}

function shade(material: Surface, tone: Value) {
  material.colorNode = (material.colorNode ?? materialColor).mul(tone);
  if (material.emissiveNode)
    material.emissiveNode = emission(material).mul(tone);
}

function metres() {
  const n = normalLocal.abs();
  const across = mix(positionLocal.x, positionLocal.z, step(n.z, n.x));
  return mix(vec2(across, positionLocal.y), positionLocal.xz, step(0.72, n.y));
}

function joint(cell: Value, width: number) {
  const distance = fract(cell.add(0.5)).sub(0.5).abs();
  const edge = fwidth(cell);
  return smoothstep(edge.add(width), 0, distance).mul(
    smoothstep(width * 6, width, edge),
  );
}

function finishCoat(map: THREE.Texture) {
  const plane = metres();
  const flake = texture(map, plane.div(3.6));
  const stains = texture(map, plane.mul(vec2(0.34, 0.085)));
  const grit = flake.r.sub(0.5);
  const run = stains.g.sub(0.5);
  const facing = normalViewGeometry
    .dot(positionViewDirection)
    .abs()
    .clamp(0, 1);
  const graze = facing.oneMinus().pow(3);
  return { plane, grit, run, graze };
}

type Coat = ReturnType<typeof finishCoat>;

const dampness = uniform(0).setGroup(renderGroup);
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

function masonry(m: Surface, { plane, grit, run }: Coat) {
  const panels = plane.div(vec2(2.4, 1.2));
  const lines = joint(panels.x, 0.005).max(joint(panels.y, 0.008));
  const holes = fract(panels.mul(2)).sub(0.5).mul(vec2(1.2, 0.6)).length();
  const tie = smoothstep(0.029, 0.012, holes).mul(
    smoothstep(0.045, 0.009, fwidth(holes)),
  );
  const drip = run.mul(0.55).add(grit.mul(0.54));
  const cavities = lines.mul(0.31).add(tie.mul(0.59));
  const light = normalLocal.y.mul(0.12).add(0.92);
  shade(m, drip.add(1).sub(cavities).mul(light).max(0.14));
  m.roughnessNode = run.mul(0.4).add(0.78).clamp(0.5, 0.96);
  m.normalNode = screenBump(grit.mul(0.08).sub(cavities.mul(0.21)), 1);
}

function metal(m: Surface, { plane, grit, run, graze }: Coat) {
  const patina = run.mul(0.32).add(grit.mul(0.39));
  const sheen = normalLocal.y.mul(0.22).add(0.86).add(graze.mul(0.56));
  const brush = joint(plane.y.mul(32), 0.12);
  shade(m, sheen.add(patina).add(brush.mul(0.13)));
  m.roughnessNode = patina.add(0.43).clamp(0.19, 0.73);
  m.metalness = Math.max(0.27, m.metalness);
  m.normalNode = screenBump(grit.add(brush.mul(0.6)).mul(0.058), 1);
}

function hoarding(m: Surface, { grit, run, graze }: Coat) {
  const atlas = m.name === "track real boards" ? realBoards : wraps;
  const period = atlas.v(1, 1) - atlas.v(0, 1);
  const y = fract(uv().y.div(period));
  const x = uv().x.mul(2);
  const seam = joint(x, 0.0045);
  const hem = y.min(y.oneMinus());
  const band = smoothstep(0.073, 0.028, hem);
  const stud = fract(x.mul(4)).sub(0.5).mul(1.04);
  const rim = vec2(stud, hem.sub(0.065)).length();
  const rivets = smoothstep(0.018, 0.009, rim).mul(
    smoothstep(0.045, 0.008, fwidth(rim)),
  );
  const grime = smoothstep(0.68, 1, y).mul(run.mul(0.79).add(0.23));
  const wrinkle = run.mul(0.31).add(grit.mul(0.22));
  const wear = seam.mul(0.54).add(grime).add(band.mul(0.18));
  const tone = wrinkle.add(1).sub(wear).add(graze.mul(0.19)).clamp(0.18, 1.32);
  shade(m, tone);
  m.emissiveNode = emission(m).add(vec3(0.35, 0.38, 0.43).mul(rivets));
  m.normalNode = screenBump(
    wrinkle.mul(0.12).sub(seam.mul(0.13)).add(rivets.mul(0.3)),
    1,
  );
  m.roughnessNode = run.mul(0.26).add(0.51).sub(rivets.mul(0.2));
}

function meshWire(m: Surface, { graze, run }: Coat) {
  const braid = fract(uv().x.add(uv().y)).sub(0.5).abs();
  const clear = smoothstep(0.38, 0.045, fwidth(uv().x).max(fwidth(uv().y)));
  const shine = braid.mul(1.8).sub(0.37).mul(clear).add(graze.mul(0.82));
  const zinc = run.mul(0.27).add(0.73).add(shine);
  const base = m.colorNode ?? materialColor;
  m.colorNode = base.mul(zinc);
  m.roughness = 0.38;
  if (m.emissiveNode) m.emissiveNode = emission(m).mul(zinc);
}

function glaze(m: Surface, { graze, run, plane }: Coat) {
  const lip = joint(plane.x.div(1.8), 0.009);
  const sheen = vec3(0.048, 0.077, 0.12).mul(graze.mul(1.85).add(0.12));
  m.emissiveNode = emission(m).add(sheen.mul(lip.oneMinus()));
  shade(m, run.mul(0.16).add(1).sub(lip.mul(0.26)));
}

function sheeting(m: Surface, { plane, run, grit }: Coat) {
  const ribs = joint(plane.x.mul(4), 0.067);
  const lap = joint(plane.x.div(1.5), 0.009);
  const tone = run.mul(0.29).add(grit.mul(0.26)).add(0.98);
  const folds = ribs.mul(0.12).add(lap.mul(0.22));
  shade(m, tone.sub(folds));
  m.normalNode = screenBump(folds.mul(0.43).add(grit.mul(0.024)), 1);
}

function markings(m: Surface, { grit, run }: Coat) {
  const flake = smoothstep(-0.25, -0.42, grit);
  shade(
    m,
    grit.mul(0.59).add(run.mul(0.34)).add(0.97).sub(flake.mul(0.51)).max(0.08),
  );
}

const finishes: [RegExp, (material: Surface, coat: Coat) => void][] = [
  [/(?:real boards|wall boards|wall wraps|barrier print)$/, hoarding],
  [/(?:debris|mesh) fence$/, meshWire],
  [
    /(?:concrete|stand deck|stand aisle|paddock floor|service white|service blue|render)$/,
    masonry,
  ],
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

export function finishCircuit(root: THREE.Object3D, map: THREE.Texture): void {
  const seen = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const m of [object.material].flat()) {
      if (!(m instanceof THREE.MeshStandardNodeMaterial) || seen.has(m))
        continue;
      seen.add(m);
      const entry = finishes.find(([pattern]) => pattern.test(m.name));
      if (!entry) continue;
      const coat = finishCoat(map);
      const finish = entry[1];
      finish(m, coat);
      if (finish !== markings && finish !== meshWire)
        wetCoat(m, coat, finish === masonry);
    }
  });
}
