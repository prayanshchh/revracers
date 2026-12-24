import * as THREE from "three/webgpu";
import {
  abs,
  asin,
  atan,
  clamp,
  cos,
  exp,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  mix,
  mx_noise_float,
  normalize,
  positionGeometry,
  positionLocal,
  sin,
  smoothstep,
  step,
  time,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rolls, weatherAt } from "./facade-life.ts";
import { cityGlow, Quads } from "./street-city.ts";
import { Ornaments, basalt, honey, pearl, brass } from "./street-ornaments.ts";
import { fountains } from "./street-fountains.ts";
import { exosphere, type NightShow } from "./street-show.ts";

interface Spot {
  x: number;
  y: number;
  z: number;
}

interface GlobeSpot extends Spot {
  radius: number;
  height: number;
  facing: number;
}

interface TowerSpot extends Spot {
  height: number;
  base: number;
  turn: number;
}

interface WheelSpot extends Spot {
  diameter: number;
  height: number;
  turn: number;
}

interface BalloonSpot extends Spot {
  height: number;
}

export interface Landmarks {
  globe?: GlobeSpot;
  tower?: TowerSpot;
  wheel?: WheelSpot;
  balloon?: BalloonSpot;
  fountains?: Spot;
}

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;

const faceDrift = 0.21;
const ledColumns = 1100;
const ledRows = 520;
const globeTiles = 84;
const wheelPiece = 5.5;
const wheelCabins = 28;
const wheelSegments = 96;
const wheelTurn = (2 * Math.PI) / 240;
const wheelGauge = 2.1;
const wheelFlange = 5;
const wheelHub = 1.8;
const wheelStance = 8;
const wheelBraces = [0.44, 0.64];
const towerSegments = 22;
const towerDeckShares = [0.175, 0.35, 0.84];
const towerGlowLow = 0.51;
const towerGlowHigh = 0.35;
const towerFlare = 0.4;
const up = new THREE.Vector3(0, 1, 0);

