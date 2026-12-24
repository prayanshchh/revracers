import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  fwidth,
  vec2,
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
import { screenBump } from "./track-surface.ts";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { pitGroundMaterials } from "./oasis-pit-ground.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { towerGlow } from "./tower-light.ts";
import type { Colour, Value } from "./finish-coat.ts";
import { printRows, printSheet } from "./oasis-pit-signs.ts";
import {
  agedWall,
  chanceOf,
  dampWall,
  desert,
  seam,
  stainMap,
  type Wall,
  wallPiece,
  wallStains,
} from "./wall-wear.ts";

const look = {
  grain: 0.1,
  paver: 7.07,
  panelAcross: 2.9,
  panelHigh: 1.12,
  glassSky: vec3(0.19, 0.28, 0.34),
  glassGround: vec3(0.16, 0.12, 0.079),
  roomWarm: vec3(0.46, 0.31, 0.18),
  roomCool: vec3(0.23, 0.29, 0.33),
};

function kindIs(value: number) {
  const kind = uv().x;
  return step(value - 0.5, kind).mul(step(kind, value + 0.5));
}

function dressedStone(colour: Colour, wall: Wall, grain: Value) {
  const columns = wall.along
    .div(look.panelAcross)
    .add(wall.seed.mul(4).floor().mul(0.25));
  const rows = positionLocal.y.div(look.panelHigh);
  const cell = rows
    .floor()
    .mul(17.3)
    .add(columns.floor().mul(3.1))
    .add(wall.seed.mul(31));
  const roll = chanceOf(cell, 1.7);
  const width = chanceOf(columns.add(0.5).floor().add(rows.floor()), 4.1);
  const gap = seam(columns, width.mul(0.003).add(0.0018))
    .max(seam(rows, width.mul(0.004).add(0.005)))
    .mul(wall.upright);
  const arris = smoothstep(0.035, 0, wall.below)
    .mul(wall.upright)
    .mul(smoothstep(0.03, 0.004, fwidth(wall.below)));
  const panel = roll
    .sub(0.5)
    .mul(0.115)
    .add(step(0.975, chanceOf(cell, 9.3)).mul(0.09))
    .mul(wall.upright);
  const clean = colour
    .mul(vec3(0.89, 0.705, 0.504))
    .mul(grain.add(panel).add(arris.mul(0.12)).add(1).sub(gap.mul(0.52)));
  return { clean, gap };
}

function paneOf(colour: Colour, wall: Wall, ray: Colour, waver: Value) {
  const height = wall.rise.add(wall.below).max(0.1);
  const part = wall.rise.div(height);
  const habit = chanceOf(wall.seed, 5.3);
  const drop = habit.sub(0.52).max(0).mul(1.7);
  const covered = smoothstep(0, 0.02, drop.sub(part.oneMinus()));
  const slats = seam(wall.rise.div(0.09), float(0.12)).mul(0.2).oneMinus();
  const edge = abs(normalWorld.dot(ray)).oneMinus().pow(3);
  const bent = chanceOf(wall.seed, 3.1).sub(0.5).mul(0.11).add(waver);
  const horizon = smoothstep(-0.12, 0.25, reflectVector.z.add(bent));
  const reflect = mix(look.glassGround, look.glassSky, horizon)
    .mul(edge.mul(0.72).add(0.21))
    .mul(cityGlow.mul(0.86).oneMinus());
  const fabric = mix(
    vec3(0.17, 0.165, 0.15),
    vec3(0.105, 0.11, 0.115),
    chanceOf(wall.seed, 8.9),
  ).mul(slats);
  const power = chanceOf(wall.seed, 7.7).pow(2).mul(1.35).add(0.25);
  const ceiling = smoothstep(0.3, 1, part.add(ray.z.mul(0.32)))
    .mul(2.3)
    .add(0.55);
  const dusty = smoothstep(0.35, 0, wall.rise).mul(0.05);
  return {
    face: mix(colour, fabric, covered)
      .add(reflect.mul(covered.mul(0.4).oneMinus()).mul(0.75))
      .add(vec3(0.6, 0.48, 0.32).mul(dusty)),
    sheen: reflect.mul(0.4),
    light: power.mul(mix(ceiling, float(0.95).mul(slats), covered)),
  };
}

