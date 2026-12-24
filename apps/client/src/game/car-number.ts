import * as THREE from "three/webgpu";
import { texture } from "three/tsl";
import { gridFile } from "./car-files.ts";
import { bodyShine } from "./carpaint.ts";
import { drawBadge, mend } from "./number-paint.ts";
import { loadPicture } from "./preload.ts";

interface Plate {
  at: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  out: THREE.Vector3;
  tall: number;
  alongRight: boolean;
}

type Pair = [number, number];

const cell = 300;
const reach = { wide: 1.15, tall: 0.85 };
const digitBox = {
  x: cell * 0.08,
  w: cell * 0.84,
  y: cell * 0.18,
  h: cell * 0.64,
};
const mendPad = 16;
const chassisShare = { u: 0.192, v: 0.41 };
const facing = 0.25;
const proud = 0.002;
const feather = 0.07;
const paint = { roughness: 0.32, coat: 0.095 };
const light = "#e7e8e9";
const dark = "#121318";

const vector = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function sidePlates(z: number, y: number, tall: number): Plate[] {
  return [1, -1].map((side) => ({
    at: vector(0, y, z),
    right: vector(0, 0, -side),
    up: vector(0, 1, 0),
    out: vector(side, 0, 0),
    tall,
    alongRight: true,
  }));
}

const plates: Plate[] = [
  {
    at: vector(0, 0, 1.72),
    right: vector(1, 0, 0),
    up: vector(0, 0, -1),
    out: vector(0, 1, 0),
    tall: 0.14,
    alongRight: false,
  },
  ...sidePlates(0.28, 0.585, 0.12),
  ...sidePlates(-0.95, 0.53, 0.14),
];

class Decal {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly livery: ImageBitmap,
  ) {}

  private readonly spots = [0, 1, 2].map(() => new THREE.Vector3());
  private readonly normals = [0, 1, 2].map(() => new THREE.Vector3());

  private spread(plate: Plate, spot: THREE.Vector3): Pair {
    const from = spot.clone().sub(plate.at);
    return [
      0.5 + from.dot(plate.right) / (plate.tall * reach.wide * 2),
      0.5 - from.dot(plate.up) / (plate.tall * reach.tall * 2),
    ];
  }

  private sheet(row: number, from: Pair[], to: Pair[]): void {
    const { ctx, livery } = this;
    const [a, b, c] = from.map(([u, v]): Pair => [
      u * livery.width,
      v * livery.height,
    ]);
    const [p, q, r] = to.map(([u, v]): Pair => [u * cell, (v + row) * cell]);
    if (!a || !b || !c || !p || !q || !r) return;
    const span = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(span) < 1e-6) return;
    const solve = (k: 0 | 1): [number, number, number] => {
      const x =
        ((q[k] - p[k]) * (c[1] - a[1]) - (r[k] - p[k]) * (b[1] - a[1])) / span;
      const y =
        ((r[k] - p[k]) * (b[0] - a[0]) - (q[k] - p[k]) * (c[0] - a[0])) / span;
      return [x, y, p[k] - x * a[0] - y * a[1]];
    };
    const [xx, xy, x0] = solve(0);
    const [yx, yy, y0] = solve(1);
    const middle: Pair = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3];
    ctx.save();
    ctx.beginPath();
    for (const [x, y] of [p, q, r]) {
      const far = Math.hypot(x - middle[0], y - middle[1]) || 1;
      ctx.lineTo(
        x + ((x - middle[0]) / far) * 0.8,
        y + ((y - middle[1]) / far) * 0.8,
      );
    }
    ctx.clip();
    ctx.setTransform(xx, yx, xy, yy, x0, y0);
    ctx.drawImage(livery, 0, 0);
    ctx.restore();
  }

  cover(geometry: THREE.BufferGeometry): void {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    const count = geometry.index?.count ?? position.count;
    const at = (i: number) => geometry.index?.getX(i) ?? i;
    for (let i = 0; i < count; i += 3) {
      const corners = [at(i), at(i + 1), at(i + 2)];
      const inks = corners.map((v): Pair => [uv.getX(v), uv.getY(v)]);
      if (inks.some(([u, v]) => u > chassisShare.u || v < chassisShare.v))
        continue;
      corners.forEach((v, k) => {
        this.spots[k]?.fromBufferAttribute(position, v);
        this.normals[k]?.fromBufferAttribute(normal, v);
      });
      plates.forEach((plate, row) => {
        this.lay(plate, row, inks);
      });
    }
  }

  private lay(plate: Plate, row: number, inks: Pair[]): void {
    const flat = this.spots.map((spot) => this.spread(plate, spot));
    const inside = [0, 1].every(
      (k) =>
        Math.max(...flat.map((pair) => pair[k] ?? 0)) > 0 &&
        Math.min(...flat.map((pair) => pair[k] ?? 0)) < 1,
    );
    if (!inside) return;
    if (this.normals.some((way) => way.dot(plate.out) < facing)) return;
    this.sheet(row, inks, flat);
    this.spots.forEach((spot, k) => {
      const way = this.normals[k] ?? plate.out;
      const [u, v] = flat[k] ?? [0, 0];
      this.position.push(...spot.clone().addScaledVector(way, proud).toArray());
      this.normal.push(...way.toArray());
      this.uv.push(u, 1 - (row + v) / plates.length);
    });
  }

  geometry(): THREE.BufferGeometry {
    const made = new THREE.BufferGeometry();
    const put = (name: string, list: number[], size: number) =>
      made.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    put("position", this.position, 3);
    put("normal", this.normal, 3);
    put("uv", this.uv, 2);
    return made;
  }
}

