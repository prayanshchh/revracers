import * as THREE from "three/webgpu";
import {
  Fn,
  If,
  dFdx,
  dFdy,
  dot,
  faceDirection,
  float,
  floor,
  fract,
  fwidth,
  hash,
  max,
  mix,
  mx_noise_float,
  normalView,
  positionView,
  positionWorld,
  smoothstep,
  step,
  struct,
  texture,
  uv,
  vec2,
  vec3,
  vertexStage,
} from "three/tsl";

import { paintedFinish } from "./pavement.ts";
import { turfDryness, turfTint } from "./scenery-look.ts";

type FloatNode = THREE.Node<"float">;
type ColourNode = THREE.Node<"vec3">;

const asphaltTile = 2;
const patchCell = 46;
const patchShare = 0.4;
const patchTone = 0.918;
const patchSeam = 0.05;
const seamSpacing = 4.6;
const seamWidth = 0.009;
const seamWander = 0.011;
const seamDrift = 0.5;
const seamBreak = 0.02;
const seamTone = 0.895;
const seamRoughness = 0.71;
const slabLength = 64;
const slabShare = 0.55;
const blotchScale = 0.045;
const blotchStrength = 0.062;
const mottleScale = 0.6;
const mottleStrength = 0.042;
const kerbBlock = 0.5;
const kerbRed = vec3(0.52, 0.07, 0.068);
const kerbWhite = vec3(0.74, 0.74, 0.71);
const kerbGrain = 0.3;
const kerbRubber = 0.62;
const kerbSeam = 0.035;
const kerbGroove = 0.012;
const kerbWidth = 1.5;
const kerbTile = 5;
const kerbGrainScale = 0.9;
const kerbGrooveDepth = 0.006;
const kerbFoot = 0.025;
const kerbFootShade = 0.6;
const kerbFace = 0.004;
const kerbJoint = 0.035;
const kerbJointShade = 0.22;
const kerbFaceShade = 0.3;
const kerbFaceGrime = vec3(0.09, 0.085, 0.08);
const kerbFaceRoughness = 0.85;
const kerbGrainDepth = 0.0012;
const kerbPaintRoughness = 0.5;
const kerbRubberRoughness = 0.72;
const lushGreen = vec3(0.062, 0.15, 0.03);
const lushShare = 0.72;
const patchScale = 0.07;
const tuftScale = 1.3;
const tuftStrength = 0.12;
const lushDryShare = 0.45;
const lushDryTint = vec3(1.45, 1.05, 0.7);
const lushLuminance = 0.075;
const turfTile = 2;
const turfSecondTile = 2.9;
const turfSecondAngle = 1.13;
const turfMean = 0.1321;
const turfCrevice = 0.4;
const turfRelief = 0.004;
const dryScale = 0.045;
const dryTint = vec3(1.28, 1.12, 0.8);
const photoShare = 0.6;
const photoHue = vec3(1.24, 0.99, 0.36);
const photoHueShare = 0.75;
const photoHueRange = vec3(0.55, 0.85, 0.6);
const photoHueReach = vec3(1.15, 1.15, 1.25);
const photoMean = 0.17;
const mowWidth = 4.5;
const mowStrength = 0.03;
const meadowDetail = 0.8;
const meadowCoarseTile = 13.7;
const meadowCoarseAngle = 0.47;
const meadowCoarse = 0.45;
const meadowPatchScale = 0.011;
const meadowPatch = 0.22;
const meadowDry = 0.5;
const gravelTile = 4;
const gravelMacroTile = 17.3;
const gravelMacroAngle = 0.83;
const gravelMacroStrength = 0.4;
const gravelMean = 0.4;
const gravelHeightMean = 0.697;
const gravelHeightSpread = 0.094;
const gravelTint = vec3(1.02, 0.95, 0.83);
const gravelCrevice = 0.25;
const gravelRelief = 0.014;
const gravelFurrowAcross = 4.5;
const gravelFurrowAlong = 40;
const gravelFurrowTone = 0.36;
const gravelFurrowDepth = 0.05;
const gravelPatchScale = 0.21;
const gravelPatchTone = 0.16;
const gravelScatter = 0.16;
const gravelReach = 0.3;
const gravelEdgeWobble = 0.3;
const gravelRoughTop = 0.74;
const gravelRoughDeep = 0.97;

