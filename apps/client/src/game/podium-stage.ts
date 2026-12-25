import * as THREE from "three/webgpu";
import { mix, smoothstep, texture, uniform, uv, vec3 } from "three/tsl";
import type { V3 } from "./crew-motion.ts";
import type { Backdrop, StageLight } from "./podium-light.ts";
import {
  circuitFace,
  type Draw,
  poster,
  type Setting,
  type Theme,
} from "./podium-scenery.ts";
import { seeded } from "./random.ts";
import { surface } from "./road.ts";

export interface Step {
  x: number;
  height: number;
}

export const steps: Step[] = [
  { x: 0, height: 0.56 },
  { x: -2.25, height: 0.36 },
  { x: 2.25, height: 0.22 },
];

export const deckTop = 1.45;
export const stepLine = 2.35;
const stepSize = { width: 1.95, depth: 1.35 };
const deck = { half: 7.1, depth: 4.6, skirt: 0.75 };
const wall = { half: 4.95, foot: 0.22, height: 5.3, line: 4.05 };
const tower = { half: 0.92, x: 6.1, height: 4.7, turn: 0.32 };
const frameWidth = 0.34;
export const backdropAt = (front: number, floor: number): Backdrop => ({
  line: front + wall.line,
  half: wall.half + frameWidth,
  top: floor + deckTop + wall.foot + wall.height + frameWidth,
});
const screenLight = { low: 0.44, high: 1.15 };
const planter = { from: 3.75, to: 6.75, depth: 0.42, height: 0.36 };
const flowers = 260;
const lampCount = 8;
const graphite = 0x24262e;
const fontFamily = '"Saira Variable", "Saira", sans-serif';

const painted: THREE.Texture[] = [];

export function painting(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  painted.push(map);
  return map;
}

export function releasePaint(): void {
  for (const map of painted.splice(0)) map.dispose();
}

export function canvasTexture(
  width: number,
  height: number,
  draw: Draw,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, width, height);
  return painting(canvas);
}

interface Lettering {
  x: number;
  y: number;
  size: number;
  width: number;
  weight?: number;
  rim?: number;
}

export function lettering(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: Lettering,
): void {
  ctx.font = `${String(at.weight ?? 900)} ${String(at.size)}px ${fontFamily}`;
  ctx.fontStretch = "expanded";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const wide = ctx.measureText(text).width;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(Math.min(1, at.width / Math.max(1, wide)), 1);
  if (at.rim) {
    ctx.lineWidth = at.rim;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function backdrop(theme: Theme, place: string): Draw {
  const scene = poster(theme);
  return (ctx, w, h) => {
    scene(ctx, w, h);
    const shade = ctx.createLinearGradient(0, 0, 0, h * 0.42);
    shade.addColorStop(0, "rgb(4 5 14 / 62%)");
    shade.addColorStop(1, "rgb(4 5 14 / 0%)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h * 0.42);
    ctx.fillStyle = "#fff";
    lettering(ctx, "REVRACERS", {
      x: w / 2,
      y: h * 0.13,
      size: h * 0.185,
      width: w * 0.74,
    });
    lettering(ctx, place.toUpperCase(), {
      x: w / 2,
      y: h * 0.262,
      size: h * 0.082,
      width: w * 0.6,
      weight: 700,
    });
  };
}

function strip(words: string[], background: string): Draw {
  return (ctx, w, h) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    words.forEach((word, i) => {
      const share = w / words.length;
      lettering(ctx, word, {
        x: share * (i + 0.5),
        y: h * 0.53,
        size: h * 0.62,
        width: share * 0.8,
      });
    });
  };
}

function numberFace(place: number): Draw {
  return (ctx, w, h) => {
    ctx.fillStyle = "#15161d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    lettering(ctx, String(place), {
      x: w / 2,
      y: h * 0.55,
      size: Math.min(h * 0.92, w * 0.5),
      width: w,
    });
  };
}

