import * as THREE from "three/webgpu";
import {
  atan,
  dFdx,
  dFdy,
  Discard,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  instancedBufferAttribute,
  log2,
  mix,
  modelWorldMatrix,
  normalize,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  texture,
  time,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  renderGroup,
} from "three/tsl";
import table from "../../../../content/scenery/trees/trees.json";
import { releaseOnceUploaded } from "./preload.ts";
import { alphaTestedOrder, shadowOnlyLayer } from "./road.ts";
import {
  cloudShade,
  foliageTint,
  foliageTurned,
  foliageTurning,
} from "./scenery-look.ts";
import {
  groundShade,
  heldRow,
  NearRows,
  type ShadeCopy,
  type ShadeGround,
  type ShadeLook,
  ShadeLevels,
  type ShadePart,
  shadeParts,
  shadeStrip,
  stripRow,
  type ShadeTree,
} from "./scenery-tree-shade.ts";
import {
  type ShadeOrder,
  shadeOrder,
  treeCrowding,
  treeTiles,
  treeVariety,
} from "./scenery-tree-variety.ts";
import {
  canopyLight,
  floodlit,
  type LightAt,
  lampMap,
  skyIrradiance,
} from "./sky-ambient.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const files = import.meta.glob<string>(
  "../../../../content/scenery/trees/*.webp",
  { query: "?url", import: "default", eager: true },
);

export const treeStride = 8;
const stride = treeStride;
const turn = Math.PI * 2;
const highRingFrom = Math.sin((22 * Math.PI) / 180);
const ringFrom = Math.sin((12 * Math.PI) / 180);
const ringTo = Math.sin((32 * Math.PI) / 180);
const shareFloor = 0.002;
const frameInset = 0.012;
const alphaCutoff = 0.42;
const farFrom = 3.2;
const farTo = 7;
const thinnest = 0.1;
const shadowCutoff = 0.5;
const crownRoom = 2.24;
const footReach = 0.425;
const swayRate = 1.1;
const swayReach = 0.012;
const tintSpread = 0.24;
const plainDress: [number, number, number, number] = [1, 1, 1, 1];
const turnedFloor = 0.45;
const sunGain = 19;
const skyGain = 10;
const floodGain = 7.2;
const sunContrast = 1.6;
const skyFacing = 0.8;
const sunFade = 0.2;
const sunTurnedFrom: [number, number] = [0.05, 0.5];
const lampTurnedFrom: [number, number] = [0.01, 0.06];
const lampStep = 8;
const lampFall = 4;
const lampFull = 0.95;
const lampBehind = 0.65;
const lampFacing = 1.1;
const lampMost = 1.3;
const palmLamp = 0.32;
const leafSaturation = 0.95;
const anisotropyLimit = 4;
const sheetColumns = 2;
const leafGamma = 2.2;
const flareGain = 0.3;
const flareTop = 0.9;
const flareCore = 0.35;
const flareEdge = 1.1;
const footTop = 1.3;
const footShade = 0.64;
const understory = 0.56;
const barkFrom = -0.035;
const barkTo = 0.015;
const barkTone: [number, number, number] = [0.76, 0.7, 0.62];
const barkSpread = 0.22;
const groundShadeOrder = 0.5;
const penumbra = 0.007;
const trunkTexels = 7;
const shadeSoftFrom = 6;
const shadeSoftTo = 14;
export const emptyAbove: Partial<Record<Species, [number, number]>> = {
  palm: [0.97, 0.97],
  shrub: [0.72, 0.87],
  mesquite: [0.67, 0.97],
};

export type Species = keyof typeof table.species;
type Shape = (typeof table.species)[Species];
const speciesNames = Object.keys(table.species) as Species[];
export const woodland: Species[] = ["oak", "elm", "ash", "shrub"];
export const boulevard: Species[] = ["palm", "elm"];

export function speciesIndex(name: Species): number {
  return speciesNames.indexOf(name);
}

function fileUrl(name: string): string {
  const entry = Object.entries(files).find(([key]) => key.endsWith(`/${name}`));
  if (!entry) throw new Error(`missing tree asset ${name}`);
  return entry[1];
}

export function treeDownloads(kinds: Species[]): string[] {
  return kinds.flatMap((name) => [
    fileUrl(`${name}.webp`),
    fileUrl(`${name}-light.webp`),
  ]);
}

const eyeModel = uniform(new THREE.Vector3()).setGroup(renderGroup);
const sunModel = uniform(new THREE.Vector3(0, 1, 0)).setGroup(renderGroup);
const sunLight = uniform(new THREE.Color(1, 1, 1)).setGroup(renderGroup);
const shadowRing = uniform(1).setGroup(renderGroup);