function aa(edge: FloatNode, value: FloatNode): FloatNode {
  const width = fwidth(value).max(1e-4);
  return smoothstep(edge.sub(width), edge.add(width), value);
}

function boxDistance(
  lateral: FloatNode,
  along: FloatNode,
  centre: THREE.Node<"vec2">,
  half: THREE.Node<"vec2">,
): FloatNode {
  return max(
    lateral.sub(centre.x).abs().sub(half.x),
    along.sub(centre.y).abs().sub(half.y),
  );
}

function patches(lateral: FloatNode, along: FloatNode) {
  const cell = floor(along.div(patchCell));
  const roll = (salt: number) => hash(cell.add(salt));
  const present = float(1).sub(
    smoothstep(patchShare - 0.01, patchShare, roll(1.3)),
  );
  const length = mix(float(0.22), float(0.7), roll(2.9)).mul(patchCell);
  const start = roll(4.1).mul(float(patchCell).sub(length));
  const width = mix(float(3.2), float(9), roll(6.7));
  const offset = mix(float(-6), float(6), roll(8.3));
  const centre = vec2(
    offset,
    cell.mul(patchCell).add(start).add(length.mul(0.5)),
  );
  const distance = boxDistance(
    lateral,
    along,
    centre,
    vec2(width.mul(0.5), length.mul(0.5)),
  );
  const inside = float(1)
    .sub(aa(float(0), distance))
    .mul(present);
  const seam = float(1)
    .sub(smoothstep(0, patchSeam, distance.abs()))
    .mul(present);
  return { inside, seam };
}

function seams(lateral: FloatNode, along: FloatNode) {
  const wander = vertexStage(
    mx_noise_float(vec2(along.mul(seamWander), 3.1)),
  ).mul(seamDrift);
  const lane = lateral.add(wander).div(seamSpacing);
  const offset = fract(lane).sub(0.5).abs().mul(seamSpacing);
  const width = fwidth(lateral).mul(0.75).add(seamWidth);
  const joint = float(1).sub(smoothstep(width.mul(0.4), width, offset));
  const worn = vertexStage(
    smoothstep(
      -0.15,
      0.35,
      mx_noise_float(vec2(along.mul(seamBreak), floor(lane).mul(7.3))),
    ),
  );
  const span = along
    .div(slabLength)
    .add(vertexStage(mx_noise_float(vec2(along.mul(0.006), 13.7))).mul(0.39));
  const across = fract(span).sub(0.5).abs().mul(slabLength);
  const edge = fwidth(along).mul(0.75).add(seamWidth);
  const slab = float(1)
    .sub(smoothstep(edge.mul(0.4), edge, across))
    .mul(step(slabShare, hash(floor(span.add(0.5)).add(5.9))));
  return joint.mul(worn).max(slab);
}

export interface GravelMaps {
  albedo: THREE.Texture;
  height: THREE.Texture;
  streaks: THREE.Texture;
}

const gravelResult = struct({
  colour: "vec3",
  cover: "float",
  relief: "float",
  roughness: "float",
});

export interface GravelBed {
  colour: ColourNode;
  cover: FloatNode;
  relief: FloatNode;
  roughness: FloatNode;
}

