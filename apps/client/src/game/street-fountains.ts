import * as THREE from "three/webgpu";
import {
  attribute,
  cos,
  cameraPosition,
  cross,
  float,
  floor,
  fract,
  hash,
  mix,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalize,
  sin,
  smoothstep,
  time,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { barge, bow, bowTurns, nozzles, span } from "./street-nozzles.ts";
import { geometryOf } from "./street-shell.ts";
import { cityGlow } from "./street-city.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

type Scalar = THREE.Node<"float">;
type Vector = THREE.Node<"vec3">;

const nozzleHeight = -1.8;
const gravity = 9.81;
const lowSteps = 26;
const tallSteps = 84;
const mistPuffs = 72;

function curtainSpeed(along: Scalar, at: Scalar): Scalar {
  const swell = sin(along.mul(14).sub(at.mul(1.1)))
    .mul(0.5)
    .add(0.5);
  const breath = sin(at.mul(0.31)).mul(0.5).add(0.5);
  return swell.mul(5.4).add(breath.mul(4)).add(9.4);
}

function shooterSpeed(along: Scalar, at: Scalar): Scalar {
  const beat = fract(at.div(6.4).sub(along.abs().mul(0.9)));
  const burst = smoothstep(0.02, 0.09, beat).mul(smoothstep(0.46, 0.3, beat));
  const power = sin(at.mul(0.23).add(along.mul(5)))
    .mul(3.4)
    .add(33);
  return burst.mul(power);
}

function launch(kind: Scalar, along: Scalar, at: Scalar) {
  const reach = sin(at.mul(0.57).sub(along.mul(9)))
    .mul(0.5)
    .add(0.5);
  const oar = reach.mul(6.5).add(12.5);
  const speed = kind
    .lessThan(0.5)
    .select(
      curtainSpeed(along, at),
      kind.lessThan(1.5).select(oar, shooterSpeed(along, at)),
    );
  const sway = kind
    .greaterThan(0.5)
    .and(kind.lessThan(1.5))
    .select(float(1), float(0.035));
  const lean = vec3(
    sin(at.mul(1.36).add(along.mul(19))).mul(0.33),
    0,
    sin(at.mul(0.93).sub(along.mul(23))).mul(0.62),
  ).mul(sway);
  return normalize(lean.add(vec3(0, 1, 0))).mul(speed);
}

function water() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  keepMirrorMask(material, true);
  const nozzle = attribute<"vec4">("nozzle", "vec4");
  const source = nozzle.xyz;
  const kind = nozzle.w.floor();
  const along = source.z.div(span);
  const own = hash(source.z.mul(37).add(source.x.mul(11)).add(4096));
  const tall = kind.greaterThan(1.5);
  const flight = tall.select(
    float(7.6),
    kind.greaterThan(0.5).select(float(3.9), float(3.6)),
  );
  const travel = uv().y;
  const age = travel.mul(flight);
  const path = (after: Scalar): Vector => {
    const born = time.sub(after).add(own.mul(0.09));
    const speed = launch(kind, along, born);
    const drag = after.mul(-0.09).exp();
    return source
      .add(speed.mul(after).mul(drag))
      .sub(vec3(0, after.mul(after).mul(gravity / 2), 0));
  };
  const here = path(age).toVar();
  const next = path(age.add(0.05)).toVar();
  const rising = next.y.sub(here.y).div(0.05);
  const thrown = launch(kind, along, time.sub(age).add(own.mul(0.09)));
  const speed = tall.select(thrown.y.sub(age.mul(gravity)), rising).toVar();
  const climbing = varying(
    smoothstep(
      tall.select(float(-3), float(-1.5)),
      tall.select(float(9), float(3)),
      speed,
    ),
  );
  const wetted = varying(
    smoothstep(nozzleHeight - 0.3, nozzleHeight + 0.6, here.y),
  );
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const swaying = kind.greaterThan(0.5).and(kind.lessThan(1.5));
  const spine = swaying.select(
    next.sub(here).add(vec3(0, 1e-4, 0)),
    vec3(0, 1, 0),
  );
  const side = normalize(cross(spine, eye.sub(here)).add(vec3(0, 0, 1e-5)));
  const fallen = smoothstep(2, tall.select(float(-20), float(-9)), speed);
  const crown = smoothstep(0, tall.select(float(21), float(5)), rising.abs());
  const width = tall
    .select(
      age.mul(0.2).add(0.42).add(fallen.mul(1.6)),
      age.mul(0.2).add(0.17).add(fallen.mul(0.75)),
    )
    .mul(crown.mul(0.8).add(0.2));
  material.positionNode = vec3(here.x, here.y.max(nozzleHeight), here.z).add(
    side.mul(uv().x).mul(width),
  );
  const across = uv().x.abs();
  const shed = varying(time.sub(age).mul(tall.select(float(2.1), float(3.3))));
  const lane = varying(own.mul(57).add(source.z));
  const churn = mx_noise_float(vec3(uv().x.mul(1.7), shed, lane));
  const grid = vec2(uv().x.mul(8.5).add(lane.mul(13)), shed.mul(21));
  const stagger = hash(floor(grid.x).add(4096));
  const tumbling = vec2(grid.x, grid.y.add(stagger.mul(17)));
  const cell = floor(tumbling);
  const pick = hash(cell.x.mul(131).add(cell.y).add(65536));
  const other = hash(cell.y.mul(173).add(cell.x).add(131072));
  const drops = smoothstep(
    0.3,
    0.04,
    fract(tumbling)
      .sub(vec2(pick.mul(0.5).add(0.25), other.mul(0.4).add(0.3)))
      .mul(vec2(1, 0.5))
      .length(),
  ).mul(smoothstep(0.35, 1, pick.mul(0.6).add(other.mul(0.4))));
  const edge = across.add(churn.mul(0.34));
  const column = smoothstep(1, 0.18, edge).mul(churn.mul(0.5).add(0.72));
  const core = smoothstep(0.42, 0.02, across).mul(climbing);
  const falling = smoothstep(1, 0.1, edge)
    .mul(churn.mul(0.24).add(0.17))
    .add(drops.mul(smoothstep(1, 0.4, across)).mul(0.62));
  const veil = varying(
    tall.select(fallen.oneMinus().mul(0.75).add(0.12), float(1)),
  );
  const feather = varying(crown.mul(0.55).add(0.45));
  const height = varying(here.y.sub(nozzleHeight));
  const uplight = height
    .div(tall.select(float(34), float(13)))
    .negate()
    .exp();
  const colour = mix(
    vec3(1, 0.93, 0.82),
    vec3(0.93, 0.96, 1),
    sin(along.mul(6).add(time.mul(0.12)))
      .mul(0.5)
      .add(0.5),
  );
  material.colorNode = colour
    .mul(uplight.mul(0.4).add(0.12))
    .mul(core.mul(0.7).add(climbing.mul(0.2)).add(0.8))
    .mul(cityGlow.mul(1.05).add(0.4));
  material.opacityNode = mix(
    falling.mul(veil),
    column.mul(0.55).add(core.mul(0.6)),
    climbing,
  )
    .mul(wetted)
    .mul(feather)
    .mul(smoothstep(1, 0.86, travel))
    .min(1);
  return material;
}