export class Boxes extends Quads {
  beam(a: THREE.Vector3, b: THREE.Vector3, size: number): void {
    const along = b.clone().sub(a);
    if (along.lengthSq() < 1e-6) return;
    along.normalize();
    const helper = Math.abs(along.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up;
    const side = new THREE.Vector3().crossVectors(along, helper).normalize();
    const lift = new THREE.Vector3().crossVectors(side, along).normalize();
    const h = size / 2;
    const offsets = [
      side.clone().multiplyScalar(h).addScaledVector(lift, h),
      side.clone().multiplyScalar(-h).addScaledVector(lift, h),
      side.clone().multiplyScalar(-h).addScaledVector(lift, -h),
      side.clone().multiplyScalar(h).addScaledVector(lift, -h),
    ];
    for (let k = 0; k < 4; k++) {
      const p = offsets[k] ?? side;
      const q = offsets[(k + 1) % 4] ?? side;
      const normal = p.clone().add(q).normalize();
      this.add(
        [
          a.clone().add(q),
          a.clone().add(p),
          b.clone().add(p),
          b.clone().add(q),
        ],
        normal,
      );
    }
  }
}

function aurora(p: Node, q: Node): Node3 {
  const flow = mx_noise_float(
    vec3(p.mul(2.4).add(time.mul(0.09)), q.mul(1.6), time.mul(0.14)),
  );
  const veil = mx_noise_float(
    vec3(p.mul(6).sub(time.mul(0.07)), q.mul(3.5).add(flow), time.mul(0.11)),
  );
  const deep = vec3(0.02, 0.03, 0.12);
  const teal = vec3(0.05, 0.6, 0.62);
  const rose = vec3(0.85, 0.12, 0.5);
  const ribbon = smoothstep(-0.2, 0.7, veil.add(flow.mul(0.6)));
  return mix(deep, mix(teal, rose, smoothstep(-0.5, 0.6, flow)), ribbon);
}

function face(p: Node, q: Node): Node3 {
  const glance = sin(time.mul(faceDrift)).mul(0.15);
  const turned = fract(p.sub(glance).mul(0.5).add(0.5)).sub(0.5).mul(2);
  const gaze = vec2(
    sin(time.mul(0.9)).mul(0.035),
    sin(time.mul(0.57)).mul(0.05),
  );
  const blink = smoothstep(0.03, 0, abs(fract(time.div(3.7)).sub(0.5)));
  const skin = mix(
    vec3(0.95, 0.62, 0.05),
    vec3(1, 0.86, 0.12),
    smoothstep(-0.7, 0.5, q),
  );
  let colour: Node3 = skin;
  for (const side of [-1, 1]) {
    const eye = vec2(turned.sub(side * 0.12), q.sub(0.065));
    const open = float(1).sub(blink.mul(0.92));
    const white = length(eye.div(vec2(0.085, float(0.21).mul(open))));
    const pupil = length(eye.sub(gaze).div(vec2(0.045, float(0.1).mul(open))));
    colour = mix(colour, vec3(1), smoothstep(1, 0.92, white));
    colour = mix(colour, vec3(0.03), smoothstep(1, 0.9, pupil));
  }
  const grin = length(vec2(turned, q.add(0.025).mul(1.8)));
  const smile = smoothstep(0.035, 0.02, abs(grin.sub(0.39))).mul(
    smoothstep(-0.12, -0.2, q),
  );
  return mix(colour, vec3(0.2, 0.08, 0.02), smile);
}

function globeMaterial(show: NightShow): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial();
  const dir = normalize(positionLocal);
  const p = atan(dir.z.negate(), dir.x).div(Math.PI);
  const q = asin(clamp(dir.y, -1, 1)).div(Math.PI / 2);
  const backup = mix(
    face(p, q),
    aurora(p, q),
    smoothstep(-0.15, 0.15, sin(time.mul(0.44))),
  );
  const content = mix(backup, exosphere(show, p, dir.y), show.live);
  const cell = vec2(p.mul(ledColumns), q.mul(ledRows));
  const dot = smoothstep(0.5, 0.25, length(fract(cell).sub(0.5)));
  const blur = clamp(max(fwidth(cell.x), fwidth(cell.y)).mul(0.9), 0, 1);
  const tile = rolls(floor(vec2(p.mul(globeTiles), q.mul(globeTiles / 3)))).x;
  const led = mix(dot.mul(1.5).add(0.2), float(1), blur)
    .mul(tile.sub(0.5).mul(0.11).add(1))
    .mul(step(0.004, tile).mul(0.7).add(0.3));
  material.colorNode = content
    .add(vec3(0.009, 0.012, 0.05))
    .mul(led)
    .mul(cityGlow.mul(1.37).add(0.36));
  return material;
}

function globeConcourse(spot: GlobeSpot, footing: number) {
  const hall = new Ornaments();
  const at = (x: number, y: number, z = 0) =>
    new THREE.Vector3(spot.x + x, spot.y + y, spot.z + z);
  const light: [number, number, number] = [0.15, 0.62, 1.68];
  hall.tier(
    at,
    -2,
    footing + 7,
    6.2,
    footing + 7,
    100,
    [0.029, 0.052, 0.095],
    brass,
  );
  hall.tier(at, 6.2, footing + 8, 6.85, footing + 8, 100, light);
  hall.tier(at, 6.85, footing + 8, 7, footing, 100, basalt);
  for (let i = 0; i < 112; i++) {
    const theta = (i * 2 * Math.PI) / 112;
    const radial = (r: number, y: number) =>
      at(r * Math.cos(theta), y, r * Math.sin(theta));
    hall.tube(
      radial(footing + 7.32, 0),
      radial(footing + 7.32, 6.25),
      0.29,
      pearl,
      i * 0.17,
    );
    if (i % 4 !== 0) continue;
    hall.tube(radial(footing + 15, -1), radial(footing + 15, 4), 0.24, basalt);
    hall.tube(
      radial(footing + 15, 4),
      radial(footing + 15, 4.66),
      0.57,
      light,
      i * 0.15,
    );
  }
  return hall.mesh("globe entrance", cityGlow);
}