export function gravelBed(
  maps: GravelMaps,
  field: FloatNode,
  lateral: FloatNode,
  along: FloatNode,
  tint: ColourNode = gravelTint,
): GravelBed {
  const world = positionWorld.xy.toVar();
  const tiled = world.div(gravelTile).toVar();
  const c = Math.cos(gravelMacroAngle);
  const s = Math.sin(gravelMacroAngle);
  const turned = vec2(
    world.x.mul(c).sub(world.y.mul(s)),
    world.x.mul(s).add(world.y.mul(c)),
  )
    .div(gravelMacroTile)
    .toVar();
  const raked = vec2(
    lateral.div(gravelFurrowAcross),
    along.div(gravelFurrowAlong),
  ).toVar();
  const gradients = (at: THREE.Node<"vec2">) =>
    [dFdx(at).toVar(), dFdy(at).toVar()] as const;
  const [tx, ty] = gradients(tiled);
  const [mx, my] = gradients(turned);
  const [rx, ry] = gradients(raked);
  const patch = vertexStage(
    mx_noise_float(world.mul(gravelPatchScale).add(2.1)),
  ).toVar();
  const shaded = Fn(() => {
    const colour = vec3(0).toVar();
    const cover = float(0).toVar();
    const relief = float(0).toVar();
    const roughness = float(gravelRoughDeep).toVar();
    If(field.greaterThan(gravelReach), () => {
      const stones = texture(maps.albedo, tiled).grad(tx, ty).rgb;
      const height = texture(maps.height, tiled)
        .grad(tx, ty)
        .r.sub(gravelHeightMean)
        .div(gravelHeightSpread)
        .clamp(-1.5, 1.5);
      const macro = texture(maps.albedo, turned)
        .grad(mx, my)
        .rgb.dot(vec3(1 / 3))
        .div(gravelMean);
      const furrow = texture(maps.streaks, raked).grad(rx, ry).r.sub(0.5);
      const crevice = float(1).add(height.mul(gravelCrevice)).clamp(0.45, 1.25);
      const tone = mix(float(1), macro, gravelMacroStrength)
        .mul(float(1).add(furrow.mul(gravelFurrowTone)))
        .mul(float(1).add(patch.mul(gravelPatchTone)))
        .mul(crevice);
      const edge = field
        .add(height.mul(gravelScatter))
        .add(macro.sub(1).mul(gravelEdgeWobble));
      const width = fwidth(field).max(0.02);
      colour.assign(stones.mul(tint).mul(tone));
      cover.assign(
        smoothstep(float(0.5).sub(width), float(0.5).add(width), edge),
      );
      relief.assign(
        height.mul(gravelRelief).add(furrow.mul(gravelFurrowDepth)),
      );
      roughness.assign(
        mix(
          float(gravelRoughDeep),
          float(gravelRoughTop),
          smoothstep(-1, 1, height),
        ),
      );
    });
    return gravelResult(colour, cover, relief, roughness);
  })();
  return {
    colour: shaded.get("colour") as ColourNode,
    cover: shaded.get("cover") as FloatNode,
    relief: shaded.get("relief") as FloatNode,
    roughness: shaded.get("roughness") as FloatNode,
  };
}

export interface AsphaltDetail {
  tone: FloatNode;
  roughness: FloatNode;
  mottle: FloatNode;
}

export function screenBump(
  height: FloatNode,
  scale: number,
): THREE.Node<"vec3"> {
  const slopeX = dFdx(height).mul(scale);
  const slopeY = dFdy(height).mul(scale);
  const sigmaX = dFdx(positionView).normalize();
  const sigmaY = dFdy(positionView).normalize();
  const r1 = sigmaY.cross(normalView);
  const r2 = normalView.cross(sigmaX);
  const det = sigmaX.dot(r1).mul(faceDirection);
  const gradient = det.sign().mul(slopeX.mul(r1).add(slopeY.mul(r2)));
  return det.abs().mul(normalView).sub(gradient).normalize();
}

export function asphaltDetail(patched: boolean): AsphaltDetail {
  const lateral = uv().x.mul(asphaltTile);
  const along = uv().y.mul(asphaltTile);
  const world = positionWorld.xy;
  const blotch = vertexStage(
    mx_noise_float(world.mul(blotchScale).add(0.5)),
  ).mul(blotchStrength);
  const mottle = mx_noise_float(world.mul(mottleScale).add(3.3));
  const { inside, seam } = patched
    ? patches(lateral, along)
    : { inside: float(0), seam: float(0) };
  const crack = seams(lateral, along);
  const tone = float(1)
    .add(blotch)
    .add(mottle.mul(mottleStrength))
    .mul(mix(float(1), float(patchTone), inside))
    .mul(float(1).sub(seam.mul(0.15)))
    .mul(mix(float(1), float(seamTone), crack));
  return {
    tone,
    roughness: mix(float(1), float(seamRoughness / 0.8), crack),
    mottle,
  };
}

export interface KerbPaint {
  red: [number, number, number];
  white: [number, number, number];
  edge?: [number, number, number];
  edgeWidth?: number;
}

const chipColour = vec3(0.26, 0.25, 0.235);
const dustColour = vec3(0.24, 0.2, 0.15);

function weathered(
  paint: ColourNode,
  across: FloatNode,
  along: FloatNode,
  speck: FloatNode,
): ColourNode {
  const chips = smoothstep(
    0.6,
    0.65,
    mx_noise_float(vec2(across.mul(16), along.mul(30)).add(9.1)),
  );
  const dust = smoothstep(0.45, 1, across).mul(
    mx_noise_float(vec2(across.mul(4), along.mul(6)).add(3.7))
      .mul(0.5)
      .add(0.5),
  );
  return mix(
    mix(paint, chipColour.mul(speck), chips.mul(0.85)),
    dustColour.mul(speck),
    dust.mul(0.5),
  );
}

