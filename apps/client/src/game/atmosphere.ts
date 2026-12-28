import * as THREE from "three/webgpu";
import { RainLens } from "./rain-lens.ts";
import { rearCentre, rearHigh, rearWide } from "./rear-mirror.ts";
import { ReflectedLights, waterSurface } from "./rain-film.ts";
import { SprayLight } from "./spray-light.ts";
import { bloom } from "three/examples/jsm/tsl/display/BloomNode.js";
import {
  Break,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  Fn,
  getViewPosition,
  hash,
  If,
  Loop,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  pass,
  pow,
  renderOutput,
  screenCoordinate,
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
import { rememberFields, type Restore } from "./session-state.ts";

const clearHaze = 16000;
const dropRefraction = 0.029;
const dropBlur = 0.009;
const dropTaps = 8;
const dropFloor = 0.009;
const hazeMax = 0.92;
const skyGraze = 0.012;
const contactFrom = 0.6;
const contactFull = 1.2;
const mistFrom = 2;
const mistTo = 40;
const mirrorFloor = 0.0004;
const mirrorFull = 0.004;
const mirrorTraced = 0.005;
const mirrorStart = 0.6;
const mirrorSteps = 12;
const mirrorGrowth = 1.6;
const mirrorRefine = 4;
const mirrorThicknessMin = 0.5;
const mirrorTrust = 0.7;
const mirrorTrustGrowth = 0.14;
const mirrorEdge = 0.06;
const mirrorBlur = 0.009;
const mirrorBlurGrowth = 0.012;
const mirrorAside = 0.42;
const mirrorStreak = 1.75;
const mirrorBright = 0.82;
const mirrorTaps: [number, number][] = [
  [0, 0],
  [0.9, 0.42],
  [-0.6, -0.55],
  [-0.85, 1.12],
  [0.7, -1.3],
  [0.35, 2.05],
  [-0.4, -2.3],
];
const rainColumn = 42;
const mistColumn = 0.2;
const curtainDepth = 0.6;
const curtainFrom = 0.3;
const mirrorReach = 220;
const mirrorSky = 1000;
const glowStreak = 0.015;
const glowTaps = [-4.1, -2.68, -1.5, -0.69, 0, 0.69, 1.5, 2.68, 4.1];
const hazeForward = 0.35;
const scatterPower = 4;
const veilPower = 5;
const veilCorePower = 32;
const veilGrey = 2;
const veilLift = 0.25;
const bloomStrength = 0.1;
const bloomRadius = 0.55;
const bloomThreshold = 1.6;
const bloomResolution = 0.25;
const renderScale = 1;
const multisamples = 4;
const detailScaleMax = 1.5;
const detailPixels = 3.6e6;
const detailSharpen = 0.7;
const grade = new THREE.Vector3(1.0, 1.0, 1.0);
const shoulderKnee = 0.72;
const shoulderEase = 0.45;
const filmLift = 0.086;
const liftPivot = 1.6;
const rearTop = 0.1042;
const rearBase = 0.101;
const rearShoulder = -0.32;
const rearBand = 0.64;
const rearCorner = 0.005;
const rearFrame = 0.0019;
const rearSoft = 0.0012;
const rearShade = 0.18;
const rearRim = [0.035, 0.06, 0.09] as const;
const ditherRow = 4099;
const ditherColumn = 2161;
const ditherLevels = 255;
const shockGrey = 0.68;
const shockBright = 1.25;

function dithered(shown: THREE.Node<"vec3">): THREE.Node<"vec3"> {
  const pixel = screenCoordinate.xy.floor();
  const across = hash(pixel.x.add(pixel.y.mul(ditherRow)));
  const down = hash(pixel.y.add(pixel.x.mul(ditherColumn)));
  const noise = across.add(down).sub(1);
  return shown.add(noise.div(ditherLevels));
}

export interface AtmosphereState {
  sunDirection: THREE.Vector3;
  haze: THREE.Color;
  spray: THREE.Color;
  sun: THREE.Color;
  exposure: number;
  visibility: number;
  lensWater: number;
  rain: number;
  lampHeads: readonly THREE.Vector3[];
  reflections: number;
  mist: number;
  airflow: number;
  time: number;
  detail: boolean;
  glare: number;
  glowMirror: number;
  sheen: number;
  shock: number;
  layer: number;
  layerBase: number;
  rearView: number;
  film: number;
  lift: number;
  scatter: number;
  veil: number;
}

export class Atmosphere {
  private readonly pipeline: THREE.RenderPipeline;
  private readonly sunView = uniform(new THREE.Vector3(0, 0, -1));
  private readonly hazeColor = uniform(new THREE.Color());
  private readonly sunColor = uniform(new THREE.Color());
  private readonly hazeDistance = uniform(clearHaze);
  private readonly lensWater = uniform(0);
  private readonly rainfall = uniform(0);
  private readonly rainTime = uniform(0);
  private readonly lamps = new ReflectedLights();
  private readonly airflow = uniform(0);
  private readonly lens = new RainLens();
  private readonly aspect = uniform(16 / 9);
  private readonly sharpen = uniform(0);
  private readonly shock = uniform(0);
  private readonly texel = uniform(new THREE.Vector2());
  private readonly depthGrid = uniform(new THREE.Vector2());
  private readonly reflections = uniform(0);
  private readonly glowMirror = uniform(0);
  private readonly sprayShown = uniform(0);
  private readonly sprayTint = uniform(new THREE.Color(1, 1, 1));
  private readonly sprayLight: SprayLight;
  private readonly sheen = uniform(0);
  private readonly depthNear = uniform(0);
  private readonly depthFar = uniform(0);
  private glow: ReturnType<typeof bloom> | null = null;
  private readonly mist = uniform(0);
  private readonly upView = uniform(new THREE.Vector3(0, 1, 0));
  private readonly layered = uniform(0);
  private readonly layerHeight = uniform(1);
  private readonly layerBase = uniform(0);
  private readonly rearView = uniform(0);
  private readonly film = uniform(0);
  private readonly lift = uniform(0);
  private readonly scatter = uniform(0);
  private readonly veil = uniform(0);
  private readonly scenePass: ReturnType<typeof pass>;
  private detail = false;

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    puffs: THREE.InstancedMesh,
    rear: THREE.Texture | null = null,
  ) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scenePass = pass(scene, camera, {
      samples: multisamples,
      storeMultisampledColorBuffer: false,
    });
    this.scenePass = scenePass;
    const resolved = scenePass.getTextureNode("output");
    const depthTexture = scenePass.getTextureNode("depth");
    this.sprayLight = new SprayLight(
      puffs,
      camera,
      (at) => depthTexture.sample(at).r,
    );
    const sprayLight = this.sprayLight.getTextureNode();
    const inverse = uniform(camera.projectionMatrixInverse);
    const onGrid = (at: THREE.Node<"vec2">) =>
      select(
        this.depthGrid.x.greaterThan(0),
        at.mul(this.depthGrid).floor().add(0.5).div(this.depthGrid),
        at,
      );
    const here = onGrid(uv());
    const depth = depthTexture.sample(here).r;
    const view = getViewPosition(here, depth, inverse);
    const facing = dFdy(view).cross(dFdx(view));
    const normal = facing.div(facing.length().max(1e-9)).toVar();
    const contact = Fn(() => {
      const point = view.toVar();
      const dark = float(0).toVar();
      const range = point.z.abs();
      const spacing = this.texel
        .mul(float(110).div(range.max(1)).clamp(1.3, 10))
        .toVar();
      const sample = (x: number, y: number) => {
        const at = onGrid(uv().add(spacing.mul(vec2(x, y))));
        const delta = getViewPosition(at, depthTexture.sample(at).r, inverse)
          .sub(point)
          .toVar();
        const radius = delta.length().max(0.002);
        const above = delta.dot(normal).div(radius).sub(0.075).max(0);
        return above.mul(smoothstep(1.35, 0.04, radius));
      };
      If(range.lessThan(115).and(range.greaterThan(contactFrom)), () => {
        for (const [x, y] of [
          [0.4, 0],
          [0, 0.4],
          [0.96, 0.72],
          [-0.72, 0.96],
        ] as const)
          dark.addAssign(sample(x, y).add(sample(-x, -y)));
      });
      return dark
        .mul(0.245)
        .min(0.49)
        .mul(smoothstep(115, 74, range))
        .mul(smoothstep(contactFrom, contactFull, range))
        .oneMinus();
    })();
    const toSun = max(dot(normalize(view), this.sunView), 0);
    const beside = (rows: number) =>
      depthTexture.sample(uv().add(vec2(0, this.texel.y.mul(rows)))).r;
    const hazeDepth = select(
      depth.lessThan(1e-7),
      max(beside(1), beside(-1)),
      depth,
    );
    const hazeView = getViewPosition(uv(), hazeDepth, inverse);
    const ground = step(1e-7, hazeDepth);
    const mist = smoothstep(mistFrom, mistTo, hazeView.length()).mul(this.mist);
    const world = uniform(camera.matrixWorld);
    const depthOf = (height: THREE.Node<"float">) =>
      height.sub(this.layerBase).div(this.layerHeight).max(0);
    const eye = depthOf(world.mul(vec4(0, 0, 0, 1)).z);
    const seen = depthOf(world.mul(vec4(hazeView, 1)).z);
    const gap = seen.sub(eye);
    const thin = select(
      gap.abs().lessThan(1e-3),
      exp(eye.negate()),
      exp(eye.negate()).sub(exp(seen.negate())).div(gap),
    );
    const density = select(this.layered.greaterThan(0), thin, float(1));
    const climb = world.mul(vec4(normalize(view), 0)).z.max(skyGraze);
    const beyond = this.layerHeight
      .mul(exp(eye.negate()))
      .div(climb)
      .div(this.hazeDistance);
    const skyHaze = select(
      this.layered.greaterThan(0),
      float(1).sub(exp(beyond.negate())).mul(hazeMax).mul(ground.oneMinus()),
      float(0),
    );
    const curtain = Fn(() => {
      const sheets = float(1).toVar();
      If(this.rainfall.greaterThan(curtainFrom), () => {
        const gaze = world.mul(vec4(normalize(view), 0)).xyz.toVar();
        const around = gaze.xy.div(gaze.xy.length().max(0.05));
        const bearing = around.dot(vec2(4.6, 3.9));
        const gust = mx_noise_float(
          vec2(bearing.add(gaze.z.mul(0.55)), this.rainTime.mul(0.21)),
        );
        const veil = mx_noise_float(
          vec2(
            bearing.mul(3.7).add(gaze.z.mul(2.2)),
            this.rainTime.mul(0.47).add(gaze.z.mul(1.6)),
          ),
        );
        sheets.addAssign(
          gust
            .add(veil.mul(0.45))
            .mul(this.rainfall.sub(curtainFrom))
            .mul(curtainDepth),
        );
      });
      return sheets.max(0.25);
    })().toVar();
    const rainSky = float(1)
      .sub(
        exp(
          float(rainColumn)
            .div(climb)
            .div(this.hazeDistance)
            .mul(curtain)
            .negate(),
        ),
      )
      .mul(this.rainfall.mul(2).min(1))
      .max(this.mist.mul(float(mistColumn).div(climb).min(1)))
      .mul(hazeMax)
      .mul(ground.oneMinus());
    const forward = pow(toSun, scatterPower);
    const scattering = forward.mul(this.scatter).add(1);
    const haze = float(1)
      .sub(
        exp(
          hazeView
            .length()
            .mul(density)
            .mul(scattering)
            .mul(curtain)
            .div(this.hazeDistance)
            .negate(),
        ),
      )
      .max(mist)
      .mul(hazeMax)
      .mul(ground)
      .add(skyHaze.max(rainSky));
    const tint = mix(
      this.hazeColor,
      this.sunColor,
      pow(toSun, 8).mul(hazeForward),
    );
    const crisp = Fn(() => {
      const centre = resolved.rgb.toVar();
      If(this.sharpen.greaterThan(0), () => {
        const tap = (x: number, y: number) =>
          resolved.sample(uv().add(this.texel.mul(vec2(x, y)))).rgb;
        const north = tap(0, -1);
        const south = tap(0, 1);
        const east = tap(1, 0);
        const west = tap(-1, 0);
        const low = min(min(min(north, south), min(east, west)), centre);
        const high = max(max(max(north, south), max(east, west)), centre);
        const edge = centre.mul(4).sub(north).sub(south).sub(east).sub(west);
        centre.assign(
          centre.add(edge.mul(this.sharpen.mul(0.25))).clamp(low, high),
        );
      });
      return centre;
    })();
    const projection = uniform(camera.projectionMatrix);
    const glow = bloom(resolved, bloomStrength, bloomRadius, bloomThreshold);
    glow.setResolutionScale(bloomResolution);
    this.glow = glow;
    const glowTexture = (
      glow as unknown as { getTextureNode(): THREE.TextureNode }
    ).getTextureNode();
    const sceneDepthAt = (at: THREE.Node<"vec2">) =>
      this.depthFar.negate().div(depthTexture.sample(at).r.add(this.depthNear));
    const viewMatrix = uniform(camera.matrixWorldInverse);
    const wetRoad = Fn(() => {
      const creased = contact.toVar();
      const colour = crisp.mul(creased).toVar();
      If(this.sprayShown.greaterThan(0), () => {
        colour.addAssign(sprayLight.sample(uv()).rgb.mul(creased.oneMinus()));
      });
      If(this.reflections.greaterThan(0), () => {
        const share = float(1).sub(resolved.a).clamp(0, 1).toVar();
        colour.assign(
          mix(
            colour,
            this.hazeColor,
            share.mul(this.sheen).mul(this.reflections).min(1),
          ),
        );
        If(share.greaterThan(mirrorFloor), () => {
          const point = world.mul(vec4(view, 1)).xyz.toVar();
          const mirrored = share
            .sub(mirrorFull)
            .div(mirrorTraced - mirrorFull)
            .clamp(0, 1)
            .toVar();
          const water = waterSurface(
            point,
            select(mirrored.greaterThan(0), view.length(), float(mirrorReach)),
            this.rainTime,
            this.rainfall,
          );
          const ripple = viewMatrix.mul(
            vec4(water.slope.mul(mirrored), 0, 0),
          ).xyz;
          const grade = normal.dot(this.upView);
          const trust = smoothstep(0.92, 0.98, grade.abs()).mul(
            smoothstep(55, 14, view.length()),
          );
          const surfaceUp = mix(this.upView, normal.mul(grade.sign()), trust);
          const ray = normalize(view)
            .reflect(surfaceUp.add(ripple).normalize())
            .toVar();
          const cover = share.mul(3.3).min(1).toVar();
          const onset = share.div(mirrorFull).min(1).sqrt().toVar();
          const strength = share
            .mul(0.76)
            .add(share.sqrt().mul(0.245))
            .min(0.59)
            .mul(onset);
          const lift = this.hazeColor.rgb.max(vec3(0.38, 0.41, 0.45));
          colour.addAssign(
            lift
              .mul(water.glint)
              .mul(mirrored)
              .mul(cover.sqrt())
              .mul(onset)
              .mul(float(0.49).sub(this.airflow.mul(0.32))),
          );
          const clipView = projection.mul(vec4(view, 1)).toVar();
          const clipRay = projection.mul(vec4(ray, 0)).toVar();
          const screenAt = (t: THREE.Node<"float"> | number) => {
            const clip = clipView.add(clipRay.mul(t));
            const at = clip.xy.div(clip.w).mul(0.5).add(0.5);
            return vec2(at.x, at.y.oneMinus());
          };
          const depthAt = (t: THREE.Node<"float">) => view.z.add(ray.z.mul(t));
          const hit = float(0).toVar();
          const near = float(0).toVar();
          const far = float(mirrorStart).toVar();
          const behind = (t: THREE.Node<"float">) =>
            sceneDepthAt(screenAt(t)).sub(depthAt(t));
          If(mirrored.greaterThan(0), () => {
            Loop(mirrorSteps, () => {
              const at = screenAt(far).toVar();
              const depth = depthAt(far);
              const outside = at.x
                .lessThan(0)
                .or(at.x.greaterThan(1))
                .or(at.y.lessThan(0))
                .or(at.y.greaterThan(1))
                .or(depth.greaterThan(-0.05));
              If(outside, () => {
                Break();
              });
              const gap = sceneDepthAt(at).sub(depth);
              const thickness = far
                .sub(near)
                .mul(ray.z.abs())
                .add(mirrorThicknessMin);
              If(gap.greaterThan(0).and(gap.lessThan(thickness)), () => {
                hit.assign(1);
                Break();
              });
              near.assign(far);
              far.assign(far.mul(mirrorGrowth));
            });
          });
          If(hit.greaterThan(0), () => {
            Loop(mirrorRefine, () => {
              const middle = near.add(far).mul(0.5);
              If(behind(middle).greaterThan(0), () => {
                far.assign(middle);
              }).Else(() => {
                near.assign(middle);
              });
            });
            const at = screenAt(far);
            const loose = far.mul(mirrorTrustGrowth).add(mirrorTrust);
            const trusted = smoothstep(loose, loose.mul(0.35), behind(far));
            const border = min(at, vec2(1).sub(at));
            const edge = smoothstep(0, mirrorEdge, border.x)
              .mul(smoothstep(0, mirrorEdge, border.y))
              .mul(trusted);
            const spread = vec2(
              float(mirrorAside).div(this.aspect),
              mix(float(mirrorStreak), float(1), cover),
            ).mul(
              float(mirrorBlur)
                .mul(float(1).add(far.mul(mirrorBlurGrowth)))
                .mul(
                  float(1.35).sub(cover.mul(0.81)).add(water.swell.mul(0.13)),
                ),
            );
            const seen = mirrorTaps
              .map(([x, y]) =>
                resolved
                  .sample(at.add(spread.mul(vec2(x, y))))
                  .rgb.min(vec3(mirrorBright)),
              )
              .reduce((a, b) => a.add(b))
              .div(mirrorTaps.length);
            const fade = smoothstep(mirrorReach, mirrorReach * 0.6, far);
            colour.assign(
              mix(
                colour,
                seen,
                strength
                  .mul(edge)
                  .mul(fade)
                  .mul(mirrored)
                  .mul(this.reflections),
              ),
            );
          });
          If(this.glowMirror.greaterThan(0), () => {
            const direction = world.mul(vec4(ray, 0)).xyz;
            const streak = this.lamps.streaks(point, direction, cover);
            const surface = float(1)
              .add(water.swell.mul(0.091))
              .add(water.glint);
            colour.addAssign(
              vec3(0.84, 0.91, 1)
                .mul(streak)
                .mul(strength)
                .mul(surface)
                .mul(0.62),
            );
            const at = screenAt(mirrorSky);
            const border = min(at, vec2(1).sub(at));
            const edge = smoothstep(0, mirrorEdge, border.x).mul(
              smoothstep(0, mirrorEdge, border.y),
            );
            If(edge.greaterThan(0), () => {
              const seen = glowTaps
                .map(
                  (k) =>
                    glowTexture.sample(at.add(vec2(0, glowStreak * k))).rgb,
                )
                .reduce((a, b) => a.add(b))
                .div(glowTaps.length);
              colour.addAssign(
                seen
                  .mul(share)
                  .mul(edge)
                  .mul(this.glowMirror)
                  .mul(this.reflections),
              );
            });
          });
        });
      });
      return colour;
    })();
    const beyondSpray = Fn(() => {
      const behind = tint.toVar();
      If(this.sprayShown.greaterThan(0), () => {
        const spray = sprayLight.sample(uv()).rgb.toVar();
        const cover = spray.g.div(this.sprayTint.g.max(0.001)).min(1);
        behind.assign(tint.mul(cover.oneMinus()).add(spray));
      });
      return behind;
    })();
    const hazed = mix(wetRoad, beyondSpray, haze);
    const broad = pow(toSun, veilPower).mul(this.veil);
    const core = pow(toSun, veilCorePower).mul(this.veil);
    const graded = mix(
      hazed,
      vec3(hazed.dot(vec3(0.2126, 0.7152, 0.0722))),
      broad.mul(veilGrey).min(1),
    )
      .add(this.sunColor.mul(broad.mul(veilLift).add(core)))
      .add(glow.rgb)
      .mul(vec3(grade.x, grade.y, grade.z));
    const wetLens = Fn(() => {
      const result = graded.toVar();
      If(this.lensWater.greaterThan(0.001), () => {
        const bead = texture(this.lens.texture, uv());
        const mask = bead.a.toVar();
        If(mask.greaterThan(dropFloor), () => {
          const bend = bead.rg.sub(0.5).mul(2).toVar();
          const size = bead.b.mul(0.72).add(0.28);
          const widen = vec2(float(1).div(this.aspect), 1).mul(size);
          const at = uv().sub(bend.mul(widen).mul(dropRefraction));
          const blur = widen.mul(dropBlur);
          const ring = Array.from({ length: dropTaps }, (_, k) => {
            const turn = (k / dropTaps) * Math.PI * 2;
            const reach = k % 2 === 0 ? 1 : 0.5;
            return vec2(Math.cos(turn) * reach, Math.sin(turn) * reach);
          });
          const taps = ring
            .map((k): THREE.Node<"vec4"> =>
              resolved.sample(at.add(k.mul(blur))),
            )
            .reduce((a, b) => a.add(b))
            .div(dropTaps);
          const seen = mix(
            taps.rgb,
            this.hazeColor,
            float(1)
              .sub(taps.a)
              .clamp(0, 1)
              .mul(this.sheen)
              .mul(this.reflections)
              .min(1),
          );
          const seenDepth = depthTexture.sample(at).r;
          const seenView = getViewPosition(
            at,
            seenDepth,
            uniform(camera.projectionMatrixInverse),
          );
          const seenHaze = float(1)
            .sub(exp(seenView.length().div(this.hazeDistance).negate()))
            .max(smoothstep(mistFrom, mistTo, seenView.length()).mul(this.mist))
            .mul(hazeMax)
            .mul(step(1e-7, seenDepth))
            .add(skyHaze);
          const softened = mix(seen, tint, seenHaze.min(hazeMax))
            .add(glow.rgb.mul(0.83))
            .mul(vec3(grade.x, grade.y, grade.z))
            .max(graded.mul(0.44));
          const transmitted = mix(graded, softened, size.mul(0.45).add(0.41));
          const scatter = softened
            .mul(0.12)
            .add(tint.max(vec3(0.12, 0.13, 0.14)).mul(0.122))
            .add(glow.rgb.mul(0.42));
          const arc = smoothstep(
            0.72,
            0.04,
            bend.add(vec2(0.13, 0.33)).length(),
          );
          const lit = transmitted
            .mul(bend.y.mul(0.31).add(0.95))
            .add(scatter.mul(arc));
          result.assign(mix(result, lit, mask));
        });
      });
      return result;
    })();
    const grey = vec3(dot(wetLens, vec3(0.2126, 0.7152, 0.0722)));
    const shaken = mix(
      wetLens,
      grey.mul(shockBright),
      this.shock.mul(shockGrey),
    );
    const framed = rear ? this.withRearView(shaken, rear) : shaken;
    this.pipeline = new THREE.RenderPipeline(
      renderer,
      vec4(dithered(this.developed(renderOutput(vec4(framed, 1)).rgb)), 1),
    );
    this.pipeline.outputColorTransform = false;
  }

  private developed(shown: THREE.Node<"vec3">): THREE.Node<"vec3"> {
    const lifted = shown
      .mul(this.lift.mul(filmLift * liftPivot).oneMinus())
      .add(this.lift.mul(filmLift));
    const over = lifted.sub(shoulderKnee).max(0);
    return lifted.sub(
      over
        .mul(over)
        .mul(this.film)
        .mul(shoulderEase / (1 - shoulderKnee)),
    );
  }

  private withRearView(
    picture: THREE.Node<"vec3">,
    rear: THREE.Texture,
  ): THREE.Node<"vec3"> {
    return Fn(() => {
      const result = picture.toVar();
      If(this.rearView.greaterThan(0), () => {
        const offset = uv()
          .sub(vec2(rearCentre[0], rearCentre[1]))
          .mul(vec2(this.aspect, 1))
          .toVar();
        const level = offset.y.div(rearHigh);
        const widening = level
          .add(1)
          .div(rearShoulder + 1)
          .clamp(0, 1)
          .mul(rearWide - rearTop);
        const narrowing = level
          .sub(rearShoulder)
          .div(1 - rearShoulder)
          .clamp(0, 1)
          .mul(rearWide - rearBase);
        const reach = this.aspect.mul(widening.sub(narrowing).add(rearTop));
        const outside = max(
          offset.y.abs().sub(rearHigh - rearCorner),
          offset.x.abs().sub(reach.sub(rearCorner)),
        ).sub(rearCorner);
        If(outside.lessThan(rearSoft), () => {
          const at = vec2(
            float(0.5).sub(offset.x.div(this.aspect.mul(rearWide)).mul(0.5)),
            level.mul(rearBand / 2).add(0.5),
          );
          const seen = texture(rear, at).rgb;
          const edge = smoothstep(-rearFrame, -rearFrame * 0.6, outside);
          const shade = smoothstep(-rearFrame * 4, -rearFrame, outside)
            .mul(rearShade)
            .oneMinus();
          const glass = mix(seen.mul(shade), vec3(...rearRim), edge);
          const cover = smoothstep(rearSoft, 0, outside).mul(this.rearView);
          result.assign(mix(result, glass, cover));
        });
      });
      return result;
    })();
  }

  update(state: AtmosphereState): void {
    this.sunView.value
      .copy(state.sunDirection)
      .transformDirection(this.camera.matrixWorldInverse);
    this.hazeColor.value.copy(state.haze);
    this.sprayTint.value.copy(state.spray);
    this.sunColor.value.copy(state.sun);
    this.renderer.toneMappingExposure = state.exposure;
    this.hazeDistance.value = state.visibility;
    this.layered.value = state.layer > 0 ? 1 : 0;
    this.layerHeight.value = Math.max(1, state.layer);
    this.layerBase.value = state.layerBase;
    this.rearView.value = state.rearView;
    this.film.value = state.film;
    this.lift.value = state.lift;
    this.scatter.value = state.scatter;
    this.veil.value = state.veil;
    this.sprayShown.value = Number(this.sprayLight.shown);
    this.lensWater.value = this.lens.update(
      state.time,
      state.lensWater,
      state.airflow,
      this.camera.aspect,
    )
      ? 1
      : 0;
    if (this.glow) this.glow.strength.value = bloomStrength * state.glare;
    this.reflections.value = state.reflections;
    this.rainfall.value = state.rain;
    this.rainTime.value = state.time;
    if (state.reflections > 0 && state.glowMirror > 0)
      this.lamps.update(state.lampHeads, this.camera);
    this.glowMirror.value = state.glowMirror;
    this.sheen.value = state.sheen;
    const lens = this.camera.projectionMatrix.elements;
    this.depthNear.value = lens[10];
    this.depthFar.value = lens[14];
    this.mist.value = state.mist;
    this.upView.value
      .set(0, 0, 1)
      .transformDirection(this.camera.matrixWorldInverse);
    this.airflow.value = state.airflow;
    this.shock.value = state.shock;
    this.aspect.value = this.camera.aspect;
    const size = this.renderer.getDrawingBufferSize(this.texel.value);
    const [across, down] = [Math.max(1, size.x), Math.max(1, size.y)];
    const pixels = across * down;
    size.set(1 / across, 1 / down);
    if (state.detail !== this.detail) {
      this.detail = state.detail;
      const fit = Math.sqrt(detailPixels / pixels);
      this.scenePass.setResolutionScale(
        state.detail
          ? Math.min(detailScaleMax, Math.max(renderScale, fit))
          : renderScale,
      );
      this.sharpen.value = state.detail ? detailSharpen : 0;
    }
    const scale = this.scenePass.getResolutionScale();
    if (scale === 1) this.depthGrid.value.set(0, 0);
    else this.depthGrid.value.set(across * scale, down * scale).floor();
  }

  render(): void {
    this.pipeline.render();
  }

  remember(): Restore {
    const { lens } = this;
    return rememberFields(this, { lens });
  }
}
