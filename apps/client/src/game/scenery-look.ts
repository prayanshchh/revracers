import * as THREE from "three/webgpu";
import {
  float,
  Fn,
  If,
  positionWorld,
  texture,
  uniform,
  uv,
  renderGroup,
} from "three/tsl";

export type Season = "spring" | "summer" | "autumn" | "winter";

interface SeasonLook {
  turf: [number, number, number];
  dryness: number;
  foliage: [number, number, number];
  turning: number;
  turned: [number, number, number];
}

const looks: Record<Season, SeasonLook> = {
  spring: {
    turf: [0.66, 1.0, 0.62],
    dryness: 0.1,
    foliage: [0.9, 1.08, 0.86],
    turning: 0,
    turned: [1, 1, 1],
  },
  summer: {
    turf: [1.04, 0.98, 0.9],
    dryness: 0.8,
    foliage: [0.98, 1.0, 0.9],
    turning: 0.03,
    turned: [1.45, 1.1, 0.5],
  },
  autumn: {
    turf: [0.88, 1, 0.82],
    dryness: 0.5,
    foliage: [1.3, 1, 0.71],
    turning: 0.05,
    turned: [1.7, 1.12, 0.45],
  },
  winter: {
    turf: [1.0, 0.95, 0.9],
    dryness: 1,
    foliage: [0.9, 0.86, 0.74],
    turning: 0.4,
    turned: [1.25, 0.92, 0.55],
  },
};

const seasonsByMonth: Season[] = [
  "winter",
  "winter",
  "spring",
  "spring",
  "spring",
  "summer",
  "summer",
  "summer",
  "autumn",
  "autumn",
  "autumn",
  "winter",
];

export const turfTint = uniform(new THREE.Color(...looks.autumn.turf)).setGroup(
  renderGroup,
);
export const turfDryness = uniform(looks.autumn.dryness).setGroup(renderGroup);
export const foliageTint = uniform(
  new THREE.Color(...looks.autumn.foliage),
).setGroup(renderGroup);
export const foliageTurning = uniform(looks.autumn.turning).setGroup(
  renderGroup,
);
export const foliageTurned = uniform(
  new THREE.Color(...looks.autumn.turned),
).setGroup(renderGroup);

export function seasonOf(
  choice: string,
  venue: Season,
  month = new Date().getMonth(),
  southern = false,
): Season {
  if (choice in looks) return choice as Season;
  if (choice !== "now") return venue;
  return seasonsByMonth[(month + (southern ? 6 : 0)) % 12] ?? venue;
}

export function useSeason(season: Season): void {
  const look = looks[season];
  turfTint.value.setRGB(...look.turf);
  turfDryness.value = look.dryness;
  foliageTint.value.setRGB(...look.foliage);
  foliageTurning.value = look.turning;
  foliageTurned.value.setRGB(...look.turned);
}

const shadowPixels = 512;
const shadowSpan = 8192;
const shadowStrength = uniform(0).setGroup(renderGroup);
const shadowMiddle = uniform(new THREE.Vector2()).setGroup(renderGroup);

export const cloudShadowMap = new THREE.RenderTarget(
  shadowPixels,
  shadowPixels,
  {
    format: THREE.RedFormat,
    type: THREE.HalfFloatType,
    wrapS: THREE.MirroredRepeatWrapping,
    wrapT: THREE.MirroredRepeatWrapping,
    depthBuffer: false,
  },
);

export function placeCloudShadows(x: number, y: number): void {
  shadowMiddle.value.set(x, y);
}

export function cloudShadowPlace(): THREE.Node<"vec2"> {
  return uv().sub(0.5).mul(shadowSpan).add(shadowMiddle);
}

export function cloudShade(): THREE.Node<"float"> {
  return Fn(() => {
    const shade = float(1).toVar();
    If(shadowStrength.greaterThan(0), () => {
      const at = positionWorld.xy.sub(shadowMiddle).div(shadowSpan).add(0.5);
      const cover = texture(cloudShadowMap.texture, at).level(float(0)).r;
      shade.assign(cover.mul(shadowStrength).oneMinus());
    });
    return shade;
  })();
}

export function setCloudShadows(strength: number): void {
  shadowStrength.value = strength;
}
