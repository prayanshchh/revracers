import * as THREE from "three/webgpu";
import {
  attribute,
  cos,
  cross,
  float,
  floor,
  mix,
  normalize,
  positionGeometry,
  select,
  sign,
  sin,
  step,
  texture,
  time,
  transformNormalToView,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  bannerAspect,
  bannerAtlas,
  bannerColumns,
  bannerRows,
  designIndex,
  flagAtlas,
  flagColumns,
  flagRows,
  giantAtlas,
  giantColumns,
} from "./crowd-flag-art.ts";
import { crowdTint, fillLight } from "./crowd-near.ts";
import type { FlagSpot } from "./crowd-placing.ts";
import { aroundUp, clipPhase } from "./crowd-pose.ts";
import type { BannerSpot, GiantSpot } from "./crowd-stands.ts";
import { instancedGeometry } from "./merge.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";

type Scalar = THREE.Node<"float">;
type Triple = THREE.Node<"vec3">;
type Quad = THREE.Node<"vec4">;

interface ClothHeader {
  columns: number;
  rows: number;
  rate: number;
  scale: number;
  clips: Record<string, [number, number]>;
}

export interface Cloth extends ClothHeader {
  map: THREE.DataTexture;
  rowCount: number;
  first: Record<string, number>;
}

const channels = 4;
const poleReach = 2.6;
const poleTail = 0.3;
const poleHalf = 0.016;
const grips = {
  pole: [0.02, 1.12, 0.34],
  hold: [0.02, 1.12, 0.34],
  spread: [0, 1.86, 0.17],
} as const;
const clipOf = { pole: "swing", hold: "drift", spread: "spread" } as const;
const throughCloth = 0.34;
const tileSize = 90;
const flagStride = 8;
const flagReach = 6;

export function readCloth(buffer: ArrayBuffer): Cloth {
  const size = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, size)),
  ) as ClothHeader;
  const steps = new Int16Array(buffer, 4 + size);
  const across = header.columns + 1;
  const points = across * (header.rows + 1);
  const clips = Object.entries(header.clips);
  const rowCount = clips.reduce((sum, [, [, frames]]) => sum + frames + 1, 0);
  const data = new Float32Array(points * 2 * rowCount * channels);
  const first: Record<string, number> = {};
  let line = 0;
  let from = 0;
  for (const [name, [, frames]] of clips) {
    first[name] = line;
    for (let point = 0; point < points; point++)
      for (let axis = 0; axis < 3; axis++) {
        let level = 0;
        for (let frame = 0; frame < frames; frame++) {
          level += steps[from + (point * 3 + axis) * frames + frame] ?? 0;
          data[((line + frame) * points * 2 + point) * channels + axis] =
            level / header.scale;
        }
      }
    from += points * 3 * frames;
    const wide = points * 2 * channels;
    data.copyWithin((line + frames) * wide, line * wide, (line + 1) * wide);
    line += frames + 1;
  }
  addNormals(data, across, header.rows + 1, rowCount);
  const map = new THREE.DataTexture(
    Uint16Array.from(data, (value) => THREE.DataUtils.toHalfFloat(value)),
    points * 2,
    rowCount,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { ...header, map, rowCount, first };
}

function addNormals(
  data: Float32Array,
  across: number,
  up: number,
  rows: number,
): void {
  const points = across * up;
  const [a, b, c, d] = Array.from({ length: 4 }, () => new THREE.Vector3());
  if (!a || !b || !c || !d) return;
  for (let row = 0; row < rows; row++) {
    const line = row * points * 2;
    const read = (into: THREE.Vector3, i: number, j: number) =>
      into.fromArray(
        data,
        (line +
          Math.min(up - 1, Math.max(0, j)) * across +
          Math.min(across - 1, Math.max(0, i))) *
          channels,
      );
    for (let j = 0; j < up; j++)
      for (let i = 0; i < across; i++) {
        read(b, i + 1, j).sub(read(a, i - 1, j));
        read(d, i, j + 1).sub(read(c, i, j - 1));
        b.cross(d).normalize();
        b.toArray(data, (line + points + j * across + i) * channels);
      }
  }
}

function flagShape({ columns, rows }: Cloth): THREE.BufferGeometry {
  const across = columns + 1;
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) position.push(i / columns, j / rows, 0);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = j * across + i;
      index.push(a, a + 1, a + across, a + 1, a + across + 1, a + across);
    }
  const first = position.length / 3;
  for (let j = 0; j < 2; j++)
    for (let k = 0; k < 4; k++) position.push(k, j, 1);
  for (let k = 0; k < 4; k++) {
    const a = first + k;
    const b = first + ((k + 1) % 4);
    index.push(a, b, a + 4, b, b + 4, a + 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(position), 3),
  );
  geometry.setIndex(index);
  return geometry;
}

