import * as THREE from "three/webgpu";
import {
  atan,
  dFdx,
  dFdy,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  instancedBufferAttribute,
  mix,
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
import { canopyLight, floodlit, skyIrradiance } from "./sky-ambient.ts";

const files = import.meta.glob<string>(
  "../../../../content/scenery/trees/*.webp",
  { query: "?url", import: "default", eager: true },
);

export const treeStride = 8;
const stride = treeStride;
const tileSize = 1500;
const turn = Math.PI * 2;
const highRingFrom = Math.sin((22 * Math.PI) / 180);
const ringFrom = Math.sin((12 * Math.PI) / 180);
const ringTo = Math.sin((32 * Math.PI) / 180);
const shareFloor = 0.002;
const frameInset = 0.012;
const alphaCutoff = 0.42;
const shadowCutoff = 0.5;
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
const leafSaturation = 0.95;
const anisotropyLimit = 4;
const sheetColumns = 2;
const leafGamma = 2.2;

export type Species = keyof typeof table.species;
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

interface Instances {
  place: THREE.InstancedBufferAttribute;
  look: THREE.InstancedBufferAttribute;
  frame: THREE.InstancedBufferAttribute;
  width: THREE.InstancedBufferAttribute;
  dress: THREE.InstancedBufferAttribute;
}

export type Dress = Partial<Record<Species, [number, number, number, number]>>;

interface Lean {
  sine: THREE.Node<"float">;
  cosine: THREE.Node<"float">;
}

interface View {
  toward: (centre: THREE.Node<"vec3">) => THREE.Node<"vec3">;
  ring: (direction: THREE.Node<"vec3">) => THREE.Node<"float">;
  lean: (ring: THREE.Node<"float">) => Lean;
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
  const place = vec4(
    instancedBufferAttribute(instances.place) as ReturnType<typeof vec4>,
  );
  const look = vec4(
    instancedBufferAttribute(instances.look) as ReturnType<typeof vec4>,
  );
  const shape = vec4(
    instancedBufferAttribute(instances.frame) as ReturnType<typeof vec4>,
  );
  const width = float(
    instancedBufferAttribute(instances.width) as ReturnType<typeof float>,
  );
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
  const across = positionGeometry.x.clamp(-0.5 + frameInset, 0.5 - frameInset);
  const rise = positionGeometry.y.clamp(frameInset, 1 - frameInset);
  const sway = sin(time.mul(swayRate).add(look.y.mul(40)))
    .mul(swayReach)
    .mul(rise.mul(rise));
  const position = place.xyz
    .add(right.mul(across.add(sway).mul(size).mul(height).mul(width)))
    .add(up.mul(rise.sub(drop).mul(size).mul(height)));
  const angle = atan(flat.y.negate(), flat.x).sub(look.y.mul(turn));
  const frame = fract(angle.div(turn)).mul(table.azimuths);
  const first = floor(frame);
  const second = first.add(1).mod(table.azimuths);
  const uvAt = (index: THREE.Node<"float">) =>
    frameUv(look.x, index, across, rise, sheetRows);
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
  };
}

interface Framed {
  share: THREE.Node<"float">;
  near: (sheet: THREE.Texture) => THREE.Node<"vec4">;
  far: (sheet: THREE.Texture) => THREE.Node<"vec4">;
}