function ledGlobe(spot: GlobeSpot, show: NightShow): THREE.Object3D {
  const centreY = spot.y + spot.height - spot.radius;
  const cut = Math.acos(
    Math.max(-1, Math.min(1, (spot.y - 1 - centreY) / spot.radius)),
  );
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(spot.radius, 160, 96, 0, Math.PI * 2, 0, cut),
    globeMaterial(show),
  );
  shell.position.set(spot.x, centreY, spot.z);
  shell.rotation.y = -spot.facing;
  shell.name = "landmark_globe";
  const footing = Math.sqrt(
    Math.max(0, spot.radius ** 2 - (spot.y - centreY) ** 2),
  );
  const group = new THREE.Group();
  group.add(shell, globeConcourse(spot, footing));
  return group;
}

function darkMaterial(shade: number): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  const soil = weatherAt(
    vec2(positionLocal.x.add(positionLocal.z), positionLocal.y).mul(0.13),
  );
  material.colorNode = vec3(shade, shade, shade * 1.05)
    .mul(soil.r.mul(0.5).add(0.72))
    .mul(smoothstep(0.45, 0.8, soil.g).mul(0.35).oneMinus());
  material.roughnessNode = soil.a.mul(0.2).add(0.6);
  return material;
}

function towerProfile(level: number, base: number): number {
  const half = base / 2;
  return half * Math.exp(-3.1 * level) + half * 0.035;
}

interface TowerFrame {
  spot: TowerSpot;
  at: (a: number, b: number, h: number) => THREE.Vector3;
  deck: number;
}

function towerFrame(found: TowerSpot): TowerFrame {
  const spot = {
    ...found,
    base: Math.max(found.base, found.height * towerFlare),
  };
  const along = new THREE.Vector3(Math.cos(spot.turn), 0, Math.sin(spot.turn));
  const side = new THREE.Vector3(-along.z, 0, along.x);
  return {
    spot,
    deck: spot.height * 0.84,
    at: (a, b, h) =>
      new THREE.Vector3(spot.x, spot.y + h, spot.z)
        .addScaledVector(along, a)
        .addScaledVector(side, b),
  };
}

function square(frame: TowerFrame, h: number, w: number): THREE.Vector3[] {
  return [
    frame.at(w, w, h),
    frame.at(-w, w, h),
    frame.at(-w, -w, h),
    frame.at(w, -w, h),
  ];
}

function towerLegs(boxes: Boxes, frame: TowerFrame): void {
  const { height, base } = frame.spot;
  const split = 0.35 * height;
  const pier = (h: number, x: number, z: number) => {
    const w = towerProfile(h / height, base);
    const inner = w * (0.53 - 0.37 * (h / split));
    return [
      frame.at(x * w, z * w, h),
      frame.at(x * inner, z * w, h),
      frame.at(x * inner, z * inner, h),
      frame.at(x * w, z * inner, h),
    ];
  };
  const section = (
    lower: THREE.Vector3[],
    upper: THREE.Vector3[],
    width: number,
  ) => {
    loop(boxes, lower, width * 0.55);
    lower.forEach((a, i) => {
      const b = lower[(i + 1) % 4],
        c = upper[(i + 1) % 4],
        d = upper[i];
      if (!b || !c || !d) return;
      boxes.beam(a, d, width);
      boxes.beam(a, c, width * 0.34);
      boxes.beam(b, d, width * 0.34);
    });
  };
  for (let i = 0; i < 12; i++) {
    const low = (split * i) / 12,
      high = (split * (i + 1)) / 12;
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        section(pier(low, x, z), pier(high, x, z), 0.76 - low * 0.004);
  }
  const shaft = (h: number) => square(frame, h, towerProfile(h / height, base));
  for (let i = 0; i < towerSegments; i++) {
    const step = (frame.deck - split) / towerSegments;
    section(
      shaft(split + i * step),
      shaft(split + (i + 1) * step),
      0.85 - i * 0.013,
    );
  }
}

function loop(boxes: Boxes, points: THREE.Vector3[], size: number): void {
  points.forEach((a, k) => {
    const b = points[(k + 1) % points.length];
    if (b) boxes.beam(a, b, size);
  });
}

