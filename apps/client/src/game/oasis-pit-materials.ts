import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  frontFacing,
  fract,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  reflectVector,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec3,
} from "three/tsl";
import type { AreaMaterials } from "./oasis-site.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";

const look = {
  grain: 0.1,
  paver: 7.07,
  floor: 0,
  stain: 0.16,
  glassSky: vec3(0.19, 0.28, 0.34),
  glassGround: vec3(0.16, 0.12, 0.079),
  roomWarm: vec3(0.46, 0.31, 0.18),
  roomCool: vec3(0.23, 0.29, 0.33),
  towerNight: vec3(1.0, 0.12, 0.85),
};

function kindIs(value: number) {
  const kind = uv().x;
  return step(value - 0.5, kind).mul(step(kind, value + 0.5));
}

function hashed(scale: number) {
  const p = positionLocal.mul(scale);
  return fract(
    sin(p.x.mul(12.9898).add(p.y.mul(78.233)).add(p.z.mul(37.719))).mul(
      43758.5453,
    ),
  );
}

function paint() {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glow = uv(2).y;
  const stone = kindIs(1);
  const glass = kindIs(2);
  const metal = kindIs(3);
  const tower = kindIs(4);
  const grain = hashed(9).sub(0.5).mul(look.grain);
  const vertical = positionLocal.y;
  const run = positionLocal.z.add(positionLocal.x.mul(-0.04));
  const band = sin(run.mul(1.9).add(vertical.mul(0.11)))
    .mul(0.5)
    .add(0.5);
  const stain = smoothstep(0.6, 0, vertical.sub(look.floor).mul(0.35))
    .mul(look.stain)
    .add(band.mul(0.035));
  const course = vertical.mul(1.45);
  const ashlar = run.mul(0.61).add(course.floor().mul(0.5));
  const jointIn = fract(course).min(fract(ashlar));
  const jointShade = smoothstep(0.017, 0.002, jointIn).mul(0.14);
  const stoneColour = colour.mul(
    float(1).add(grain).sub(stain).sub(jointShade),
  );
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1)
    .sub(abs(normalWorld.dot(ray)))
    .pow(3);
  const horizon = smoothstep(-0.12, 0.25, reflectVector.z);
  const reflect = mix(look.glassGround, look.glassSky, horizon)
    .mul(edge.mul(0.76).add(0.03))
    .mul(float(1).sub(cityGlow.mul(0.86)));
  const pavers = kindIs(5);
  const q = vec3(
    positionLocal.x.add(positionLocal.z).mul(look.paver),
    0,
    positionLocal.z.sub(positionLocal.x).mul(look.paver),
  );
  const i = q.x.floor();
  const j = q.z.floor();
  const diagonal = fract(i.add(j).mul(0.25)).mul(4);
  const across = step(2, diagonal);
  const offset = fract(diagonal.mul(0.5)).mul(2);
  const anchorX = i.sub(float(1).sub(across).mul(offset));
  const anchorZ = j.sub(across.mul(offset));
  const alongBrick = mix(q.x.sub(anchorX), q.z.sub(anchorZ), across);
  const acrossBrick = mix(fract(q.z), fract(q.x), across);
  const brick = fract(
    sin(anchorZ.mul(91.7).add(anchorX.mul(17.3))).mul(4375.5),
  );
  const joint = smoothstep(
    0.08,
    0.015,
    alongBrick
      .min(float(2).sub(alongBrick))
      .min(acrossBrick.min(float(1).sub(acrossBrick))),
  );
  const paved = colour
    .mul(brick.sub(0.5).mul(0.12).add(1))
    .mul(float(1).sub(joint.mul(0.28)));
  const base = mix(mix(colour, stoneColour, stone), paved, pavers);
  const foliage = kindIs(6);
  const leafTone = float(0.75).add(grain.mul(5)).add(band.mul(0.35));
  const matt = mix(base, colour.mul(leafTone), foliage);
  material.colorNode = mix(matt, colour.add(reflect.mul(0.65)), glass);
  material.roughnessNode = mix(float(0.82), float(0.19), glass).sub(
    metal.mul(0.4),
  );
  material.metalnessNode = metal.mul(0.55);
  const room = mix(look.roomCool, look.roomWarm, step(0.2, glow));
  const floorLine = smoothstep(0.1, 0.92, fract(vertical.mul(0.35)));
  material.emissiveNode = colour
    .mul(glow)
    .mul(float(1).sub(glass).sub(tower))
    .add(room.mul(glow).mul(glass).mul(floorLine.mul(0.35).add(0.24)))
    .add(look.towerNight.mul(glow).mul(tower).mul(2.65))
    .mul(cityGlow)
    .add(reflect.mul(glass).mul(0.4))
    .add(stoneColour.mul(stone).mul(float(1).sub(cityGlow)).mul(0.13));
  return material;
}