class SetBuilder {
  private readonly shades = new Map<string, THREE.Material>();
  readonly root = new THREE.Group();

  constructor(readonly light: StageLight) {}

  plain(
    name: string,
    params: THREE.MeshStandardMaterialParameters,
  ): THREE.Material {
    const known = this.shades.get(name);
    if (known) return known;
    const material = this.light.lit(
      surface(new THREE.MeshStandardMaterial({ name, ...params }), 8),
    );
    this.shades.set(name, material);
    return material;
  }

  add(
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    at: V3,
    turn: V3 = [0, 0, 0],
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  box(
    from: V3,
    to: V3,
    material: THREE.Material | THREE.Material[],
  ): THREE.Mesh {
    return this.add(
      new THREE.BoxGeometry(to[0] - from[0], to[1] - from[1], to[2] - from[2]),
      material,
      [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    );
  }

  panel(
    width: number,
    height: number,
    material: THREE.Material,
    at: V3,
    turn = 0,
  ): THREE.Mesh {
    const mesh = this.add(new THREE.PlaneGeometry(width, height), material, at);
    mesh.rotation.set(Math.PI / 2, 0, turn, "ZXY");
    mesh.castShadow = false;
    return mesh;
  }

  rod(from: V3, to: V3, radius: number, material: THREE.Material): void {
    const a = new THREE.Vector3(...from);
    const along = new THREE.Vector3(...to).sub(a);
    const mesh = this.add(
      new THREE.CylinderGeometry(radius, radius, along.length(), 10),
      material,
      a.clone().addScaledVector(along, 0.5).toArray(),
    );
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      along.normalize(),
    );
  }
}

export interface Stage {
  root: THREE.Group;
  show: (winner: number) => void;
}

function garden(set: SetBuilder, side: number, bloom: string): void {
  const random = seeded(side > 0 ? 3 : 5);
  const [near, far] = [planter.from * side, planter.to * side].sort(
    (a, b) => a - b,
  );
  if (near === undefined || far === undefined) return;
  set.box(
    [near, 0.1, deckTop],
    [far, 0.1 + planter.depth, deckTop + planter.height * 0.6],
    set.plain("podium planter", { color: 0xf1f1ee, roughness: 0.6 }),
  );
  const petals = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.055, 1),
    set.plain("podium flowers", { color: 0xffffff, roughness: 0.8 }),
    flowers,
  );
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  for (let i = 0; i < flowers; i++) {
    const leaf = i < flowers * 0.6;
    const size = 0.7 + random() * 0.8;
    matrix
      .makeScale(size, size, size * 0.8)
      .setPosition(
        near + 0.06 + random() * (far - near - 0.12),
        0.14 + random() * (planter.depth - 0.08),
        deckTop + planter.height * (0.58 + random() * (leaf ? 0.3 : 0.5)),
      );
    petals.setMatrixAt(i, matrix);
    petals.setColorAt(
      i,
      colour.set(leaf ? "#2c5a2a" : random() > 0.45 ? "#f4f2ea" : bloom),
    );
  }
  petals.receiveShadow = true;
  set.root.add(petals);
}

function stairs(set: SetBuilder, material: THREE.Material): void {
  const treads = 6;
  for (let i = 0; i < treads; i++) {
    const top = (deckTop * (i + 0.5)) / treads;
    const x = -deck.half - 0.24 * (treads - i);
    set.box([x, 2.9, -deck.skirt], [x + 0.24, 4.2, top], material);
  }
}

