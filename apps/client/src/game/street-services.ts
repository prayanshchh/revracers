import * as THREE from "three/webgpu";
import {
  attribute,
  fract,
  normalLocal,
  positionLocal,
  smoothstep,
  step,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { weatherAt } from "./facade-life.ts";
import { cityGlow } from "./street-city.ts";
import { type Building, gridOf } from "./street-facades.ts";
import { type Ground, pavementHeight } from "./street-roads.ts";
import {
  centroid,
  cornerOf,
  geometryOf,
  hash,
  inside,
  ringOf,
  signedArea,
} from "./street-shell.ts";

type Tone = [number, number, number];

interface Look {
  tone: Tone;
  slats?: number;
  glow?: number;
}

const zinc: Look = { tone: [0.36, 0.37, 0.38], glow: 0.05 };
const casing: Look = { tone: [0.43, 0.43, 0.41], slats: 0.16, glow: 0.05 };
const chiller: Look = { tone: [0.3, 0.32, 0.33], slats: 0.24, glow: 0.05 };
const grille: Look = { tone: [0.14, 0.145, 0.15], slats: 0.09, glow: 0.12 };
const dark: Look = { tone: [0.05, 0.05, 0.055], glow: 0.02 };
const lens: Look = { tone: [1, 0.78, 0.48], glow: 5 };
const beacon: Look = { tone: [1, 0.03, 0.015], glow: 6 };
const up = new THREE.Vector3(0, 1, 0);
const faces = [
  [0, 2, 1],
  [1, 0, 2],
  [2, 0, 1],
] as const;
const pipeRadius = 0.075;
const pipeOffset = 0.68;
const pipeReach = 0.17;
const pipeSpan = 17;
const pipeTop = 1.5;
const strapEvery = 2.8;
const lampHeight = 3.3;
const roofArea = 170;
const lowReach = 26;
const maxUnits = 5;
const yardArea = 1500;
const yardMost = 6;
const signMargin = 2.2;

class Kit {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly tone: number[] = [];
  private readonly use: number[] = [];
  private readonly index: number[] = [];

  box(
    centre: THREE.Vector3,
    half: [number, number, number],
    along: THREE.Vector3,
    look: Look,
  ): void {
    const axes = [along, up, new THREE.Vector3(-along.z, 0, along.x)] as const;
    for (const [n, u, v] of faces)
      for (const sign of [1, -1]) {
        const normal = axes[n].clone().multiplyScalar(sign);
        this.face(
          centre.clone().addScaledVector(normal, half[n]),
          normal,
          [axes[u], half[u]],
          [axes[v], half[v]],
          look,
        );
      }
  }

  private face(
    middle: THREE.Vector3,
    normal: THREE.Vector3,
    [u, hu]: [THREE.Vector3, number],
    [v, hv]: [THREE.Vector3, number],
    look: Look,
  ): void {
    const first = this.position.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const p = middle
        .clone()
        .addScaledVector(u, a * hu)
        .addScaledVector(v, b * hv);
      this.put(p, normal, (a + 1) * hu, (b + 1) * hv, look);
    }
    const turned = u.clone().cross(v).dot(normal) < 0;
    const [i, j] = turned ? [3, 1] : [1, 3];
    this.index.push(first, first + i, first + 2, first, first + 2, first + j);
  }

  private put(
    p: THREE.Vector3,
    n: THREE.Vector3,
    s: number,
    t: number,
    look: Look,
  ): void {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(s, t);
    this.tone.push(...look.tone);
    this.use.push(look.slats ?? 0, look.glow ?? 0);
  }

  pipe(
    from: THREE.Vector3,
    to: THREE.Vector3,
    radius: number,
    look: Look,
    sides = 6,
  ): void {
    const axis = to.clone().sub(from);
    const span = axis.length();
    if (span < 0.05) return;
    axis.divideScalar(span);
    const e = new THREE.Vector3(1, 0, 0);
    if (Math.abs(axis.x) > 0.8) e.set(0, 0, 1);
    const f = axis.clone().cross(e).normalize();
    e.copy(f).cross(axis);
    const first = this.position.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const n = e
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(f, Math.sin(a));
      for (const [p, t] of [
        [from, 0],
        [to, span],
      ] as const)
        this.put(p.clone().addScaledVector(n, radius), n, k * 0.1, t, look);
    }
    for (let k = 0; k < sides; k++) {
      const a = first + k * 2;
      this.index.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }

  geometry(): THREE.BufferGeometry {
    return geometryOf(
      {
        position: [this.position, 3],
        normal: [this.normal, 3],
        uv: [this.uv, 2],
        castTone: [this.tone, 3],
        fitting: [this.use, 2],
      },
      this.index,
    );
  }
}