function paint(pavement: THREE.Texture, grass: THREE.Texture) {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glow = uv(2).y;
  const stone = kindIs(1);
  const glass = kindIs(2);
  const metal = kindIs(3);
  const tower = kindIs(4);
  const wall = wallPiece();
  const stains = wallStains(wall);
  const vertical = positionLocal.y;
  const run = positionLocal.z.add(positionLocal.x.mul(0.64));
  const surface = vec2(run, vertical.add(positionLocal.x.mul(0.71)));
  const chip = texture(pavement, surface.mul(0.74));
  const grain = chip.g.sub(0.49).mul(look.grain * 5.2);
  const ray = cameraPosition.sub(positionWorld).normalize();
  const band = sin(run.mul(1.9).add(vertical.mul(0.11)))
    .mul(0.5)
    .add(0.5);
  const { clean, gap } = dressedStone(colour, wall, grain);
  const bare = mix(colour, clean, stone);
  const aged = agedWall(bare, wall, stains, desert);
  const solid = step(uv().x, 1.5)
    .add(metal.add(tower).mul(0.6))
    .mul(step(glow.mul(tower.oneMinus()), 0.6));
  const worn = mix(bare, aged, solid);
  const wear = worn
    .dot(vec3(1))
    .div(bare.dot(vec3(1)).max(0.02))
    .min(1.6);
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
    .mul(brick.sub(0.5).mul(0.46).add(0.82).add(grain))
    .mul(float(1).sub(joint.mul(0.58)));
  const stripe = fract(run.mul(0.327));
  const trim = smoothstep(0.065, 0.045, stripe).mul(0.34);
  const stainBrick = texture(pavement, positionLocal.xz.mul(0.115)).r;
  const walk = paved
    .mul(vec3(0.86, 0.68, 0.48))
    .mul(stainBrick.mul(0.53).add(0.64).sub(trim));
  const base = mix(worn, walk, pavers);
  const foliage = kindIs(6);
  const leafTone = float(0.75).add(grain.mul(5)).add(band.mul(0.35));
  const blades = texture(grass, positionLocal.xz.mul(0.42)).rgb;
  const bark = kindIs(7);
  const lawn = kindIs(8);
  const lozenges = vertical
    .mul(6.2)
    .add(sin(run.mul(29)).mul(0.24))
    .fract();
  const scars = smoothstep(0.69, 0.98, lozenges).mul(
    smoothstep(0.28, 0.02, fwidth(vertical)),
  );
  const leaves = mix(
    base,
    colour.mul(leafTone).mul(blades.g.mul(1.41).add(0.55)),
    foliage,
  );
  const trunk = mix(
    leaves,
    colour.mul(float(0.93).sub(scars.mul(0.53)).add(grain.mul(2.5))),
    bark,
  );
  const matt = mix(
    trunk,
    colour.mul(blades.g.mul(1.58).add(0.48)).mul(band.mul(0.26).add(0.82)),
    lawn,
  );
  const pane = paneOf(colour, wall, ray, stains.blotch.mul(0.12));
  const wetted = dampWall(
    mix(matt, pane.face, glass),
    mix(float(0.82), float(0.19), glass).sub(metal.mul(0.4)),
    stone,
  );
  material.colorNode = wetted.colour;
  const grooves = gap.mul(stone).mul(0.6).add(joint.mul(pavers).mul(0.42));
  material.normalNode = screenBump(
    grain
      .mul(stone.add(pavers))
      .mul(0.1)
      .sub(grooves.mul(0.095))
      .sub(scars.mul(bark).mul(0.12))
      .add(blades.g.mul(lawn.add(foliage)).mul(0.095)),
    1,
  );
  material.roughnessNode = wetted.rough;
  material.metalnessNode = metal.mul(0.55);
  const room = mix(look.roomCool, look.roomWarm, step(0.2, glow));
  const wash = smoothstep(11, 0, wall.rise).mul(0.95).add(0.42);
  material.emissiveNode = colour
    .mul(glow)
    .mul(wear)
    .mul(float(1).sub(glass).sub(tower))
    .add(room.mul(glass).mul(glow).mul(pane.light))
    .add(clean.mul(stone).mul(wear).mul(wash).mul(0.115))
    .add(towerGlow(glow).mul(tower).mul(wear).mul(0.95))
    .mul(cityGlow)
    .add(pane.sheen.mul(glass))
    .add(worn.mul(stone).mul(float(1).sub(cityGlow)).mul(0.059));
  return material;
}