function towerDecks(boxes: Boxes, frame: TowerFrame): void {
  for (const share of towerDeckShares) {
    const w = towerProfile(share, frame.spot.base) * 1.12;
    const level = frame.spot.height * share;
    const rails = square(frame, level + 2.6, w);
    loop(boxes, rails, 0.45);
    loop(boxes, square(frame, level + 1.35, w), 0.32);
    rails.forEach((a, i) => {
      const b = rails[(i + 1) % 4] ?? a;
      const count = Math.ceil(a.distanceTo(b) / 2.1);
      for (let k = 0; k < count; k++) {
        const top = a.clone().lerp(b, k / count);
        boxes.beam(top, top.clone().addScaledVector(up, -2.6), 0.29);
      }
    });
    loop(
      boxes,
      square(frame, frame.spot.height * share, w),
      share < 0.5 ? 2.6 : 1.6,
    );
  }
  boxes.beam(
    frame.at(0, 0, frame.deck),
    frame.at(0, 0, frame.spot.height),
    1.4,
  );
}

function towerArches(boxes: Boxes, frame: TowerFrame): void {
  const { height, base } = frame.spot;
  for (let side = 0; side < 4; side++) {
    const theta = (side * Math.PI) / 2;
    const at = (t: number, offset: number) => {
      const angle = (t - 0.5) * Math.PI;
      const h = height * (0.04 + 0.115 * Math.cos(angle)) + offset;
      const lateral = base * 0.313 * Math.sin(angle);
      const w = towerProfile(h / height, base);
      return frame.at(
        Math.cos(theta) * w - Math.sin(theta) * lateral,
        Math.sin(theta) * w + Math.cos(theta) * lateral,
        h,
      );
    };
    for (let k = 0; k < 32; k++) {
      const a = k / 32,
        b = (k + 1) / 32;
      boxes.beam(at(a, 0), at(b, 0), 0.72);
      boxes.beam(at(a, 1.7), at(b, 1.7), 0.4);
      boxes.beam(at(a, 0), at(b, 1.7), 0.26);
      boxes.beam(at(a, 1.7), at(b, 0), 0.26);
      boxes.beam(
        at(a, 1.7),
        at(a, frame.spot.height * 0.175 - (at(a, 0).y - frame.spot.y)),
        0.2,
      );
    }
  }
}

function towerGallery(frame: TowerFrame): THREE.Mesh {
  const { height, base } = frame.spot;
  const lights = new Ornaments();
  for (const level of towerDeckShares) {
    const y = height * level;
    const radius = towerProfile(level, base) * (level === 0.84 ? 1.45 : 1.16);
    const tall = level === 0.175 ? 6.2 : 3.6;
    const ring = square(frame, y, radius);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % 4] ?? a;
      const at = (t: number, h: number) =>
        a.clone().lerp(b, t).addScaledVector(up, h);
      lights.quad(at(0, 0), at(1, 0), at(1, tall), at(0, tall), basalt);
      const bays = Math.ceil(a.distanceTo(b) / 1.85);
      for (let j = 0; j < bays; j++) {
        const x = j / bays;
        lights.tube(at(x, 0), at(x, tall), 0.21, brass);
        lights.tube(at(x, 0.34), at((j + 0.72) / bays, 0.34), 0.22, pearl);
        if (level === 0.175)
          lights.tube(at(x, 1), at(x, tall - 1), 0.11, honey);
      }
      for (const h of [0, tall - 0.6, tall])
        lights.tube(at(0, h), at(1, h), 0.31, honey);
    });
  }
  const centre = (x: number, y: number, z = 0) => frame.at(x, z, y);
  lights.tier(centre, frame.deck + 3.6, 5.7, height - 15, 1.8, 8, brass, pearl);
  lights.tier(centre, height - 15, 1.9, height - 12, 1.9, 8, honey);
  lights.tier(centre, height - 12, 1.9, height, 0, 8, brass, pearl);
  return lights.mesh("tower restaurant and beacon", cityGlow);
}