interface Site {
  kit: Kit;
  building: Building;
  ring: THREE.Vector2[];
  outward: number;
  bay: number;
  wall: Tone;
  seed: number;
  ground: Ground;
  kept: (p: THREE.Vector3) => boolean;
}

export interface Fronted {
  x: number;
  z: number;
  width: number;
}

interface Edge {
  a: THREE.Vector2;
  span: number;
  along: THREE.Vector3;
  out: THREE.Vector3;
}

function edgesOf({ ring, outward }: Site): Edge[] {
  return ring.map((a, i) => {
    const b = cornerOf(ring, i + 1);
    const span = a.distanceTo(b) || 1;
    return {
      a,
      span,
      along: new THREE.Vector3((b.x - a.x) / span, 0, (b.y - a.y) / span),
      out: new THREE.Vector3(
        ((a.y - b.y) / span) * outward,
        0,
        ((b.x - a.x) / span) * outward,
      ),
    };
  });
}

function onWall(edge: Edge, at: number, reach: number, y: number) {
  return new THREE.Vector3(edge.a.x, y, edge.a.y)
    .addScaledVector(edge.along, at)
    .addScaledVector(edge.out, reach);
}

function footOf(site: Site, p: THREE.Vector3): number {
  return pavementHeight(site.ground, p.x, p.z, site.building.base);
}

function downpipe(site: Site, edge: Edge, at: number, look: Look): void {
  const { kit, building } = site;
  const top = building.base + building.height - pipeTop;
  const foot = footOf(site, onWall(edge, at, pipeReach, 0)) + 0.12;
  if (top - foot < 3) return;
  const p = (y: number, reach = pipeReach) => onWall(edge, at, reach, y);
  kit.pipe(p(foot), p(top), pipeRadius, look);
  kit.box(p(top + 0.12), [0.19, 0.16, 0.15], edge.along, look);
  kit.box(
    p(foot + 0.02, pipeReach + 0.09),
    [0.09, 0.07, 0.12],
    edge.along,
    look,
  );
  for (let y = foot + 1.3; y < top - 0.5; y += strapEvery)
    kit.box(
      p(y, pipeReach * 0.6),
      [0.13, 0.03, pipeReach * 0.72],
      edge.along,
      look,
    );
}

function wallPlant(site: Site, edge: Edge, at: number, roll: number): void {
  const { kit, building } = site;
  const spot = onWall(edge, at, 0.14, 0);
  const foot = Math.max(footOf(site, spot), building.base - 0.4);
  if (roll < 0.36) {
    kit.box(
      spot.clone().setY(foot + lampHeight),
      [0.17, 0.11, 0.14],
      edge.along,
      dark,
    );
    kit.box(
      onWall(edge, at, 0.16, foot + lampHeight - 0.125),
      [0.13, 0.03, 0.1],
      edge.along,
      lens,
    );
  } else if (roll < 0.68)
    kit.box(spot.clone().setY(foot + 0.7), [0.3, 0.42, 0.13], edge.along, zinc);
  else {
    kit.box(
      spot.clone().setY(foot + 2.6),
      [0.34, 0.24, 0.07],
      edge.along,
      grille,
    );
  }
}

function facadeKit(site: Site): void {
  const { seed, bay, wall } = site;
  const shade = 0.6 + hash(seed * 5.1) * 0.3;
  const look: Look = {
    tone: [wall[0] * shade, wall[1] * shade, wall[2] * shade],
    glow: 0.42,
  };
  edgesOf(site).forEach((edge, i) => {
    if (edge.span < 7) return;
    const bays = Math.max(1, Math.round(edge.span / bay));
    const every = Math.max(1, Math.round(pipeSpan / bay));
    const start = Math.floor(hash(seed * 9.3 + i) * every);
    for (let k = start; k <= bays; k += every) {
      const side = hash(seed * 3.7 + i * 2.3 + k) < 0.5 ? -1 : 1;
      const at = THREE.MathUtils.clamp(
        (k / bays) * edge.span + side * pipeOffset,
        0.3,
        edge.span - 0.3,
      );
      if (site.kept(onWall(edge, at, 0, 0))) continue;
      downpipe(site, edge, at, look);
      const next = at + side * 0.42;
      if (next > 0.5 && next < edge.span - 0.5)
        wallPlant(site, edge, next, hash(seed * 1.9 + i * 7.7 + k * 3.1));
    }
  });
}

