import * as THREE from "three/webgpu";
import {
  type FanAsset,
  type FanBody,
  handBones,
  headBone,
  type PoseBook,
  poseColumns,
} from "./crowd-asset.ts";
import { props } from "./crowd-acts.ts";
import { type Hat, type Member } from "./crowd-cast.ts";

export const kinds = {
  torso: 0,
  arm: 1,
  leg: 2,
  head: 3,
  hat: 4,
  trim: 5,
  poncho: 6,
  phone: 7,
  screen: 8,
  cup: 9,
  stick: 10,
  flag: 11,
  brim: 12,
} as const;
export const propStride = 16;
export const fanStride = 16;
const hatGap = 1.07;
const chestBone = 3;
const neckBone = 4;
const pelvisBone = 0;
const ringSides = 12;
const pinched = 1e-10;
const ponchoPuff = 0.045;
const ponchoHem = 0.09;

type Row = [number, number, number, number];

interface Shape {
  position: number[];
  normal: number[];
  across: number[];
  bone: number[];
  kind: number[];
  index: number[];
}

const emptyShape = (): Shape => ({
  position: [],
  normal: [],
  across: [],
  bone: [],
  kind: [],
  index: [],
});

type Place = (u: number, v: number) => THREE.Vector3;

function sheet(
  shape: Shape,
  columns: number,
  rows: number,
  bone: number,
  kind: number,
  at: Place,
  closed = false,
): void {
  const points: THREE.Vector3[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) points.push(at(i / columns, j / rows));
  const point = (i: number, j: number) =>
    points[
      Math.min(rows, Math.max(0, j)) * (columns + 1) +
        Math.min(columns, Math.max(0, i))
    ] as THREE.Vector3;
  const along = new THREE.Vector3();
  const up = new THREE.Vector3();
  const side = (facing: 1 | -1) => {
    const first = shape.bone.length;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        const here = point(i, j);
        along.copy(point(i + 1, j)).sub(point(i - 1, j));
        if (along.lengthSq() < pinched)
          along.copy(point(i + 1, j - 1)).sub(point(i - 1, j - 1));
        up.copy(point(i, j + 1)).sub(point(i, j - 1));
        along.cross(up).normalize().multiplyScalar(facing);
        shape.position.push(here.x, here.y, here.z);
        shape.normal.push(along.x, along.y, along.z);
        shape.across.push(i / columns, j / rows);
        shape.bone.push(bone);
        shape.kind.push(kind);
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const a = first + j * (columns + 1) + i;
        const c = a + columns + 1;
        const [near, far] = facing > 0 ? [a, c] : [c, a];
        shape.index.push(near, near + 1, far, near + 1, far + 1, far);
      }
  };
  side(1);
  if (!closed) side(-1);
}

interface Skull {
  centre: THREE.Vector3;
  wide: number;
  deep: number;
  tall: number;
}

const jointOf = (
  asset: FanAsset,
  skeleton: number,
  bone: number,
): THREE.Vector3 =>
  new THREE.Vector3().fromArray(
    asset.skeletons[skeleton]?.joints[bone] ?? [0, 0, 0],
  );

function skullOf(asset: FanAsset, skeleton: number): Skull {
  const crown = asset.skeletons[skeleton]?.crown;
  const [ahead, wide, deep, top, brow] = crown as [
    number,
    number,
    number,
    number,
    number,
  ];
  const centre = jointOf(asset, skeleton, headBone);
  centre.y += brow;
  centre.z -= ahead;
  return { centre, wide, deep, tall: top - brow };
}

type Ring = [radius: number, height: number, ahead?: number];
type Bend = (angle: number, radius: number) => number;

function lathe(
  shape: Shape,
  { centre, wide, deep, tall }: Skull,
  rings: Ring[],
  kind: number,
  {
    bend,
    from = Math.PI,
    closed = true,
  }: { bend?: Bend; from?: number; closed?: boolean } = {},
): void {
  const at: Place = (u, v) => {
    const [radius, height, ahead = 0] = rings[
      Math.round(v * (rings.length - 1))
    ] as Ring;
    const angle = from + u * Math.PI * 2;
    return new THREE.Vector3(
      centre.x + Math.sin(angle) * wide * radius,
      centre.y + tall * height + (bend?.(angle, radius) ?? 0),
      centre.z + Math.cos(angle) * deep * radius + ahead,
    );
  };
  sheet(shape, ringSides, rings.length - 1, headBone, kind, at, closed);
}

