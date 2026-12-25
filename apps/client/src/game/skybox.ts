import * as THREE from "three/webgpu";
import {
  fitSkyAmbient,
  setAmbientOvercast,
  useNightAmbient,
} from "./sky-ambient.ts";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import {
  renderGroup,
  asin,
  atan,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  max,
  min,
  mix,
  modelViewProjection,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { expectDownloads } from "./asset-store.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { alphaTestedOrder } from "./road.ts";
import type { DayLook, NightLook, SkyLook } from "./circuits.ts";
import { askedSky, sessionLight } from "./daylight.ts";
import { cloudShadowMap } from "./scenery-look.ts";
import { prime, primed } from "./prime.ts";
import { persist } from "./resuming-fetch.ts";
import {
  cloudFilesFor,
  SkyClouds,
  type Aim,
  type CloudLight,
} from "./sky-clouds.ts";
import {
  picturePixels,
  type CloudTexels,
  type SkyPicture,
  type SkyTexels,
} from "./sky-pack.ts";
import type { Restore } from "./session-state.ts";

const skyFiles = import.meta.glob<string>(
  "../../../../content/tracks/hill-country/sky/*.hdr",
  { query: "?url", import: "default", eager: true },
);
const skyMetas = import.meta.glob<SkyMeta>(
  "../../../../content/tracks/hill-country/sky/*.json",
  { import: "default", eager: true },
);

const domeRadius = 20000;
const sunPeak = 200;
const skySaturation = 0.78;
const skyGain = 1.25;
const sunShare = 3.5;
const lowSunSine = 0.49;
const targetMidtone = 1.24;
const maxExposure = 6;
const skyNames = [
  "circuit",
  "dawn",
  "morning",
  "noon",
  "afternoon",
  "dusk",
  "late",
  "night",
] as const;
const skyGrades: Partial<Record<string, [number, number, number]>> = {
  dawn: [0.82, 0.95, 1.13],
  dusk: [0.72, 1, 1],
};
const nightElevation = (-8 * Math.PI) / 180;
const skyExposures: Partial<Record<string, number>> = {
  dawn: 0.7,
  night: 0.3,
  late: 1.15,
};
const overcastLevel = 1.2;
const overcastZenith = 0.68;
const overcastGround = 0.8;
const overcastTint = [0.93, 0.96, 1.0] as const;
const overcastEnvGround = 0.55;
const envStep = 0.04;
const photoCloudy = 0.4;
const sunFrom = 4;
const milkMost = 0.92;
const milkTint = [1.0, 0.97, 0.9] as const;
const sunTo = 20;
const sunnySide = 0.7;
const sunnyShare = 0.8;
const rainDim = 0.65;
const clearTint = new THREE.Vector3(0.41, 1.08, 1.28);
const clearHaze = new THREE.Vector3(0.95, 1.42, 0.7);
const hazeTint = new THREE.Vector3(0.82, 1.2, 1.72);
const hazeAloft = new THREE.Vector3(0.29, 0.85, 1.75);
const hazeRise = 0.35;
const nightZenith = new THREE.Vector3(0.0012, 0.0036, 0.0115);
const nightHorizon = new THREE.Vector3(0.011, 0.017, 0.028);
const nightGlow = new THREE.Vector3(0.022, 0.024, 0.026);
const nightGlowHeight = 0.07;
const nightGround = new THREE.Vector3(0.05, 0.05, 0.047);
const nightCloudLevel = 0.03;
const nightExposure = 1;
const lampCells = 40;
const lampLow = 0.12;
const lampHigh = 0.7;
const lampSpread = 0.007;
const lampRadiance = 60;

export interface SkyMeta {
  elevation: number;
  azimuth: number;
  keepTop: number;
  skyRadiance: number[];
  horizon: number[];
  sunColor: number[];
  clouds?: number;
  encoding?: SkyEncoding;
}

interface SkyEncoding {
  scale: number;
  gamma: number;
}

export interface CompactSky {
  name: string;
  dome: string;
  env: string;
  meta: string;
}

const encodedLimit = 0.999;

function encodedRadiance(level: number, encoding: SkyEncoding): number {
  const t = Math.min((level / 255) ** encoding.gamma, encodedLimit);
  return (encoding.scale * t) / (1 - t);
}

async function decodedSky(
  url: string,
  encoding: SkyEncoding,
): Promise<THREE.DataTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`failed to load ${url}`);
  const { pixels, width, height } = await picturePixels(await response.blob());
  const table = Uint16Array.from({ length: 256 }, (_, level) =>
    THREE.DataUtils.toHalfFloat(
      Math.min(encodedRadiance(level, encoding), 65504),
    ),
  );
  const one = THREE.DataUtils.toHalfFloat(1);
  const data = new Uint16Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = table[pixels[i] ?? 0] ?? 0;
    data[i + 1] = table[pixels[i + 1] ?? 0] ?? 0;
    data[i + 2] = table[pixels[i + 2] ?? 0] ?? 0;
    data[i + 3] = one;
  }
  return radianceMap(data, width, height);
}

