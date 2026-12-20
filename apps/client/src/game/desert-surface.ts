import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import sandUrl from "../../../../content/tracks/dune-bay/textures/sand.png?url";
import gravelUrl from "../../../../content/tracks/hill-country/textures/baked/gravel_base_color.jpg?url";
import gravelHeightUrl from "../../../../content/tracks/hill-country/textures/source/gravel_floor_height.jpg?url";
import { cityGlow } from "./street-city.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { paintedFinish } from "./pavement.ts";
import { gravelBed, screenBump, type GravelMaps } from "./track-surface.ts";

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;
type Rgb = [number, number, number];

export const surfaceFiles = [gravelUrl, gravelHeightUrl, sandUrl];

export interface GroundMaps {
  soil: THREE.Texture;
  a: THREE.Texture;
  b: THREE.Texture;
  grain: THREE.Texture;
  pavement: THREE.Texture;
  streaks: THREE.Texture;
}

const apronStep = 0.5;
const apronEdge = 0.02;
const sectorBlend = 4;
const asphaltColour: Rgb = [0.05, 0.052, 0.05];
const whiteColour: Rgb = [0.55, 0.55, 0.54];
const orange: Rgb = [0.4, 0.092, 0.012];
const blue: Rgb = [0.008, 0.1, 0.37];
const red: Rgb = [0.43, 0.002, 0.0135];
const maroon: Rgb = [0.075, 0.001, 0.024];
type Sector = [number, Rgb];
const leftSectors: Sector[] = [
  [990, orange],
  [2110, blue],
  [3790, red],
  [5110, maroon],
];
const rightSectors: Sector[] = [
  [780, orange],
  [2110, blue],
  [3790, red],
  [5040, maroon],
];
const padCell = 1.6;
const padSlant = 2;
const padStroke = 9;
const padDash = 0.2;
const padBreak = 0.35;
const padHoles = 0.07;
const padPurple: Rgb = [0.19, 0.035, 0.3];
const padMagenta: Rgb = [0.62, 0.012, 0.23];
const padTeal: Rgb = [0.05, 0.48, 0.52];
const grainTile = 3.1;
const grainMean = 0.0144;
const paintGrain = 0.32;
const asphaltGrain = 0.6;
const lineGrain = 0.18;
const rubberReach = 10;
const rubberShade = 0.82;
const gravelGrade: Rgb = [0.8, 0.63, 0.48];
const limestone: Rgb = [0.62, 0.45, 0.285];
const hardpan: Rgb = [0.256, 0.152, 0.084];

function crisp(mask: Node): Node {
  const edge = fwidth(mask).max(apronEdge);
  return smoothstep(float(0.5).sub(edge), float(0.5).add(edge), mask);
}

function hash(x: Node, y: Node): Node {
  return fract(sin(x.mul(12.9898).add(y.mul(78.233))).mul(43758.5453));
}

function sectorColour(s: Node, sectors: Sector[]): Node3 {
  const last = sectors[sectors.length - 1];
  let colour: Node3 = vec3(...(last ? last[1] : [0, 0, 0]));
  for (const [from, rgb] of sectors)
    colour = mix(colour, vec3(...rgb), smoothstep(from - sectorBlend, from, s));
  return colour;
}

function mosaic(lateral: Node, s: Node): Node3 {
  const column = floor(lateral.div(padCell));
  const row = floor(s.div(padCell));
  const roll = hash(column, row);
  const slant = row.add(column.mul(padSlant));
  const dash = step(fract(slant.div(padStroke)), padDash).mul(
    step(padBreak, hash(floor(slant.div(padStroke)), floor(column.div(3)))),
  );
  const base = mix(vec3(...padPurple), vec3(...padMagenta), step(0.62, roll));
  const holed = mix(base, vec3(...asphaltColour), step(roll, padHoles));
  return mix(holed, vec3(...padTeal), dash);
}

function sand(map: THREE.Texture) {
  const world = positionWorld.xy;
  const wind = vec2(
    world.x.mul(0.8).sub(world.y.mul(0.6)),
    world.x.mul(0.6).add(world.y.mul(0.8)),
  );
  const flats = texture(map, world.div(287)).toVar();
  const field = texture(map, wind.div(67.1)).toVar();
  const ripples = texture(map, wind.div(5.83).add(field.rg.mul(0.105))).toVar();
  const chips = texture(map, world.div(1.84)).toVar();
  const mineral = flats.r
    .mul(0.5)
    .add(field.r.mul(0.32))
    .add(ripples.r.mul(0.18));
  const packed = smoothstep(
    0.47,
    0.89,
    flats.a.mul(0.78).add(field.a.mul(0.22)),
  );
  const soft = float(1).sub(packed.mul(0.72));
  const base = mix(
    vec3(...hardpan),
    vec3(...limestone),
    smoothstep(0.27, 0.75, mineral),
  ).mul(float(1).sub(packed.mul(0.35)));
  const crest = ripples.g.sub(0.5).mul(soft);
  const stone = chips.b.sub(0.5).add(ripples.b.sub(0.5).mul(0.55));
  const fine = chips.g.sub(0.5);
  const pigment = field.g
    .sub(0.5)
    .mul(0.16)
    .add(crest.mul(0.4))
    .add(fine.mul(0.14))
    .add(stone.mul(1.07))
    .add(1);
  const colour = base.mul(pigment);
  const relief = crest
    .mul(0.081)
    .add(stone.mul(0.037))
    .add(fine.mul(0.009))
    .sub(packed.mul(0.014));
  return { colour, relief, roughness: soft.mul(0.17).add(0.79) };
}