function membrane() {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const under = frontFacing.select(0, 1);
  const panel = fract(uv().x.mul(16));
  const seam = smoothstep(0.035, 0.006, panel.min(float(1).sub(panel)));
  const hem = smoothstep(0.04, 0.014, uv().y);
  const cloth = mix(vec3(0.82, 0.806, 0.756), vec3(0.72, 0.67, 0.56), under);
  material.colorNode = cloth.mul(
    float(1).sub(seam.mul(0.16)).sub(hem.mul(0.14)),
  );
  material.roughnessNode = float(0.9);
  const light = smoothstep(0.73, 0.07, uv().y);
  const mastWash = smoothstep(0.76, 0.98, uv().y).mul(0.16);
  const transmission = mix(
    vec3(0.31, 0.22, 0.125),
    vec3(0.97, 0.72, 0.45),
    under,
  );
  material.emissiveNode = transmission
    .mul(light.mul(0.64).add(0.13).add(mastWash))
    .mul(float(1).sub(seam.mul(0.2)))
    .mul(cityGlow)
    .add(cloth.mul(0.075).mul(float(1).sub(cityGlow)));
  return material;
}

function palmLeaves() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ink = canvas.getContext("2d");
  if (!ink) throw new Error("No canvas context for palm leaves");
  for (let i = 0; i < 27; i++) {
    const t = (i + 1) / 28;
    const x = 8 + 451 * t;
    const reach = 7 + 49 * Math.sin(Math.PI * t ** 0.67);
    for (const direction of [-1, 1]) {
      const jump = (i * 13 + direction * 7) % 9;
      ink.fillStyle =
        ["#55633a", "#667445", "#6f7b4a", "#5a6a39"][i % 4] ?? "#647147";
      ink.beginPath();
      ink.moveTo(x, 64);
      ink.quadraticCurveTo(
        x + 9,
        64 + direction * reach * 0.63,
        x + 30 + jump,
        64 + direction * reach,
      );
      ink.quadraticCurveTo(x + 18, 64 + direction * reach * 0.25, x + 7, 64);
      ink.closePath();
      ink.fill();
    }
  }
  ink.fillStyle = "#91945d";
  ink.beginPath();
  ink.moveTo(0, 61);
  ink.lineTo(512, 64);
  ink.lineTo(0, 67);
  ink.fill();
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const leaf = texture(atlas);
  const tone = mix(vec3(0.81, 0.94, 0.8), vec3(1.22, 0.87, 0.57), uv(1).x);
  const colour = leaf.rgb.mul(tone).mul(uv(1).y.mul(0.28).add(0.86));
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    alphaTest: 0.27,
  });
  material.colorNode = colour;
  material.opacityNode = leaf.a;
  material.roughnessNode = float(0.89);
  material.emissiveNode = colour.mul(cityGlow).mul(0.43);
  return material;
}

function pitPrintedArt() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ink = canvas.getContext("2d");
  if (!ink) throw new Error("No canvas context for pit signage");
  const text = (
    words: string,
    x: number,
    y: number,
    width: number,
    font: string,
    fill: string,
  ) => {
    ink.textAlign = "center";
    ink.textBaseline = "middle";
    ink.font = font;
    ink.fillStyle = fill;
    ink.fillText(words, x, y, width);
  };
  ink.fillStyle = "#f0c220";
  ink.fillRect(0, 0, 1024, 512);
  ink.fillStyle = "#ffd941";
  ink.fillRect(0, 5, 1024, 7);
  ink.fillStyle = "#d49e16";
  ink.fillRect(0, 247, 1024, 5);
  text("REVRACERS", 512, 128, 770, "900 italic 126px sans-serif", "#a92d26");
  text("REVRACERS", 512, 373, 850, "900 italic 120px sans-serif", "#a92d26");
  text("MOTORSPORT", 512, 428, 640, "700 32px sans-serif", "#91322a");

  ink.fillStyle = "#142538";
  ink.fillRect(0, 512, 1024, 256);
  ink.fillStyle = "#115164";
  ink.beginPath();
  ink.moveTo(762, 512);
  ink.lineTo(1024, 512);
  ink.lineTo(1024, 768);
  ink.lineTo(668, 768);
  ink.fill();
  text("PEARL OASIS", 405, 615, 614, "800 85px sans-serif", "#f5eddd");
  text("G R A N D  P R I X", 405, 685, 480, "700 32px sans-serif", "#7ce0e5");
  ink.strokeStyle = "#82d6da";
  ink.lineWidth = 8;
  ink.beginPath();
  ink.ellipse(850, 640, 103, 49, -0.7, 0, Math.PI * 2);
  ink.stroke();

  ink.fillStyle = "#152935";
  ink.fillRect(0, 768, 1024, 256);
  ink.fillStyle = "#147892";
  ink.fillRect(0, 768, 1024, 45);
  text("PEARL OASIS CIRCUIT", 512, 792, 936, "800 31px sans-serif", "#ebf7fa");
  text("LIVE TIMING", 512, 902, 844, "800 67px sans-serif", "#e5e9e4");
  ink.fillStyle = "#b88830";
  ink.fillRect(58, 978, 908, 7);

  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const print = texture(atlas);
  const material = new SkyLitMaterial();
  material.colorNode = print.rgb.mul(0.89);
  material.emissiveNode = print.rgb.mul(mix(0.23, 0.62, cityGlow));
  material.roughnessNode = float(0.69);
  return material;
}

export function oasisPitMaterials(): AreaMaterials {
  return {
    special: {
      "track oasis pit paint": paint(),
      "track oasis pit membrane": membrane(),
      "track oasis pit leaves": palmLeaves(),
      "track oasis pit print": pitPrintedArt(),
    },
  };
}