function towerMaterial(spot: TowerSpot): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const rust = weatherAt(
    vec2(positionLocal.x.add(positionLocal.z), positionLocal.y).mul(0.057),
  );
  const flood = rolls(
    vec2(
      floor(positionLocal.x.add(positionLocal.z).div(6.5)),
      floor(positionLocal.y.div(7.5)),
    ),
  );
  material.colorNode = vec3(0.12, 0.085, 0.055).mul(rust.r.mul(0.8).add(0.6));
  material.roughnessNode = float(0.7);
  const height = positionLocal.y.sub(spot.y).div(spot.height);
  const sparkle = step(
    0.984,
    fract(
      sin(
        floor(positionLocal.x.mul(0.9))
          .add(floor(positionLocal.y.mul(0.9)).mul(13.1))
          .add(floor(time.mul(5)))
          .mul(91.7),
      ).mul(43758.5),
    ),
  );
  let decks: Node = float(0);
  for (const share of towerDeckShares)
    decks = decks.add(exp(abs(height.sub(share)).mul(-70)));
  const flag = mix(
    mix(
      vec3(1.45, 0.018, 0.006),
      vec3(1.18, 1, 0.7),
      smoothstep(0.27, 0.31, height),
    ),
    vec3(0.018, 0.11, 2.45),
    smoothstep(0.53, 0.59, height),
  );
  const show = smoothstep(0.36, 0.76, sin(time.mul(0.23).sub(height.mul(1.1))));
  const lit = mix(vec3(1.0, 0.34, 0.059), flag, show).mul(
    mix(float(towerGlowLow), float(towerGlowHigh), height)
      .add(decks.mul(0.95))
      .mul(flood.x.mul(0.62).add(0.5))
      .mul(step(0.05, flood.y).mul(0.85).add(0.15))
      .mul(rust.a.mul(0.6).add(0.72)),
  );
  material.emissiveNode = lit
    .add(vec3(1, 0.9, 0.7).mul(sparkle).mul(4.8))
    .mul(cityGlow);
  return material;
}

function towerMesh(found: TowerSpot): THREE.Object3D {
  const frame = towerFrame(found);
  const boxes = new Boxes();
  towerLegs(boxes, frame);
  towerDecks(boxes, frame);
  towerArches(boxes, frame);
  const mesh = new THREE.Mesh(boxes.geometry(), towerMaterial(frame.spot));
  mesh.name = "landmark_tower";
  mesh.add(towerGallery(frame));
  return mesh;
}

function spun(centre: THREE.Vector3, axle: THREE.Vector3): THREE.Node<"vec3"> {
  const origin = vec3(centre.x, centre.y, centre.z);
  const axis = vec3(axle.x, axle.y, axle.z);
  const arm = positionLocal.sub(origin);
  const angle = time.mul(wheelTurn);
  return origin
    .add(arm.mul(cos(angle)))
    .add(axis.cross(arm).mul(sin(angle)))
    .add(axis.mul(axis.dot(arm)).mul(float(1).sub(cos(angle))));
}

function wheelPaint(
  colour: [number, number, number],
  shine: number,
  turning: THREE.Node<"vec3"> | null,
): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial();
  const own = rolls(
    vec2(
      floor(positionGeometry.x.add(positionGeometry.z).div(wheelPiece)),
      floor(positionGeometry.y.div(wheelPiece)),
    ),
  );
  material.colorNode = vec3(...colour)
    .mul(own.x.mul(0.5).add(0.68))
    .mul(cityGlow.mul(shine).add(0.03));
  if (turning) material.positionNode = turning;
  return material;
}