type Slot = THREE.InstancedBufferAttribute | THREE.InterleavedBufferAttribute;

interface Instances {
  place: Slot;
  look: Slot;
  frame: Slot;
  vary: Slot;
  dress: Slot;
}

const slotCount = 5;

function slotted(slot: (at: number) => Slot): Instances {
  return {
    place: slot(0),
    look: slot(1),
    frame: slot(2),
    vary: slot(3),
    dress: slot(4),
  };
}

function separate(count: number): Instances {
  return slotted(
    () => new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4),
  );
}

interface Packed extends Instances {
  rows: THREE.InterleavedBuffer;
}

function packed(count: number): Packed {
  const width = slotCount * 4;
  const shared = new THREE.InstancedInterleavedBuffer(
    new Float32Array(count * width),
    width,
  );
  return {
    ...slotted((at) => new THREE.InterleavedBufferAttribute(shared, 4, at * 4)),
    rows: shared,
  };
}

function read(slot: Slot): THREE.Node<"vec4"> {
  if (slot instanceof THREE.InstancedBufferAttribute)
    return vec4(instancedBufferAttribute(slot) as ReturnType<typeof vec4>);
  const { data, offset } = slot;
  return vec4(
    instancedBufferAttribute<"vec4">(data, "vec4", data.stride, offset),
  );
}

export type Dress = Partial<
  Record<Species, [number, number, number, number]>
> & {
  lamplit?: [number, number, number];
  shadowAtFoot?: true;
  shadeOn?: ShadeGround;
  shadeAlso?: () => number[];
};

interface Lean {
  sine: THREE.Node<"float">;
  cosine: THREE.Node<"float">;
}

interface View {
  toward: (centre: THREE.Node<"vec3">) => THREE.Node<"vec3">;
  ring: (direction: THREE.Node<"vec3">) => THREE.Node<"float">;
  lean: (ring: THREE.Node<"float">) => Lean;
  narrow?: boolean;
  cut?: Cut | undefined;
}

interface Cut {
  upTo: (tree: ShadeTree) => THREE.Node<"float">;
  row: THREE.Node<"float">;
  width: THREE.Node<"float">;
}

interface Billboard {
  place: THREE.Node<"vec4">;
  look: THREE.Node<"vec4">;
  direction: THREE.Node<"vec3">;
  position: THREE.Node<"vec3">;
  right: THREE.Node<"vec3">;
  up: THREE.Node<"vec3">;
  toward: THREE.Node<"vec3">;
  low: [THREE.Node<"vec2">, THREE.Node<"vec2">];
  high: [THREE.Node<"vec2">, THREE.Node<"vec2">];
  blend: THREE.Node<"float">;
  ring: THREE.Node<"float">;
  across: THREE.Node<"float">;
  rise: THREE.Node<"float">;
  row: THREE.Node<"float">;
  mirror: THREE.Node<"float">;
  metres: THREE.Node<"float">;
  span: THREE.Node<"float">;
  crowd: THREE.Node<"float">;
}

function frameUv(
  kind: THREE.Node<"float">,
  index: THREE.Node<"float">,
  across: THREE.Node<"float">,
  rise: THREE.Node<"float">,
  sheetRows: number,
): THREE.Node<"vec2"> {
  const column = index.mod(table.columns);
  const row = floor(index.div(table.columns));
  const inSheet = vec2(
    column.add(across.add(0.5)).div(table.columns),
    row.add(float(1).sub(rise)).div(table.rows),
  );
  const cell = vec2(kind.mod(sheetColumns), floor(kind.div(sheetColumns)));
  return cell.add(inSheet).div(vec2(sheetColumns, sheetRows));
}

