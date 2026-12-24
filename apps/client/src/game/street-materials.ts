import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  mix,
  normalView,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { floorHeight } from "./trackside-plan.ts";
import { panelled, weatherAt } from "./facade-life.ts";
import { hungSheet } from "./finish-boards.ts";
import { gallery } from "./gallery-glass.ts";
import type { GarageWall } from "./garage-stone.ts";
import { cityGlow } from "./street-city.ts";
import { stripLamps } from "./strip-lamps.ts";

const garageDepth = 12;
const mullion = 1.6;
const garageTop = 8.5;
const hallLevel = 1.1;
const hallBand = 0.1;
const claddingWide = 1.4;
const claddingTall = 1.45;
const shutterSlat = 0.11;
const shutterPane = 1.25;
const boardDaylight = 0.12;
const boardFoot = 5.85;
const bandFoot = 8.5;
const printTall = 1.1;
const rigidBoard = 0.22;
const garageDust = vec3(0.2, 0.175, 0.14);
const lampPitch = 2.4;
const daylightLamps = 0.9;
const daylightWalls = 0.1;

function hash(p: THREE.Node<"vec2">): THREE.Node<"float"> {
  return fract(sin(p.dot(vec2(127.1, 311.7))).mul(43758.5453));
}

function kindOf(kind: THREE.Node<"float">, value: number): THREE.Node<"float"> {
  return step(value - 0.5, kind).mul(step(kind, value + 0.5));
}

function cladding(metres: THREE.Node<"vec2">): THREE.Node<"vec3"> {
  const across = metres.x.div(claddingWide);
  const up = metres.y.div(claddingTall);
  const joint = smoothstep(0.955, 0.975, fract(across)).max(
    smoothstep(0.955, 0.975, fract(up)),
  );
  const tone = hash(floor(vec2(across, up)))
    .mul(0.14)
    .add(0.93);
  const soil = weatherAt(metres.mul(vec2(0.083, 0.037)));
  const dust = smoothstep(0.45, 0.82, soil.g)
    .mul(0.2)
    .add(metres.y.mul(-1.2).exp().mul(soil.a).mul(0.62))
    .clamp(0, 0.6);
  return mix(
    vec3(0.105, 0.11, 0.122).mul(tone).mul(soil.r.mul(0.5).add(0.76)),
    garageDust,
    dust,
  ).mul(float(1).sub(joint.mul(0.55)));
}

function shutter(metres: THREE.Node<"vec2">): THREE.Node<"vec3"> {
  const slat = fract(metres.y.div(shutterSlat));
  const pane = fract(metres.x.div(shutterPane));
  const glass = step(2.72, metres.y)
    .mul(step(metres.y, 3.22))
    .mul(step(0.12, pane))
    .mul(step(pane, 0.88));
  const rail = step(metres.y, 0.16);
  const soil = weatherAt(metres.mul(vec2(0.091, 0.043)));
  const row = hash(vec2(floor(metres.y.div(shutterSlat)), 3.7));
  const grime = metres.y
    .mul(-1.5)
    .exp()
    .mul(soil.a.mul(0.8).add(0.2))
    .add(smoothstep(0.45, 0.85, soil.g).mul(0.22))
    .clamp(0, 0.7);
  const steel = mix(
    vec3(0.47, 0.485, 0.505)
      .mul(float(1.07).sub(slat.mul(0.2)))
      .mul(row.mul(0.1).add(0.95))
      .mul(soil.r.mul(0.36).add(0.82)),
    garageDust,
    grime,
  );
  return mix(
    mix(steel, vec3(0.045, 0.055, 0.07), glass),
    vec3(0.16, 0.17, 0.19),
    rail,
  );
}

const darkWall: GarageWall = {
  face: cladding,
  ink: [0.9, 0.91, 0.93],
  metal: 0.35,
  glow: 0.2,
};

