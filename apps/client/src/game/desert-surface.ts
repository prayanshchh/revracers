import * as THREE from "three/webgpu";
import {
  float,
  fwidth,
  mix,
  positionLocal,
  positionWorld,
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
import { dunePaint } from "./dune-paint.ts";
import { duneAds, paintDuneAds } from "./dune-runoff-ads.ts";
import { tyreMarks } from "./runoff-wear.ts";
import { type GroundUse, useDistances } from "./ground-use.ts";
import {
  groundGrain,
  type SandLook,
  sandGrain,
  wornSand,
} from "./ground-wear.ts";
import {
  dressEdge,
  edgeRelief,
  edgeRoughness,
  fieldEdge,
  type EdgeLook,
} from "./ground-edge.ts";

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;
type Pair = THREE.Node<"vec2">;
type Rgb = [number, number, number];

export const surfaceFiles = [gravelUrl, gravelHeightUrl, sandUrl];

export interface GroundMaps {
  soil: THREE.Texture;
  a: THREE.Texture;
  b: THREE.Texture;
  grain: THREE.Texture;
  pavement: THREE.Texture;
  streaks: THREE.Texture;
  use: GroundUse;
}

const apronStep = 0.5;
const apronEdge = 0.02;
const edgeTexel = 0.5 / 512;
const fieldSpan = 1.55;
const edgeReach = 0.22;
const serviceAsphalt: Rgb = [0.115, 0.108, 0.087];
const kerbsideAsphalt: Rgb = [0.27, 0.235, 0.185];
const whiteColour: Rgb = [0.55, 0.55, 0.54];
const grainTile = 3.1;
const grainMean = 0.0144;
const paintGrain = 0.32;
const asphaltGrain = 0.6;
const lineGrain = 0.18;
const rubberReach = 10;
const rubberShade = 0.82;
const markShare = 0.6;
const gravelGrade: Rgb = [0.8, 0.63, 0.48];
const gravelLight = 0.36;
const gravelPainted = 0.86;
const vergeEnd = 200;
const limestone: Rgb = [0.62, 0.45, 0.285];
const hardpan: Rgb = [0.256, 0.152, 0.084];

const lusailSand: SandLook = {
  packed: vec3(0.33, 0.215, 0.127),
  loose: vec3(0.55, 0.4, 0.255),
  stone: vec3(0.36, 0.3, 0.23),
};

function crisp(mask: Node): Node {
  const edge = fwidth(mask).max(apronEdge);
  return smoothstep(float(0.5).sub(edge), float(0.5).add(edge), mask);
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
  painted: Node3;
  paint: (colour: Node3) => Node3;
  pavement: THREE.Texture;
  layer: (mask: Node, paint: Node3, rough: number) => void;
}

export interface ApronDesign {
  reach: number;
  fold: number;
  edge?: EdgeLook;
  colour: (
    a: ApronBands["a"],
    b: ApronBands["b"],
    lateral: Node,
    s: Node,
  ) => Node3;
  paint: (bands: ApronBands) => void;
}

export const duneEdge: EdgeLook = {
  soil: vec3(0.34, 0.225, 0.135),
  grit: vec3(0.56, 0.41, 0.26),
  soilShare: 0.42,
  gritShare: 0.5,
  seamShade: 0.3,
};

let adAtlas: THREE.CanvasTexture | undefined;

function duneAdAtlas() {
  if (!adAtlas) {
    adAtlas = new THREE.CanvasTexture(
      paintDuneAds(document.createElement("canvas")),
    );
    adAtlas.flipY = false;
    adAtlas.colorSpace = THREE.SRGBColorSpace;
    adAtlas.anisotropy = 8;
  }
  return adAtlas;
}

function runoffAds(ground: Node3, lateral: Node, s: Node): Node3 {
  const spans = duneAds.map((ad, row) => {
    const across = lateral.mul(ad.side);
    const wide = ad.far - ad.near;
    const along = s.sub(across.sub(ad.near).mul(ad.lean / wide)).sub(ad.from);
    const long = ad.to - ad.from;
    const inside = step(ad.near, across)
      .mul(step(across, ad.far))
      .mul(step(0, along))
      .mul(step(along, long));
    const right = ad.side > 0 === ad.facesTrack ? 1 : -1;
    const down = ad.facesTrack ? -1 : 1;
    const u = along.div(long).sub(0.5).mul(right).add(0.5);
    const v = across.sub(ad.near).div(wide).sub(0.5).mul(down).add(0.5);
    return {
      inside,
      at: vec2(u, v.clamp(0.004, 0.996).add(row).div(duneAds.length)),
      perMetre: vec2(right / long, (down * ad.side) / wide / duneAds.length),
      lean: (-ad.lean * ad.side * right) / wide / long,
    };
  });
  const pick = (of: (span: (typeof spans)[number]) => Pair): Pair =>
    spans.reduce<Pair>(
      (sum, span) => sum.add(of(span).mul(span.inside)),
      vec2(0),
    );
  const at = pick(({ at }) => at).toVar();
  const perMetre = pick(({ perMetre }) => perMetre).toVar();
  const lean = pick(({ lean }) => vec2(lean, 0)).toVar();
  const slope = (ds: Node, dl: Node) =>
    vec2(ds, dl).mul(perMetre).add(lean.mul(dl));
  const art = texture(duneAdAtlas(), at).grad(
    slope(s.dFdx(), lateral.dFdx()),
    slope(s.dFdy(), lateral.dFdy()),
  );
  const shown = spans.reduce<Node>(
    (sum, { inside }) => sum.add(inside),
    float(0),
  );
  return mix(ground, art.rgb, art.a.mul(shown));
}

const duneApron: ApronDesign = {
  reach: 64,
  fold: 5429,
  colour: (a, b, lateral, s) =>
    runoffAds(dunePaint(a, b, lateral, s, crisp), lateral, s),
  paint: (bands) => {
    const { a, lateral, s, rubber, painted, paint, pavement, layer } = bands;
    const marks = tyreMarks(pavement, s, lateral.abs().sub(7.5)).mul(markShare);
    layer(a.r, paint(painted).mul(rubber).mul(marks.oneMinus()), 0.62);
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
    .clamp(edgeTexel, 1 - edgeTexel)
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
  const bare = sand(maps.soil);
  const ground = {
    ...bare,
    ...wornSand(
      bare,
      useDistances(maps.use),
      lusailSand,
      groundGrain(sandGrain(maps.soil)),
    ),
  };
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
  const painted = apron.colour(a, b, lateral, s).toVar();
  const stony = step(lateral.abs(), vergeEnd);
  const bed = gravelBed(gravel, b.g.mul(stony), lateral, s);
  const bedShare = bed.cover.mul(stony);
  const drift = texture(maps.soil, positionWorld.xy.div(35.3));
  const gravelTone = drift.r
    .sub(0.5)
    .mul(0.47)
    .add(drift.g.sub(0.5).mul(0.13))
    .add(1);
  let relief = mix(ground.relief, bed.relief, bedShare);
  let colour: Node3 = mix(
    ground.colour,
    mix(
      bed.colour.mul(vec3(...gravelGrade)),
      painted.mul(bed.colour.dot(vec3(1 / 3)).div(gravelLight)),
      gravelPainted,
    ).mul(gravelTone),
    bedShare,
  );
  let roughness: Node = mix(ground.roughness, bed.roughness, bedShare);
  const finish = paintedFinish(maps.pavement);
  let sealed: Node = float(0);
  const { bands, cut } = fieldEdge(
    a.b.max(a.r).max(a.g).mul(within),
    fieldSpan,
    edgeReach,
    crisp,
  );
  const layer = (mask: Node, paint: Node3, rough: number) => {
    const cover = cut(mask).mul(within);
    sealed = sealed.max(cover);
    colour = mix(colour, finish.paint(paint), cover);
    relief = mix(relief, finish.relief, cover);
    roughness = mix(roughness, float(rough), cover);
  };
  const asphalt = mix(
    vec3(...serviceAsphalt),
    vec3(...kerbsideAsphalt),
    crisp(b.a),
  );
  layer(a.b, asphalt.mul(textured(asphaltGrain)), 0.86);
  apron.paint({
    a,
    b,
    lateral,
    s,
    rubber,
    painted,
    paint: (colour) => colour.mul(textured(paintGrain)),
    pavement: maps.pavement,
    layer,
  });
  layer(a.g, vec3(...whiteColour).mul(textured(lineGrain)), 0.55);
  const city = smoothstep(
    1480,
    2330,
    positionLocal.z.max(positionLocal.x.mul(0.87)),
  );
  const loose = bedShare.oneMinus();
  const worn = {
    ...bands,
    soil: bands.soil.mul(loose),
    seam: bands.seam.mul(loose),
  };
  colour = dressEdge(colour, worn, apron.edge ?? duneEdge);
  made.emissiveNode = colour
    .mul(vec3(0.048, 0.028, 0.015))
    .mul(city.mul(cityGlow));
  made.colorNode = colour;
  made.normalNode = screenBump(relief.add(edgeRelief(worn)), 1);
  made.roughnessNode = edgeRoughness(roughness, worn);
  return { sealed, gravel: bedShare };
}