const dome = (low: number, top: number, fit = hatGap): Ring[] =>
  [0, 0.35, 0.65, 0.88, 1].map((t) => [
    fit * Math.cos((t * Math.PI) / 2) ** 0.75,
    low + (top - low) * Math.sin((t * Math.PI) / 2),
  ]);

const capCrown: Ring[] = [
  [1.07, -0.24],
  [1.11, 0.3, 0.004],
  [1.04, 0.78, 0.007],
  [0.8, 1.13, 0.004],
  [0.42, 1.27],
  [0, 1.3],
];
const brimLength = 0.071;
const brimArch = 0.024;
const brimDrop = 0.02;
const feltBrim = 1.06;
const feltEdge = 2.05;
const feltCurl = 0.05;
const feltDip = 0.02;
const feltCrown: Ring[] = [
  [1.07, 0.28],
  [1.02, 0.95],
  [0.86, 1.42],
  [0.56, 1.5],
  [0, 1.22],
];

const hats: Record<
  Exclude<Hat, null>,
  { low: number; build(shape: Shape, skull: Skull): void }
> = {
  cap: {
    low: 0,
    build: (shape, skull) => {
      lathe(shape, skull, capCrown, kinds.hat, { from: 0 });
      const { centre, wide, deep, tall } = skull;
      sheet(shape, 8, 2, headBone, kinds.brim, (u, v) => {
        const across = u * 2 - 1;
        const angle = across * 1.25;
        const reach = v * brimLength * Math.max(0, 1 - across ** 4 * 0.75);
        return new THREE.Vector3(
          centre.x + Math.sin(angle) * wide * (1.09 + v * 0.05),
          centre.y - tall * 0.02 - brimDrop * v - brimArch * across ** 2,
          centre.z + Math.cos(angle) * deep * 1.09 + reach,
        );
      });
    },
  },
  bucket: {
    low: -0.1,
    build: (shape, skull) => {
      lathe(
        shape,
        skull,
        [
          [1.62, -0.72],
          [1.14, -0.12],
          [1.02, 0.95],
          [0.8, 1.14],
          [0, 1.18],
        ],
        kinds.hat,
      );
    },
  },
  cowboy: {
    low: -0.1,
    build: (shape, skull) => {
      const bend: Bend = (angle, radius) => {
        const out = ((radius - feltBrim) / (feltEdge - feltBrim)) ** 2;
        return (
          out *
          (feltCurl * Math.sin(angle) ** 2 - feltDip * Math.cos(angle) ** 2)
        );
      };
      lathe(
        shape,
        skull,
        [
          [feltEdge, 0],
          [1.6, 0],
          [feltBrim, -0.02],
        ],
        kinds.hat,
        { bend, closed: false },
      );
      lathe(
        shape,
        skull,
        [
          [1.09, -0.05],
          [1.08, 0.28],
        ],
        kinds.trim,
      );
      lathe(shape, skull, feltCrown, kinds.hat);
    },
  },
  beanie: {
    low: -0.3,
    build: (shape, skull) => {
      lathe(
        shape,
        skull,
        [
          [1.1, -0.42],
          [1.13, -0.05],
        ],
        kinds.trim,
      );
      lathe(shape, skull, dome(-0.05, 1.34, 1.1), kinds.hat);
    },
  },
  hood: {
    low: -2,
    build: (shape, skull) => {
      const { centre, wide, deep, tall } = skull;
      sheet(shape, 8, 5, headBone, kinds.poncho, (u, v) => {
        const angle = 0.62 + u * (Math.PI * 2 - 1.24);
        const lift = v * Math.PI * 0.5;
        const fall = Math.max(0, 1 - v * 2.5);
        const round = 1.32 * Math.cos(lift) ** 0.6 + 0.35 * fall;
        return new THREE.Vector3(
          centre.x + Math.sin(angle) * wide * round,
          centre.y + tall * (-1.9 * (1 - v) + 1.38 * Math.sin(lift)),
          centre.z + Math.cos(angle) * deep * round - 0.012,
        );
      });
    },
  },
};