export function garageMaterial(
  boards: THREE.CanvasTexture,
  look: GarageWall = darkWall,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  const metres = uv();
  const kind = uv(2).x;
  const picture = texture(boards, uv(1));
  const isCladding = kindOf(kind, 0);
  const isBoard = kindOf(kind, 1);
  const isBand = kindOf(kind, 2);
  const isNumber = kindOf(kind, 3);
  const isShutter = kindOf(kind, 4);
  const isTrim = kindOf(kind, 5);
  const printed = isBoard.add(isBand);
  const sheet = hungSheet(
    metres.x,
    metres.y.sub(mix(float(boardFoot), float(bandFoot), isBand)),
    printTall,
    mix(float(rigidBoard), float(1), isBand),
  );
  const print = mix(picture.rgb, garageDust, sheet.soil)
    .mul(sheet.tone)
    .mul(sheet.light.add(1));
  const isTeam = kindOf(kind, 6);
  const team = vec3(uv(1).x, uv(1).y, uv(2).y);
  const wall = look.face(metres);
  const ink = vec3(...look.ink);
  const number = mix(wall, ink, picture.a);
  const door = shutter(metres);
  const white = vec3(0.95, 0.96, 0.97);
  material.colorNode = wall
    .mul(isCladding)
    .add(print.mul(isBoard.add(isBand)))
    .add(number.mul(isNumber))
    .add(door.mul(isShutter))
    .add(white.mul(isTrim))
    .add(team.mul(isTeam));
  material.roughnessNode = float(0.55)
    .mul(isCladding.add(isNumber))
    .add(float(0.3).mul(isBoard))
    .add(float(0.5).mul(isBand))
    .add(float(0.42).mul(isShutter))
    .add(float(0.3).mul(isTrim.add(isTeam)));
  material.normalNode = mix(normalView, sheet.bent, printed).normalize();
  material.metalnessNode = isCladding.mul(look.metal).add(isShutter.mul(0.35));
  material.emissiveNode = print
    .mul(isBoard.mul(cityGlow.mul(1.1).add(boardDaylight)))
    .add(print.mul(isBand).mul(cityGlow.mul(0.5)))
    .add(ink.mul(picture.a).mul(isNumber).mul(cityGlow.mul(0.45)))
    .add(white.mul(isTrim).mul(cityGlow.mul(1.4).add(0.3)))
    .add(team.mul(isTeam).mul(cityGlow.mul(1.2).add(0.25)))
    .add(door.mul(isShutter).mul(cityGlow.mul(0.18)))
    .add(wall.mul(isCladding).mul(cityGlow.mul(look.glow)));
  return material;
}

function drawLimit(
  context: CanvasRenderingContext2D,
  x: number,
  ended: boolean,
): void {
  const centre = x + 128;
  context.fillStyle = "#f4f4f2";
  context.fillRect(x + 4, 4, 248, 248);
  context.beginPath();
  context.arc(centre, 128, 104, 0, Math.PI * 2);
  context.fillStyle = ended ? "#f4f4f2" : "#d81e1e";
  context.fill();
  context.beginPath();
  context.arc(centre, 128, ended ? 104 : 80, 0, Math.PI * 2);
  context.fillStyle = "#f4f4f2";
  context.fill();
  if (ended) {
    context.lineWidth = 6;
    context.strokeStyle = "#202020";
    context.stroke();
  }
  context.fillStyle = "#151515";
  context.font = "bold 92px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("80", centre, 134);
  if (!ended) return;
  context.lineWidth = 14;
  context.strokeStyle = "#202020";
  context.beginPath();
  context.moveTo(centre - 70, 198);
  context.lineTo(centre + 70, 58);
  context.stroke();
}

function signAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d context");
  drawLimit(context, 0, false);
  drawLimit(context, 256, true);
  context.fillStyle = "#1747c9";
  context.fillRect(516, 4, 248, 248);
  context.fillStyle = "#f4f4f2";
  context.font = "bold 96px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("PIT", 640, 96);
  context.lineWidth = 18;
  context.strokeStyle = "#f4f4f2";
  context.beginPath();
  context.moveTo(570, 200);
  context.lineTo(690, 200);
  context.lineTo(690, 160);
  context.stroke();
  context.fillStyle = "#1747c9";
  context.fillRect(772, 4, 248, 248);
  context.fillStyle = "#f4f4f2";
  context.fillText("PIT", 896, 96);
  context.beginPath();
  context.moveTo(820, 200);
  context.lineTo(930, 200);
  context.stroke();
  context.beginPath();
  context.moveTo(924, 170);
  context.lineTo(972, 200);
  context.lineTo(924, 230);
  context.closePath();
  context.fill();
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  return atlas;
}