function cooler(site: Site, at: THREE.Vector2, top: number, roll: number) {
  const { kit } = site;
  const heading = longest(site);
  const size: [number, number, number] = [
    1.1 + roll * 1.7,
    0.75 + hash(roll * 31) * 0.7,
    0.95 + hash(roll * 17) * 0.8,
  ];
  const middle = new THREE.Vector3(at.x, top + size[1] + 0.25, at.y);
  kit.box(middle, size, heading, roll < 0.5 ? casing : chiller);
  const side = new THREE.Vector3(-heading.z, 0, heading.x);
  for (const sign of [-1, 1])
    kit.box(
      middle
        .clone()
        .setY(top + 0.13)
        .addScaledVector(heading, sign * size[0] * 0.75),
      [0.1, 0.13, size[2]],
      heading,
      dark,
    );
  const fans = size[0] > 1.8 ? 2 : 1;
  for (let k = 0; k < fans; k++) {
    const f = middle
      .clone()
      .setY(top + size[1] * 2 + 0.25)
      .addScaledVector(heading, (k - (fans - 1) / 2) * size[0]);
    kit.pipe(f, f.clone().setY(f.y + 0.28), 0.42, dark, 10);
  }
  const run = 3 + roll * 5;
  const from = middle
    .clone()
    .setY(top + 0.55)
    .addScaledVector(side, size[2]);
  const to = from.clone().addScaledVector(side, run);
  if (inside(site.ring, new THREE.Vector2(to.x, to.z)))
    kit.box(from.clone().lerp(to, 0.5), [0.34, 0.27, run / 2], heading, zinc);
}

function longest(site: Site): THREE.Vector3 {
  return edgesOf(site).reduce((best, edge) =>
    edge.span > best.span ? edge : best,
  ).along;
}

function stack(site: Site, at: THREE.Vector2, top: number, roll: number) {
  const foot = new THREE.Vector3(at.x, top - 0.02, at.y);
  const height = 0.6 + roll * 1.1;
  site.kit.pipe(
    foot,
    foot.clone().setY(top + height),
    0.11 + roll * 0.09,
    zinc,
  );
  site.kit.pipe(
    foot.clone().setY(top + height),
    foot.clone().setY(top + height + 0.16),
    0.24 + roll * 0.1,
    zinc,
    8,
  );
}

function aerial(site: Site, at: THREE.Vector2, top: number, roll: number) {
  const { kit } = site;
  const foot = new THREE.Vector3(at.x, top, at.y);
  const height = 2.4 + roll * 3.2;
  const tip = foot.clone().setY(top + height);
  kit.pipe(foot, tip, 0.035, zinc, 5);
  const across = longest(site);
  for (const share of [0.72, 0.84, 0.95]) {
    const p = foot.clone().lerp(tip, share);
    const reach = 0.55 * (1.3 - share);
    kit.pipe(
      p.clone().addScaledVector(across, -reach),
      p.clone().addScaledVector(across, reach),
      0.018,
      zinc,
      4,
    );
  }
}

function roofKit(site: Site): void {
  const { building, ring, seed } = site;
  const area = Math.abs(signedArea(ring));
  if (area < roofArea) return;
  const top = building.base + building.height;
  const middle = centroid(ring);
  const edges = edgesOf(site).filter((edge) => edge.span > 8);
  const count = Math.min(maxUnits, 1 + Math.floor(area / 480)) * 2;
  for (let k = 0; k < count; k++) {
    const roll = (salt: number) => hash(seed * 23.7 + k * 4.1 + salt);
    const edge = edges[Math.floor(roll(0.3) * edges.length)];
    if (!edge) return;
    const p = onWall(
      edge,
      edge.span * (0.15 + 0.7 * roll(0.7)),
      -(2.6 + roll(1.1) * 6),
      top,
    );
    const at = new THREE.Vector2(p.x, p.z);
    const clear = [
      [2.6, 0],
      [-2.6, 0],
      [0, 2.6],
      [0, -2.6],
    ].every(([x = 0, z = 0]) =>
      inside(ring, new THREE.Vector2(at.x + x, at.y + z)),
    );
    if (!clear || at.distanceTo(middle) < 3) continue;
    const kind = roll(1.7);
    if (kind < 0.45) cooler(site, at, top, roll(2.3));
    else if (kind < 0.78) stack(site, at, top, roll(2.9));
    else aerial(site, at, top, roll(3.1));
  }
}

