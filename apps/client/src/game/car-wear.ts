import * as THREE from "three/webgpu";
import {
  abs,
  float,
  floor,
  fract,
  hash,
  luminance,
  max,
  mix,
  normalGeometry,
  normalViewGeometry,
  positionGeometry,
  renderGroup,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { DustLook } from "./kerb-dust.ts";

type Value = THREE.Node<"float">;
type Pair = THREE.Node<"vec2">;
type Colour = THREE.Node<"vec3">;

const tilePixels = 1024;
const tileMetres = 0.42;
const patchMetres = 1.9;
const broadLevel = 3;
const layerSeed = 65536;
const settledLaps = 5;
const typicalLap = 90;
const cleanCar = 0.4;
const orangePeel = 0.034;
const sandShare = 0.11;

const raceGrime = uniform(0).setGroup(renderGroup);
const sandTint = uniform(new THREE.Color(0.5, 0.47, 0.42)).setGroup(
  renderGroup,
);
const sandAmount = uniform(0.5).setGroup(renderGroup);

export function cleanCars(): void {
  raceGrime.value = 0;
}

export function dirtyCars(laps: number, lapTime: number): void {
  const driven =
    Math.max(0, laps) + Math.min(1, Math.max(0, lapTime) / typicalLap);
  raceGrime.value = 1 - Math.exp(-driven / settledLaps);
}

export function settleSand(look: DustLook): void {
  sandTint.value.setRGB(...look.tint);
  sandAmount.value = look.amount;
}

function cellSeed(cell: Pair, across: number, along: number, layer: number) {
  return cell.x
    .mod(across)
    .add(cell.y.mod(along).mul(across))
    .add(layer * layerSeed);
}

function lattice(
  at: Pair,
  across: number,
  along: number,
  layer: number,
): Value {
  const p = at.mul(vec2(across, along));
  const cell = floor(p);
  const f = fract(p);
  const blend = f.mul(f).mul(float(3).sub(f.mul(2)));
  const corner = (x: number, y: number) =>
    hash(cellSeed(cell.add(vec2(x, y)), across, along, layer));
  return mix(
    mix(corner(0, 0), corner(1, 0), blend.x),
    mix(corner(0, 1), corner(1, 1), blend.x),
    blend.y,
  );
}

function layered(at: Pair, across: number, along: number, octaves: number) {
  let sum: Value = float(0);
  let share = 0;
  for (let k = 0; k < octaves; k++) {
    const weight = 0.58 ** k;
    sum = sum.add(
      lattice(at, across * 2 ** k, along * 2 ** k, 20 + k + across).mul(weight),
    );
    share += weight;
  }
  return sum.div(share);
}

function chipLayer(at: Pair, cells: number, layer: number): Value {
  const ragged = vec2(
    lattice(at, cells * 5, cells * 5, layer),
    lattice(at, cells * 5, cells * 5, layer + 1),
  ).sub(0.5);
  const p = at.mul(cells).add(ragged.mul(0.17));
  const seed = cellSeed(floor(p), cells, cells, layer + 2);
  const centre = vec2(hash(seed), hash(seed.add(7919)))
    .mul(0.28)
    .add(0.36);
  const reach = mix(float(0.05), float(0.2), hash(seed.add(15013)).pow(3));
  const away = fract(p).sub(centre).mul(vec2(1.25, 0.85)).length().div(reach);
  return smoothstep(1, 0.62, away).mul(hash(seed.add(22109)));
}

function scuffLayer(at: Pair, cells: number, layer: number): Value {
  const p = at.mul(cells);
  const seed = cellSeed(floor(p), cells, cells, layer);
  const turn = hash(seed).sub(0.5).mul(1.5);
  const centre = vec2(hash(seed.add(6151)), hash(seed.add(12289)))
    .mul(0.2)
    .add(0.4);
  const from = fract(p).sub(centre);
  const along = from.y.mul(turn.cos()).sub(from.x.mul(turn.sin()));
  const across = from.x
    .mul(turn.cos())
    .add(from.y.mul(turn.sin()))
    .add(along.mul(along).mul(hash(seed.add(3079)).sub(0.5)));
  const half = mix(float(0.1), float(0.36), hash(seed.add(1543)));
  const width = float((cells * 0.00045) / tileMetres);
  return smoothstep(width.mul(1.6), width.mul(0.3), abs(across))
    .mul(smoothstep(half, half.mul(0.5), abs(along)))
    .mul(hash(seed.add(769)))
    .mul(
      lattice(at, 96, 96, layer + 1)
        .mul(0.7)
        .add(0.3),
    );
}

function wearPattern() {
  const at = uv();
  const chips = max(
    max(chipLayer(at, 21, 40), chipLayer(at.add(vec2(0.31, 0.17)), 43, 50)),
    chipLayer(at.add(vec2(0.11, 0.43)), 87, 60).mul(0.96),
  );
  const scuffs = max(
    max(scuffLayer(at, 5, 70), scuffLayer(at.add(vec2(0.37, 0.21)), 7, 75)),
    scuffLayer(at.add(vec2(0.13, 0.57)), 11, 80),
  );
  const cloud = smoothstep(0.24, 0.78, layered(at, 5, 5, 6));
  const streak = smoothstep(0.25, 0.75, layered(at, 24, 2, 4));
  return vec4(chips, scuffs, cloud, streak);
}

let map: THREE.RenderTarget | null = null;
const baked = new WeakSet<THREE.WebGPURenderer>();

function wearMap(): THREE.Texture {
  if (!map) {
    map = new THREE.RenderTarget(tilePixels, tilePixels, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 2,
      colorSpace: THREE.NoColorSpace,
    });
  }
  return map.texture;
}