function radianceMap(
  data: Uint16Array,
  width: number,
  height: number,
): THREE.DataTexture {
  const map = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  map.colorSpace = THREE.LinearSRGBColorSpace;
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.flipY = true;
  map.needsUpdate = true;
  return map;
}

function texelsFrom<T>(message: SkyPicture): Promise<T> {
  return persist(() => workerTexels<T>(message));
}

function workerTexels<T>(message: SkyPicture): Promise<T> {
  const worker = new Worker(new URL("./sky-worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<T | null>) => {
      if (event.data) resolve(event.data);
      else reject(new Error("the sky picture could not be decoded"));
    };
    worker.onerror = (event) => {
      const Failure = event instanceof ErrorEvent ? Error : TypeError;
      reject(new Failure("the sky decoder could not start"));
    };
    worker.postMessage(message);
  }).finally(() => {
    worker.terminate();
  });
}

async function unpacked(
  url: string,
  mapOf: (picture: Blob) => Promise<THREE.DataTexture>,
): Promise<THREE.DataTexture> {
  const manager = THREE.DefaultLoadingManager;
  manager.itemStart(url);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`failed to load ${url}`);
    return await mapOf(await response.blob());
  } finally {
    manager.itemEnd(url);
  }
}

function packedDome(url: string): Promise<THREE.DataTexture> {
  return unpacked(url, async (picture) => {
    const { data, width, height } = await texelsFrom<SkyTexels>({
      picture,
      clouds: false,
    });
    return radianceMap(data, width, height);
  });
}

function cloudMap(url: string): Promise<THREE.DataTexture> {
  return unpacked(url, async (picture) => {
    const { data, width, height } = await texelsFrom<CloudTexels>({
      picture,
      clouds: true,
    });
    const map = new THREE.DataTexture(data, width, height, THREE.RGFormat);
    map.wrapS = THREE.RepeatWrapping;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.generateMipmaps = true;
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    return releaseOnceUploaded(map);
  });
}

function daylightFiles(name: string): [string, string] {
  const plate = (metaOf(name).clouds ?? 0) > photoCloudy ? "-clear" : "";
  return [fileUrl(`${name}${plate}.hdr`), fileUrl(`${name}-env.hdr`)];
}

function domeOf(url: string, loader: HDRLoader): Promise<THREE.DataTexture> {
  return url.endsWith(".webp") ? packedDome(url) : loader.loadAsync(url);
}

function cloudKey(url: string): string {
  return `clouds:${url}`;
}

async function cloudMaps(
  circuit: string,
): Promise<[THREE.DataTexture, THREE.DataTexture]> {
  const urls = cloudFilesFor(circuit);
  expectDownloads(urls);
  const [puffs, layers] = urls;
  return Promise.all([
    primed(cloudKey(puffs), () => cloudMap(puffs)),
    primed(cloudKey(layers), () => cloudMap(layers)),
  ]);
}

function skyKey(url: string): string {
  return `sky:${url}`;
}