function billboard(
  instances: Instances,
  view: View,
  sheetRows: number,
): Billboard {
  const place = read(instances.place);
  const look = read(instances.look);
  const shape = read(instances.frame);
  const vary = read(instances.vary);
  const mirror = vary.x.sign();
  const width = vary.x.abs();
  const height = place.w;
  const direction = view.toward(place.xyz.add(vec3(0, height.mul(0.5), 0)));
  const level = view.ring(direction);
  const lean = view.lean(level);
  const flat = normalize(vec2(direction.x, direction.z));
  const right = vec3(flat.y, 0, flat.x.negate());
  const outward = vec3(flat.x, 0, flat.y);
  const up = vec3(0, 1, 0).mul(lean.cosine).sub(outward.mul(lean.sine));
  const facing = outward.mul(lean.cosine).add(vec3(0, 1, 0).mul(lean.sine));
  const size = mix(shape.x, shape.y, level);
  const drop = mix(shape.z, shape.w, level);
  const card = positionGeometry.x.clamp(-0.5 + frameInset, 0.5 - frameInset);
  const span = size.mul(height).mul(width);
  const narrowed = view.narrow ? card.mul(look.z) : card;
  const across = view.cut ? narrowed.mul(view.cut.width) : narrowed;
  const row = view.cut
    ? view.cut.row.min(
        view.cut.upTo({
          place,
          lean: vary.yz,
          aside: across.mul(span),
          metres: (share) => float(share).sub(drop).mul(size).mul(height),
        }),
      )
    : positionGeometry.y;
  const rise = row.clamp(frameInset, 1 - frameInset);
  const sway = sin(time.mul(swayRate).add(look.y.mul(40)))
    .mul(swayReach)
    .mul(rise.mul(rise));
  const metres = rise.sub(drop).mul(size).mul(height);
  const position = place.xyz
    .add(right.mul(across.add(sway).mul(span)))
    .add(up.mul(metres))
    .add(vec3(vary.y, 0, vary.z).mul(metres.max(0)));
  const angle = atan(flat.y.negate(), flat.x).sub(look.y.mul(turn));
  const frame = fract(angle.mul(mirror).div(turn)).mul(table.azimuths);
  const first = floor(frame);
  const second = first.add(1).mod(table.azimuths);
  const uvAt = (index: THREE.Node<"float">) =>
    frameUv(look.x, index, across.mul(mirror), rise, sheetRows);
  return {
    place,
    look,
    direction,
    position,
    right,
    up,
    toward: facing,
    low: [uvAt(first), uvAt(second)],
    high: [uvAt(first.add(table.azimuths)), uvAt(second.add(table.azimuths))],
    blend: fract(frame),
    ring: level,
    across,
    rise,
    row,
    mirror,
    metres,
    span,
    crowd: vary.w,
  };
}

interface Framed {
  share: THREE.Node<"float">;
  rise: THREE.Node<"float">;
  crowd: THREE.Node<"float">;
  metres: THREE.Node<"float">;
  spare: THREE.Node<"float">;
  texels: (sheet: THREE.Texture) => THREE.Node<"float">;
  near: (
    sheet: THREE.Texture,
    blur?: THREE.Node<"float">,
  ) => THREE.Node<"vec4">;
  far: (sheet: THREE.Texture) => THREE.Node<"vec4">;
}

function framed(quad: Billboard, spare: THREE.Node<"float">): Framed {
  const [lowStart, lowEnd] = quad.low;
  const [highStart, highEnd] = quad.high;
  const low = varying(vec4(lowStart, lowEnd));
  const high = varying(vec4(highStart, highEnd));
  const mixes = varying(
    vec4(quad.blend, quad.ring, positionGeometry.y, quad.crowd),
  );
  const foot = varying(
    vec4(
      quad.metres,
      quad.across.mul(quad.span),
      quad.mirror.div(quad.span.mul(table.columns * sheetColumns)),
      spare,
    ),
  );
  const metres = foot.x;
  const reach = foot.y;
  const lift = float(1).sub(metres.div(flareTop).clamp(0, 1));
  const core = float(1).sub(smoothstep(flareCore, flareEdge, reach.abs()));
  const pull = lift.mul(lift).mul(core).mul(flareGain);
  const pulled = vec2(reach.mul(foot.z).mul(pull).negate(), 0);
  const blend = mixes.x;
  const ring = mixes.y;
  const upper = ring.greaterThan(0.5);
  const first = select(upper, high.xy, low.xy).add(pulled);
  const second = select(upper, high.zw, low.zw).add(pulled);
  const otherFirst = select(upper, low.xy, high.xy).add(pulled);
  const otherSecond = select(upper, low.zw, high.zw).add(pulled);
  const across = dFdx(first);
  const down = dFdy(first);
  return {
    share: select(upper, float(1).sub(ring), ring),
    rise: mixes.z,
    crowd: mixes.w,
    metres,
    spare: foot.w,
    texels: (sheet) => {
      const size = vec2(sizeOf(sheet));
      return across.mul(size).length().max(down.mul(size).length());
    },
    near: (sheet, blur) => {
      const read = (at: THREE.Node<"vec2">) =>
        blur ? texture(sheet, at).bias(blur) : texture(sheet, at);
      return mix(read(first), read(second), blend);
    },
    far: (sheet) =>
      mix(
        texture(sheet, otherFirst).grad(across, down),
        texture(sheet, otherSecond).grad(across, down),
        blend,
      ),
  };
}