function lit(material: SkyLitMaterial, colour: Triple): void {
  const shown = colour.mul(crowdTint);
  material.colorNode = shown;
  material.emissiveNode = shown.mul(fillLight()).mul(1 + throughCloth);
}

const kindIds = { pole: 0, hold: 1, spread: 2 } as const;

function flagMaterial(cloth: Cloth): SkyLitMaterial {
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0,
  });
  const spot = attribute<"vec4">("flagSpot", "vec4");
  const style = attribute<"vec4">("flagStyle", "vec4");
  const [seed, size, design, kind] = [style.x, style.y, style.z, style.w];
  const byKind = (values: Record<keyof typeof kindIds, number>): Scalar =>
    select(
      kind.lessThan(0.5),
      float(values.pole),
      select(kind.lessThan(1.5), float(values.hold), float(values.spread)),
    );
  const clip = (kindName: keyof typeof kindIds) => clipOf[kindName];
  const first = byKind({
    pole: cloth.first[clip("pole")] ?? 0,
    hold: cloth.first[clip("hold")] ?? 0,
    spread: cloth.first[clip("spread")] ?? 0,
  });
  const frames = byKind({
    pole: cloth.clips[clip("pole")]?.[1] ?? 1,
    hold: cloth.clips[clip("hold")]?.[1] ?? 1,
    spread: cloth.clips[clip("spread")]?.[1] ?? 1,
  });
  const row = first.add(clipPhase(seed, frames).mul(frames));
  const across = cloth.columns + 1;
  const points = across * (cloth.rows + 1);
  const sample = (column: Scalar): Triple =>
    (
      texture(
        cloth.map,
        vec2(column.add(0.5).div(points * 2), row.add(0.5).div(cloth.rowCount)),
      ).level(float(0)) as unknown as Quad
    ).xyz;
  const isPole = step(0.5, positionGeometry.z);
  const point = positionGeometry.y
    .mul(cloth.rows)
    .add(0.5)
    .floor()
    .mul(across)
    .add(positionGeometry.x.mul(cloth.columns).add(0.5).floor());
  const woven = sample(mix(point, float(cloth.rows * across), isPole)).toVar();
  const axis = normalize(woven);
  const round = positionGeometry.x.mul(Math.PI / 2);
  const side = normalize(cross(axis, vec3(0, 0, 1)));
  const front = cross(side, axis);
  const outward = side.mul(cos(round)).add(front.mul(sin(round)));
  const staff = axis
    .mul(mix(float(-poleTail), float(poleReach + 0.03), positionGeometry.y))
    .add(outward.mul(poleHalf))
    .mul(step(kind, 1.5));
  const local = mix(woven, staff, isPole).mul(size);
  const grip = [0, 1, 2].map((k) =>
    byKind({
      pole: grips.pole[k] ?? 0,
      hold: grips.hold[k] ?? 0,
      spread: grips.spread[k] ?? 0,
    }),
  ) as [Scalar, Scalar, Scalar];
  material.positionNode = aroundUp(local.add(vec3(...grip)), spot.w).add(
    spot.xyz,
  );
  const normal = mix(sample(point.add(points)), outward, isPole);
  material.normalNode = normalize(
    varying(transformNormalToView(aroundUp(normal, spot.w))),
  );
  const chart = varying(
    vec4(positionGeometry.x, positionGeometry.y.oneMinus(), design, isPole),
  );
  const cell = vec2(chart.z.mod(flagColumns), floor(chart.z.div(flagColumns)));
  const place = cell
    .add(chart.xy.clamp(0.006, 0.994))
    .div(vec2(flagColumns, flagRows));
  const printed = texture(flagAtlas(), place) as unknown as Quad;
  lit(
    material,
    mix(printed.rgb.mul(0.92), vec3(0.24, 0.24, 0.25), step(0.5, chart.w)),
  );
  return material;
}

function tiles<T>(items: T[], place: (item: T) => [number, number]): T[][] {
  const lists = new Map<string, T[]>();
  for (const item of items) {
    const key = place(item)
      .map((at) => Math.floor(at / tileSize))
      .join("|");
    lists.set(key, [...(lists.get(key) ?? []), item]);
  }
  return [...lists.values()];
}