export function shadeKerb(
  material: THREE.MeshStandardNodeMaterial,
  grain: THREE.Texture,
  pavement: THREE.Texture,
  colours: KerbPaint | null = null,
): void {
  const red = colours ? vec3(...colours.red) : kerbRed;
  const white = colours ? vec3(...colours.white) : kerbWhite;
  const across = uv().x;
  const along = uv().y;
  const phase = fract(along);
  const whiteBlock = aa(float(kerbBlock), phase).mul(
    float(1).sub(aa(float(1 - 0.004), phase)),
  );
  const groove = float(1)
    .sub(smoothstep(0, kerbGroove, phase.sub(kerbBlock).abs()))
    .max(
      float(1).sub(smoothstep(0, kerbGroove, phase.min(float(1).sub(phase)))),
    );
  const concrete = texture(
    grain,
    uv().mul(vec2(kerbWidth, kerbTile)).mul(kerbGrainScale),
  )
    .rgb.dot(vec3(1 / 3))
    .div(0.0152);
  const speck = mix(float(1), concrete, kerbGrain);
  const streak = mx_noise_float(vec2(across.mul(9), along.mul(1.6)).add(4.4))
    .mul(0.5)
    .add(0.5);
  const ridden = float(1).sub(smoothstep(0.15, 0.75, across));
  const rubber = smoothstep(0.45, 0.85, streak.add(ridden.mul(0.35))).mul(
    ridden.mul(0.8).add(0.2),
  );
  const seam = float(1).sub(smoothstep(0, kerbSeam, across));
  const foot = float(1).sub(smoothstep(kerbFoot * 0.4, kerbFoot, across));
  const face = smoothstep(1, 1 + kerbFace, across);
  const joint = smoothstep(1 - kerbJoint, 1, across);
  const blocks = mix(red, white, whiteBlock);
  const paint = (
    colours?.edge
      ? mix(
          vec3(...colours.edge),
          blocks,
          aa(float(colours.edgeWidth ?? 0), across),
        )
      : blocks
  ).mul(speck);
  const rubbed = mix(paint, paint.mul(1 - kerbRubber), rubber);
  const finish = paintedFinish(pavement);
  const marked = finish.paint(weathered(rubbed, across, along, speck));
  const ribs = along.mul(10);
  const ridge = fract(ribs);
  const near = float(1).sub(smoothstep(0.08, 0.42, fwidth(ribs)));
  const recess = smoothstep(0.16, 0, ridge)
    .mul(near)
    .mul(smoothstep(0.02, 0.24, across));
  const lip = smoothstep(0.83, 0.99, ridge).mul(near);
  const bevel = float(1).add(lip.mul(0.135)).sub(recess.mul(0.34));
  const top = marked
    .mul(bevel)
    .mul(float(1).sub(seam.mul(0.15)))
    .mul(float(1).sub(groove.mul(0.4)))
    .mul(float(1).sub(foot.mul(kerbFootShade)))
    .mul(float(1).sub(joint.mul(1 - kerbJointShade)));
  material.colorNode = mix(
    top,
    mix(paint.mul(kerbFaceShade), kerbFaceGrime, 0.5),
    face,
  );
  material.roughnessNode = mix(
    mix(float(kerbPaintRoughness), float(kerbRubberRoughness), rubber),
    float(kerbFaceRoughness),
    face,
  );
  const height = groove
    .mul(kerbGrooveDepth)
    .negate()
    .add(concrete.mul(kerbGrainDepth))
    .add(finish.relief)
    .sub(recess.mul(0.16))
    .add(lip.mul(0.045));
  material.normalNode = screenBump(height, 1);
}

export function lushGrass(photo: ColourNode, share: FloatNode): ColourNode {
  const luminance = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  const lush = lushGreen.mul(luminance.div(lushLuminance).clamp(0.7, 1.35));
  const growing = smoothstep(0.004, 0.02, photo.g.sub(photo.b)).max(share);
  const patches = mx_noise_float(positionWorld.xy.mul(patchScale).add(7.7));
  const tufts = mx_noise_float(positionWorld.xy.mul(tuftScale).add(1.9));
  const dry = smoothstep(0.35, 0.8, patches).mul(lushDryShare);
  const tinted = mix(lush, lush.mul(lushDryTint), dry).mul(
    tufts.mul(tuftStrength).add(1),
  );
  return mix(photo, tinted, growing.mul(lushShare).max(share));
}