function crisp(
  cover: THREE.Node<"float">,
  edge: THREE.Node<"float">,
): THREE.Node<"float"> {
  return cover.sub(alphaCutoff).div(edge).add(0.5).clamp(0, 1);
}

function settled(
  sharp: THREE.Node<"float">,
  soft: THREE.Node<"float">,
  far: THREE.Node<"float">,
): THREE.Node<"float"> {
  const close = smoothstep(
    float(alphaCutoff),
    fwidth(sharp).add(alphaCutoff),
    sharp,
  );
  return mix(close, soft, far);
}

type Shares = [THREE.Node<"float">, THREE.Node<"float">, THREE.Node<"float">];

function lightShares(
  toEye: THREE.Node<"vec3">,
  flat: THREE.Node<"vec2">,
  [scattered, single]: [number, number],
): Shares {
  const seen = normalize(vec2(toEye.x, toEye.z.negate()));
  const low = flat.length();
  const lit = flat.div(low.max(1e-4));
  const cosine = seen.dot(lit);
  const sine = seen.x.mul(lit.y).sub(seen.y.mul(lit.x));
  const share = (turn: number) =>
    cosine
      .mul(Math.cos(turn))
      .add(sine.mul(Math.sin(turn)))
      .mul(2)
      .add(1)
      .div(3)
      .max(0);
  const [front, right, left] = table.sunTurns.map((degrees) =>
    share((degrees * Math.PI) / 180),
  ) as Shares;
  const total = front.add(right).add(left).max(1e-3);
  const directed = smoothstep(scattered, single, low);
  const even = float(1 / 3);
  return [
    mix(even, front.div(total), directed),
    mix(even, right.div(total), directed),
    mix(even, left.div(total), directed),
  ];
}

function bakedLight(
  baked: THREE.Node<"vec3">,
  [front, right, left]: Shares,
): THREE.Node<"float"> {
  return baked.x
    .mul(front)
    .add(baked.y.mul(right))
    .add(baked.z.mul(left))
    .div(table.lightScale);
}

function lampLight(
  quad: Billboard,
  at: LightAt,
  flipped: THREE.Node<"float">,
  slim: THREE.Node<"float">,
  baked: THREE.Node<"vec3">,
): THREE.Node<"vec3"> {
  const read = (east: number, south: number) =>
    at(
      modelWorldMatrix.mul(vec4(quad.place.xyz.add(vec3(east, 0, south)), 1))
        .xy,
    );
  const east = read(lampStep, 0);
  const west = read(-lampStep, 0);
  const north = read(0, -lampStep);
  const south = read(0, lampStep);
  const level = east.add(west).add(north).add(south).div(4);
  const slope = vec2(east.sub(west), north.sub(south)).div(2);
  const [front, right, left] = lightShares(
    quad.direction,
    slope.div(level.max(1e-3)),
    lampTurnedFrom,
  );
  const lamp = varying(
    vec4(
      front,
      mix(right, left, flipped),
      mix(left, right, flipped),
      level
        .add(slope.length())
        .min(lampFull)
        .pow(lampFall)
        .mul(front.mul(lampFacing).add(lampBehind).min(lampMost))
        .mul(mix(float(1), float(palmLamp), slim)),
    ),
  );
  return sunLight.mul(lamp.w).mul(bakedLight(baked, [lamp.x, lamp.y, lamp.z]));
}