export function bakeWear(renderer: THREE.WebGPURenderer): void {
  wearMap();
  if (!map || baked.has(renderer)) return;
  baked.add(renderer);
  const material = new THREE.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.fragmentNode = wearPattern();
  const quad = new THREE.QuadMesh(material);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(map);
  quad.render(renderer);
  renderer.setRenderTarget(previous);
  material.dispose();
}

export function carPlane(): Pair {
  const n = abs(normalGeometry);
  const p = positionGeometry;
  const flat = step(max(n.x, n.z), n.y);
  const side = step(n.z, n.x);
  return mix(mix(p.xy, p.yz, side), p.xz, flat);
}

function causesAt(patchy: Value) {
  const p = positionGeometry;
  const n = normalGeometry;
  const across = abs(p.x);
  const along = p.z;
  const up = p.y;
  const low = smoothstep(0.36, 0.05, up);
  const wake = smoothstep(1.4, 1.1, along)
    .mul(smoothstep(-0.7, 0.8, along))
    .mul(smoothstep(0.16, 0.44, across))
    .mul(smoothstep(0.64, 0.26, up));
  const rear = smoothstep(-1.05, -1.95, along).mul(smoothstep(1.0, 0.35, up));
  const front = smoothstep(1.9, 2.75, along);
  const hands = smoothstep(0.5, 0.62, up)
    .mul(smoothstep(-0.55, -0.2, along))
    .mul(smoothstep(1.05, 0.8, along));
  const facing = n.z.max(0);
  const exposed = facing
    .mul(facing)
    .mul(front.mul(0.5).add(low.mul(0.3)).add(wake.mul(0.35)).add(0.2))
    .add(front.mul(n.y.max(0)).mul(0.07))
    .min(0.8);
  return {
    places: vec4(low, wake, rear, front),
    touch: vec4(hands, exposed, n.y.max(0), patchy),
  };
}

function causes(broad: Value) {
  const { places, touch } = causesAt(broad);
  const { x: low, y: wake, z: rear, w: front } = varying(places);
  const { x: hands, y: exposed, z: top, w: patchy } = varying(touch);
  return { low, wake, rear, front, hands, exposed, top, patchy };
}

type Causes = ReturnType<typeof causes>;

function usedShare(): Value {
  return mix(float(cleanCar), float(1), raceGrime);
}