interface ApronBands {
  a: THREE.Node<"vec4">;
  b: THREE.Node<"vec4">;
  lateral: Node;
  s: Node;
  rubber: Node;
  paint: (colour: Node3) => Node3;
  layer: (mask: Node, paint: Node3, rough: number) => void;
}

export interface ApronDesign {
  reach: number;
  fold: number;
  paint: (bands: ApronBands) => void;
}

const duneApron: ApronDesign = {
  reach: 64,
  fold: 5429,
  paint: ({ a, b, lateral, s, rubber, paint, layer }) => {
    const painted = mix(
      sectorColour(s, rightSectors),
      sectorColour(s, leftSectors),
      step(0, lateral),
    );
    layer(a.r, paint(painted).mul(rubber), 0.62);
    layer(b.r, paint(mosaic(lateral, s)), 0.62);
  },
};

function folded(
  maps: GroundMaps,
  apronReach: number,
  apronFold: number,
): {
  a: THREE.Node<"vec4">;
  b: THREE.Node<"vec4">;
  lateral: Node;
  s: Node;
  within: Node;
} {
  const lateral = uv(1).x;
  const s = uv(1).y;
  const row = s.div(apronStep);
  const second = step(apronFold, row);
  const v = row.sub(second.mul(apronFold)).add(0.5).div(apronFold);
  const u = lateral
    .add(apronReach)
    .div(apronReach * 2)
    .clamp(0, 1)
    .add(second)
    .mul(0.5);
  const at = vec2(u, v);
  return {
    a: texture(maps.a, at),
    b: texture(maps.b, at),
    lateral,
    s,
    within: step(lateral.abs(), apronReach - 0.5),
  };
}

export function desertMaps(anisotropy: number, streaks: THREE.Texture) {
  const load = (url: string, colour: boolean) => {
    const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
    map.flipY = false;
    map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = anisotropy;
    return map;
  };
  return {
    soil: load(sandUrl, false),
    gravel: {
      albedo: load(gravelUrl, true),
      height: load(gravelHeightUrl, false),
      streaks,
    },
  };
}

export function shadeDesertGround(
  made: THREE.MeshStandardNodeMaterial,
  maps: GroundMaps,
  gravel: GravelMaps,
  apron: ApronDesign = duneApron,
) {
  const { a, b, lateral, s, within } = folded(maps, apron.reach, apron.fold);
  const ground = sand(maps.soil);
  const tone = texture(maps.grain, positionWorld.xy.div(grainTile))
    .rgb.dot(vec3(1 / 3))
    .div(grainMean)
    .clamp(0.4, 1.8);
  const textured = (amount: number) => mix(float(1), tone, amount);
  const rubber = mix(
    float(rubberShade),
    float(1),
    smoothstep(7, rubberReach, lateral.abs()),
  );
  const bed = gravelBed(gravel, b.g.mul(within), lateral, s);
  const bedShare = bed.cover.mul(within);
  const drift = texture(maps.soil, positionWorld.xy.div(35.3));
  const gravelTone = drift.r
    .sub(0.5)
    .mul(0.47)
    .add(drift.g.sub(0.5).mul(0.13))
    .add(1);
  let relief = mix(ground.relief, bed.relief, bedShare);
  let colour: Node3 = mix(
    ground.colour,
    bed.colour.mul(vec3(...gravelGrade)).mul(gravelTone),
    bedShare,
  );
  let roughness: Node = mix(ground.roughness, bed.roughness, bedShare);
  const finish = paintedFinish(maps.pavement);
  let sealed: Node = float(0);
  const layer = (mask: Node, paint: Node3, rough: number) => {
    const cover = crisp(mask).mul(within);
    sealed = sealed.max(cover);
    colour = mix(colour, finish.paint(paint), cover);
    relief = mix(relief, finish.relief, cover);
    roughness = mix(roughness, float(rough), cover);
  };
  layer(a.b, vec3(...asphaltColour).mul(textured(asphaltGrain)), 0.86);
  apron.paint({
    a,
    b,
    lateral,
    s,
    rubber,
    paint: (colour) => colour.mul(textured(paintGrain)),
    layer,
  });
  layer(a.g, vec3(...whiteColour).mul(textured(lineGrain)), 0.55);
  const city = smoothstep(
    1480,
    2330,
    positionLocal.z.max(positionLocal.x.mul(0.87)),
  );
  made.emissiveNode = colour
    .mul(vec3(0.048, 0.028, 0.015))
    .mul(city.mul(cityGlow));
  made.colorNode = colour;
  made.normalNode = screenBump(relief, 1);
  made.roughnessNode = roughness;
  return { sealed, gravel: bedShare };
}