function foliage(
  albedo: THREE.Texture,
  light: THREE.Texture,
  instances: Instances,
  slender: number,
  lamplit: Dress["lamplit"],
): THREE.Material {
  const sheetRows = rowsOf(albedo);
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    alphaToCoverage: true,
  });
  const [, high = 40] = table.rings;
  const tilt = (high * Math.PI) / 180;
  const quad = billboard(
    instances,
    {
      toward: (centre) => eyeModel.sub(centre),
      ring: (direction) =>
        smoothstep(ringFrom, ringTo, direction.y.div(direction.length())),
      lean: (ring) => ({
        sine: ring.mul(Math.sin(tilt)),
        cosine: mix(float(1), float(Math.cos(tilt)), ring),
      }),
    },
    sheetRows,
  );
  material.positionNode = quad.position;
  const worn = read(instances.dress);
  const [facing, east, west] = lightShares(
    quad.direction,
    vec2(sunModel.x, sunModel.z.negate()),
    sunTurnedFrom,
  );
  const flipped = step(quad.mirror, 0);
  const seen = framed(quad, mix(west, east, flipped));
  const dress = varying(worn);
  const tinted = varying(
    vec4(
      mix(
        vec3(1).sub(vec3(tintSpread, tintSpread * 0.4, tintSpread)),
        vec3(1).add(vec3(tintSpread * 0.6, tintSpread * 0.5, 0)),
        quad.look.z,
      )
        .mul(foliageTint)
        .mul(
          mix(
            vec3(1),
            foliageTurned,
            step(quad.look.w, foliageTurning).mul(
              mix(float(turnedFloor), float(1), quad.look.z),
            ),
          ),
        )
        .mul(worn.xyz),
      facing,
    ),
  );
  const barked = varying(
    vec4(
      vec3(...barkTone).mul(
        mix(float(1 - barkSpread), float(1 + barkSpread), quad.look.z),
      ),
      mix(east, west, flipped),
    ),
  );
  const slim = step(quad.look.x.sub(slender).abs(), float(0.5));
  const thin = slender < 0 ? float(0) : varying(slim);
  const tint = tinted.xyz;
  const front = tinted.w;
  const bark = barked.xyz;
  const right = barked.w;
  const left = seen.spare;
  const { metres, crowd, rise } = seen;
  const lamps = Fn(() => canopyLight())();
  const sky = Fn(() =>
    skyIrradiance(float(skyFacing)).mul(floodlit() ? floodGain : skyGain),
  )();
  material.colorNode = Fn(() => {
    const picture = seen.near(albedo).toVar();
    const edge = fwidth(picture.a).max(1e-3);
    const alpha = crisp(picture.a.mul(dress.w), edge).toVar();
    const soft = picture.a.toVar();
    const baked = seen.near(light).rgb.toVar();
    If(seen.share.greaterThan(shareFloor), () => {
      const other = seen.far(albedo);
      alpha.assign(mix(alpha, crisp(other.a.mul(dress.w), edge), seen.share));
      soft.assign(mix(soft, other.a, seen.share));
      picture.assign(mix(picture, other, seen.share));
      baked.assign(mix(baked, seen.far(light).rgb, seen.share));
    });
    const paint = picture.rgb.div(picture.a.max(1e-3));
    const leaf = paint.pow(leafGamma);
    const greenest = paint.g.sub(paint.r.max(paint.b));
    const brightest = paint.g.max(paint.r).max(paint.b).add(1e-3);
    const woody = float(1).sub(
      smoothstep(barkFrom, barkTo, greenest.div(brightest)),
    );
    const at = lamplit ? lampMap() : null;
    const sun =
      lamplit && at
        ? lampLight(quad, at, flipped, slim, baked).mul(vec3(...lamplit))
        : sunLight
            .mul(cloudShade())
            .mul(lamps)
            .mul(
              bakedLight(baked, [front, right, left])
                .pow(sunContrast)
                .mul(smoothstep(0, sunFade, sunModel.y)),
            )
            .mul(sunGain);
    const foot = mix(
      float(footShade),
      float(1),
      smoothstep(0, footTop, metres),
    );
    const canopy = mix(
      float(1),
      mix(float(understory), float(1), smoothstep(0.3, 0.85, rise)),
      crowd,
    );
    const shade = smoothstep(0.02, 0.68, rise)
      .mul(0.44)
      .add(0.59)
      .mul(foot)
      .mul(canopy);
    const hue = leaf.mul(mix(tint, bark, woody)).mul(shade);
    const rim = smoothstep(0.72, 0.12, picture.a)
      .mul(smoothstep(0.32, 0.93, rise))
      .mul(float(1).sub(woody));
    const lit = mix(
      vec3(hue.dot(vec3(0.2126, 0.7152, 0.0722))),
      hue,
      leafSaturation,
    )
      .mul(sun.add(sky).mul(rim.mul(0.31).add(1)))
      .div(Math.PI);
    const far = smoothstep(farFrom, farTo, seen.texels(albedo)).mul(thin);
    const cover = settled(alpha, soft.mul(dress.w), far).toVar();
    Discard(cover.lessThanEqual(far.mul(thinnest)));
    return vec4(lit, cover);
  })();
  return material;
}

export function crownShare({ spread, sizes }: Shape): number {
  return Math.min(1, (crownRoom * spread) / Math.min(...sizes));
}

function withinFoot(
  quad: Billboard,
  radius: THREE.Node<"float">,
  level: THREE.Node<"float">,
): THREE.Node<"bool"> {
  const spot = varying(
    vec3(quad.across.mul(quad.span), quad.metres.div(level), radius),
  );
  return spot.y.greaterThan(0).or(spot.xy.length().lessThan(spot.z));
}

function sunLevel(): THREE.Node<"float"> {
  return sunModel.y.clamp(0.05, 0.98);
}