function lampRow(set: SetBuilder, metal: THREE.Material): void {
  const top = deckTop + wall.foot + wall.height + frameWidth;
  const bulb = set.light.screen(vec3(1, 0.97, 0.9), 1.6);
  for (let i = 0; i < lampCount; i++) {
    const x = ((i + 0.5) / lampCount - 0.5) * wall.half * 2;
    const at: V3 = [x, wall.line - 0.42, top + 0.16];
    set.rod([x, wall.line, top], at, 0.03, metal);
    set.add(
      new THREE.CylinderGeometry(0.13, 0.16, 0.26, 16),
      metal,
      at,
      [0.75, 0, 0],
    );
    const face = set.add(new THREE.CircleGeometry(0.125, 20), bulb, [
      x,
      at[1] - 0.1,
      at[2] - 0.095,
    ]);
    face.lookAt(
      new THREE.Vector3(x, at[1] - 5, at[2] - 4.6).add(set.root.position),
    );
    face.castShadow = false;
  }
}

function screens(
  set: SetBuilder,
  { theme, place, outline }: Setting,
): Stage["show"] {
  const dark = set.plain("podium frame", {
    color: 0x17181d,
    roughness: 0.4,
    metalness: 0.5,
  });
  const low = deckTop + wall.foot;
  const high = low + wall.height;
  const mid = (low + high) / 2;
  const face = texture(
    canvasTexture(
      2048,
      Math.round((2048 * wall.height) / (wall.half * 2)),
      backdrop(theme, place),
    ),
  );
  const flash = uniform(0);
  const dimmed = mix(
    screenLight.low,
    screenLight.high,
    smoothstep(0.36, 0.66, uv().y),
  );
  const picture = face.rgb.mul(dimmed).mul(flash.mul(0.35).add(1));
  set.panel(wall.half * 2, wall.height, set.light.screen(picture, 1), [
    0,
    wall.line - 0.02,
    mid,
  ]);
  const edge = wall.half + frameWidth;
  set.box(
    [-edge, wall.line, deckTop],
    [edge, wall.line + 0.3, high + frameWidth],
    dark,
  );
  for (const side of [-1, 1])
    set.box(
      [side > 0 ? wall.half : -edge, wall.line - 0.2, deckTop],
      [side > 0 ? edge : -wall.half, wall.line, high + frameWidth],
      dark,
    );
  set.box(
    [-wall.half, wall.line - 0.2, high],
    [wall.half, wall.line, high + frameWidth],
    dark,
  );
  const banner = texture(canvasTexture(512, 1308, circuitFace(theme, outline)));
  const bannerScreen = set.light.screen(banner.rgb, 0.72);
  for (const side of [-1, 1]) {
    const x = side * tower.x;
    const stand = set.add(
      new THREE.BoxGeometry(tower.half * 2 + 0.16, 0.16, tower.height + 0.16),
      dark,
      [x, 3.55, deckTop + tower.height / 2 + 0.08],
    );
    stand.rotation.z = -side * tower.turn;
    const turn = -side * tower.turn;
    set.panel(
      tower.half * 2,
      tower.height,
      bannerScreen,
      [
        x + Math.sin(turn) * 0.09,
        3.55 - Math.cos(turn) * 0.09,
        deckTop + tower.height / 2 + 0.08,
      ],
      turn,
    );
  }
  return (winner) => {
    flash.value = winner;
  };
}