function scarf(shape: Shape, asset: FanAsset, skeleton: number): void {
  const { x, y, z } = jointOf(asset, skeleton, neckBone);
  sheet(shape, 9, 2, neckBone, kinds.flag, (u, v) => {
    const angle = u * Math.PI * 2;
    const reach = 0.075 + 0.028 * Math.sin(v * Math.PI);
    return new THREE.Vector3(
      x + Math.sin(angle) * reach * 1.05,
      y - 0.02 + v * 0.075 - 0.03 * Math.cos(angle),
      z + 0.012 + Math.cos(angle) * reach,
    );
  });
  for (const side of [-1, 1])
    sheet(shape, 1, 4, chestBone, kinds.flag, (u, v) => {
      const front = z + 0.105 + 0.045 * Math.sin(Math.min(1, v * 1.6) * 1.5);
      return new THREE.Vector3(
        x + side * (0.05 + 0.02 * v) + (u - 0.5) * 0.085,
        y - 0.01 - v * 0.42,
        front + (side > 0 ? 0.006 : 0),
      );
    });
}

function cape(shape: Shape, asset: FanAsset, skeleton: number): void {
  const { x, y, z } = jointOf(asset, skeleton, neckBone);
  sheet(shape, 8, 6, chestBone, kinds.flag, (u, v) => {
    const angle = (u - 0.5) * 3.9;
    const spread = 0.2 + 0.07 * v;
    const fold = 0.018 * Math.sin(u * 21) * v;
    return new THREE.Vector3(
      x - Math.sin(angle) * (spread + fold),
      y + 0.01 - 0.09 * Math.abs(Math.sin(angle)) ** 2 - v * 0.82,
      z - 0.03 - Math.cos(angle) * (0.13 + 0.05 * v + fold),
    );
  });
}

interface Grip {
  clip: string;
  at: number;
  bone: number;
  build(shape: Shape, hold: (local: THREE.Vector3) => THREE.Vector3): void;
}

const flat = (
  shape: Shape,
  bone: number,
  kind: number,
  hold: (local: THREE.Vector3) => THREE.Vector3,
  [wide, tall]: [number, number],
  depth: number,
  turned = false,
) => {
  sheet(shape, 1, 1, bone, kind, (u, v) =>
    hold(
      new THREE.Vector3(
        (u - 0.5) * wide * (turned ? -1 : 1),
        (v - 0.5) * tall,
        depth,
      ),
    ),
  );
};

const phone =
  (size: [number, number], bone: number): Grip["build"] =>
  (shape, hold) => {
    flat(shape, bone, kinds.phone, hold, size, 0.006);
    flat(shape, bone, kinds.screen, hold, size, -0.006, true);
  };

const cup =
  (bone: number): Grip["build"] =>
  (shape, hold) => {
    sheet(shape, 6, 1, bone, kinds.cup, (u, v) => {
      const angle = u * Math.PI * 2;
      const radius = 0.033 + 0.012 * v;
      return hold(
        new THREE.Vector3(
          Math.sin(angle) * radius,
          (v - 0.5) * 0.14,
          Math.cos(angle) * radius,
        ),
      );
    });
  };

const streamer =
  (bone: number): Grip["build"] =>
  (shape, hold) => {
    for (const turned of [0, 1])
      sheet(shape, 1, 1, bone, kinds.stick, (u, v) => {
        const side = (u - 0.5) * 0.014;
        return hold(
          new THREE.Vector3(
            turned ? 0 : side,
            -0.08 + v * 0.62,
            turned ? side : 0,
          ),
        );
      });
    sheet(shape, 5, 2, bone, kinds.flag, (u, v) =>
      hold(
        new THREE.Vector3(
          0.008 + u * 0.42,
          0.26 + v * 0.27 - 0.03 * u * u,
          0.035 * Math.sin(u * 7) * u,
        ),
      ),
    );
  };

const scarfWide = 1.32;
const scarfTall = 0.19;
const scarfHold = 0.44;

const banner =
  (bone: number): Grip["build"] =>
  (shape, hold) => {
    sheet(shape, 12, 1, bone, kinds.flag, (u, v) => {
      const x = (u - 0.5) * scarfWide;
      const past = Math.max(0, Math.abs(x) - scarfHold);
      const sag = 0.05 * Math.max(0, 1 - (x / scarfHold) ** 2);
      return hold(
        new THREE.Vector3(
          Math.sign(x) * (Math.abs(x) - past * 0.55),
          (v - 0.85) * scarfTall - sag - past * 0.75,
          0.02 + 0.012 * Math.sin(u * 19),
        ),
      );
    });
  };