function spreadOut(
  shape: THREE.BufferGeometry,
  material: THREE.Material,
  rows: number[][],
  names: [string, string],
  reach: number,
): THREE.Mesh {
  const buffer = new THREE.InstancedInterleavedBuffer(
    Float32Array.from(rows.flat()),
    flagStride,
  );
  const geometry = instancedGeometry(shape, rows.length);
  names.forEach((name, k) => {
    geometry.setAttribute(
      name,
      new THREE.InterleavedBufferAttribute(buffer, 4, k * 4),
    );
  });
  const box = new THREE.Box3();
  const at = new THREE.Vector3();
  for (const row of rows) box.expandByPoint(at.fromArray(row));
  geometry.boundingSphere = box
    .expandByScalar(reach)
    .getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

export function flagMeshes(cloth: Cloth, spots: FlagSpot[]): THREE.Mesh[] {
  if (spots.length === 0) return [];
  const shape = flagShape(cloth);
  const material = flagMaterial(cloth);
  return tiles(spots, ({ x, z }) => [x, z]).map((list) =>
    spreadOut(
      shape,
      material,
      list.map((spot) => [
        spot.x,
        spot.y,
        spot.z,
        spot.heading,
        spot.seed,
        spot.size,
        designIndex(spot.design),
        kindIds[spot.kind],
      ]),
      ["flagSpot", "flagStyle"],
      flagReach,
    ),
  );
}

function bannerMaterial(home: string): SkyLitMaterial {
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    roughness: 0.8,
    metalness: 0,
  });
  const from = attribute<"vec4">("bannerFrom", "vec4");
  const to = attribute<"vec4">("bannerTo", "vec4");
  const u = positionGeometry.x;
  const v = positionGeometry.y;
  const along = to.xyz.sub(from.xyz).toVar();
  const wide = along.length();
  const out = normalize(cross(along, vec3(0, 1, 0)));
  const ties = u.mul(4 * Math.PI);
  const sag = sin(ties.mul(0.5)).abs().mul(0.045);
  const beat = time.mul(2.1).add(from.w.mul(40));
  const flutter = sin(u.mul(9).sub(beat))
    .add(sin(u.mul(17).add(beat.mul(1.7))).mul(0.5))
    .mul(v)
    .mul(0.03);
  const slack = cos(ties).mul(0.02).mul(v);
  material.positionNode = from.xyz
    .add(along.mul(u))
    .add(
      vec3(
        0,
        v
          .mul(wide)
          .div(bannerAspect)
          .add(sag.mul(v.oneMinus().mul(0.7).add(0.3)))
          .negate(),
        0,
      ),
    )
    .add(out.mul(flutter.add(slack).add(0.02)));
  const lean = cos(u.mul(9).sub(beat))
    .mul(0.27)
    .mul(v)
    .add(sin(ties).mul(0.16).mul(v));
  material.normalNode = normalize(
    varying(
      transformNormalToView(normalize(out.sub(normalize(along).mul(lean)))),
    ),
  );
  const design = varying(to.w);
  const cell = vec2(
    design.mod(bannerColumns),
    floor(design.div(bannerColumns)),
  );
  const printed = texture(
    bannerAtlas(home),
    cell
      .add(vec2(uv().x.clamp(0.003, 0.997), uv().y.clamp(0.02, 0.98)))
      .div(vec2(bannerColumns, bannerRows)),
  ) as unknown as Quad;
  lit(material, printed.rgb.mul(0.9));
  return material;
}

export function bannerMeshes(spots: BannerSpot[], home: string): THREE.Mesh[] {
  if (spots.length === 0) return [];
  const shape = new THREE.PlaneGeometry(1, 1, 16, 3);
  const position = shape.getAttribute("position");
  const chart = shape.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i) + 0.5, 0.5 - position.getY(i)];
    position.setXYZ(i, x, y, 0);
    chart.setXY(i, x, y);
  }
  const material = bannerMaterial(home);
  const count = bannerColumns * bannerRows;
  return tiles(spots, ({ a }) => [a[0] ?? 0, a[2] ?? 0]).map((list) =>
    spreadOut(
      shape,
      material,
      list.map(({ a, b, seed }) => {
        const home = seed < 0.42;
        const pick = home
          ? Math.floor((seed / 0.42) * 4)
          : 4 + Math.floor(((seed - 0.42) / 0.58) * (count - 4));
        return [...a, seed, ...b, pick];
      }),
      ["bannerFrom", "bannerTo"],
      6,
    ),
  );
}