function soften(ctx: CanvasRenderingContext2D, row: number): void {
  const picture = ctx.getImageData(0, row * cell, cell, cell);
  const edge = (i: number) =>
    Math.min(1, Math.min(i, cell - 1 - i) / (cell * feather));
  for (let i = 0; i < cell * cell; i++) {
    const at = i * 4 + 3;
    const share = edge(i % cell) * edge(Math.floor(i / cell));
    picture.data[at] = (picture.data[at] ?? 0) * share;
  }
  ctx.putImageData(picture, 0, row * cell);
}

function shellMeshes(shell: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  shell.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mesh = object as THREE.Mesh;
    const { name } = mesh.material as THREE.Material;
    if (name === "body" || name.endsWith("atlas")) found.push(mesh);
  });
  return found;
}

function finish(
  map: THREE.Texture,
  like: THREE.MeshStandardMaterial,
): THREE.Material {
  const coated = like.type === "MeshPhysicalNodeMaterial";
  const material = new THREE.MeshPhysicalNodeMaterial({
    name: "car number",
    roughness: paint.roughness,
    clearcoat: coated ? 1 : 0,
    clearcoatRoughness: paint.coat,
    envMap: like.envMap,
    envMapIntensity: like.envMapIntensity,
    envMapRotation: like.envMapRotation,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
  const ink = texture(map);
  material.specularIntensityNode = bodyShine;
  if (coated) material.clearcoatNode = bodyShine;
  material.colorNode = ink.rgb;
  material.opacityNode = ink.a;
  return material;
}

export async function numberOn(
  shell: THREE.Object3D,
  team: string,
  text: string,
): Promise<THREE.Mesh | null> {
  const [body, ...rest] = shellMeshes(shell);
  const canvas = document.createElement("canvas");
  canvas.width = cell;
  canvas.height = cell * plates.length;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!body || !ctx) return null;
  const livery = await loadPicture(gridFile(team, "albedo-lod.jpg", false));
  const decal = new Decal(ctx, livery);
  for (const mesh of [body, ...rest]) decal.cover(mesh.geometry);
  livery.close();
  plates.forEach((plate, row) => {
    const box = { ...digitBox, y: digitBox.y + row * cell };
    const bright = mend(ctx, box, plate.alongRight, mendPad);
    drawBadge(
      ctx,
      text,
      {
        at: [cell / 2, (row + 0.5) * cell],
        tall: cell / (reach.tall * 2),
        widest: digitBox.w * 0.92,
        colour: bright > 140 ? dark : light,
      },
      reach.tall / reach.wide,
    );
    soften(ctx, row);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const mesh = new THREE.Mesh(
    decal.geometry(),
    finish(map, body.material as THREE.MeshStandardMaterial),
  );
  mesh.receiveShadow = true;
  return mesh;
}