function sunCard(
  instances: Instances,
  sheetRows: number,
  narrow: boolean,
  cut?: View["cut"],
) {
  const level = sunLevel();
  const cosine = float(1).sub(level.mul(level)).sqrt();
  const quad = billboard(
    instances,
    {
      toward: () => sunModel,
      ring: () => shadowRing,
      narrow,
      cut,
      lean: () => ({ sine: level, cosine }),
    },
    sheetRows,
  );
  const radius = quad.span.mul(quad.look.z).mul(footReach);
  return { quad, level, cosine, radius };
}

function shade(
  albedo: THREE.Texture,
  instances: Instances,
  atFoot: boolean,
): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const { quad, level, cosine, radius } = sunCard(
    instances,
    rowsOf(albedo),
    atFoot,
  );
  const spread = quad.place.w.mul(quad.look.z);
  material.positionNode = atFoot
    ? quad.position.add(sunModel.mul(radius.mul(cosine)))
    : quad.position.sub(sunModel.mul(spread));
  const cover = framed(quad, float(0)).near(albedo).a;
  const solid = cover.greaterThan(shadowCutoff);
  material.colorNode = vec4(0, 0, 0, cover);
  material.maskShadowNode = atFoot
    ? solid.and(withinFoot(quad, radius, level))
    : solid;
  return material;
}

function layGround(
  albedo: THREE.Texture,
  instances: Instances,
  slopes: THREE.InstancedBufferAttribute | null,
  slender: number,
  look: ShadeLook,
): THREE.Material {
  const held = read(instances.dress);
  const levels = slopes && read(slopes);
  const own = read(instances.look);
  const { row, palm } = stripRow(shadowRing);
  const { quad, level, radius } = sunCard(instances, rowsOf(albedo), true, {
    upTo: (tree) =>
      heldRow(
        tree,
        { eye: eyeModel, toward: sunModel, level: sunLevel() },
        levels,
        held,
      ),
    row: row.min(mix(own.w, read(instances.vary).w, shadowRing)),
    width: select(own.x.sub(slender).abs().lessThan(0.5), palm, 1),
  });
  const texel = quad.span.mul(table.columns * sheetColumns);
  const flight = quad.position.y.sub(quad.place.y).max(0).div(level);
  const seen = framed(
    quad,
    flight.mul(penumbra).mul(sizeOf(albedo).x).div(texel).min(trunkTexels),
  );
  const { a } = seen.near(
    albedo,
    log2(seen.spare.div(seen.texels(albedo)).max(1)),
  );
  const sharp = a.sub(shadowCutoff).div(fwidth(a).max(1e-3)).add(0.5);
  const soft = smoothstep(shadeSoftFrom, shadeSoftTo, seen.texels(albedo));
  const crisp = sharp.clamp(0, 1).mul(4).round().div(4);
  const cover = mix(crisp, a, soft);
  return groundShade(
    quad,
    cover.mul(select(withinFoot(quad, radius, level), 1, 0)),
    { eye: eyeModel, toward: sunModel, level },
    levels,
    held,
    look,
  );
}

function rowsOf(sheet: THREE.Texture): number {
  return Number(sheet.userData["rows"]);
}

function sizeOf(sheet: THREE.Texture): THREE.Vector2 {
  return sheet.userData["size"] as THREE.Vector2;
}

function sheet(pictures: ImageBitmap[], anisotropy: number): THREE.Texture {
  const [first] = pictures;
  if (!first) throw new Error("no tree pictures");
  const sheetRows = Math.ceil(pictures.length / sheetColumns);
  const canvas = new OffscreenCanvas(
    first.width * sheetColumns,
    first.height * sheetRows,
  );
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas for the tree sheet");
  pictures.forEach((picture, index) => {
    context.drawImage(
      picture,
      (index % sheetColumns) * first.width,
      Math.floor(index / sheetColumns) * first.height,
      first.width,
      first.height,
    );
  });
  for (const picture of pictures) picture.close();
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.premultiplyAlpha = true;
  map.colorSpace = THREE.NoColorSpace;
  map.anisotropy = Math.min(anisotropy, anisotropyLimit);
  map.userData["rows"] = sheetRows;
  map.userData["size"] = new THREE.Vector2(canvas.width, canvas.height);
  return releaseOnceUploaded(map);
}

function quadGeometry(): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  return plane;
}

function field(values: Float32Array, at: number): number {
  return values[at] ?? 0;
}

interface Planting {
  values: Float32Array;
  crowding: Float32Array;
  third: (shape: Shape, seed: number) => number;
  kinds: Species[];
  dresses: Dress;
}