const giantSteps = [44, 30] as const;
const billows: [number, number, number, number][] = [
  [5.1, 2.2, 1.9, 0.07],
  [-8.3, 5.7, 2.7, 0.04],
  [13.7, 9.1, -3.6, 0.025],
  [3.1, -11.3, 2.2, 0.03],
  [27, 4, 4.4, 0.012],
];
const handSag = 0.075;
const handSpacing = [1.55, 1.75] as const;

function giantShape(
  { corners, seed }: GiantSpot,
  cell: number,
): THREE.BufferGeometry {
  const shape = new THREE.PlaneGeometry(1, 1, ...giantSteps);
  const position = shape.getAttribute("position");
  const chart = shape.getAttribute("uv");
  const [a, b, c, d] = corners.map((corner) =>
    new THREE.Vector3().fromArray(corner),
  ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const near = new THREE.Vector3();
  const far = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const [u, v] = [position.getX(i) + 0.5, position.getY(i) + 0.5];
    near.copy(a).lerp(b, u).lerp(far.copy(c).lerp(d, u), v);
    position.setXYZ(i, near.x, near.y, near.z);
    chart.setXY(i, u, v);
  }
  const same = (name: string, values: number[]) =>
    shape.setAttribute(
      name,
      new THREE.BufferAttribute(
        Float32Array.from(
          { length: position.count * 4 },
          (_, i) => values[i % 4] as number,
        ),
        4,
      ),
    );
  same("giantAlong", [...b.sub(a).toArray(), seed * 20]);
  same("giantSlope", [...c.sub(a).toArray(), cell]);
  shape.computeBoundingSphere();
  return shape;
}

function giantMaterial(designs: string[]): SkyLitMaterial {
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0,
  });
  const along = attribute<"vec4">("giantAlong", "vec4");
  const slope = attribute<"vec4">("giantSlope", "vec4");
  const spans = vec2(along.xyz.length(), slope.xyz.length()).toVar();
  const [alongDir, slopeDir] = [
    along.xyz.div(spans.x).toVar(),
    slope.xyz.div(spans.y).toVar(),
  ];
  const up = normalize(cross(slopeDir, alongDir)).toVar();
  const above = up.mul(sign(up.y));
  const place = uv();
  const beat = time.add(along.w);
  const phase = ([p, q, w]: (typeof billows)[number]) =>
    place.x.mul(p).add(place.y.mul(q)).add(beat.mul(w));
  const summed = (parts: Scalar[]): Scalar =>
    parts.reduce((sum, part) => sum.add(part), float(0));
  const hands = place
    .mul(spans)
    .mul(vec2((Math.PI * 2) / handSpacing[0], (Math.PI * 2) / handSpacing[1]))
    .add(vec2(beat.mul(0.35).sin().mul(0.5), along.w));
  const height = summed(
    billows.map((wave) => sin(phase(wave)).mul(wave[3])),
  ).add(cos(hands.x).mul(cos(hands.y)).mul(handSag));
  const tilt = (k: 0 | 1, span: Scalar): Scalar =>
    summed(billows.map((wave) => cos(phase(wave)).mul(wave[3] * wave[k]))).div(
      span,
    );
  const dents = vec2(
    sin(hands.x)
      .mul(cos(hands.y))
      .mul((-handSag * 6.28) / handSpacing[0]),
    cos(hands.x)
      .mul(sin(hands.y))
      .mul((-handSag * 6.28) / handSpacing[1]),
  );
  material.positionNode = positionGeometry.add(above.mul(height));
  material.normalNode = normalize(
    varying(
      transformNormalToView(
        above
          .sub(alongDir.mul(tilt(0, spans.x).add(dents.x)))
          .sub(slopeDir.mul(tilt(1, spans.y).add(dents.y))),
      ),
    ),
  );
  const cell = varying(slope.w);
  const rows = Math.ceil(designs.length / giantColumns);
  const printed = texture(
    giantAtlas(designs),
    vec2(cell.mod(giantColumns), floor(cell.div(giantColumns)))
      .add(vec2(place.x, place.y.oneMinus()).clamp(0.003, 0.997))
      .div(vec2(giantColumns, rows)),
  ) as unknown as Quad;
  lit(material, printed.rgb.mul(0.92));
  return material;
}

export function giantMeshes(spots: GiantSpot[]): THREE.Mesh[] {
  if (spots.length === 0) return [];
  const designs = [...new Set(spots.map(({ design }) => design))];
  const material = giantMaterial(designs);
  return spots.map((spot) => {
    const cell = designs.indexOf(spot.design);
    const mesh = new THREE.Mesh(giantShape(spot, cell), material);
    mesh.name = "giant flag";
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  });
}