function plantYards(site: Site): void {
  const { building, ring, seed, kit } = site;
  const area = Math.abs(signedArea(ring));
  if (area < yardArea) return;
  const top = building.base + building.height;
  const heading = longest(site);
  const xs = ring.map((p) => p.x);
  const zs = ring.map((p) => p.y);
  const low = new THREE.Vector2(Math.min(...xs), Math.min(...zs));
  const size = new THREE.Vector2(Math.max(...xs), Math.max(...zs)).sub(low);
  const most = Math.min(yardMost, Math.ceil(area / yardArea));
  let made = 0;
  for (let k = 0; k < most * 14 && made < most; k++) {
    const roll = (salt: number) => hash(seed * 41.3 + k * 6.7 + salt);
    const at = new THREE.Vector2(roll(0.2), roll(0.6)).multiply(size).add(low);
    const units = 3 + Math.floor(roll(0.9) * 3);
    const spots = Array.from({ length: units }, (_, i) =>
      at
        .clone()
        .add(
          new THREE.Vector2(heading.x, heading.z).multiplyScalar(
            (i - (units - 1) / 2) * 5.4,
          ),
        ),
    );
    if (!spots.every((spot) => inside(ring, spot))) continue;
    made++;
    spots.forEach((spot, i) => {
      cooler(site, spot, top, roll(1.3 + i));
    });
    const post = new THREE.Vector3(at.x, top, at.y).add(
      new THREE.Vector3(-heading.z, 0, heading.x).multiplyScalar(3.4),
    );
    kit.pipe(post, post.clone().setY(top + 2.6), 0.045, zinc, 4);
    kit.box(
      post.clone().setY(top + 2.6),
      [0.22, 0.05, 0.1],
      heading,
      roll(2.1) < 0.3 ? dark : lens,
    );
  }
}

function davits(site: Site): void {
  const { kit, building } = site;
  const top = building.base + building.height;
  edgesOf(site).forEach((edge) => {
    if (edge.span < 12) return;
    const count = Math.floor(edge.span / 14);
    for (let k = 0; k < count; k++) {
      const at = ((k + 0.5) / count) * edge.span;
      const post = onWall(edge, at, -1.6, top);
      const head = post.clone().setY(top + 2.7);
      kit.pipe(post, head, 0.1, zinc, 5);
      kit.pipe(head, onWall(edge, at, 0.7, top + 3), 0.075, zinc, 5);
    }
  });
  const corner = site.ring[0];
  if (corner && building.height > 60) {
    const middle = centroid(site.ring);
    const at = corner.clone().lerp(middle, 0.06);
    const foot = new THREE.Vector3(at.x, top, at.y);
    kit.pipe(foot, foot.clone().setY(top + 3.4), 0.05, zinc, 5);
    kit.box(
      foot.clone().setY(top + 3.5),
      [0.17, 0.2, 0.17],
      new THREE.Vector3(1, 0, 0),
      beacon,
    );
  }
}

function servicesMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const tone = attribute("castTone", "vec3");
  const use = attribute("fitting", "vec2");
  const slat = use.x;
  const glow = use.y;
  const lamp = step(2, glow);
  const at = vec2(positionLocal.x.add(positionLocal.z), positionLocal.y);
  const soil = weatherAt(at.mul(vec2(0.31, 0.11)));
  const louvre = smoothstep(0.35, 0.6, fract(uv().y.div(slat.max(0.05))))
    .mul(step(0.05, slat))
    .mul(step(normalLocal.y.abs(), 0.5));
  const colour = tone
    .mul(soil.r.mul(0.5).add(0.74))
    .mul(smoothstep(0.45, 0.8, soil.g).mul(0.4).oneMinus())
    .mul(louvre.mul(0.6).oneMinus());
  material.colorNode = colour;
  material.roughnessNode = soil.a.mul(0.3).add(0.5);
  material.emissiveNode = colour
    .mul(vec3(1, 0.86, 0.66))
    .mul(lamp.oneMinus())
    .add(tone.mul(lamp))
    .mul(glow)
    .mul(cityGlow);
  return material;
}

export function servicesMesh(
  buildings: Building[],
  ground: Ground,
  fronts: Fronted[],
): THREE.Mesh {
  const kit = new Kit();
  const kept = (p: THREE.Vector3) =>
    fronts.some(
      (front) =>
        Math.hypot(front.x - p.x, front.z - p.z) < front.width / 2 + signMargin,
    );
  buildings.forEach((building, index) => {
    const ring = ringOf(building.ring);
    if (ring.length < 3) return;
    const { bay, flat, glazed, wall } = gridOf(building);
    const site: Site = {
      kit,
      building,
      ring,
      outward: signedArea(ring) > 0 ? -1 : 1,
      bay,
      wall,
      seed: hash(index + 0.5),
      ground,
      kept,
    };
    const low = building.height < lowReach;
    if (low && !glazed) facadeKit(site);
    if (!flat) return;
    if (building.kind === "tower") davits(site);
    else {
      roofKit(site);
      plantYards(site);
    }
  });
  const mesh = new THREE.Mesh(kit.geometry(), servicesMaterial());
  mesh.name = "city_services";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