function skyPicture(
  url: string,
  loader: HDRLoader,
): Promise<THREE.DataTexture> {
  return primed(skyKey(url), () => domeOf(url, loader));
}

export function skyPrimes(hours: number, circuit: string): string[] {
  return [
    ...lightFor(hours).map(skyKey),
    ...cloudFilesFor(circuit).map(cloudKey),
  ];
}

export function primeSky(hours: number, circuit: string): void {
  const loader = new HDRLoader();
  const drop = (map: THREE.DataTexture) => {
    map.dispose();
  };
  for (const url of lightFor(hours))
    prime(skyKey(url), () => domeOf(url, loader), drop);
  for (const url of cloudFilesFor(circuit))
    prime(cloudKey(url), () => cloudMap(url), drop);
}

async function skyTextures(
  compact: CompactSky | null,
  elevation: number,
  afternoon: boolean,
  night: number,
): Promise<{
  name: string;
  meta: SkyMeta;
  sky: THREE.Texture;
  environment: THREE.Texture | null;
}> {
  const { name, meta } = compact
    ? {
        name: compact.name,
        meta: (await (await fetch(compact.meta)).json()) as SkyMeta,
      }
    : chooseSky(elevation, afternoon);
  if (night >= 1)
    return { name, meta, sky: new THREE.Texture(), environment: null };
  if (compact) {
    const encoding = meta.encoding ?? { scale: 1, gamma: 1 };
    const [sky, environment] = await Promise.all([
      decodedSky(compact.dome, encoding),
      decodedSky(compact.env, encoding),
    ]);
    return { name, meta, sky, environment };
  }
  const loader = new HDRLoader();
  const [domeUrl, envUrl] = daylightFiles(name);
  expectDownloads([domeUrl, envUrl]);
  const [sky, environment] = await Promise.all([
    skyPicture(domeUrl, loader),
    skyPicture(envUrl, loader),
  ]);
  return { name, meta, sky, environment };
}

function graded(meta: SkyMeta, grade: THREE.Vector3): SkyMeta {
  const scale = (v: number[]) => v.map((x, i) => x * grade.getComponent(i));
  const sun = scale(meta.sunColor);
  const brightest = Math.max(...sun);
  return {
    ...meta,
    skyRadiance: scale(meta.skyRadiance),
    horizon: scale(meta.horizon),
    sunColor: sun.map((x) => x / brightest),
  };
}

function fileUrl(name: string): string {
  const entry = Object.entries(skyFiles).find(([key]) =>
    key.endsWith(`/${name}`),
  );
  if (!entry) throw new Error(`missing sky asset ${name}`);
  return entry[1];
}

export function skyFor(hours: number, circuit: string): string[] {
  return [...lightFor(hours), ...cloudFilesFor(circuit)];
}

function lightFor(hours: number): string[] {
  const light = sessionLight(hours);
  if (light.night >= 1) return [];
  return daylightFiles(chooseSky(light.elevation, light.afternoon).name);
}

function metaOf(name: string): SkyMeta {
  const entry = Object.entries(skyMetas).find(([key]) =>
    key.endsWith(`/${name}.json`),
  );
  if (!entry) throw new Error(`missing sky asset ${name}.json`);
  return entry[1];
}

function chooseSky(
  elevation: number,
  afternoon: boolean,
): { name: string; meta: SkyMeta } {
  const metas = skyNames.map((name) => ({ name, meta: metaOf(name) }));
  const fits = (name: string) => {
    if (elevation < nightElevation) return name === "night";
    if (name === "night") return false;
    if (name === "dawn" || name === "morning") return !afternoon;
    if (["afternoon", "dusk", "late"].includes(name)) return afternoon;
    return true;
  };
  const asked = askedSky();
  const usable = metas.filter(({ name }) =>
    asked ? name === asked : fits(name),
  );
  return usable.reduce((best, sky) =>
    Math.abs(sky.meta.elevation - elevation) <
    Math.abs(best.meta.elevation - elevation)
      ? sky
      : best,
  );
}