export function buildStage(light: StageLight, setting: Setting): Stage {
  const { accent } = setting.theme;
  const set = new SetBuilder(light);
  const dark = set.plain("podium graphite", {
    color: graphite,
    roughness: 0.62,
  });
  const carpet = set.plain("podium carpet", {
    color: 0x2b2d36,
    roughness: 0.95,
  });
  const metal = set.plain("podium metal", {
    color: 0x9da2ab,
    roughness: 0.4,
    metalness: 0.4,
  });
  set.box(
    [-deck.half, 0, -deck.skirt],
    [deck.half, deck.depth, deckTop - 0.02],
    [dark, dark, dark, dark, carpet, dark],
  );
  const fascia = texture(
    canvasTexture(
      4096,
      200,
      strip(["REVRACERS", "REVRACERS", "REVRACERS", "REVRACERS"], accent),
    ),
  );
  set.panel(deck.half * 2, 0.69, light.screen(fascia.rgb, 0.7), [
    0,
    -0.012,
    deckTop - 0.42,
  ]);
  const line = light.screen(vec3(1), 0.95);
  set.box(
    [-deck.half, -0.03, deckTop - 0.055],
    [deck.half, 0.02, deckTop],
    line,
  ).castShadow = false;
  steps.forEach((step, k) => {
    const face = set.plain(`podium face ${String(k)}`, {
      map: canvasTexture(
        512,
        Math.round((512 * step.height) / stepSize.width),
        numberFace(k + 1),
      ),
      roughness: 0.5,
    });
    const top = deckTop + step.height;
    const near = stepLine - stepSize.depth / 2;
    set.box(
      [step.x - stepSize.width / 2, near, deckTop - 0.02],
      [step.x + stepSize.width / 2, near + stepSize.depth, top],
      [dark, dark, dark, face, carpet, dark],
    );
    set.box(
      [step.x - stepSize.width / 2, near - 0.012, top - 0.035],
      [step.x + stepSize.width / 2, near + 0.02, top],
      line,
    ).castShadow = false;
  });
  const show = screens(set, setting);
  garden(set, 1, accent);
  garden(set, -1, accent);
  stairs(set, dark);
  lampRow(set, metal);
  return { root: set.root, show };
}

const cupProfile: [number, number][] = [
  [0, 0.1],
  [0.075, 0.1],
  [0.08, 0.115],
  [0.05, 0.135],
  [0.026, 0.165],
  [0.021, 0.21],
  [0.034, 0.235],
  [0.024, 0.255],
  [0.045, 0.285],
  [0.088, 0.33],
  [0.112, 0.39],
  [0.121, 0.45],
  [0.128, 0.5],
  [0.136, 0.515],
  [0.13, 0.52],
  [0.12, 0.5],
  [0.1, 0.4],
  [0, 0.31],
];

export const trophyLength = 0.52;
export const bottleLength = 0.5;

export function buildTrophy(light: StageLight, place: number): THREE.Group {
  const metal = light.polished(
    ["#ffc64a", "#dfe4ea", "#d98d56"][place] ?? "#ffc64a",
  );
  const base = light.lit(
    surface(
      new THREE.MeshStandardMaterial({
        name: "podium base",
        color: 0x0c0c10,
        roughness: 0.25,
      }),
      4,
    ),
  );
  const cup = new THREE.Mesh(
    new THREE.LatheGeometry(
      cupProfile.map(([r, y]) => new THREE.Vector2(r, y)),
      40,
    ),
    metal,
  );
  const block = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.098, 0.1, 32),
    base,
  );
  block.position.y = 0.05;
  const upright = new THREE.Group();
  upright.add(cup, block);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.07, 0.0095, 10, 26, Math.PI * 1.15),
      metal,
    );
    handle.position.set(side * 0.118, 0.405, 0);
    handle.rotation.set(0, side > 0 ? 0 : Math.PI, -Math.PI * 0.57);
    upright.add(handle);
  }
  upright.rotation.x = Math.PI / 2;
  upright.traverse((part) => {
    part.castShadow = true;
  });
  const group = new THREE.Group();
  group.add(upright);
  group.scale.setScalar(place === 0 ? 1.18 : 0.9);
  return group;
}

const bottleProfile: [number, number][] = [
  [0, 0.012],
  [0.03, 0],
  [0.056, 0.004],
  [0.058, 0.02],
  [0.058, 0.24],
  [0.052, 0.29],
  [0.034, 0.335],
  [0.02, 0.37],
];
const foilProfile: [number, number][] = [
  [0.0212, 0.362],
  [0.018, 0.4],
  [0.017, 0.455],
  [0.021, 0.46],
  [0.021, 0.488],
  [0.014, 0.5],
  [0, 0.5],
];