function membrane(pavement: THREE.Texture) {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const under = frontFacing.select(0, 1);
  const panel = fract(uv().x.mul(16));
  const hemline = smoothstep(0.035, 0.006, panel.min(float(1).sub(panel)));
  const hem = smoothstep(0.04, 0.014, uv().y);
  const run = texture(
    stainMap(),
    vec2(uv().x.mul(5).add(0.31), uv().y.oneMinus().mul(0.8)),
  );
  const patch = texture(stainMap(), positionLocal.xz.div(27)).g;
  const gore = chanceOf(uv().x.mul(16).floor(), 2.7);
  const film = smoothstep(0.34, 0.75, patch)
    .mul(0.2)
    .add(smoothstep(0.26, 0, uv().y).mul(patch).mul(0.34))
    .add(smoothstep(0.86, 1, uv().y).mul(0.3))
    .add(run.r.mul(0.42));
  const cloth = mix(
    vec3(0.8, 0.782, 0.725).mul(gore.sub(0.5).mul(0.07).add(1)),
    vec3(0.47, 0.41, 0.32),
    film.min(0.6),
  ).mul(mix(vec3(1), vec3(0.88, 0.83, 0.74), under));
  const fibres = texture(
    pavement,
    positionLocal.xz.add(positionLocal.y.mul(0.2)).mul(0.38),
  ).g.sub(0.5);
  material.normalNode = screenBump(
    fibres.mul(0.008).add(hemline.mul(0.031)),
    1,
  );
  material.colorNode = cloth.mul(
    float(1).add(fibres.mul(0.13)).sub(hemline.mul(0.21)).sub(hem.mul(0.18)),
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
    .mul(light.mul(1.24).add(0.31).add(mastWash.mul(1.73)))
    .mul(float(1).sub(hemline.mul(0.2)))
    .mul(film.mul(0.75).oneMinus())
    .mul(cityGlow)
    .add(cloth.mul(0.075).mul(float(1).sub(cityGlow)));
  return material;
}

function myrtle() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ink = canvas.getContext("2d");
  if (!ink) throw new Error("Shrub canvas unavailable");
  let seed = 792;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 58; i++) {
    const angle = (random() - 0.5) * 1.26;
    const x = 256 + Math.sin(angle) * 374;
    const y = 17 + Math.abs(angle) * 127 + random() * 201;
    ink.strokeStyle = "#554633";
    ink.lineWidth = 3;
    ink.beginPath();
    ink.moveTo(241 + 30 * random(), 510);
    ink.quadraticCurveTo(x, 360, x, y);
    ink.stroke();
    for (let k = 0; k < 26; k++) {
      const scale = random();
      const u = x + (random() - 0.5) * 56 + (256 - x) * scale * scale * 0.76;
      const v = y + scale * (483 - y);
      const hue = 66 + Math.floor(random() * 33);
      const light = Math.round(13 + random() * 22 + (1 - v / 512) * 8);
      ink.fillStyle = `hsl(${String(hue)} 40% ${String(light)}%)`;
      ink.beginPath();
      ink.ellipse(
        u,
        v,
        3.2 + random() * 5,
        8 + random() * 12,
        (random() - 0.5) * 2.9,
        0,
        Math.PI * 2,
      );
      ink.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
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
  const shrub = step(1.5, uv(1).x);
  const leaf = mix(texture(atlas), texture(myrtle()), shrub);
  const tone = mix(
    vec3(0.81, 0.94, 0.8),
    vec3(1.22, 0.87, 0.57),
    uv(1).x.mul(shrub.oneMinus()),
  );
  const colour = leaf.rgb.mul(tone).mul(uv(1).y.mul(0.71).add(0.83));
  const material = new SkyLitMaterial({
    side: THREE.DoubleSide,
    alphaTest: 0.27,
  });
  material.colorNode = colour;
  material.opacityNode = leaf.a;
  material.roughnessNode = float(0.89);
  material.emissiveNode = colour.mul(cityGlow.mul(0.63).add(0.17));
  return material;
}

type PrintWords = (
  words: string,
  x: number,
  y: number,
  width: number,
  font: string,
  fill: string,
) => void;

function board(
  ink: CanvasRenderingContext2D,
  tile: Parameters<typeof printRows>[0],
  aspect: number,
  draw: (width: number) => void,
) {
  const { top, rows } = printRows(tile);
  const width = 256 * aspect;
  ink.save();
  ink.translate(0, top);
  ink.scale(1024 / width, rows);
  draw(width);
  ink.restore();
}

function partnerSize(width: number): number {
  return Math.min(1, width / 908);
}

function partnerBoard(
  ink: CanvasRenderingContext2D,
  text: PrintWords,
  width: number,
  middle: number,
) {
  const size = partnerSize(width);
  ink.fillStyle = "#f0c220";
  ink.fillRect(0, 0, width, 256);
  text(
    "REVRACERS",
    width / 2,
    middle,
    width,
    `900 italic ${(120 * size).toFixed(1)}px sans-serif`,
    "#a92d26",
  );
}

function eventBoard(
  ink: CanvasRenderingContext2D,
  text: PrintWords,
  width: number,
) {
  const size = Math.min(1, width / 860);
  const words = (width - 214 * size) / 2;
  ink.fillStyle = "#142538";
  ink.fillRect(0, 0, width, 256);
  ink.fillStyle = "#115164";
  ink.beginPath();
  ink.moveTo(width - 262 * size, 0);
  ink.lineTo(width, 0);
  ink.lineTo(width, 256);
  ink.lineTo(width - 356 * size, 256);
  ink.fill();
  text(
    "BAHRAIN",
    words,
    128 - 25 * size,
    614,
    `800 ${(85 * size).toFixed(1)}px sans-serif`,
    "#f5eddd",
  );
  text(
    "C I R C U I T",
    words,
    128 + 45 * size,
    480,
    `700 ${(32 * size).toFixed(1)}px sans-serif`,
    "#7ce0e5",
  );
  ink.strokeStyle = "#82d6da";
  ink.lineWidth = 8 * size;
  ink.beginPath();
  ink.ellipse(
    width - 174 * size,
    128,
    103 * size,
    49 * size,
    -0.7,
    0,
    Math.PI * 2,
  );
  ink.stroke();
}

function laneGraphics(ink: CanvasRenderingContext2D, text: PrintWords) {
  for (const [y, paint] of [
    [1024, "#1e7fb7"],
    [1280, "#208763"],
  ] as const) {
    ink.fillStyle = "#e3e5df";
    ink.fillRect(0, y, 1024, 256);
    ink.fillStyle = paint;
    ink.fillRect(0, y + 8, 1024, 240);
    text(
      "REVRACERS",
      512,
      y + 129,
      876,
      "800 italic 130px sans-serif",
      "#f7f7ef",
    );
    for (let k = 0; k < 34; k++) {
      const start = (k * 119) % 1024;
      ink.fillStyle =
        k % 3 === 0 ? "rgba(12,25,32,0.07)" : "rgba(205,199,184,0.055)";
      ink.fillRect(
        start - 34,
        y + 9 + ((k * 83) % 235),
        32 + k * 2.8,
        1 + (k % 3),
      );
    }
  }
}

function clockGraphics(ink: CanvasRenderingContext2D, text: PrintWords) {
  const middle = 512;
  const clockY = 1624;
  ink.fillStyle = "#17463c";
  ink.fillRect(0, 1536, 1024, 256);
  for (const x of [236, 788])
    text("REVRACERS", x, 1628, 400, "800 66px sans-serif", "#edcd55");
  ink.fillStyle = "#c0ab5b";
  ink.beginPath();
  ink.arc(middle, clockY, 74, 0, 2 * Math.PI);
  ink.fill();
  ink.fillStyle = "#d9e4e6";
  ink.beginPath();
  ink.arc(middle, clockY, 66, 0, 2 * Math.PI);
  ink.fill();
  const mark = (angle: number, start: number, end: number, width: number) => {
    ink.lineWidth = width;
    ink.beginPath();
    ink.moveTo(
      middle + Math.cos(angle) * start,
      clockY + Math.sin(angle) * start,
    );
    ink.lineTo(middle + Math.cos(angle) * end, clockY + Math.sin(angle) * end);
    ink.stroke();
  };
  ink.strokeStyle = "#2e484c";
  for (let i = 0; i < 12; i++)
    mark((i * Math.PI) / 6, i % 3 === 0 ? 47 : 53, 60, 2.5);
  mark(-0.73, 0, 47, 5);
  mark(-2.5, 0, 34, 7);
  ink.fillStyle = "#15252b";
  ink.fillRect(36, 1710, 952, 64);
  text("BAHRAIN", 257, 1742, 370, "800 37px sans-serif", "#f0ece1");
  text("PIT LANE", 759, 1742, 350, "800 37px sans-serif", "#83dfa3");
}

function speedGraphics(ink: CanvasRenderingContext2D, text: PrintWords) {
  for (let cell = 0; cell < 4; cell++) {
    const x = 128 + cell * 256;
    ink.fillStyle = cell < 2 ? "#e9eee9" : "#1f5e60";
    ink.fillRect(x - 128, 1792, 256, 256);
    if (cell < 2) {
      ink.strokeStyle = cell === 0 ? "#a61d25" : "#596468";
      ink.lineWidth = 19;
      ink.beginPath();
      ink.arc(x, 1920, 98, 0, 2 * Math.PI);
      ink.stroke();
      text("80", x, 1928, 145, "900 105px sans-serif", "#171f23");
      if (cell === 1) {
        ink.strokeStyle = "#353c3e";
        ink.lineWidth = 11;
        for (const offset of [-15, 0, 15]) {
          ink.beginPath();
          ink.moveTo(x - 68, 1981 + offset);
          ink.lineTo(x + 68, 1859 + offset);
          ink.stroke();
        }
      }
    } else {
      text("PIT", x, 1875, 167, "800 76px sans-serif", "#f1f4ea");
      text(
        cell === 2 ? "↙" : "↘",
        x,
        1975,
        184,
        "800 116px sans-serif",
        "#f1f4ea",
      );
    }
  }
}

function dataScreens(ink: CanvasRenderingContext2D, text: PrintWords) {
  text(
    "SECTOR    /    BEST             GAP              LAP",
    316,
    837,
    544,
    "700 26px monospace",
    "#8caebc",
  );
  for (let i = 0; i < 5; i++) {
    const y = 850 + i * 32;
    ink.fillStyle = i % 2 ? "#1b2e47" : "#26354a";
    ink.fillRect(20, y, 603, 31);
    ink.fillStyle =
      ["#e98439", "#34c8b7", "#c490ef", "#deb247", "#7ea3df"][i] ?? "#6da0d0";
    ink.fillRect(20, y, 11, 31);
    text(
      [
        "01   28.124   +0.04    1:30.141",
        "02   29.452   +0.16    1:30.256",
        "03   28.904   +0.53    1:30.622",
        "04   29.048   +0.85    1:30.941",
        "05   28.811   +0.91    1:31.003",
      ][i] ?? "",
      330,
      y + 16,
      553,
      "700 24px monospace",
      "#e5e9e4",
    );
  }
  for (let i = 0; i < 3; i++) {
    ink.strokeStyle = ["#eada73", "#70ddc3", "#f3839a"][i] ?? "white";
    ink.lineWidth = 4;
    ink.beginPath();
    for (let k = 0; k < 100; k++)
      ink.lineTo(
        652 + k * 3.48,
        847 +
          i * 58 +
          Math.cos(k * 0.32 + i) * 11 +
          Math.sin(k * 0.83) * 5 +
          (k % 22),
      );
    ink.stroke();
  }
}

function pitPrintedArt() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = printSheet;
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
  board(ink, "fascia", 5.1, (width) => {
    partnerBoard(ink, text, width, 128);
    ink.fillStyle = "#ffd941";
    ink.fillRect(0, 5, width, 7);
    ink.fillStyle = "#d49e16";
    ink.fillRect(0, 247, width, 5);
  });
  for (const [tile, aspect] of [
    ["standPartner", 6.65],
    ["corePartner", 0.95],
  ] as const)
    board(ink, tile, aspect, (width) => {
      const size = partnerSize(width);
      partnerBoard(ink, text, width, 128 - 24 * size);
      text(
        "MOTORSPORT",
        width / 2,
        128 + 60 * size,
        width,
        `700 ${(32 * size).toFixed(1)}px sans-serif`,
        "#91322a",
      );
    });
  for (const [tile, aspect] of [
    ["event", 4],
    ["standEvent", 6.65],
    ["coreEvent", 2.09],
  ] as const)
    board(ink, tile, aspect, (width) => {
      eventBoard(ink, text, width);
    });

  ink.fillStyle = "#152935";
  ink.fillRect(0, 768, 1024, 256);
  ink.fillStyle = "#147892";
  ink.fillRect(0, 768, 1024, 45);
  text("BAHRAIN CIRCUIT", 512, 792, 936, "800 31px sans-serif", "#ebf7fa");
  dataScreens(ink, text);

  laneGraphics(ink, text);
  clockGraphics(ink, text);
  speedGraphics(ink, text);

  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const print = texture(atlas);
  const material = new SkyLitMaterial({ name: "track oasis pit print" });
  const paving = step(1 - printRows("clock").top / printSheet, uv().y).mul(
    step(uv().y, 1 - printRows("laneBlue").top / printSheet),
  );
  material.colorNode = print.rgb.mul(0.89);
  material.emissiveNode = print.rgb
    .mul(mix(0.23, 0.62, cityGlow))
    .mul(mix(1, 0.25, paving));
  material.roughnessNode = mix(0.69, 0.86, paving);
  return material;
}