export interface Turf {
  colour: ColourNode;
  relief: FloatNode;
}

export function turf(
  map: THREE.Texture,
  photo: ColourNode,
  layered = true,
): Turf {
  const world = positionWorld.xy;
  const first = texture(map, world.div(turfTile)).rgb;
  const ground = dot(photo, vec3(0.2126, 0.7152, 0.0722))
    .div(photoMean)
    .clamp(0.7, 1.3);
  let blades: ColourNode = first;
  if (layered) {
    const c = Math.cos(turfSecondAngle);
    const s = Math.sin(turfSecondAngle);
    const second = texture(
      map,
      vec2(
        world.x.mul(c).sub(world.y.mul(s)),
        world.x.mul(s).add(world.y.mul(c)),
      ).div(turfSecondTile),
    ).rgb;
    blades = mix(first, second, smoothstep(0.85, 1.15, ground));
  }
  const lift = blades.dot(vec3(1 / 3)).div(turfMean);
  const dry = vertexStage(
    smoothstep(0.3, 0.85, mx_noise_float(world.mul(dryScale).add(7.7))),
  ).mul(turfDryness);
  const hue = photo
    .div(dot(photo, vec3(0.2126, 0.7152, 0.0722)).max(1e-4))
    .div(photoHue)
    .clamp(photoHueRange, photoHueReach);
  const clumps = texture(map, world.div(7.63))
    .rgb.dot(vec3(1 / 3))
    .div(turfMean);
  const grass = mix(
    vec3(0.46, 0.79, 0.38),
    vec3(1.12, 1, 0.85),
    smoothstep(0.47, 1.34, clumps.add(dry.mul(0.46))),
  );
  const colour = blades
    .mul(grass)
    .mul(clumps.sub(1).mul(0.26).add(1))
    .mul(mix(vec3(1), hue, photoHueShare))
    .mul(turfTint)
    .mul(mix(vec3(1), dryTint, dry))
    .mul(mix(float(1), ground, photoShare))
    .mul(mix(float(1 - turfCrevice), float(1), lift.clamp(0, 1.4)));
  return { colour, relief: lift.mul(turfRelief * 18) };
}

function stripes(coordinate: FloatNode): FloatNode {
  const band = fract(coordinate.div(mowWidth * 2));
  const edge = fwidth(coordinate.div(mowWidth * 2)).max(1e-4);
  const light = smoothstep(
    float(0.5).sub(edge),
    float(0.5).add(edge),
    band,
  ).sub(smoothstep(float(1).sub(edge), float(1), band));
  const fade = float(1).sub(smoothstep(0.08, 0.3, edge));
  return float(1).add(
    light
      .sub(0.5)
      .mul(mowStrength * 2)
      .mul(fade),
  );
}

export function mownAlong(lateral: FloatNode): FloatNode {
  return stripes(lateral);
}

export function meadow(map: THREE.Texture, photo: ColourNode): Turf {
  const world = positionWorld.xy;
  const lift = texture(map, world.div(turfTile))
    .rgb.dot(vec3(1 / 3))
    .div(turfMean);
  const c = Math.cos(meadowCoarseAngle);
  const s = Math.sin(meadowCoarseAngle);
  const coarse = texture(
    map,
    vec2(
      world.x.mul(c).sub(world.y.mul(s)),
      world.x.mul(s).add(world.y.mul(c)),
    ).div(meadowCoarseTile),
  )
    .rgb.dot(vec3(1 / 3))
    .div(turfMean);
  const patch = vertexStage(
    mx_noise_float(world.mul(meadowPatchScale).add(13.1)),
  );
  const dry = vertexStage(
    smoothstep(0.3, 0.85, mx_noise_float(world.mul(dryScale).add(7.7))),
  )
    .mul(turfDryness)
    .mul(meadowDry);
  const detail = mix(float(1), lift, meadowDetail)
    .mul(mix(float(1), coarse, meadowCoarse))
    .mul(patch.mul(meadowPatch).add(1));
  const colour = photo
    .mul(turfTint)
    .mul(mix(vec3(1), dryTint, dry))
    .mul(detail);
  return { colour, relief: lift.mul(turfRelief * 18) };
}