function plant(
  instances: Instances,
  i: number,
  source: number,
  { values, crowding, third, kinds, dresses }: Planting,
): number {
  const x = field(values, source);
  const north = field(values, source + 1);
  const up = field(values, source + 2);
  const height = field(values, source + 3);
  const kind = Math.round(field(values, source + 4));
  const seed = field(values, source + 5);
  const name = speciesNames[kind] ?? "oak";
  const variety = treeVariety(x, north, height, seed, name === "palm");
  const width = (field(values, source + 7) || 1) * variety.widen;
  const [red, green, blue, cover] = dresses[name] ?? plainDress;
  const [warm, mid, cool] = variety.tone;
  const shape = table.species[name];
  const [low = 1, high = 1] = shape.sizes;
  const [lowDrop = 0, highDrop = 0] = shape.drops;
  instances.place.setXYZW(i, x, up, -north, height);
  instances.look.setXYZW(
    i,
    Math.max(0, kinds.indexOf(name)),
    seed,
    third(shape, seed),
    (seed * 13.7) % 1,
  );
  instances.frame.setXYZW(i, low, high, lowDrop, highDrop);
  instances.vary.setXYZW(
    i,
    width * variety.mirror,
    variety.lean[0],
    -variety.lean[1],
    crowding[source / stride] ?? 0,
  );
  instances.dress.setXYZW(
    i,
    red * warm,
    green * mid,
    blue * cool,
    cover * variety.thin,
  );
  return height * Math.max(low, high) * 2 * Math.max(width, variety.widen);
}