export function buildBottle(light: StageLight): THREE.Group {
  const lathe = (profile: [number, number][], material: THREE.Material) => {
    const mesh = new THREE.Mesh(
      new THREE.LatheGeometry(
        profile.map(([r, y]) => new THREE.Vector2(r, y)),
        28,
      ),
      material,
    );
    mesh.castShadow = true;
    return mesh;
  };
  const glass = light.lit(
    surface(
      new THREE.MeshStandardMaterial({
        name: "podium glass",
        color: 0x123c22,
        roughness: 0.12,
        metalness: 0.1,
      }),
      4,
    ),
  );
  const label = light.lit(
    surface(
      new THREE.MeshStandardMaterial({
        name: "podium label",
        roughness: 0.7,
        map: canvasTexture(
          512,
          192,
          strip(["REVRACERS", "REVRACERS"], "#c9a227"),
        ),
      }),
      4,
    ),
  );
  const upright = new THREE.Group();
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0587, 0.0587, 0.105, 28, 1, true),
    label,
  );
  band.position.y = 0.14;
  upright.add(
    lathe(bottleProfile, glass),
    lathe(foilProfile, light.polished("#f2bf45")),
    band,
  );
  upright.rotation.x = Math.PI / 2;
  const group = new THREE.Group();
  group.add(upright);
  return group;
}

export function buildFence(
  light: StageLight,
  half: number,
  colour: string,
): THREE.Group {
  const set = new SetBuilder(light);
  const metal = set.plain("podium rail", {
    color: 0xc9ccd2,
    roughness: 0.4,
    metalness: 0.4,
  });
  const height = 1.08;
  const count = Math.max(1, Math.round((half * 2) / 2.4));
  const wide = (half * 2) / count;
  const cloth = set.plain("podium cloth", {
    map: canvasTexture(1024, 384, strip(["REVRACERS"], colour)),
    roughness: 0.8,
  });
  for (let i = 0; i < count; i++) {
    const x = -half + wide * (i + 0.5);
    set.panel(wide - 0.1, 0.78, cloth, [x, -0.025, 0.56]);
    set.panel(wide - 0.1, 0.78, cloth, [x, 0.025, 0.56], Math.PI);
    for (const side of [-1, 1]) {
      const post = x + (side * (wide - 0.06)) / 2;
      set.rod([post, 0, 0], [post, 0, height], 0.02, metal);
      set.rod([post, -0.26, 0.02], [post, 0.26, 0.02], 0.018, metal);
    }
    for (const z of [0.12, height])
      set.rod(
        [x - wide / 2 + 0.03, 0, z],
        [x + wide / 2 - 0.03, 0, z],
        0.02,
        metal,
      );
  }
  return set.root;
}

export function buildBoard(
  light: StageLight,
  place: number,
  colour: string,
): THREE.Group {
  const set = new SetBuilder(light);
  const metal = set.plain("podium rail", {
    color: 0xc9ccd2,
    roughness: 0.4,
    metalness: 0.4,
  });
  const face = set.plain("podium number", {
    map: canvasTexture(512, 640, (ctx, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#fff";
      lettering(ctx, String(place), {
        x: w / 2,
        y: h * 0.47,
        size: h * 0.78,
        width: w,
      });
      lettering(ctx, "REVRACERS", {
        x: w / 2,
        y: h * 0.91,
        size: h * 0.075,
        width: w * 0.8,
      });
    }),
    roughness: 0.55,
  });
  const back = set.plain("podium back", { color: 0x1a1b22, roughness: 0.6 });
  set.box(
    [-0.42, -0.02, 0.28],
    [0.42, 0.02, 1.33],
    [back, back, face, face, back, back],
  );
  for (const x of [-0.36, 0.36]) {
    set.rod([x, 0, 0], [x, 0, 0.3], 0.02, metal);
    set.rod([x, -0.25, 0.02], [x, 0.25, 0.02], 0.02, metal);
  }
  return set.root;
}