function printOf(colour: THREE.Node<"vec3">): THREE.QuadMesh {
  const material = new THREE.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.colorNode = colour;
  return new THREE.QuadMesh(material);
}

function shadowPrintOf(clouds: SkyClouds | null): THREE.QuadMesh | null {
  return clouds && printOf(vec3(clouds.shadow()));
}

export class SkyBox {
  readonly mesh: THREE.Mesh;
  readonly environmentRotation = new THREE.Euler();
  readonly overcast = uniform(0).setGroup(renderGroup);
  readonly overcastLight = uniform(1).setGroup(renderGroup);
  readonly cloudTime = uniform(0).setGroup(renderGroup);
  readonly broken = uniform(0).setGroup(renderGroup);
  private readonly sunAt = uniform(new THREE.Vector3(0, 0, 1)).setGroup(
    renderGroup,
  );
  readonly night: THREE.UniformNode<"float", number>;
  private readonly kappa = uniform(0).setGroup(renderGroup);
  readonly tint = uniform(clearTint.clone()).setGroup(renderGroup);
  readonly haze = uniform(clearHaze.clone()).setGroup(renderGroup);
  readonly veilLow = uniform(hazeTint.clone()).setGroup(renderGroup);
  readonly veilHigh = uniform(hazeAloft.clone()).setGroup(renderGroup);
  readonly photoTint = uniform(new THREE.Vector3(1, 1, 1)).setGroup(
    renderGroup,
  );
  readonly milk = uniform(0).setGroup(renderGroup);
  readonly milkLift = uniform(0).setGroup(renderGroup);
  readonly milkPower = uniform(1).setGroup(renderGroup);
  private readonly rotation = new THREE.Matrix4();
  private readonly nightZenith: THREE.Vector3;
  private readonly nightHorizon: THREE.Vector3;
  private readonly nightGlow: THREE.Vector3;
  private readonly nightDome: number;
  private readonly clouds: SkyClouds | null;

  readonly environment: THREE.Texture;
  private readonly envOvercast = uniform(0);
  private readonly envLight = uniform(1);
  private readonly envBlend: THREE.QuadMesh;
  private readonly shadowPrint: THREE.QuadMesh | null;
  private readonly envTarget: THREE.RenderTarget;
  private envShown = -1;
  private envLightShown = -1;

