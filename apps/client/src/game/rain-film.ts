import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  hash,
  If,
  Loop,
  mix,
  mx_noise_float,
  smoothstep,
  uniformArray,
  vec2,
  vec3,
} from "three/tsl";

type Scalar = THREE.Node<"float">;
type Plane = THREE.Node<"vec2">;
type Point = THREE.Node<"vec3">;

function impacts(at: Plane, clock: Scalar, rain: Scalar) {
  const cell = floor(at);
  const id = hash(cell.x.add(65536))
    .mul(1048576)
    .add(cell.y)
    .add(65536)
    .toVar();
  const life = clock
    .mul(hash(id.add(5)).mul(0.34).add(0.83))
    .add(hash(id))
    .toVar();
  const seed = id.add(floor(life).mul(809)).toVar();
  const phase = fract(life);
  const centre = vec2(hash(seed.add(13)), hash(seed.add(67)))
    .mul(0.47)
    .add(0.265);
  const delta = fract(at).sub(centre).toVar();
  const radius = delta.length().max(0.001);
  const wave = radius.sub(phase.mul(hash(seed.add(3)).mul(0.098).add(0.157)));
  const active = smoothstep(0, 0.05, phase)
    .mul(smoothstep(1, 0.32, phase))
    .mul(smoothstep(rain.add(0.07), rain.sub(0.07), hash(seed.add(97))));
  const rim = smoothstep(0.062, 0, wave.abs());
  const wake = smoothstep(0.057, 0, wave.add(0.08).abs());
  const slope = wave
    .mul(53)
    .sin()
    .mul(rim.add(wake.mul(0.38)))
    .mul(active);
  const splash = smoothstep(0.088, 0, radius)
    .mul(smoothstep(0.23, 0.06, phase))
    .mul(active);
  return vec3(delta.div(radius).mul(slope), splash);
}

export function waterSurface(
  point: Point,
  range: Scalar,
  time: Scalar,
  rain: Scalar,
) {
  const waves = vec3(0).toVar();
  const wind = vec2(0).toVar();
  If(range.lessThan(44).and(rain.greaterThan(0.01)), () => {
    const drift = point.xy.sub(vec2(0.21, 0.12).mul(time));
    const wake = mx_noise_float(drift.mul(3.46));
    const gust = mx_noise_float(
      drift.yx.mul(6.65).add(wake.mul(0.54)).add(13.4),
    );
    wind.assign(
      vec2(wake, gust)
        .mul(rain)
        .mul(smoothstep(44, 6, range)),
    );
    If(range.lessThan(23), () => {
      const major = impacts(point.xy.mul(2.93), time.mul(1.92), rain);
      const axis = vec2(0.8, 0.6);
      const cross = vec2(-0.6, 0.8);
      const rotated = vec2(point.xy.dot(axis), point.xy.dot(cross));
      const fine = impacts(rotated.mul(5.17).add(13.5), time.mul(2.74), rain);
      const local = vec3(axis.mul(fine.x).add(cross.mul(fine.y)), fine.z);
      waves.assign(
        major
          .mul(smoothstep(23, 5, range))
          .add(local.mul(smoothstep(13, 3, range)).mul(0.62)),
      );
    });
  });
  const slope = waves.xy.mul(0.029).add(wind.mul(0.0063));
  const glint = waves.xy.length().mul(0.17).add(waves.z.mul(0.52));
  return { slope, glint, swell: wind.y };
}

const capacity = 12;
const maxDistance = 200;

export class ReflectedLights {
  private readonly targets = Array.from(
    { length: capacity },
    () => new THREE.Vector4(0, 0, 0, 0),
  );
  private readonly lamps = uniformArray(this.targets, "vec4");
  private readonly distance = new Float32Array(capacity);
  private readonly eye = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();

  update(heads: readonly THREE.Vector3[], camera: THREE.Camera) {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.forward.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    this.distance.fill(maxDistance);
    for (const target of this.targets) target.w = 0;
    for (const head of heads) {
      this.delta.subVectors(head, this.eye);
      const ahead = this.delta.dot(this.forward);
      if (ahead < 0 || ahead > maxDistance) continue;
      const range = this.delta.length();
      if (range >= (this.distance[capacity - 1] ?? maxDistance)) continue;
      this.keep(
        head,
        range,
        Math.min(1, ahead / 18, (maxDistance - range) / 48),
      );
    }
  }

  private keep(head: THREE.Vector3, range: number, intensity: number) {
    const at = this.distance.findIndex((distance) => distance > range);
    if (at < 0) return;
    for (let k = capacity - 1; k > at; k--) {
      this.distance[k] = this.distance[k - 1] ?? maxDistance;
      const previous = this.targets[k - 1];
      if (previous) this.targets[k]?.copy(previous);
    }
    this.distance[at] = range;
    this.targets[at]?.set(head.x, head.y, head.z, intensity);
  }

  streaks(point: Point, reflected: Point, wet: Scalar) {
    const result = float(0).toVar();
    const width = mix(float(0.061), float(0.027), wet);
    Loop(capacity, ({ i }) => {
      const lamp = this.lamps.element(i) as unknown as THREE.Node<"vec4">;
      const reach = lamp.xyz.sub(point).toVar();
      const direction = reach.div(reach.length().max(0.01));
      const across = direction.x
        .mul(reflected.y)
        .sub(direction.y.mul(reflected.x));
      const height = direction.z.sub(reflected.z);
      const front = smoothstep(0.1, 0.65, reflected.xy.dot(direction.xy));
      const vertical = smoothstep(0.47, 0, height.abs());
      const spread = across.div(width);
      const band = float(1).div(spread.mul(spread).add(1));
      const core = smoothstep(0.12, 0, height.abs()).mul(band);
      result.addAssign(
        band.mul(front).mul(lamp.w).mul(vertical.mul(0.38).add(core)),
      );
    });
    return result.min(1.6);
  }
}