const { left, right } = handBones;
const grips: Record<number, Grip> = {
  [props.film]: {
    clip: "film",
    at: 0,
    bone: right,
    build: phone([0.155, 0.075], right),
  },
  [props.filmOne]: {
    clip: "filmOne",
    at: 0,
    bone: right,
    build: phone([0.075, 0.155], right),
  },
  [props.sitFilm]: {
    clip: "sitFilm",
    at: 0,
    bone: right,
    build: phone([0.155, 0.075], right),
  },
  [props.sitText]: {
    clip: "sitText",
    at: 0,
    bone: right,
    build: phone([0.075, 0.155], right),
  },
  [props.drink]: { clip: "drink", at: 0, bone: right, build: cup(right) },
  [props.sitDrink]: { clip: "sitDrink", at: 0, bone: right, build: cup(right) },
  [props.wave]: { clip: "wave", at: 0, bone: right, build: streamer(right) },
  [props.scarf]: { clip: "spread", at: 0, bone: right, build: banner(right) },
};
const twoHanded = new Set<number>([
  props.film,
  props.sitFilm,
  props.sitText,
  props.scarf,
]);
const fingers = 0.085;

function holdProps(
  shape: Shape,
  asset: FanAsset,
  book: PoseBook,
  skeleton: number,
): void {
  for (const [id, grip] of Object.entries(grips)) {
    const prop = Number(id);
    const clip = asset.clips.findIndex(({ name }) => name === grip.clip);
    const row = (book.first[clip] ?? 0) + grip.at;
    const bones = book.bones(skeleton, row);
    const grasp = (bone: number, elbow: number) => {
      const matrix = bones[bone] as THREE.Matrix4;
      const wrist = jointOf(asset, skeleton, bone);
      const reach = wrist
        .clone()
        .sub(jointOf(asset, skeleton, elbow))
        .setLength(fingers);
      return wrist.add(reach).applyMatrix4(matrix);
    };
    const at = grasp(right, right - 1);
    if (twoHanded.has(prop)) at.lerp(grasp(left, left - 1), 0.5);
    const tilt = new THREE.Euler(prop === props.sitText ? -0.7 : 0, 0, 0);
    const place = new THREE.Matrix4()
      .makeRotationFromEuler(tilt)
      .setPosition(at.x, at.y + 0.02, at.z + 0.015);
    const back = (bones[grip.bone] as THREE.Matrix4)
      .clone()
      .invert()
      .multiply(place);
    const from = shape.kind.length;
    grip.build(shape, (local) => local.applyMatrix4(back));
    for (let i = from; i < shape.kind.length; i++)
      shape.kind[i] = (shape.kind[i] ?? 0) + prop * propStride;
  }
}

interface Draw {
  first: number;
  count: number;
}

export interface CastModels {
  attributes: Record<string, THREE.BufferAttribute>;
  index: THREE.BufferAttribute;
  draws: Draw[][];
  rigs: number[];
}

const gazes = new Map([
  [headBone, 255],
  [neckBone, 102],
]);

interface Column {
  place: number[];
  facing: number[];
  chart: number[];
  bones: number[];
  index: number[];
}

function addShape(
  out: Column,
  base: number,
  shape: Shape,
  reach: number,
  rig: number,
): void {
  shape.bone.forEach((bone, i) => {
    const place = shape.position.slice(i * 3, i * 3 + 3);
    const normal = shape.normal.slice(i * 3, i * 3 + 3);
    const across = shape.across.slice(i * 2, i * 2 + 2);
    out.place.push(...place.map((n) => Math.round((n / reach) * 32767)), 0);
    out.facing.push(
      ...normal.map((n) => Math.round(n * 127)),
      bone === pelvisBone ? 0 : 127,
    );
    out.chart.push(0, 0, ...across.map((n) => Math.round(n * 65535)));
    out.bones.push(
      rig + bone,
      rig + bone,
      shape.kind[i] as number,
      gazes.get(bone) ?? 0,
    );
  });
  for (const corner of shape.index) out.index.push(base + corner);
}

function hairPulled(point: THREE.Vector3, skull: Skull, low: number): void {
  const { centre, wide, deep, tall } = skull;
  const height = (point.y - centre.y) / tall;
  if (height < low) return;
  const x = (point.x - centre.x) / wide;
  const z = (point.z - centre.z) / deep;
  const y = Math.max(0, height) / 1.08;
  const size = Math.hypot(x, y, z);
  if (size < 1) return;
  point.x = centre.x + (x / size) * wide;
  point.z = centre.z + (z / size) * deep;
  if (height > 0) point.y = centre.y + (y / size) * 1.08 * tall;
}