function wheelMesh(spot: WheelSpot): THREE.Object3D {
  const radius = spot.diameter / 2;
  const centre = new THREE.Vector3(
    spot.x,
    spot.y + spot.height - radius,
    spot.z,
  );
  const plane = new THREE.Vector3(Math.cos(spot.turn), 0, Math.sin(spot.turn));
  const axle = new THREE.Vector3(-plane.z, 0, plane.x);
  const point = (angle: number, r: number, offset: number) =>
    centre
      .clone()
      .addScaledVector(plane, Math.cos(angle) * r)
      .addScaledVector(up, Math.sin(angle) * r)
      .addScaledVector(axle, offset);
  const rim = new Boxes();
  const cables = new Boxes();
  const leds = new Boxes();
  for (let k = 0; k < wheelSegments; k++) {
    const a0 = (k / wheelSegments) * Math.PI * 2;
    const a1 = ((k + 1) / wheelSegments) * Math.PI * 2;
    for (const offset of [-wheelGauge, wheelGauge])
      rim.beam(point(a0, radius, offset), point(a1, radius, offset), 0.6);
    leds.beam(point(a0, radius + 0.7, 0), point(a1, radius + 0.7, 0), 0.5);
    for (const share of wheelBraces)
      cables.beam(
        point(a0, radius * share, 0),
        point(a1, radius * share, 0),
        0.28,
      );
    if (k % 2 === 0)
      rim.beam(
        point(a0, radius, -wheelGauge),
        point(a0, radius, wheelGauge),
        0.45,
      );
  }
  for (let k = 0; k < wheelCabins * 2; k++) {
    const angle = (k / (wheelCabins * 2)) * Math.PI * 2;
    const flange = k % 2 === 0 ? wheelFlange : -wheelFlange;
    cables.beam(
      point(angle + 0.5, wheelHub, flange),
      point(angle, radius, -Math.sign(flange) * wheelGauge),
      0.2,
    );
  }
  rim.beam(point(0, 0, -wheelFlange), point(0, 0, wheelFlange), wheelHub * 2);
  const frame = new Boxes();
  frame.beam(point(0, 0, -wheelStance), point(0, 0, wheelStance), 2.4);
  for (const side of [-1, 1])
    for (const lean of [-1, 1]) {
      const foot = centre
        .clone()
        .addScaledVector(plane, lean * radius * 0.4)
        .addScaledVector(axle, side * (wheelStance + 9));
      foot.y = spot.y;
      frame.beam(foot, point(0, 0, side * wheelStance), 1.5);
    }
  const turning = spun(centre, axle);
  const basis = new THREE.Matrix4().makeBasis(plane, up, axle);
  const pods = Array.from({ length: wheelCabins }, (_, k) =>
    new THREE.SphereGeometry(1, 10, 6).applyMatrix4(
      basis
        .clone()
        .scale(new THREE.Vector3(2.7, 1.9, 2.2))
        .setPosition(point((k / wheelCabins) * Math.PI * 2, radius + 3.6, 0)),
    ),
  );
  const cabins = new THREE.Mesh(
    mergeGeometries(pods),
    wheelPaint([1, 0.18, 0.12], 1.2, turning),
  );
  const sweep = atan(
    positionLocal.y.sub(centre.y),
    positionLocal.x
      .sub(centre.x)
      .mul(plane.x)
      .add(positionLocal.z.sub(centre.z).mul(plane.z)),
  ).div(Math.PI * 2);
  const chase = sin(sweep.mul(Math.PI * 2 * 3).sub(time.mul(0.6)))
    .mul(0.5)
    .add(0.5);
  const led = new THREE.MeshBasicNodeMaterial();
  const seat = atan(
    positionGeometry.y.sub(centre.y),
    positionGeometry.x
      .sub(centre.x)
      .mul(plane.x)
      .add(positionGeometry.z.sub(centre.z).mul(plane.z)),
  ).div(Math.PI * 2);
  const string = rolls(vec2(floor(seat.mul(wheelCabins * 6)), 7.7));
  led.colorNode = mix(vec3(1, 0.018, 0.07), vec3(1, 0.27, 0.08), chase)
    .mul(string.x.mul(0.5).add(0.66))
    .mul(step(0.045, string.y).mul(0.92).add(0.08))
    .mul(cityGlow.mul(2.1).add(0.03));
  led.positionNode = turning;
  const steel = new THREE.MeshBasicNodeMaterial();
  const lift = smoothstep(spot.y + spot.height, spot.y, positionLocal.y);
  steel.colorNode = vec3(0.56, 0.63, 0.74).mul(
    cityGlow.mul(lift.mul(0.16).add(0.07)).add(0.02),
  );
  const group = new THREE.Group();
  group.name = "landmark_wheel";
  const parts = [
    new THREE.Mesh(rim.geometry(), wheelPaint([1, 0.045, 0.07], 0.46, turning)),
    new THREE.Mesh(
      cables.geometry(),
      wheelPaint([0.6, 0.65, 0.74], 0.1, turning),
    ),
    new THREE.Mesh(leds.geometry(), led),
    cabins,
    new THREE.Mesh(frame.geometry(), steel),
  ];
  group.add(...parts);
  return group;
}