function filmOf(
  { low, wake, rear, front }: Causes,
  patchy: Value,
  streak: Value,
): Value {
  return low
    .mul(0.42)
    .add(wake.mul(0.4))
    .add(rear.mul(0.42))
    .add(front.mul(0.07))
    .mul(patchy.mul(0.75).add(streak.mul(0.45)).add(0.1));
}

function sandOf({ low, rear, top }: Causes, patchy: Value, dry: Value): Value {
  return smoothstep(0.35, 1, top)
    .mul(patchy)
    .mul(low.mul(0.9).add(rear.mul(0.4)).add(0.45))
    .mul(sandAmount)
    .mul(sandShare)
    .mul(usedShare())
    .mul(dry);
}

function broadPlace(): Pair {
  const plane = carPlane();
  return vec2(plane.y.mul(0.94).add(plane.x.mul(0.34)), plane.x.mul(0.94)).div(
    patchMetres,
  );
}

export function distantWear(
  colour: Colour,
  roughness: Value,
): { colour: Colour; roughness: Value } {
  const cause = causes(float(0));
  const { b: patchy, a: streak } = texture(wearMap(), broadPlace());
  const film = filmOf(cause, patchy, streak).mul(usedShare()).clamp(0, 0.6);
  const sand = sandOf(cause, patchy.mul(0.9), float(1));
  return {
    colour: mix(mix(colour, grimeColour, film), sandTint, sand),
    roughness: roughness
      .add(film.mul(0.36))
      .add(sand.mul(1.3))
      .add(patchy.sub(0.5).mul(0.12))
      .clamp(0.08, 0.95),
  };
}

const grimeColour = vec3(0.066, 0.06, 0.053);
const bareChip = vec3(0.23, 0.22, 0.2);
const darkChip = vec3(0.028, 0.027, 0.026);

export interface Finish {
  colour: Colour;
  roughness: Value;
  coat: Value;
  occlusion: Value;
  carbon: Value;
}

export interface WornFinish {
  colour: Colour;
  roughness: Value;
  coat: Value;
  haze: Value;
  normal: Colour;
}

export function wornFinish(
  input: Finish,
  seams: Value,
  lettering: Value,
  wet: Value,
): WornFinish {
  const near = texture(wearMap(), carPlane().div(tileMetres));
  const cause = causes(
    texture(wearMap(), broadPlace()).level(float(broadLevel)).b,
  );
  const { low, wake, rear, front, hands, exposed, patchy } = cause;
  const used = usedShare().mul(lettering.oneMinus());
  const light = smoothstep(0.05, 0.16, luminance(input.colour));
  const crevice = smoothstep(0.8, 0.35, input.occlusion);
  const film = filmOf(cause, patchy, near.a)
    .add(crevice.mul(0.16))
    .add(seams.mul(0.4))
    .mul(used)
    .mul(mix(float(1), float(0.45), wet))
    .clamp(0, 0.6);
  const dirty = mix(input.colour, grimeColour, film);
  const sand = sandOf(
    cause,
    patchy.mul(0.6).add(near.b.mul(0.5)),
    wet.oneMinus().mul(lettering.oneMinus()),
  );
  const sandy = mix(dirty, sandTint, sand);

  const scuffed = near.g
    .mul(low.mul(0.5).add(hands.mul(0.3)).add(front.mul(0.25)).add(0.12))
    .mul(used);
  const rubbed = front
    .mul(smoothstep(0.55, 1, normalGeometry.z))
    .mul(smoothstep(0.35, 0.75, near.b))
    .mul(input.carbon)
    .mul(used)
    .mul(0.3);
  const marked = mix(sandy, bareChip, scuffed.mul(0.32).add(rubbed));

  const limit = exposed.mul(used).mul(patchy.add(0.55)).oneMinus();
  const chipped = smoothstep(limit, limit.add(0.07), near.r).mul(
    step(0.002, exposed),
  );
  const thrown = smoothstep(0.93, 0.98, near.r)
    .mul(wake.add(rear.mul(0.6)))
    .mul(used)
    .clamp(0, 1);
  const colour = mix(
    mix(marked, darkChip, thrown.mul(0.6)),
    mix(bareChip, darkChip, light),
    chipped.mul(0.85),
  );

  const smudged = near.b
    .sub(0.5)
    .mul(hands.mul(0.24).add(0.13))
    .add(near.a.sub(0.5).mul(0.05));
  const haze = smudged
    .add(film.mul(0.45))
    .add(sand.mul(1.6))
    .add(scuffed.mul(0.25))
    .add(chipped.mul(0.4));
  return {
    colour,
    roughness: input.roughness.add(haze.mul(0.8)).clamp(0.08, 0.95),
    coat: input.coat.mul(
      film.mul(0.75).add(sand.mul(1.5)).add(chipped).clamp(0, 1).oneMinus(),
    ),
    haze,
    normal: paintNormal(near, input.carbon),
  };
}