function framed(quad: Billboard): Framed {
  const [lowFirst, lowSecond] = quad.low.map((at) => varying(at));
  const [highFirst, highSecond] = quad.high.map((at) => varying(at));
  const blend = varying(quad.blend);
  const ring = varying(quad.ring);
  const upper = ring.greaterThan(0.5);
  const first = select(upper, highFirst ?? vec2(0), lowFirst ?? vec2(0));
  const second = select(upper, highSecond ?? vec2(0), lowSecond ?? vec2(0));
  const otherFirst = select(upper, lowFirst ?? vec2(0), highFirst ?? vec2(0));
  const otherSecond = select(
    upper,
    lowSecond ?? vec2(0),
    highSecond ?? vec2(0),
  );
  const across = dFdx(first);
  const down = dFdy(first);
  return {
    share: select(upper, float(1).sub(ring), ring),
    near: (sheet) => mix(texture(sheet, first), texture(sheet, second), blend),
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

function sunShares(
  toEye: THREE.Node<"vec3">,
): [THREE.Node<"float">, THREE.Node<"float">, THREE.Node<"float">] {
  const seen = normalize(vec2(toEye.x, toEye.z.negate()));
  const flat = vec2(sunModel.x, sunModel.z.negate());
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
  ) as [THREE.Node<"float">, THREE.Node<"float">, THREE.Node<"float">];
  const total = front.add(right).add(left).max(1e-3);
  const directed = smoothstep(0.05, 0.5, low);
  const even = float(1 / 3);
  return [
    mix(even, front.div(total), directed),
    mix(even, right.div(total), directed),
    mix(even, left.div(total), directed),
  ];
}

function foliage(
  albedo: THREE.Texture,
  light: THREE.Texture,
  instances: Instances,
): THREE.Material {
  const sheetRows = rowsOf(albedo);
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    alphaTest: alphaCutoff,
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
  const seen = framed(quad);
  const dress = varying(
    vec4(instancedBufferAttribute(instances.dress) as ReturnType<typeof vec4>),
  );
  const tint = varying(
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
      .mul(dress.xyz),
  );
  const shares = sunShares(quad.direction).map((share) => varying(share));
  const [front = float(0), right = float(0), left = float(0)] = shares;
  const lamps = Fn(() => canopyLight())();
  const sky = Fn(() =>
    skyIrradiance(float(skyFacing)).mul(floodlit() ? floodGain : skyGain),
  )();
  material.colorNode = Fn(() => {
    const picture = seen.near(albedo).toVar();
    const edge = fwidth(picture.a).max(1e-3);
    const alpha = crisp(picture.a.mul(dress.w), edge).toVar();
    const baked = seen.near(light).rgb.toVar();
    If(seen.share.greaterThan(shareFloor), () => {
      const other = seen.far(albedo);
      alpha.assign(mix(alpha, crisp(other.a.mul(dress.w), edge), seen.share));
      picture.assign(mix(picture, other, seen.share));
      baked.assign(mix(baked, seen.far(light).rgb, seen.share));
    });
    const leaf = picture.rgb.div(picture.a.max(1e-3)).pow(leafGamma);
    const direct = baked.x
      .mul(front)
      .add(baked.y.mul(right))
      .add(baked.z.mul(left))
      .div(table.lightScale)
      .pow(sunContrast)
      .mul(smoothstep(0, sunFade, sunModel.y));
    const sun = sunLight.mul(cloudShade()).mul(lamps).mul(direct).mul(sunGain);
    const rise = varying(positionGeometry.y);
    const shade = smoothstep(0.02, 0.68, rise).mul(0.44).add(0.59);
    const hue = leaf.mul(tint).mul(shade);
    const rim = smoothstep(0.72, 0.12, picture.a).mul(
      smoothstep(0.32, 0.93, rise),
    );
    const lit = mix(
      vec3(hue.dot(vec3(0.2126, 0.7152, 0.0722))),
      hue,
      leafSaturation,
    )
      .mul(sun.add(sky).mul(rim.mul(0.31).add(1)))
      .div(Math.PI);
    return vec4(lit, alpha);
  })();
  return material;
}

function shade(albedo: THREE.Texture, instances: Instances): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const level = sunModel.y.clamp(0.05, 0.98);
  const quad = billboard(
    instances,
    {
      toward: () => sunModel,
      ring: () => shadowRing,
      lean: () => ({
        sine: level,
        cosine: float(1).sub(level.mul(level)).sqrt(),
      }),
    },
    rowsOf(albedo),
  );
  const spread = quad.place.w.mul(quad.look.z);
  material.positionNode = quad.position.sub(sunModel.mul(spread));
  const cover = framed(quad).near(albedo).a;
  material.colorNode = vec4(0, 0, 0, cover);
  material.maskShadowNode = cover.greaterThan(shadowCutoff);
  return material;
}