function balloonMesh(spot: BalloonSpot): THREE.Object3D {
  const radius = spot.height * 0.3;
  const profile: THREE.Vector2[] = [];
  for (let k = 0; k <= 24; k++) {
    const t = k / 24;
    const angle = -Math.PI / 2 + t * Math.PI;
    const r =
      Math.cos(angle) *
      radius *
      (angle < 0 ? 0.75 + 0.25 * (1 + Math.sin(angle)) : 1);
    profile.push(
      new THREE.Vector2(
        Math.max(0.01, r),
        Math.sin(angle) * radius * (angle < 0 ? 1.35 : 1),
      ),
    );
  }
  const envelope = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 48),
    balloonMaterial(),
  );
  envelope.position.set(spot.x, spot.y + spot.height - radius, spot.z);
  const basket = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.18, radius * 0.3, 16),
    darkMaterial(0.35),
  );
  basket.position.set(spot.x, spot.y + spot.height - radius * 2.6, spot.z);
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.6, spot.height - radius * 2.6, 12),
    darkMaterial(0.3),
  );
  mast.position.set(spot.x, spot.y + (spot.height - radius * 2.6) / 2, spot.z);
  const group = new THREE.Group();
  group.name = "landmark_balloon";
  group.add(envelope, basket, mast);
  return group;
}

function balloonSign() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Balloon sign requires canvas");
  ctx.fillStyle = "#071863";
  ctx.fillRect(0, 0, 1024, 512);
  ctx.lineWidth = 4;
  ctx.shadowColor = "#328cff";
  ctx.shadowBlur = 9;
  for (let i = 0; i < 12; i++) {
    ctx.strokeStyle = i % 3 === 0 ? "#ffa446" : "#359aff";
    ctx.beginPath();
    ctx.moveTo((i * 1024) / 12, 0);
    ctx.lineTo((i * 1024) / 12, 512);
    ctx.stroke();
  }
  ctx.shadowColor = "#ff6900";
  for (const y of [173, 319]) {
    ctx.strokeStyle = "#ffae39";
    ctx.fillStyle = "#ffce5a";
    for (const d of [-10, 10]) ctx.fillRect(0, y + d - 2, 1024, 4);
    ctx.beginPath();
    for (let i = 0; i <= 48; i++)
      ctx.lineTo((i * 1024) / 48, y + (i % 2 === 0 ? -10 : 10));
    ctx.stroke();
  }
  ctx.font = "italic bold 86px Georgia,serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#a40834";
  ctx.shadowBlur = 14;
  ctx.strokeText("Lumière", 512, 276);
  ctx.fillStyle = "#fff4cf";
  ctx.fillText("Lumière", 512, 276);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.x = 2;
  map.offset.x = 0.32;
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

function balloonMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const sign = texture(balloonSign()).rgb;
  const cloth = weatherAt(vec2(uv().x.mul(3), uv().y.mul(1.4)));
  const gore = uv().x.mul(48);
  const seam = smoothstep(
    0.06,
    0.01,
    fract(gore).sub(0.5).abs().sub(0.5).abs(),
  );
  const worn = cloth.r
    .mul(0.3)
    .add(0.85)
    .mul(
      rolls(vec2(floor(gore), 3.3))
        .x.mul(0.12)
        .add(0.94),
    )
    .mul(seam.mul(0.35).oneMinus());
  material.colorNode = sign.mul(worn);
  material.roughnessNode = float(0.6);
  material.emissiveNode = sign
    .mul(worn)
    .mul(uv().y.clamp(0, 1).mul(-1.3).exp().mul(1.2).add(0.45))
    .mul(cityGlow.mul(2.4));
  return material;
}

export function buildLandmarks(
  landmarks: Landmarks | undefined,
  show: NightShow,
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = "landmarks";
  if (!landmarks) return group;
  if (landmarks.globe) group.add(ledGlobe(landmarks.globe, show));
  if (landmarks.tower) group.add(towerMesh(landmarks.tower));
  if (landmarks.wheel) group.add(wheelMesh(landmarks.wheel));
  if (landmarks.fountains) group.add(fountains(landmarks.fountains));
  if (landmarks.balloon) group.add(balloonMesh(landmarks.balloon));
  return group;
}