function jets(): THREE.Mesh {
  const positions: number[] = [];
  const sources: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const { x, z, kind } of nozzles) {
    const steps = kind >= 2 ? tallSteps : lowSteps;
    for (let k = 0; k <= steps; k++) {
      const base = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(x, nozzleHeight, z);
        sources.push(x, nozzleHeight, z, kind);
        uvs.push(side, k / steps);
      }
      if (k < steps)
        index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }
  const geometry = geometryOf(
    { position: [positions, 3], nozzle: [sources, 4], uv: [uvs, 2] },
    index,
  );
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 24, 0), 132);
  const mesh = new THREE.Mesh(geometry, water());
  mesh.name = "lake fountains";
  return mesh;
}

function mistMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  keepMirrorMask(material);
  const puff = attribute<"vec4">("puff", "vec4");
  const life = fract(time.mul(0.085).add(puff.w));
  const size = life.mul(15).add(9);
  const along = puff.z.div(span);
  const force = curtainSpeed(along, time.sub(1.5)).div(17);
  const burst = shooterSpeed(along, time.sub(3)).div(32);
  const centre = vec3(
    puff.x.add(life.mul(9)),
    life.mul(force.mul(9).add(burst.mul(22))).add(1.5),
    puff.z.add(life.mul(6)),
  );
  const world = modelWorldMatrix.mul(vec4(centre, 1)).xyz;
  const toEye = normalize(cameraPosition.sub(world));
  const eye = modelWorldMatrixInverse.mul(vec4(toEye, 0)).xyz;
  const side = normalize(cross(vec3(0, 1, 0), eye));
  const corner = uv().sub(0.5);
  material.positionNode = centre
    .add(side.mul(corner.x.mul(size).mul(1.5)))
    .add(vec3(0, corner.y.mul(size), 0));
  const cloud = mx_noise_float(
    vec3(corner.mul(3.4), time.mul(0.22).add(puff.w.mul(40))),
  );
  const body = smoothstep(0.5, 0.05, corner.length().add(cloud.mul(0.13)));
  const lit = varying(centre.y.div(16).negate().exp());
  material.colorNode = vec3(0.96, 0.94, 0.9)
    .mul(lit.mul(0.3).add(0.05))
    .mul(cityGlow.mul(0.85).add(0.3));
  material.opacityNode = body
    .mul(smoothstep(0, 0.16, life))
    .mul(smoothstep(1, 0.4, life))
    .mul(varying(force.mul(0.5).add(burst.mul(0.7))))
    .mul(cloud.mul(0.4).add(0.8))
    .mul(0.24);
  return material;
}