export function garageWear(
  material: THREE.Material,
  pavement: THREE.Texture,
  bay: number,
) {
  if (
    !(material instanceof THREE.MeshStandardNodeMaterial) ||
    !material.colorNode
  )
    return;
  const floor = step(3.5, uv(2).y);
  const p = uv();
  const mark = texture(
    pavement,
    vec2(p.x.mul(0.92), p.y.mul(0.16).add(positionLocal.z.mul(0.33))),
  );
  const bend = sin(positionLocal.z.mul(0.19)).mul(p.y.sub(6).mul(0.036));
  const tracks = p.x
    .sub(bay / 2 - 1.1)
    .add(bend)
    .abs()
    .sub(0.83)
    .abs();
  const smudge = smoothstep(0.31, 0.08, tracks)
    .mul(smoothstep(8.4, 4.4, p.y))
    .mul(mark.g.add(0.14));
  const stain = smudge.mul(0.43).add(mark.b.mul(0.27)).mul(floor);
  const team = vec3(uv(1).x, uv(1).y, uv(2).x);
  const lane = p.x.sub(bay / 2 - 1.1).abs();
  const edge = smoothstep(1.9, 2.05, lane).mul(smoothstep(3.41, 3.23, lane));
  const arrow = fract(p.y.mul(0.75).add(lane.mul(0.84)));
  const stripe = smoothstep(0.71, 0.76, arrow)
    .mul(edge)
    .mul(0.71)
    .add(edge.mul(0.28))
    .mul(floor);
  material.colorNode = mix(
    material.colorNode as THREE.Node<"vec3">,
    team,
    stripe,
  ).mul(float(1).sub(stain));
  material.roughnessNode = mix(float(0.62), float(0.2).add(stain), floor);
  material.normalNode = screenBump(mark.g.mul(floor).mul(0.012), 1);
}
export function oasisPitMaterials(look: OasisLook): AreaMaterials {
  const { maps } = look;
  return {
    ...pitGroundMaterials(look),
    special: {
      "track oasis pit paint": paint(maps.pavement, maps.grass),
      "track oasis pit membrane": membrane(maps.pavement),
      "track oasis pit leaves": palmLeaves(),
      "track oasis pit print": pitPrintedArt(),
    },
  };
}