export function pitSignMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const picture = texture(signAtlas(), uv()).rgb;
  material.colorNode = picture;
  material.roughnessNode = float(0.5);
  material.emissiveNode = picture.mul(cityGlow.mul(0.35));
  return material;
}

export function pitKitMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  material.colorNode = colour;
  material.roughnessNode = float(0.55);
  material.emissiveNode = colour.mul(uv(2).y).mul(cityGlow);
  return material;
}

export function garageInteriorMaterial(
  back: THREE.CanvasTexture,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const u = uv().x;
  const v = uv().y;
  const kind = uv(2).y;
  const art = texture(back, uv()).rgb;
  const panelAcross = fract(u.div(lampPitch)).sub(0.5).abs();
  const panelDeep = fract(v.div(lampPitch)).sub(0.5).abs();
  const lamp = step(panelAcross, 0.16)
    .mul(step(panelDeep, 0.34))
    .mul(step(1.0, v).mul(step(v, garageDepth - 1.0)));
  const grid = step(0.97, fract(u.div(0.6))).max(step(0.97, fract(v.div(0.6))));
  const ceiling = mix(
    mix(vec3(0.5, 0.51, 0.53), vec3(0.36, 0.37, 0.39), grid),
    vec3(1.0),
    lamp,
  );
  const tile = step(0.985, fract(u.div(3))).max(step(0.985, fract(v.div(3))));
  const floorColour = mix(vec3(0.44, 0.45, 0.47), vec3(0.3, 0.31, 0.33), tile);
  const isBack = kindOf(kind, 1);
  const isCeiling = kindOf(kind, 3);
  const isFloor = step(3.5, kind);
  material.colorNode = art
    .mul(isBack)
    .add(ceiling.mul(isCeiling))
    .add(floorColour.mul(isFloor));
  material.roughnessNode = mix(float(0.62), float(0.22), isFloor);
  material.emissiveNode = art
    .mul(isBack.mul(0.42))
    .add(ceiling.mul(lamp).mul(isCeiling).mul(1.6))
    .add(ceiling.mul(isCeiling).mul(0.2))
    .add(floorColour.mul(isFloor).mul(0.16))
    .mul(cityGlow)
    .add(ceiling.mul(lamp).mul(isCeiling).mul(daylightLamps))
    .add(art.mul(isBack).mul(daylightWalls));
  return material;
}

export function hallMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  const s = uv().x;
  const h = uv().y;
  const lounges = gallery({
    s,
    h,
    storey: float(floorHeight),
    mullion: float(mullion),
    unit: 5,
    low: 0.02,
    high: 0.875,
    glass: [0.022, 0.027, 0.036],
    frame: [0.12, 0.125, 0.135],
    band: [0.72, 0.73, 0.735],
    warmth: 0.62,
    lit: 0.72,
  });
  const top = step(garageTop - 0.1, h);
  const foot = panelled(vec2(s, h), 2.4, 2.1);
  material.colorNode = mix(
    vec3(0.27, 0.275, 0.285).mul(foot.tone),
    lounges.colour,
    top,
  );
  material.roughnessNode = mix(float(0.62), lounges.rough, top);
  material.normalNode = lounges.normal;
  material.emissiveNode = lounges.light
    .mul(hallLevel)
    .add(vec3(0.85, 0.86, 0.88).mul(lounges.band).mul(hallBand))
    .mul(top)
    .mul(cityGlow);
  return material;
}

export function lightStripMaterial(): THREE.MeshBasicNodeMaterial {
  return stripLamps({ pitch: 2.44, share: 0.95, peak: 9, unlit: 0.4 });
}
