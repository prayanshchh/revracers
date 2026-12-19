import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  fract,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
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
  grain: 0.07,
  paver: 7.07,
  floor: 0,
  stain: 0.09,
  glassTint: vec3(0.2, 0.34, 0.44),
  roomWarm: vec3(1, 0.7, 0.42),
  roomCool: vec3(0.62, 0.74, 0.86),
  towerNight: vec3(0.78, 0.16, 0.95),
  membraneNight: vec3(1, 0.9, 0.74),
  membraneDay: 0.08,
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
  const band = sin(positionLocal.y.mul(0.9).add(positionLocal.x.mul(0.13)))
    .mul(0.5)
    .add(0.5);
  const stain = smoothstep(0.6, 0, positionLocal.y.sub(look.floor).mul(0.35))
    .mul(look.stain)
    .add(band.mul(0.025));
  const stoneColour = colour.mul(float(1).add(grain).sub(stain));
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1)
    .sub(abs(normalWorld.dot(ray)))
    .pow(3);
  const lit = step(0.5, glow);
  const reflect = look.glassTint.mul(edge.mul(0.55).add(0.06));
  const pavers = kindIs(5);
  const q = vec3(
    positionLocal.x.add(positionLocal.z).mul(look.paver),
    0,
    positionLocal.z.sub(positionLocal.x).mul(look.paver),
  );
  const row = q.z.floor();
  const shifted = q.x.add(row.mul(0.5)).mul(0.5);
  const brick = fract(
    sin(row.mul(91.7).add(shifted.floor().mul(17.3))).mul(4375.5),
  );
  const joint = smoothstep(0.06, 0, fract(q.z).min(fract(shifted).mul(2)));
  const paved = colour
    .mul(brick.sub(0.5).mul(0.12).add(1))
    .mul(float(1).sub(joint.mul(0.28)));
  const base = mix(mix(colour, stoneColour, stone), paved, pavers);
  material.colorNode = mix(base, colour.add(reflect.mul(0.4)), glass);
  material.roughnessNode = mix(float(0.82), float(0.08), glass).sub(
    metal.mul(0.4),
  );
  material.metalnessNode = metal.mul(0.55);
  const room = mix(look.roomCool, look.roomWarm, step(0.15, colour.x));
  material.emissiveNode = colour
    .mul(glow)
    .mul(float(1).sub(glass).sub(tower))
    .add(room.mul(glow).mul(glass).mul(lit.mul(0.7).add(0.15)))
    .add(look.towerNight.mul(glow).mul(tower))
    .mul(cityGlow)
    .add(reflect.mul(glass).mul(0.25));
  return material;
}

function membrane() {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glow = uv(2).y;
  const seam = smoothstep(
    0.035,
    0,
    abs(fract(uv().y.mul(6)).sub(0.5)).sub(0.46),
  );
  material.colorNode = colour.mul(float(1).sub(seam.mul(0.06)));
  material.roughnessNode = float(0.9);
  const under = step(normalWorld.y, 0);
  material.emissiveNode = look.membraneNight
    .mul(glow)
    .mul(under.mul(0.6).add(0.4))
    .mul(cityGlow)
    .add(colour.mul(look.membraneDay).mul(float(1).sub(cityGlow)));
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
  text("RACE CONTROL", 512, 902, 844, "800 67px sans-serif", "#e5e9e4");
  ink.fillStyle = "#b88830";
  ink.fillRect(58, 978, 908, 7);

  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const print = texture(atlas);
  const material = new SkyLitMaterial();
  material.colorNode = print.rgb.mul(0.89);
  material.emissiveNode = print.rgb.mul(cityGlow).mul(0.52);
  material.roughnessNode = float(0.69);
  return material;
}

export function oasisPitMaterials(): AreaMaterials {
  return {
    special: {
      "track oasis pit paint": paint(),
      "track oasis pit membrane": membrane(),
      "track oasis pit print": pitPrintedArt(),
    },
  };
}