  private constructor(
    private readonly sky: THREE.Texture,
    clearEnvironment: THREE.Texture | null,
    readonly meta: SkyMeta,
    private readonly exposureScale: number,
    private readonly nightShare: number,
    private readonly grade: THREE.Vector3,
    look: NightLook | null,
    readonly day: SkyLook | null,
    circuit: string,
    cloudPictures: [THREE.Texture, THREE.Texture] | null,
  ) {
    if (day) {
      this.tint.value.set(...day.tint);
      this.haze.value.set(...day.haze);
      this.veilLow.value.set(...day.veil);
      this.veilHigh.value.set(...day.aloft);
      this.photoTint.value.set(...day.photo);
      [this.milk.value, this.milkLift.value, this.milkPower.value] = day.milk;
    }
    this.night = uniform(nightShare).setGroup(renderGroup);
    this.nightZenith = look ? new THREE.Vector3(...look.zenith) : nightZenith;
    this.nightHorizon = look
      ? new THREE.Vector3(...look.horizon)
      : nightHorizon;
    this.nightGlow = look ? new THREE.Vector3(...look.glow) : nightGlow;
    this.nightDome = look ? look.dome : 1;
    this.clouds = this.cloudsOver(circuit, cloudPictures);
    const { width, height } = (clearEnvironment?.image ?? {
      width: 1024,
      height: 512,
    }) as {
      width: number;
      height: number;
    };
    this.envTarget = new THREE.RenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.environment = this.envTarget.texture;
    this.environment.mapping = THREE.EquirectangularReflectionMapping;
    this.environment.colorSpace = THREE.LinearSRGBColorSpace;
    const up = uv().y.sub(0.5).mul(Math.PI).sin();
    this.envBlend = printOf(
      clearEnvironment
        ? this.dayEnvironment(up, clearEnvironment)
        : this.nightEnvironment(up),
    );
    this.shadowPrint = shadowPrintOf(this.clouds);
    const material = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
    });
    const clip = modelViewProjection as unknown as THREE.Node<"vec4">;
    material.vertexNode = vec4(clip.xy, 0, clip.w);
    const shown = this.radiance(normalize(positionLocal));
    material.colorNode =
      this.nightDome === 1
        ? shown
        : shown.mul(mix(float(1), float(this.nightDome), this.night));
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(domeRadius, 64, 32),
      material,
    );
    this.mesh.renderOrder = alphaTestedOrder + 1;
    this.mesh.frustumCulled = false;
  }

  private cloudsOver(
    circuit: string,
    pictures: [THREE.Texture, THREE.Texture] | null,
  ): SkyClouds | null {
    if (!pictures) return null;
    return new SkyClouds(circuit, ...pictures, {
      time: this.cloudTime,
      broken: this.broken,
      overcast: this.overcast,
      rain: float(1).sub(this.overcastLight).div(rainDim).clamp(0, 1),
    });
  }

  private get horizonLevel(): number {
    const [hr = 1, hg = 1, hb = 1] = this.meta.horizon;
    const day =
      (0.2126 * hr + 0.7152 * hg + 0.0722 * hb) * skyGain * overcastLevel;
    return day + (nightCloudLevel - day) * this.nightShare;
  }

  private nightSky(
    up: THREE.Node<"float">,
    uneven: THREE.Node<"float"> = float(1),
  ): THREE.Node<"vec3"> {
    const above = up.max(0);
    const gradient = mix(
      vec3(this.nightHorizon.x, this.nightHorizon.y, this.nightHorizon.z),
      vec3(this.nightZenith.x, this.nightZenith.y, this.nightZenith.z),
      smoothstep(0, 0.6, above),
    );
    const glow = vec3(this.nightGlow.x, this.nightGlow.y, this.nightGlow.z).mul(
      exp(above.div(nightGlowHeight).negate()).mul(uneven),
    );
    return mix(
      vec3(nightGround.x, nightGround.y, nightGround.z).mul(0.2),
      gradient.add(glow),
      smoothstep(-0.03, 0.0, up),
    );
  }

  private dayEnvironment(
    up: THREE.Node<"float">,
    clearEnvironment: THREE.Texture,
  ): THREE.Node<"vec3"> {
    const { grade } = this;
    const tint = vec3(grade.x, grade.y, grade.z);
    const clearLight = texture(clearEnvironment, uv()).rgb.mul(tint);
    const overcastLight = mix(
      clearLight.mul(overcastEnvGround),
      vec3(...(this.day?.overcast?.diffuse ?? overcastTint))
        .mul(this.overcastLevelAt(up))
        .mul(this.horizonLevel),
      smoothstep(-0.05, 0.02, up),
    );
    const dayLight = mix(
      clearLight,
      overcastLight.mul(this.envLight),
      this.envOvercast,
    );
    return this.nightShare > 0
      ? mix(dayLight, this.nightEnvironment(up), this.night)
      : dayLight;
  }

  private nightEnvironment(up: THREE.Node<"float">): THREE.Node<"vec3"> {
    const cell = uv().x.mul(lampCells);
    const id = floor(cell);
    const seed = fract(sin(id.mul(12.9898)).mul(43758.5453));
    const height = mix(float(lampLow), float(lampHigh), seed);
    const across = fract(cell)
      .sub(0.5)
      .mul((2 * Math.PI) / lampCells)
      .mul(height.cos());
    const rise = uv().y.sub(0.5).mul(Math.PI).sub(height);
    const lamp = exp(
      across
        .mul(across)
        .add(rise.mul(rise))
        .div(-2 * lampSpread * lampSpread),
    ).mul(lampRadiance);
    const ground = vec3(nightGround.x, nightGround.y, nightGround.z);
    const sky = this.nightSky(up);
    return mix(ground, sky, smoothstep(-0.05, 0.02, up)).add(
      vec3(1, 0.96, 0.9).mul(lamp),
    );
  }

  private overcastLevelAt(up: THREE.Node<"float">): THREE.Node<"float"> {
    return mix(float(1), float(overcastZenith), smoothstep(0, 0.85, up)).mul(
      mix(float(overcastGround), float(1), smoothstep(-0.05, 0.02, up)),
    );
  }

  refreshEnvironment(
    renderer: THREE.WebGPURenderer,
    overcast: number,
    light: number,
  ): void {
    if (
      this.clouds?.show(this.cloudTime.value, this.broken.value) &&
      this.shadowPrint
    )
      this.print(renderer, this.shadowPrint, cloudShadowMap);
    if (this.envShown < 0) renderer.initRenderTarget(cloudShadowMap);
    const level = Math.round(overcast / envStep) * envStep;
    const shade = Math.round(light / envStep) * envStep;
    if (level === this.envShown && shade === this.envLightShown) return;
    const nightReady = this.nightShare >= 1 && this.envShown >= 0;
    this.envShown = level;
    this.envLightShown = shade;
    this.envOvercast.value = level;
    this.envLight.value = shade;
    if (this.nightShare > 0)
      useNightAmbient(this.nightAmbient(true), this.nightAmbient(false));
    setAmbientOvercast(level, this.horizonLevel * shade);
    if (nightReady) return;
    this.print(renderer, this.envBlend, this.envTarget);
    this.environment.needsPMREMUpdate = true;
  }

  private print(
    renderer: THREE.WebGPURenderer,
    picture: THREE.QuadMesh,
    target: THREE.RenderTarget,
  ): void {
    const previous = renderer.getRenderTarget();
    const { toneMapping, outputColorSpace } = renderer;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setRenderTarget(target);
    picture.render(renderer);
    renderer.setRenderTarget(previous);
    renderer.toneMapping = toneMapping;
    renderer.outputColorSpace = outputColorSpace;
  }

  renewEnvironment(): void {
    this.environment.needsPMREMUpdate = true;
  }

  private nightAmbient(upward: boolean): THREE.Color {
    const sky = upward ? this.nightHorizon : nightGround;
    const share = this.nightShare * Math.PI * (upward ? 1 : 0.5);
    return new THREE.Color(sky.x * share, sky.y * share, sky.z * share);
  }

  radiance(direction: THREE.Node<"vec3">, detailed = true): THREE.Node<"vec3"> {
    const { clouds } = this;
    if (!clouds || !detailed)
      return this.dayAndNight(
        () => this.plainDay(direction),
        () => this.nightSky(direction.z),
      );
    return Fn(() => {
      const aim = clouds.aim(direction);
      return this.dayAndNight(
        () => this.cloudyDay(direction, clouds, aim),
        () =>
          clouds.atNight(
            this.nightSky(direction.z, clouds.cityGlow(aim)),
            aim,
            this.nightDome,
          ),
      );
    })();
  }

  private dayAndNight(
    day: () => THREE.Node<"vec3">,
    night: () => THREE.Node<"vec3">,
  ): THREE.Node<"vec3"> {
    if (this.nightShare >= 1) return night();
    if (this.nightShare <= 0) return day();
    return mix(day(), night(), this.night);
  }

  private get cloudLight(): CloudLight {
    const { sunColor, skyRadiance } = this.meta;
    const sun = (this.sunIntensity * sunnyShare) / Math.PI;
    const lit = [0, 1, 2].map(
      (i) => sunnySide * ((sunColor[i] ?? 1) * sun + (skyRadiance[i] ?? 1)),
    );
    const [r = 1, g = 1, b = 1] = lit;
    return { lit: [r, g, b] };
  }

  private clearDay(
    direction: THREE.Node<"vec3">,
    uneven: THREE.Node<"float"> | null,
  ): THREE.Node<"vec3"> {
    const u = fract(
      this.kappa
        .sub(atan(direction.y, direction.x))
        .div(2 * Math.PI)
        .add(0.5),
    );
    const fromTop = float(0.5).sub(asin(direction.z).div(Math.PI));
    const v = float(1).sub(fromTop.div(this.meta.keepTop));
    const grade = vec3(this.grade.x, this.grade.y, this.grade.z);
    const photoCloud = (this.meta.clouds ?? 0) > photoCloudy;
    const radiance = photoCloud
      ? this.photoSky(u, v, direction, uneven)
      : this.tintedPhoto(min(texture(this.sky, vec2(u, v)).rgb, vec3(sunPeak)));
    const graded = radiance.mul(grade);
    const grey = graded.dot(vec3(0.2126, 0.7152, 0.0722));
    return mix(vec3(grey), graded, skySaturation).mul(skyGain);
  }

  private greyDay(up: THREE.Node<"float">): THREE.Node<"vec3"> {
    return vec3(...(this.day?.overcast?.sky ?? overcastTint)).mul(
      this.overcastLevelAt(up).mul(this.horizonLevel).mul(this.overcastLight),
    );
  }

  private plainDay(direction: THREE.Node<"vec3">): THREE.Node<"vec3"> {
    return mix(
      this.clearDay(direction, null),
      this.greyDay(direction.z),
      this.overcast,
    );
  }

  private cloudyDay(
    direction: THREE.Node<"vec3">,
    clouds: SkyClouds,
    aim: Aim,
  ): THREE.Node<"vec3"> {
    const light = this.cloudLight;
    const result = vec3(0).toVar();
    If(clouds.hidden.not(), () => {
      const clear = this.clearDay(direction, clouds.uneven(aim));
      result.assign(clouds.veiled(clear, aim, light));
      If(this.broken.greaterThan(0), () => {
        result.assign(clouds.puffed(result, aim, light));
      });
    });
    If(this.overcast.greaterThan(0), () => {
      const cloudy = clouds.covered(this.greyDay(direction.z), aim);
      result.assign(mix(result, cloudy, this.overcast));
    });
    return result;
  }

  private tintedPhoto(photo: THREE.Node<"vec3">): THREE.Node<"vec3"> {
    const level = photo.dot(vec3(0.2126, 0.7152, 0.0722));
    return mix(
      photo.mul(this.photoTint),
      photo,
      smoothstep(sunFrom, sunTo, level),
    );
  }

  private photoSky(
    u: THREE.Node<"float">,
    v: THREE.Node<"float">,
    direction: THREE.Node<"vec3">,
    uneven: THREE.Node<"float"> | null,
  ): THREE.Node<"vec3"> {
    const up = direction.z;
    const at = vec2(u, v).toVar();
    const clear = texture(this.sky, at).rgb.toVar();
    const tinted = clear.mul(this.tint);
    const hazed = exp(up.max(0).div(this.haze.z).negate()).mul(this.haze.x);
    const [hr = 1, hg = 1, hb = 1] = this.meta.horizon;
    const veil = mix(
      this.veilLow,
      this.veilHigh,
      up.div(hazeRise).clamp(0, 1),
    ).mul(this.haze.y.mul(0.2126 * hr + 0.7152 * hg + 0.0722 * hb));
    const hazy = mix(
      tinted,
      veil,
      uneven ? hazed.mul(uneven).clamp(0, 1) : hazed,
    );
    const path = float(1).sub(this.sunAt.z.mul(this.sunAt.z));
    const lobe = pow(max(direction.dot(this.sunAt), 0), this.milkPower)
      .mul(this.milk)
      .mul(path.mul(path))
      .min(milkMost);
    const milky = vec3(hazy.dot(vec3(0.2126, 0.7152, 0.0722)))
      .mul(vec3(milkTint[0], milkTint[1], milkTint[2]))
      .mul(lobe.mul(this.milkLift).add(1));
    return mix(hazy, milky, lobe);
  }

  static async load(
    elevation: number,
    afternoon: boolean,
    night: number,
    compact: CompactSky | null = null,
    look: NightLook | null = null,
    day: DayLook | null = null,
    circuit = "",
  ): Promise<SkyBox> {
    const [{ name, meta, sky, environment }, clouds] = await Promise.all([
      skyTextures(compact, elevation, afternoon, night),
      compact ? null : cloudMaps(circuit),
    ]);
    const grade = new THREE.Vector3(...(skyGrades[name] ?? [1, 1, 1]));
    if (environment) {
      releaseOnceUploaded(sky);
      sky.wrapS = THREE.RepeatWrapping;
      sky.wrapT = THREE.ClampToEdgeWrapping;
      sky.minFilter = THREE.LinearFilter;
      sky.magFilter = THREE.LinearFilter;
      sky.generateMipmaps = false;
      environment.mapping = THREE.EquirectangularReflectionMapping;
      fitSkyAmbient(environment, grade);
    }
    const box = new SkyBox(
      sky,
      environment,
      graded(meta, grade),
      skyExposures[name] ?? 1,
      night,
      grade,
      look,
      day ? { ...day, ...day.skies[name] } : null,
      circuit,
      clouds,
    );
    return box;
  }

  get overcastHorizon(): THREE.Color {
    const level = this.horizonLevel;
    const [r, g, b] = this.day?.overcast?.sky ?? overcastTint;
    return new THREE.Color(r * level, g * level, b * level);
  }

  get sunIntensity(): number {
    const radiance = this.meta.skyRadiance[1] ?? 0;
    const sine = Math.max(Math.sin(this.meta.elevation), 0);
    return (
      sunShare *
      Math.PI *
      radiance *
      Math.min(1 / sine, sine / lowSunSine ** 2) *
      (this.day?.sun ?? 1)
    );
  }

  get sunStrength(): number {
    return Math.min(1, Math.max(Math.sin(this.meta.elevation), 0) / lowSunSine);
  }

  get exposure(): number {
    const radiance = this.meta.skyRadiance[1] ?? 1;
    const day =
      Math.min(maxExposure, targetMidtone / ((1 + sunShare) * radiance)) *
      this.exposureScale *
      (this.day?.exposure ?? 1);
    return day + (nightExposure - day) * this.nightShare;
  }

  get airHaze(): THREE.Color {
    const [hr = 1, hg = 1, hb = 1] = this.meta.horizon;
    const [ar = 1, ag = 1, ab = 1] = this.day?.air ?? [];
    return new THREE.Color(hr * ar, hg * ag, hb * ab);
  }

  get scatter(): number {
    return this.nightShare >= 1 ? 0 : (this.day?.scatter ?? 0);
  }

  get iris(): readonly [number, number] {
    return this.nightShare >= 1 || !this.day ? [0, 0] : this.day.iris;
  }

  get glare(): number {
    return this.nightShare >= 1 ? 0 : (this.day?.glare ?? 0);
  }

  sight(fallback: number): number {
    return this.day?.visibility ?? fallback;
  }

  get nightHaze(): THREE.Color {
    const h = this.nightHorizon;
    return new THREE.Color(h.x, h.y, h.z);
  }

  update(sun: THREE.Vector3, eyeX: number, eyeY: number, scene: THREE.Scene) {
    this.sunAt.value.copy(sun);
    this.clouds?.face(sun, eyeX, eyeY);
    const kappa = this.meta.azimuth + Math.atan2(sun.y, sun.x);
    this.kappa.value = kappa;
    this.mesh.position.set(eyeX, eyeY, 0);
    const c = Math.cos(kappa);
    const s = Math.sin(kappa);
    this.rotation.set(c, 0, s, 0, -s, 0, c, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    this.environmentRotation.setFromRotationMatrix(this.rotation);
    scene.environmentRotation.copy(this.environmentRotation);
  }

  remember(): Restore {
    const { envShown, envLightShown } = this;
    const restoreClouds = this.clouds?.remember();
    return () => {
      restoreClouds?.();
      const same =
        envShown === this.envShown && envLightShown === this.envLightShown;
      if (!same) this.envLightShown = -1;
    };
  }
}
