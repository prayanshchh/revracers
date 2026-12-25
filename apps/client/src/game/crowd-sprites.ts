import * as THREE from "three/webgpu";
import {
  attribute,
  cos,
  Discard,
  float,
  floor,
  Fn,
  ivec2,
  mix,
  normalize,
  positionGeometry,
  renderGroup,
  sin,
  smoothstep,
  step,
  texture,
  textureLoad,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { boneCount, type FanAsset, type PoseBook } from "./crowd-asset.ts";
import { acts, spriteFrames } from "./crowd-acts.ts";
import { type Member, patterns } from "./crowd-cast.ts";
import { actRow, type CastModels, propStride } from "./crowd-models.ts";
import {
  crowdTint,
  fillLight,
  type FigureInputs,
  nearEye,
  nearReach,
} from "./crowd-near.ts";
import { fanPoint, hiddenProp, painted, surfaceOf } from "./crowd-paint.ts";
import {
  aroundUp,
  behaviour,
  fanAttributes,
  skinned,
  stillRig,
  unpacked,
} from "./crowd-pose.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";

const cellPixels = [40, 80] as const;
export const cellMetres = [1.2, 2.4] as const;
export const cellFloor = 0.12;
export const spriteViews = [0, 0.66, 1.36] as const;
const viewEdges = [0.33, 1.0] as const;
const viewStagger = 0.2;
const sheetWidth = 4096;
const columns = Math.floor(sheetWidth / cellPixels[0]);
const padding = 1.5;
const bakeSamples = 4;
const bakeGroup = 2;
const alphaCutoff = 0.5;
const farCutoff = 0.3;
const cutoffNear = 45;
const cutoffFar = 220;
const margin = [2 / cellPixels[0], 2 / cellPixels[1]] as const;
const seatShade = 0.55;
const gazeShare = 0.55;

export const crowdEye = uniform(new THREE.Vector3()).setGroup(renderGroup);

interface Snap {
  row: number;
  prop: number;
}

export function snaps(asset: FanAsset, book: PoseBook): Snap[] {
  return acts.flatMap(({ clip, pose = clip, frames, prop }) => {
    const { start, count } = actRow(book, asset, pose);
    return frames.map((share) => ({ row: start + share * count, prop }));
  });
}

export interface CrowdSheets {
  colour: THREE.Texture;
  dyes: THREE.Texture;
  boxes: THREE.DataTexture;
  rows: number;
}

function bakeMaterial(
  { signals, reach, cloths }: FigureInputs,
  rows: number,
  dyes: boolean,
): THREE.NodeMaterial {
  const material = new THREE.NodeMaterial();
  material.side = THREE.DoubleSide;
  const shot = attribute<"vec4">("shot", "vec4");
  const cast = attribute<"vec2">("shotCast", "vec2");
  const point = fanPoint(reach);
  const { place, normal } = skinned(
    point,
    stillRig(signals, point.bones, shot.x),
  );
  const gone = hiddenProp(point, shot.z);
  const posed = aroundUp(place.mul(gone.oneMinus()), shot.y);
  const local = vec2(
    posed.x.div(cellMetres[0]).add(0.5),
    posed.y.add(cellFloor).div(cellMetres[1]),
  );
  const corner = vec2(shot.w.mod(columns), floor(shot.w.div(columns)));
  const sheet = corner
    .add(vec2(local.x, local.y.oneMinus()))
    .div(vec2(columns, rows));
  material.vertexNode = vec4(
    sheet.x
      .mul(2 * columns * cellPixels[0])
      .div(sheetWidth)
      .sub(1),
    sheet.y.mul(-2).add(1),
    posed.z.mul(0.2).add(0.5),
    1,
  );
  const inside = varying(local);
  const paint = painted(
    surfaceOf(point, varying(point.kind)),
    cloths,
    varying(cast.x),
  );
  const facing = varying(aroundUp(normal, shot.y));
  const round = facing.y.mul(0.2).add(facing.z.abs().mul(0.16)).add(0.76);
  const edge = vec2(padding / cellPixels[0], padding / cellPixels[1]);
  const within = step(edge.x, inside.x)
    .mul(step(inside.x, edge.x.oneMinus()))
    .mul(step(edge.y, inside.y))
    .mul(step(inside.y, edge.y.oneMinus()));
  const inked = dyes
    ? vec4(paint.shirt, paint.second, paint.trousers, paint.cap).mul(round)
    : vec4(paint.rest.mul(round), 1);
  material.fragmentNode = Fn(() => {
    Discard(within.lessThan(0.5));
    return inked;
  })();
  return material;
}

function target(
  height: number,
  dyes: boolean,
  options: THREE.RenderTargetOptions,
): THREE.RenderTarget {
  const made = new THREE.RenderTarget(sheetWidth, height, options);
  made.texture.colorSpace = dyes ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  return made;
}

function draw(
  renderer: THREE.WebGPURenderer,
  bench: THREE.RenderTarget,
  meshes: THREE.Mesh[],
): void {
  const scene = new THREE.Scene();
  const { autoClear } = renderer;
  const camera = new THREE.OrthographicCamera();
  renderer.setRenderTarget(bench);
  for (let from = 0; from < meshes.length; from += bakeGroup) {
    scene.clear();
    scene.add(...meshes.slice(from, from + bakeGroup));
    renderer.render(scene, camera);
    renderer.autoClear = false;
  }
  renderer.autoClear = autoClear;
}

interface Outline {
  spots: Float32Array;
  gear: Uint8Array;
}

function outlineOf(
  { attributes, index }: CastModels,
  { first, count }: { first: number; count: number },
  reach: number,
): Outline {
  const place = attributes["fanPlace"]?.array as Int16Array;
  const bones = attributes["fanBones"]?.array as Uint8Array;
  const corners = [
    ...new Set((index.array as Uint32Array).subarray(first, first + count)),
  ];
  const spots = new Float32Array(corners.length * 3);
  const gear = new Uint8Array(corners.length * 2);
  corners.forEach((corner, i) => {
    const at = corner * 4;
    spots.set(place.subarray(at, at + 3), i * 3);
    gear[i * 2] = (bones[at] as number) % (boneCount + 1);
    gear[i * 2 + 1] = Math.floor((bones[at + 2] as number) / propStride);
  });
  for (let i = 0; i < spots.length; i++)
    spots[i] = ((spots[i] as number) * reach) / 32767;
  return { spots, gear };
}

function posedBox(
  { spots, gear }: Outline,
  bones: Float32Array,
  prop: number,
  angle: number,
): number[] {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < gear.length; i += 2) {
    const held = gear[i + 1] as number;
    if (held > 0 && held !== prop) continue;
    const m = (gear[i] as number) * 16;
    const k = (i / 2) * 3;
    const px = spots[k] as number;
    const py = spots[k + 1] as number;
    const pz = spots[k + 2] as number;
    const along = (row: number) =>
      (bones[m + row] as number) * px +
      (bones[m + 4 + row] as number) * py +
      (bones[m + 8 + row] as number) * pz +
      (bones[m + 12 + row] as number);
    const x = along(0) * c + along(2) * s;
    const y = along(1);
    left = Math.min(left, x);
    right = Math.max(right, x);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  const [wide, tall] = cellMetres;
  return [
    left / wide + 0.5 - margin[0],
    right / wide + 0.5 + margin[0],
    1 - (high + cellFloor) / tall - margin[1],
    1 - (low + cellFloor) / tall + margin[1],
  ];
}

export function trimBoxes(
  asset: FanAsset,
  book: PoseBook,
  cast: Member[],
  models: CastModels,
  shots: Snap[],
): THREE.DataTexture {
  const cells = cast.length * shots.length * spriteViews.length;
  const wide = 256;
  const data = new Float32Array(wide * Math.ceil(cells / wide) * 4);
  const pose = new Float32Array((boneCount + 1) * 16);
  cast.forEach((member, who) => {
    const body = asset.bodies[member.body];
    const draw = models.draws[who]?.[0];
    if (!body || !draw) return;
    const outline = outlineOf(models, draw, asset.reach);
    shots.forEach(({ row, prop }, k) => {
      book.bones(body.skeleton, Math.round(row)).forEach((matrix, bone) => {
        matrix.toArray(pose, bone * 16);
      });
      spriteViews.forEach((angle, view) => {
        data.set(
          posedBox(outline, pose, prop, angle).map((side) =>
            Math.min(1, Math.max(0, side)),
          ),
          ((who * shots.length + k) * spriteViews.length + view) * 4,
        );
      });
    });
  });
  const map = new THREE.DataTexture(
    data,
    wide,
    data.length / 4 / wide,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  map.minFilter = THREE.NearestFilter;
  map.magFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  return map;
}

export function bakeSheets(
  renderer: THREE.WebGPURenderer,
  asset: FanAsset,
  book: PoseBook,
  cast: Member[],
  models: CastModels,
  inputs: FigureInputs,
): CrowdSheets {
  const shots = snaps(asset, book);
  const cells = cast.length * shots.length * spriteViews.length;
  const rows = Math.ceil(cells / columns);
  const height = rows * cellPixels[1];
  const meshes = cast.map((member, who) => {
    const geometry = new THREE.InstancedBufferGeometry();
    for (const [name, value] of Object.entries(models.attributes))
      geometry.setAttribute(name, value);
    geometry.setAttribute(
      "position",
      models.attributes["fanPlace"] as THREE.BufferAttribute,
    );
    geometry.setIndex(models.index);
    const draw = models.draws[who]?.[0] ?? { first: 0, count: 0 };
    geometry.setDrawRange(draw.first, draw.count);
    const count = shots.length * spriteViews.length;
    const shot = new THREE.InstancedBufferAttribute(
      new Float32Array(count * 4),
      4,
    );
    const role = new THREE.InstancedBufferAttribute(
      new Float32Array(count * 2),
      2,
    );
    shots.forEach(({ row, prop }, k) => {
      spriteViews.forEach((angle, view) => {
        const at = k * spriteViews.length + view;
        shot.setXYZW(at, row, angle, prop, who * count + at);
        role.setXY(at, patterns[member.pattern], 0);
      });
    });
    geometry.setAttribute("shot", shot);
    geometry.setAttribute("shotCast", role);
    geometry.instanceCount = count;
    const mesh = new THREE.Mesh(geometry);
    mesh.frustumCulled = false;
    return mesh;
  });
  const before = renderer.getRenderTarget();
  const clear = new THREE.Color();
  renderer.getClearColor(clear);
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  const [colour, dyes] = [false, true].map((dyed) => {
    const sheet = target(height, dyed, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const bench = target(height, dyed, { samples: bakeSamples });
    const material = bakeMaterial(inputs, rows, dyed);
    for (const mesh of meshes) mesh.material = material;
    draw(renderer, bench, meshes);
    renderer.initRenderTarget(sheet);
    renderer.copyTextureToTexture(bench.texture, sheet.texture);
    bench.dispose();
    material.dispose();
    return sheet;
  }) as [THREE.RenderTarget, THREE.RenderTarget];
  renderer.setRenderTarget(before);
  renderer.setClearColor(clear, alpha);
  for (const { geometry } of meshes) {
    geometry.deleteAttribute("shot");
    geometry.deleteAttribute("shotCast");
  }
  return {
    colour: colour.texture,
    dyes: dyes.texture,
    boxes: trimBoxes(asset, book, cast, models, shots),
    rows,
  };
}

export function spriteMaterial(
  sheets: CrowdSheets,
  { signals, rise }: FigureInputs,
): SkyLitMaterial {
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0,
    alphaTest: alphaCutoff,
  });
  material.cloth = true;
  material.small = true;
  const fan = fanAttributes();
  const mind = behaviour(fan, signals, rise);
  const spot = fan.spot.xyz.add(mind.stroll);
  const toEye = crowdEye.sub(spot).toVar();
  const flat = normalize(vec2(toEye.x, toEye.z));
  const right = vec3(flat.y, 0, flat.x.negate());
  const look = mind.heading.add(mind.yaw.mul(gazeShare));
  const ahead = vec2(sin(look), cos(look));
  const front = flat.dot(ahead).clamp(-1, 1).acos();
  const stagger = fan.mood.z.mul(7.13).fract().sub(0.5).mul(viewStagger);
  const view = step(stagger.add(viewEdges[0]), front).add(
    step(stagger.add(viewEdges[1]), front),
  );
  const mirror = step(float(0), flat.x.mul(ahead.y).sub(flat.y.mul(ahead.x)));
  const cell = floor(fan.role.x)
    .mul(spriteFrames)
    .add(mind.sprite)
    .mul(spriteViews.length)
    .add(view)
    .toVar();
  const wide = 256;
  const box = textureLoad(
    sheets.boxes,
    ivec2(cell.mod(wide).toInt(), floor(cell.div(wide)).toInt()),
  ) as unknown as THREE.Node<"vec4">;
  const low = mix(box.x, box.y.oneMinus(), mirror);
  const high = mix(box.y, box.x.oneMinus(), mirror);
  const across = mix(low, high, positionGeometry.x.add(0.5));
  const down = mix(box.z, box.w, positionGeometry.y.oneMinus());
  const offset = nearEye.sub(fan.spot.xyz);
  const far = step(nearReach.mul(nearReach), offset.dot(offset));
  material.positionNode = spot.add(
    right
      .mul(across.sub(0.5).mul(cellMetres[0]))
      .add(vec3(0, down.oneMinus().mul(cellMetres[1]).sub(cellFloor), 0))
      .mul(fan.spot.w)
      .mul(far),
  );
  const tile = varying(cell);
  const u = mix(varying(across), varying(across).oneMinus(), varying(mirror));
  const v = varying(down);
  const place = vec2(
    tile
      .mod(columns)
      .add(u)
      .mul(cellPixels[0] / sheetWidth),
    floor(tile.div(columns)).add(v).div(sheets.rows),
  );
  const plain = texture(sheets.colour, place) as unknown as THREE.Node<"vec4">;
  const dyes = texture(sheets.dyes, place) as unknown as THREE.Node<"vec4">;
  const colour = plain.rgb
    .add(varying(unpacked(fan.wear.x)).mul(dyes.r))
    .add(varying(unpacked(fan.wear.y)).mul(dyes.g))
    .add(varying(unpacked(fan.wear.z)).mul(dyes.b))
    .add(varying(unpacked(fan.wear.w)).mul(dyes.a))
    .div(plain.a.max(0.25));
  const seat = varying(step(fan.role.z, 0.5).mul(mind.risen.oneMinus()));
  const shade = mix(
    float(1),
    float(seatShade),
    smoothstep(0.62, 0.86, v).mul(seat),
  );
  const shaded = colour.mul(shade).mul(crowdTint);
  material.colorNode = vec4(shaded, plain.a);
  material.alphaTestNode = mix(
    float(alphaCutoff),
    float(farCutoff),
    smoothstep(cutoffNear, cutoffFar, varying(toEye.length())),
  );
  material.normalNode = vec3(0, 0.5, 0.87);
  material.emissiveNode = shaded.mul(fillLight());
  return material;
}

export const spriteReach = Math.hypot(cellMetres[0] / 2, cellMetres[1]);
