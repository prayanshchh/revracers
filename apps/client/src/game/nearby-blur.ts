import * as THREE from "three/webgpu";
import {
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  dFdx,
  dFdy,
  float,
  Fn,
  fwidth,
  If,
  mix,
  mx_noise_float,
  positionView,
  positionWorld,
  renderGroup,
  screenSize,
  select,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

type Value = THREE.Node<"float">;
type Plane = THREE.Node<"vec2">;

const exposure = 1 / 120;
const fullWithin = 14;
const goneBeyond = 30;
const slowest = 8;
const settled = 22;
const fastest = 130;
const longestPause = 0.1;
const nearestDepth = 0.4;
const longestSmear = 480;
const sameEye = 0.001;

const moving = uniform(0).setGroup(renderGroup);
const travel = uniform(new THREE.Vector3()).setGroup(renderGroup);
const turn = uniform(0).setGroup(renderGroup);
const eye = uniform(new THREE.Vector3()).setGroup(renderGroup);

function smearedPixels(): Plane {
  const near = smoothstep(goneBeyond, fullWithin, positionView.length());
  const ours = step(cameraPosition.distance(eye), sameEye);
  const from = positionWorld.sub(eye);
  const drift = travel.add(vec3(from.y.negate(), from.x, 0).mul(turn));
  const seen = cameraViewMatrix.mul(vec4(drift, 0)).xyz;
  const depth = positionView.z.negate().max(nearestDepth);
  const lens = vec2(
    cameraProjectionMatrix.mul(vec4(1, 0, 0, 0)).x,
    cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y,
  ).mul(screenSize.mul(0.5));
  return seen.xy
    .add(positionView.xy.div(depth).mul(seen.z))
    .div(depth)
    .mul(lens)
    .clamp(-longestSmear, longestSmear)
    .mul(near.mul(ours).mul(moving));
}

const smear = smearedPixels();

let woven = true;
const wovenAtFirst = new WeakMap<THREE.Material, boolean>();
const weavers = new Set<THREE.NodeMaterial>();

function enlist(material: THREE.NodeMaterial): void {
  if (weavers.has(material)) return;
  weavers.add(material);
  const forget = () => {
    weavers.delete(material);
    material.removeEventListener("dispose", forget);
  };
  material.addEventListener("dispose", forget);
  if (wovenAtFirst.has(material)) return;
  wovenAtFirst.set(material, woven);
  const own = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () =>
    wovenAtFirst.get(material) === woven ? own() : `${own()} rewoven`;
}

export function weave<T extends "float" | "vec3" | "vec4">(
  swept: () => THREE.Node<T>,
  plain: () => THREE.Node<T>,
): THREE.Node<T> {
  return Fn((_: [], builder: THREE.NodeBuilder) => {
    enlist(builder.material as THREE.NodeMaterial);
    return woven ? swept() : plain();
  })() as unknown as THREE.Node<T>;
}

function passedBy(at: Plane, share = 1): Plane {
  const path = smear.mul(share);
  return dFdx(at).mul(path.x).add(dFdy(at).mul(path.y));
}

function sweptSlopes(at: Plane, share: number): THREE.Node<"vec4"> {
  const dx = dFdx(at);
  const dy = dFdy(at);
  const reach = smear.length().toVar();
  const forward = smear.mul(select(smear.y.lessThan(0), -1, 1));
  const facing = mix(
    vec2(0, 1),
    forward.div(reach.max(1e-4)),
    reach.min(1),
  ).toVar();
  const way = facing.div(facing.length()).toVar();
  return vec4(
    dx.mul(way.y).sub(dy.mul(way.x)),
    dx.mul(way.x).add(dy.mul(way.y)).mul(reach.mul(share).add(1)),
  );
}

function rounder(
  slopes: THREE.Node<"vec4">,
  slenderest: number,
): THREE.Node<"vec4"> {
  const both = slopes.toVar();
  const slender = both.zw.length().div(both.xy.length().max(1e-9));
  return vec4(
    both.xy.mul(slender.div(slenderest).clamp(1, smear.length().add(1))),
    both.zw,
  );
}

export function smearedSlopes(
  at: Plane,
  slenderest?: number,
): readonly [Plane, Plane] {
  const slopes = weave(
    () =>
      slenderest ? rounder(sweptSlopes(at, 1), slenderest) : sweptSlopes(at, 1),
    () => vec4(dFdx(at), dFdy(at)),
  ).toVar();
  return [slopes.xy, slopes.zw];
}

export function smearedTexture(
  map: THREE.Texture,
  at: Plane = uv(),
  taps = 1,
): THREE.Node<"vec4"> {
  return weave(
    () => {
      const place = at.toVar();
      const slopes = sweptSlopes(place, 1 / taps).toVar();
      const passed = passedBy(place, 1 / taps).toVar();
      const seen = texture(map, place).toVar();
      If(smear.x.abs().add(smear.y.abs()).greaterThan(0), () => {
        const path = vec4(0).toVar();
        for (let tap = 0; tap < taps; tap++) {
          const spot = place.add(passed.mul(tap - (taps - 1) / 2));
          path.addAssign(
            texture(map, spot)
              .grad(slopes.xy, slopes.zw)
              .mul(1 / taps),
          );
        }
        seen.assign(mix(seen, path, smear.length().min(1)));
      });
      return seen;
    },
    () => texture(map, at),
  );
}

export function swept(value: Value): Value {
  return weave(
    () => dFdx(value).mul(smear.x).add(dFdy(value).mul(smear.y)).abs(),
    () => float(0),
  );
}

export function smearedWidth(value: Value): Value {
  return weave(
    () => fwidth(value).add(swept(value).mul(0.5)),
    () => fwidth(value),
  );
}

export function held(value: Value, size: number): Value {
  return weave(
    () => {
      const share = swept(value).div(size);
      return share.mul(share).add(1).reciprocal();
    },
    () => float(1),
  );
}

export function smearedNoise(at: Plane): Value {
  return weave(
    () => {
      const passed = passedBy(at);
      return mx_noise_float(at).div(passed.dot(passed).mul(1.6).add(1));
    },
    () => mx_noise_float(at),
  );
}

export class NearbyBlur {
  private time = -Infinity;
  private seenAt = -Infinity;
  private heading = 0;
  private readonly last = new THREE.Vector3();
  private readonly place = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();

  set enabled(on: boolean) {
    if (on === woven) return;
    woven = on;
    moving.value = 0;
    for (const material of weavers) material.needsUpdate = true;
  }

  get enabled(): boolean {
    return woven;
  }

  update(
    camera: THREE.Matrix4,
    heading: number,
    time: number,
    driving: boolean,
  ): void {
    const step = time - this.time;
    const clock = performance.now() / 1000;
    this.place.setFromMatrixPosition(camera);
    eye.value.copy(this.place);
    if (step === 0) {
      if (clock - this.seenAt > longestPause || !driving) moving.value = 0;
      return;
    }
    this.speed.subVectors(this.place, this.last).divideScalar(step);
    const rate =
      Math.atan2(
        Math.sin(heading - this.heading),
        Math.cos(heading - this.heading),
      ) / step;
    this.last.copy(this.place);
    this.heading = heading;
    this.time = time;
    this.seenAt = clock;
    const pace = this.speed.length();
    const usable = step > 0 && step < longestPause && pace < fastest;
    const share = THREE.MathUtils.smoothstep(pace, slowest, settled);
    moving.value = this.enabled && driving && usable && share > 0 ? 1 : 0;
    travel.value.copy(this.speed).multiplyScalar(exposure * share);
    turn.value = rate * exposure * share;
  }

  get streak(): number {
    return moving.value * travel.value.length();
  }

  still(): void {
    moving.value = 0;
  }
}