function paintNormal(near: THREE.Node<"vec4">, carbon: Value): Colour {
  const roll = near.bab
    .sub(0.5)
    .mul(vec3(1, 1, -1))
    .mul(orangePeel);
  return normalViewGeometry.add(roll.mul(carbon.oneMinus()));
}

const handMetres = 0.19;
const partMetres = 0.31;
const evenFilm = 0.55;
const handGrey = vec3(0.12, 0.115, 0.108);
const heatStraw = vec3(0.62, 0.45, 0.24);
const heatBlue = vec3(0.36, 0.35, 0.42);

export interface Surface {
  colour: Colour;
  roughness: Value;
}

export function handled(input: Surface, share: number): Surface {
  const { g: scuff, b: smudge } = texture(
    wearMap(),
    carPlane().div(handMetres),
  );
  const rubbed = smoothstep(0.5, 0.85, smudge).mul(0.16).add(scuff.mul(0.4));
  return {
    colour: mix(input.colour, handGrey, rubbed.mul(share)),
    roughness: input.roughness
      .add(smudge.sub(0.5).mul(0.42 * share))
      .add(scuff.mul(0.2 * share))
      .clamp(0.12, 0.96),
  };
}

function settled(input: Surface, film: Value): Surface {
  return {
    colour: mix(input.colour, grimeColour, film),
    roughness: input.roughness.add(film.mul(0.6)).clamp(0.08, 0.95),
  };
}

export function dusted(input: Surface, share: number): Surface {
  const { b: patchy, a: streak } = texture(
    wearMap(),
    carPlane().div(partMetres),
  );
  const film = patchy.mul(0.7).add(streak.mul(0.4)).mul(share);
  return settled(input, film.mul(usedShare()).clamp(0, 0.7));
}

export function evenlyDusted(input: Surface, share: number): Surface {
  return settled(input, usedShare().mul(share * evenFilm));
}

export function heated(colour: Colour): Colour {
  const p = positionGeometry;
  const near = smoothstep(0.2, 0.05, abs(p.x)).mul(smoothstep(0.62, 0.48, p.y));
  const heat = smoothstep(-1.78, -2.04, p.z).mul(near).mul(0.85);
  const tint = mix(heatStraw, heatBlue, smoothstep(0.55, 0.95, heat));
  return mix(colour, colour.mul(tint).mul(1.6), smoothstep(0.08, 0.5, heat));
}

export function gloveUse(): { soil: Value; crease: Value; faded: Value } {
  const at = uv();
  const stain = texture(wearMap(), at.mul(vec2(0.9, 1.15)));
  const folds = texture(wearMap(), vec2(at.y.mul(1.25), at.x.mul(0.4))).a;
  const reach = smoothstep(0.42, 0.02, at.y).mul(0.5).add(0.35);
  const palm = smoothstep(0.2, 0.02, at.x.min(at.x.oneMinus()));
  return {
    soil: smoothstep(0.3, 0.9, stain.b)
      .mul(reach.add(palm.mul(0.4)))
      .add(stain.g.mul(0.35))
      .clamp(0, 0.8),
    crease: smoothstep(0.5, 0.86, folds).mul(
      smoothstep(0.62, 0.36, at.y).mul(0.8).add(0.2),
    ),
    faded: smoothstep(0.62, 0.2, stain.b),
  };
}