function instanced(
  plane: THREE.BufferGeometry,
  values: Float32Array,
  indices: number[],
  crowding: Float32Array,
  material: (instances: Instances) => THREE.Material,
  third: (shape: Shape, seed: number) => number,
  kinds: Species[],
  dresses: Dress,
): THREE.InstancedMesh {
  const instances = separate(indices.length);
  const mesh = new THREE.InstancedMesh(
    plane,
    material(instances),
    indices.length,
  );
  const planting = { values, crowding, third, kinds, dresses };
  const matrix = new THREE.Matrix4();
  indices.forEach((source, i) => {
    const span = plant(instances, i, source, planting);
    const { place } = instances;
    matrix.makeScale(span, span, span);
    matrix.setPosition(
      place.getX(i),
      field(values, source + 2) - span * 0.25,
      place.getZ(i),
    );
    mesh.setMatrixAt(i, matrix);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

class ShadeBand {
  private readonly meshes: THREE.Mesh[];
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly rows: NearRows;

  constructor(
    albedo: THREE.Texture,
    all: Packed,
    levels: THREE.InstancedBufferAttribute | null,
    { reach, rows, looks }: ShadePart,
    palm: number,
  ) {
    const own = packed(all.place.count);
    const pairs: ShadeCopy[] = [
      { from: all.rows, to: own.rows, width: slotCount * 4 },
    ];
    const ownLevels = levels
      ? new THREE.InstancedBufferAttribute(levels.array.slice(), 4)
      : null;
    if (levels && ownLevels)
      pairs.push({ from: levels, to: ownLevels, width: 4 });
    this.rows = new NearRows(pairs, all.place, reach);
    const strip = shadeStrip(rows);
    this.geometry.index = strip.index;
    this.geometry.attributes = strip.attributes;
    this.meshes = looks.map((look) => {
      const mesh = new THREE.Mesh(
        this.geometry,
        layGround(albedo, own, ownLevels, palm, look),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = groundShadeOrder;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      return mesh;
    });
  }

  follow(root: THREE.Object3D, renewed: boolean): void {
    this.rows.gather(eyeModel.value, sunModel.value, renewed);
    this.geometry.instanceCount = Math.max(1, this.rows.count);
    for (const mesh of this.meshes) {
      if (mesh.parent) continue;
      root.add(mesh);
      mesh.updateWorldMatrix(true, false);
    }
  }

  remember(): Restore {
    const { rows } = this;
    return rememberFields(this, { rows });
  }
}

class FarShade {
  private readonly levels: ShadeLevels | null;
  private readonly bands: ShadeBand[];

  constructor(
    albedo: THREE.Texture,
    values: Float32Array,
    crowding: Float32Array,
    { order, held }: ShadeOrder,
    kinds: Species[],
    dresses: Dress,
    ground: ShadeGround,
  ) {
    const all = packed(order.length);
    const third = crownShare;
    const planting = { values, crowding, third, kinds, dresses };
    order.forEach((source, i) => {
      plant(all, i, source, planting);
      const [x = 0, y = 0, z = 0, w = 0] = held.subarray(i * 4, i * 4 + 4);
      all.dress.setXYZW(i, x, y, z, w);
      const kind = speciesNames[Math.round(field(values, source + 4))];
      const [low, high] = (kind && emptyAbove[kind]) ?? [1, 1];
      all.look.setW(i, low);
      all.vary.setW(i, high);
    });
    this.levels =
      ground === "flat" ? null : new ShadeLevels(ground, all.place, all.frame);
    const levels = this.levels?.levels ?? null;
    this.bands = shadeParts.map(
      (part) => new ShadeBand(albedo, all, levels, part, kinds.indexOf("palm")),
    );
  }

  follow(root: THREE.Object3D): void {
    const high = shadowRing.value > 0;
    const renewed = this.levels?.follow(sunModel.value, high) ?? false;
    for (const band of this.bands) band.follow(root, renewed);
  }

  remember(): Restore {
    const { levels, bands } = this;
    return rememberFields(this, { levels, bands });
  }
}

export class Trees {
  readonly root = new THREE.Group();
  private readonly inverse = new THREE.Matrix4();
  private readonly scratch = new THREE.Vector3();
  private readonly dayCasters: THREE.Object3D[] = [];
  private farShade: FarShade | null = null;
  private layShade: (() => FarShade) | null = null;

  private constructor() {}

  static async load(
    source: string | Promise<Float32Array>,
    anisotropy: number,
    kinds: Species[],
    dresses: Dress = {},
  ): Promise<Trees> {
    const loader = new THREE.ImageBitmapLoader();
    loader.setOptions({ premultiplyAlpha: "none" });
    const picture = (name: string) => loader.loadAsync(fileUrl(name));
    const placed =
      typeof source === "string"
        ? fetch(source)
            .then((response) => response.arrayBuffer())
            .then((buffer) => new Float32Array(buffer))
        : source;
    const [values, colours, lights] = await Promise.all([
      placed,
      Promise.all(kinds.map((name) => picture(`${name}.webp`))),
      Promise.all(kinds.map((name) => picture(`${name}-light.webp`))),
    ]);
    const albedo = sheet(colours, anisotropy);
    const light = sheet(lights, anisotropy);
    const trees = new Trees();
    const plane = quadGeometry();
    const atFoot = dresses.shadowAtFoot ?? false;
    const crowding = treeCrowding(values, stride);
    for (const indices of treeTiles(values, stride).values()) {
      const seen = instanced(
        plane,
        values,
        indices,
        crowding,
        (instances) =>
          foliage(
            albedo,
            light,
            instances,
            kinds.indexOf("palm"),
            dresses.lamplit,
          ),
        (_, seed) => (seed * 7.31) % 1,
        kinds,
        dresses,
      );
      seen.renderOrder = alphaTestedOrder;
      seen.receiveShadow = false;
      seen.castShadow = false;
      trees.root.add(seen);
      const casters = indices.filter((i) => field(values, i + 6) > 0.5);
      if (casters.length === 0) continue;
      const cast = instanced(
        plane,
        values,
        casters,
        crowding,
        (instances) => shade(albedo, instances, atFoot),
        atFoot ? crownShare : ({ spread }) => spread,
        kinds,
        dresses,
      );
      cast.castShadow = true;
      cast.receiveShadow = false;
      cast.layers.set(shadowOnlyLayer);
      if (atFoot) trees.dayCasters.push(cast);
      trees.root.add(cast);
    }
    const { shadeOn, shadeAlso } = dresses;
    if (shadeOn)
      trees.layShade = () => {
        const also = shadeAlso?.() ?? [];
        const rows = new Float32Array(values.length + also.length);
        rows.set(values);
        rows.set(also, values.length);
        return new FarShade(
          albedo,
          rows,
          crowding,
          shadeOrder(rows, stride),
          kinds,
          dresses,
          shadeOn,
        );
      };
    return trees;
  }

  update(eye: THREE.Vector3, sun: THREE.Vector3, light: THREE.Color): void {
    this.root.updateWorldMatrix(true, false);
    this.inverse.copy(this.root.matrixWorld).invert();
    eyeModel.value.copy(this.scratch.copy(eye).applyMatrix4(this.inverse));
    sunModel.value
      .copy(this.scratch.copy(sun).transformDirection(this.inverse))
      .normalize();
    sunLight.value.copy(light);
    shadowRing.value = sunModel.value.y > highRingFrom ? 1 : 0;
    for (const cast of this.dayCasters) cast.visible = !floodlit();
    if (!floodlit()) this.castFar();
  }

  private castFar(): void {
    this.farShade ??= this.layShade?.() ?? null;
    this.layShade = null;
    this.farShade?.follow(this.root);
  }

  remember(): Restore {
    const { farShade } = this;
    return rememberFields(this, { farShade });
  }
}