function rowsOf(sheet: THREE.Texture): number {
  return Number(sheet.userData["rows"]);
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
  return releaseOnceUploaded(map);
}

function tileKey(x: number, z: number): string {
  return `${String(Math.floor(x / tileSize))}|${String(Math.floor(z / tileSize))}`;
}

function quadGeometry(): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  return plane;
}

function field(values: Float32Array, at: number): number {
  return values[at] ?? 0;
}

function instanced(
  plane: THREE.BufferGeometry,
  values: Float32Array,
  indices: number[],
  material: (instances: Instances) => THREE.Material,
  spreadInTint: boolean,
  kinds: Species[],
  dresses: Dress,
): THREE.InstancedMesh {
  const instances: Instances = {
    place: new THREE.InstancedBufferAttribute(
      new Float32Array(indices.length * 4),
      4,
    ),
    look: new THREE.InstancedBufferAttribute(
      new Float32Array(indices.length * 4),
      4,
    ),
    frame: new THREE.InstancedBufferAttribute(
      new Float32Array(indices.length * 4),
      4,
    ),
    width: new THREE.InstancedBufferAttribute(
      new Float32Array(indices.length),
      1,
    ),
    dress: new THREE.InstancedBufferAttribute(
      new Float32Array(indices.length * 4),
      4,
    ),
  };
  const mesh = new THREE.InstancedMesh(
    plane,
    material(instances),
    indices.length,
  );
  const matrix = new THREE.Matrix4();
  indices.forEach((source, i) => {
    const x = field(values, source);
    const north = field(values, source + 1);
    const up = field(values, source + 2);
    const height = field(values, source + 3);
    const kind = Math.round(field(values, source + 4));
    const seed = field(values, source + 5);
    const width = Math.max(1, field(values, source + 7));
    const name = speciesNames[kind] ?? "oak";
    const shape = table.species[name];
    const [low = 1, high = 1] = shape.sizes;
    const [lowDrop = 0, highDrop = 0] = shape.drops;
    instances.place.setXYZW(i, x, up, -north, height);
    instances.look.setXYZW(
      i,
      Math.max(0, kinds.indexOf(name)),
      seed,
      spreadInTint ? shape.spread : (seed * 7.31) % 1,
      (seed * 13.7) % 1,
    );
    instances.frame.setXYZW(i, low, high, lowDrop, highDrop);
    instances.width.setX(i, width);
    instances.dress.setXYZW(i, ...(dresses[name] ?? plainDress));
    const span = height * Math.max(low, high) * 2 * width;
    matrix.makeScale(span, span, span);
    matrix.setPosition(x, up - span * 0.25, -north);
    mesh.setMatrixAt(i, matrix);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

export class Trees {
  readonly root = new THREE.Group();
  private readonly inverse = new THREE.Matrix4();
  private readonly scratch = new THREE.Vector3();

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
    const tiles = new Map<string, number[]>();
    for (let i = 0; i < values.length; i += stride) {
      const key = tileKey(field(values, i), -field(values, i + 1));
      const list = tiles.get(key) ?? [];
      list.push(i);
      tiles.set(key, list);
    }
    for (const indices of tiles.values()) {
      const seen = instanced(
        plane,
        values,
        indices,
        (instances) => foliage(albedo, light, instances),
        false,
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
        (instances) => shade(albedo, instances),
        true,
        kinds,
        dresses,
      );
      cast.castShadow = true;
      cast.receiveShadow = false;
      cast.layers.set(shadowOnlyLayer);
      trees.root.add(cast);
    }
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
  }
}