function drapedBody(
  point: THREE.Vector3,
  normal: THREE.Vector3,
  kind: number,
  up: number,
): boolean {
  if (
    kind !== kinds.torso &&
    kind !== kinds.arm &&
    !(kind === kinds.leg && up > -0.35)
  )
    return false;
  const out = new THREE.Vector3(normal.x, 0, normal.z);
  const hem = kind === kinds.arm ? 0 : Math.max(0, 0.45 - up) * ponchoHem;
  point.addScaledVector(out, ponchoPuff + hem);
  return true;
}

export function castModels(
  asset: FanAsset,
  book: PoseBook,
  cast: Member[],
): CastModels {
  const out = emptyColumn();
  const draws = cast.map((member) => addMember(out, asset, book, member));
  const attributes = {
    fanPlace: new THREE.Int16BufferAttribute(out.place, 4, true),
    fanFacing: new THREE.Int8BufferAttribute(out.facing, 4, true),
    fanChart: new THREE.Uint16BufferAttribute(out.chart, 4, true),
    fanBones: new THREE.Uint8BufferAttribute(out.bones, 4),
  };
  return {
    attributes,
    index: new THREE.Uint32BufferAttribute(out.index, 1),
    draws,
    rigs: cast.map(
      ({ body }) => (asset.bodies[body]?.skeleton ?? 0) * poseColumns,
    ),
  };
}

const emptyColumn = (): Column => ({
  place: [],
  facing: [],
  chart: [],
  bones: [],
  index: [],
});

function addBody(
  out: Column,
  asset: FanAsset,
  member: Member,
  { skeleton, vertex, vertices }: FanBody,
  skull: Skull,
): void {
  const { reach, place, facing, chart, bones } = asset;
  const rig = (skeleton * poseColumns) / 2;
  const hat = member.hat ? hats[member.hat] : null;
  const wet = member.pattern === "poncho";
  const waist = jointOf(asset, skeleton, pelvisBone).y;
  const collar = jointOf(asset, skeleton, neckBone).y;
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = vertex; i < vertex + vertices; i++) {
    const [x, y, z, share] = place.subarray(i * 4, i * 4 + 4) as unknown as Row;
    const [boneA, boneB, part, gaze] = bones.subarray(
      i * 4,
      i * 4 + 4,
    ) as unknown as Row;
    point.set(x, y, z).multiplyScalar(reach / 32767);
    normal.fromArray(facing, i * 4).divideScalar(127);
    if (part === kinds.head && hat) hairPulled(point, skull, hat.low);
    const up = (point.y - waist) / (collar - waist);
    const draped = wet && drapedBody(point, normal, part, up);
    out.place.push(
      ...point.toArray().map((n) => Math.round((n / reach) * 32767)),
      share,
    );
    out.facing.push(...facing.subarray(i * 4, i * 4 + 4));
    out.chart.push(...chart.subarray(i * 4, i * 4 + 4));
    out.bones.push(
      rig + boneA,
      rig + boneB,
      draped ? kinds.poncho : part,
      gaze,
    );
  }
}

function addMember(
  out: Column,
  asset: FanAsset,
  book: PoseBook,
  member: Member,
): Draw[] {
  const body = asset.bodies[member.body];
  if (!body) return [];
  const { skeleton, vertices, levels } = body;
  const base = out.place.length / 4;
  const skull = skullOf(asset, skeleton);
  addBody(out, asset, member, body, skull);
  const extra = emptyShape();
  if (member.hat) hats[member.hat].build(extra, skull);
  if (member.scarf) scarf(extra, asset, skeleton);
  if (member.cape) cape(extra, asset, skeleton);
  holdProps(extra, asset, book, skeleton);
  const added = emptyColumn();
  addShape(
    added,
    base + vertices,
    extra,
    asset.reach,
    (skeleton * poseColumns) / 2,
  );
  for (const name of ["place", "facing", "chart", "bones"] as const)
    for (const value of added[name]) out[name].push(value);
  return levels.map(([from, count]) => {
    const first = out.index.length;
    for (const corner of asset.index.subarray(from, from + count))
      out.index.push(base + corner);
    for (const corner of added.index) out.index.push(corner);
    return { first, count: out.index.length - first };
  });
}

export function actRow(
  book: PoseBook,
  asset: FanAsset,
  clip: string,
): { start: number; count: number } {
  const at = asset.clips.findIndex(({ name }) => name === clip);
  return { start: book.first[at] ?? 0, count: asset.clips[at]?.count ?? 1 };
}
