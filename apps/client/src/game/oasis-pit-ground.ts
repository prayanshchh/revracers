import * as THREE from "three/webgpu";
import {
  float,
  fract,
  fwidth,
  mix,
  positionLocal,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { lane } from "./oasis-pit-kit.ts";
import { groundKinds } from "./oasis-pit-road.ts";
import type { AreaMaterials, OasisLook, OasisTrack } from "./oasis-site.ts";

type Float = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

const tile = 2;
const slab = [5.1, 3.72] as const;
const wheelTrack = 0.79;
const { road, boxes } = lane;
const tones = {
  asphalt: vec3(0.53, 0.51, 0.47),
  concrete: vec3(0.26, 0.24, 0.203),
  drain: vec3(0.022, 0.0225, 0.024),
  white: vec3(0.78, 0.78, 0.75),
  red: vec3(0.42, 0.024, 0.03),
  yellow: vec3(0.58, 0.36, 0.03),
  dust: vec3(0.41, 0.35, 0.265),
  bare: vec3(0.17, 0.16, 0.145),
};

function line(value: Float, period: number, half: number): Float {
  const near = fract(value.div(period).add(0.5)).sub(0.5).abs().mul(period);
  const blur = fwidth(value).mul(0.75);
  const share = float(half).div(blur.add(half));
  return smoothstep(blur.add(half), float(half).sub(blur).max(0), near).mul(
    share,
  );
}

function kindIs(value: number): Float {
  const kind = uv(1).x;
  return step(value - 0.5, kind).mul(step(kind, value + 0.5));
}

function wheels(across: Float, path: Float, half: number): Float {
  return smoothstep(
    half,
    half * 0.3,
    across.sub(path).abs().sub(wheelTrack).abs(),
  );
}

function boxMarks(
  across: Float,
  along: Float,
  { garageStart, garageEnd, baySpacing, boxLateral }: OasisTrack["pitLane"],
): Float {
  const { turnIn, turnOut, straight, wide } = boxes;
  const every = baySpacing * 2;
  const first = garageStart + every;
  const last = garageEnd - baySpacing * 3;
  const swing = (t: Float) =>
    mix(float(road.centre + 2.4), float(boxLateral), smoothstep(0, 1, t));
  const toBox = fract(float(first).sub(along).div(every)).mul(every);
  const fromBox = fract(along.sub(first).div(every)).mul(every);
  const into = float(turnIn)
    .sub(toBox)
    .div(turnIn - straight);
  const away = float(turnOut)
    .sub(fromBox)
    .div(turnOut - straight);
  const inward = wheels(across, swing(into), wide);
  const outward = wheels(across, swing(away), wide);
  return inward
    .mul(step(along, last))
    .mul(0.55)
    .max(outward.mul(step(along, last + turnOut)))
    .mul(step(first - turnIn, along));
}

function startMarks(across: Float, along: Float, grain: Float): Float {
  const { rows } = road.starts;
  return rows
    .map(([s = 0, near = 0, far = 0], k) => {
      const drift = along.sub(s).mul(k === 0 ? 0.012 : -0.02);
      const middle = drift.add((near + far) / 2);
      const pair = wheels(across, middle, 0.3).max(
        wheels(across, middle.sub(0.42), 0.2).mul(0.7),
      );
      return pair
        .mul(smoothstep(s - 7, s - 4, along))
        .mul(smoothstep(s + 24, s + 3, along));
    })
    .reduce((sum, next) => sum.max(next))
    .mul(grain);
}

function pitDust(
  across: Float,
  along: Float,
  { wallStart, wallEnd, pitWall }: OasisTrack["pitLane"],
): Float {
  const sheltered = smoothstep(wallStart - 20, wallStart + 25, along).max(
    smoothstep(wallEnd + 15, wallEnd - 25, along),
  );
  const beside = step(across, pitWall + 0.1);
  return sheltered.mul(beside).mul(0.16).add(0.07);
}

function shadeLane(
  made: THREE.MeshStandardNodeMaterial,
  { maps, track }: OasisLook,
) {
  if (!made.colorNode) return;
  const across = uv().x.mul(tile).abs();
  const along = uv().y.mul(tile);
  const lap = along.sub(step(track.length, along).mul(track.length));
  const ground = positionLocal.xz;
  const fine = texture(maps.pavement, ground.mul(0.61));
  const broad = texture(maps.pavement, ground.mul(0.043));
  const streak = texture(
    maps.pavement,
    vec2(across.mul(0.4), along.mul(0.021)),
  );
  const rubber = smoothstep(
    0.34,
    0.04,
    across.sub(road.centre).abs().sub(wheelTrack).abs(),
  ).mul(streak.g.mul(0.5).add(0.1));
  const asphalt = (made.colorNode as Colour)
    .mul(tones.asphalt)
    .mul(broad.g.mul(0.36).add(0.82))
    .mul(float(1).sub(rubber.mul(0.5)));
  const joints = line(along, slab[0], 0.009).max(line(across, slab[1], 0.009));
  const work = smoothstep(17.6, 20.5, across).mul(
    smoothstep(25.4, 24.1, across),
  );
  const scuff = smoothstep(0.5, 0.95, streak.r.add(broad.r.mul(0.35))).mul(
    work,
  );
  const concrete = tones.concrete
    .mul(fine.g.mul(0.34).add(0.83))
    .mul(broad.g.mul(0.42).add(0.79))
    .mul(float(1).sub(joints.mul(0.52)))
    .mul(float(1).sub(scuff.mul(0.22)))
    .mul(
      float(1).sub(
        boxMarks(across, lap, track.pitLane).mul(
          streak.g.mul(0.5).add(fine.r.mul(0.2)).add(0.25),
        ),
      ),
    )
    .mul(
      float(1).sub(
        startMarks(
          across,
          lap,
          smoothstep(0.32, 0.72, streak.r.mul(0.6).add(fine.g.mul(0.5))),
        ).mul(0.72),
      ),
    );
  const slots = line(along, 0.027, 0.0068).mul(0.75).add(0.1);
  const seam = smoothstep(0.02, 0.008, across.sub(road.seam).abs());
  const drain = mix(tones.drain.mul(1.5), tones.drain.mul(0.35), slots).add(
    seam.mul(0.04),
  );
  const worn = float(1).sub(
    smoothstep(0.62, 0.95, fine.r.add(streak.g.mul(0.3))).mul(0.3),
  );
  const dust = pitDust(across, lap, track.pitLane).mul(
    broad.g.mul(0.9).add(streak.g.mul(0.9)).add(0.1),
  );
  const chips = smoothstep(0.24, 0.07, fine.g).mul(0.6);
  const grime = float(1).sub(streak.b.mul(0.5).add(broad.b.mul(0.3)).min(0.4));
  const aged = (paint: Colour) =>
    mix(mix(paint.mul(worn), tones.dust, dust), tones.bare, chips).mul(grime);
  const white = aged(tones.white);
  const red = aged(tones.red);
  const slant = fract(along.add(across.mul(1.35)).div(0.94));
  const hatched = smoothstep(0.47, 0.5, slant).mul(smoothstep(1, 0.97, slant));
  const hatch = mix(concrete, tones.red.mul(1.05), hatched.mul(0.86));
  const {
    asphalt: a,
    concrete: c,
    drain: d,
    white: w,
    red: r,
    hatch: h,
    patch: p,
    yellow: y,
  } = groundKinds;
  made.colorNode = asphalt
    .mul(kindIs(a))
    .add(concrete.mul(kindIs(c)))
    .add(drain.mul(kindIs(d)))
    .add(white.mul(kindIs(w)))
    .add(red.mul(kindIs(r)))
    .add(hatch.mul(kindIs(h)))
    .add(asphalt.mul(0.42).mul(kindIs(p)))
    .add(tones.yellow.mul(worn).mul(kindIs(y)));
}

export function pitGroundMaterials(look: OasisLook): AreaMaterials {
  const { maps } = look;
  const name = "track oasis lane asphalt";
  return {
    plain: {
      [name]: new THREE.MeshStandardMaterial({
        name,
        roughness: 1,
        map: maps.asphalt,
        normalMap: maps.asphaltNormal,
        roughnessMap: maps.asphaltRoughness,
      }),
    },
    decorate: {
      [name]: (made) => {
        shadeLane(made, look);
      },
    },
  };
}