function mist(): THREE.Mesh {
  const positions: number[] = [];
  const puffs: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < mistPuffs; i++) {
    const t = i / (mistPuffs - 1) - 0.5;
    const x = bow * Math.cos(t * bowTurns) - 4;
    const base = positions.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      positions.push(x, 0, t * span);
      puffs.push(x, 0, t * span, (i * 0.618034) % 1);
      uvs.push(u, v);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = geometryOf(
    { position: [positions, 3], puff: [puffs, 4], uv: [uvs, 2] },
    index,
  );
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 132);
  const mesh = new THREE.Mesh(geometry, mistMaterial());
  mesh.name = "fountain mist";
  return mesh;
}

const showX = -1018;
const showZ = -445;

function bowAt(z: Scalar): Scalar {
  return cos(z.div(span).mul(bowTurns)).mul(bow);
}

export function nozzleDistance(point: THREE.Node<"vec2">): Scalar {
  const z = point.y.sub(showZ);
  const beyond = z
    .abs()
    .sub(span / 2)
    .max(0);
  const line = point.x.sub(showX).sub(bowAt(z)).abs();
  const barges = [-0.31, 0, 0.31]
    .map((k) =>
      vec2(point.x.sub(showX - bow * 1.6), z.sub(span * k))
        .length()
        .sub(barge)
        .abs(),
    )
    .reduce((a, b) => a.min(b));
  return line.max(beyond).min(barges);
}

export function fountainReflection(
  point: THREE.Node<"vec2">,
  toward: Vector,
): Vector {
  const flat = toward.x.abs().max(0.02);
  const distance = point.x.sub(showX).abs().div(flat);
  const facing = smoothstep(
    0.02,
    0.12,
    toward.x.mul(float(showX).sub(point.x).sign()),
  );
  const along = point.y.add(toward.z.mul(distance)).sub(showZ).div(span);
  const height = toward.y.mul(distance).max(0);
  const inside = smoothstep(0.52, 0.47, along.abs());
  const low = curtainSpeed(along, time.sub(0.8))
    .pow(2)
    .div(gravity * 2.5);
  const high = shooterSpeed(along, time.sub(1.6))
    .pow(2)
    .div(gravity * 2.6);
  const strands = mx_noise_float(vec2(along.mul(170), time.mul(1.3)))
    .mul(0.45)
    .add(0.8);
  const wall = smoothstep(low.mul(1.15), low.mul(0.35), height);
  const plume = smoothstep(high.add(0.1), high.mul(0.5), height).mul(
    smoothstep(0.12, 0.4, sin(along.mul(29 * Math.PI)).abs()),
  );
  return vec3(1, 0.94, 0.85)
    .mul(wall.mul(0.95).add(plume.mul(0.38)))
    .mul(strands)
    .mul(inside)
    .mul(facing);
}

export function fountains(spot: {
  x: number;
  y: number;
  z: number;
}): THREE.Group {
  const show = new THREE.Group();
  show.add(mist(), jets());
  show.position.set(spot.x, spot.y, spot.z);
  return show;
}
