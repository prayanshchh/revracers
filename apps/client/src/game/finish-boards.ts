import type * as THREE from "three/webgpu";
import {
  exp,
  float,
  floor,
  fract,
  fwidth,
  cameraViewMatrix,
  materialColor,
  mix,
  mx_noise_float,
  normalLocal,
  normalView,
  length,
  positionView,
  sin,
  smoothstep,
  step,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  type Coat,
  type Surface,
  type Value,
  emission,
} from "./finish-coat.ts";
import layout from "../../../../content/tracks/pearl-oasis/textures/boards/boards.json";
import { jointShift, printLong, sheetWaves, tieGap } from "./hung-print.ts";
import { smearedWidth } from "./nearby-blur.ts";
import { tyreSmear } from "./finish-smear.ts";
import { cityGlow } from "./street-city.ts";
import { signAspect, signV } from "./stand-signs.ts";
import { screenBump } from "./track-surface.ts";
import { realBoards } from "./trackside-boards.ts";
import { type Atlas, wrapAspect, wraps } from "./trackside-plan.ts";

interface Climate {
  dust: [number, number, number];
  foot: number;
  slack: number;
  calm?: boolean;
  damp?: number;
}

interface Sheet extends Atlas {
  printed?: number;
  framed?: boolean;
  bolted?: boolean;
}

interface Print {
  along: Value;
  rise: Value;
  row: Value;
  single: Value;
  drawn: Value;
}

const sheetsPerPrint = 2;
const printTall = 1.1;
const sheetLong = printLong / sheetsPerPrint;

const climates: Record<string, Climate> = {
  "track real boards": {
    dust: [0.4, 0.33, 0.23],
    foot: 0.5,
    slack: 0.9,
    calm: true,
  },
  "track wall boards": {
    dust: [0.4, 0.33, 0.23],
    foot: 0.35,
    slack: 0.8,
    calm: true,
  },
  "track barrier print": { dust: [0.13, 0.125, 0.12], foot: 1, slack: 1 },
  "track wall wraps": { dust: [0.13, 0.125, 0.12], foot: 0.35, slack: 1 },
  "dune wall wraps": { dust: [0.46, 0.33, 0.2], foot: 0.95, slack: 1 },
  "track oasis boards": {
    dust: [0.5, 0.4, 0.28],
    foot: 0.95,
    slack: 0.7,
    calm: true,
  },
  "track oasis pit print": {
    dust: [0.5, 0.4, 0.28],
    foot: 0.4,
    slack: 0.7,
    calm: true,
  },
  "track stand signs": { dust: [0.4, 0.33, 0.23], foot: 0.35, slack: 0.5 },
  "monza wall wraps": {
    dust: [0.085, 0.1, 0.066],
    foot: 0.9,
    slack: 1,
    damp: 0.22,
  },
};
const plainClimate: Climate = {
  dust: [0.2, 0.18, 0.15],
  foot: 0.5,
  slack: 0.6,
};

const oasisBoards: Sheet = {
  row: (name) => Math.max(0, layout.rows.indexOf(name)),
  v: (row, rise) =>
    (row * layout.row + layout.gutter + (1 - rise) * (layout.panel[1] ?? 256)) /
    layout.height,
  aspect: wrapAspect,
  framed: true,
};

const paintedBolts: Sheet = { ...realBoards, bolted: true };

const pitPrint: Sheet = {
  row: () => 1,
  v: (row, rise) => 1 - ((row + 1) * 256 - 2 - rise * 252) / 2048,
  aspect: wrapAspect,
  printed: -5.5,
};

const standNames: Sheet = { row: () => -9, v: signV, aspect: signAspect };

function atlasOf(name: string): Sheet {
  if (/real|aged boards/.test(name)) return paintedBolts;
  if (name.endsWith("pit print")) return pitPrint;
  if (name.endsWith("stand signs")) return standNames;
  return name.includes("oasis") ? oasisBoards : wraps;
}

function roll(cell: Value, salt: number): Value {
  return fract(sin(cell.mul(12.9898).add(salt * 78.233)).mul(43758.5453));
}

function printOf(atlas: Sheet): Print {
  const period = atlas.v(1, 1) - atlas.v(0, 1);
  const [foot = 0, top = 0] = [0, 1].map((rise) => {
    const at = atlas.v(0, rise) / period;
    return at - Math.floor(at);
  });
  const v = uv().y.div(period);
  const row = floor(v);
  return {
    along: uv().x.mul(printLong),
    rise: float(foot)
      .sub(v.sub(row))
      .div(foot - top)
      .clamp(0, 1),
    row,
    single: step(row.sub(atlas.row("distance")).abs(), 0.5),
    drawn: step(1e-7, fwidth(uv().x).add(fwidth(uv().y)))
      .mul(step(normalLocal.y.abs(), 0.7))
      .mul(step(row, atlas.printed ?? 1e6)),
  };
}

function wave(n: Value, kind: keyof typeof sheetWaves): Value {
  const [rate, start] = sheetWaves[kind];
  return sin(n.mul(rate).add(start)).mul(0.5).add(0.5);
}

function sheets({ along, row, single }: Print, { framed, bolted }: Sheet) {
  const long = bolted ? printLong / 4 : framed ? printLong : sheetLong;
  const across = along.div(long);
  const near = floor(across.add(0.5));
  const shift = wave(near, "shift")
    .sub(0.5)
    .mul(framed || bolted ? 0 : jointShift);
  const offset = across.sub(near).sub(shift);
  const order = near.sub(step(offset, 0));
  const id = order.add(row.mul(31));
  const pixel = smearedWidth(along);
  const distance = offset.abs().mul(long);
  const seen = single
    .oneMinus()
    .mul(smoothstep(0.09, 0.015, pixel))
    .mul(bolted ? 0 : 1);
  const gap = smoothstep(pixel.mul(0.8).add(0.006), 0, distance).mul(seen);
  const lap = smoothstep(0.05, 0.008, offset.mul(long))
    .mul(step(0, offset))
    .mul(seen);
  const inward = offset.mul(long);
  const peel = roll(id, 16).sub(0.86).max(0).mul(0.75);
  return { order, id, gap, lap, pixel, seen, inward, peel };
}

function ties(along: Value, up: Value, tall: number) {
  const across = along.div(tieGap);
  const id = floor(across);
  const x = across.sub(id).sub(wave(id, "tie").mul(0.3).add(0.35)).mul(tieGap);
  const upper = step(tall / 2, up);
  const inset = mix(up, float(tall).sub(up), upper);
  return { id, x, up, upper, inset };
}

function ridge(across: Value, wide: Value): Value {
  const t = across.div(wide);
  return exp(t.mul(t).negate());
}

function creases(
  { x, up, upper, inset, id }: ReturnType<typeof ties>,
  along: Value,
  sheet: Value,
  pixel: Value,
  eager: Value,
): Value {
  const slant = roll(sheet, 17).sub(0.5).mul(2.6);
  const lean = along.add(up.mul(slant));
  const broad = mx_noise_float(
    vec2(lean.mul(1.1), up.mul(0.8).add(sheet.mul(3.7))),
  );
  const pull = mx_noise_float(
    vec2(lean.mul(3.1).add(broad.mul(1.4)), up.mul(0.75).sub(along.mul(0.35))),
  );
  const fold = ridge(pull, pixel.mul(8).max(0.11)).mul(
    smoothstep(-0.12, 0.3, broad),
  );
  const fan = inset.add(0.07).div(2.3);
  const spokes = mx_noise_float(
    vec2(x.div(fan), id.mul(5.3).add(upper.mul(2.9))),
  ).mul(smoothstep(0.24, 0.07, pixel.div(fan)));
  const strained = smoothstep(0.6, 1, roll(id.add(upper.mul(57)), 12));
  const held = smoothstep(0.42, 0.03, vec2(x, inset).length()).mul(
    mix(strained, float(1), eager),
  );
  const puckers = mx_noise_float(
    vec2(along.mul(7.5), up.mul(1.6).add(upper.mul(5.1))),
  ).mul(exp(inset.div(-0.13)));
  const fine = smoothstep(0.07, 0.012, pixel);
  const taut = mx_noise_float(
    vec2(along.mul(0.42), up.mul(6.5).add(sheet.mul(2.3))),
  );
  const broken = mx_noise_float(vec2(along.mul(1.9), up.mul(3).add(sheet)));
  const stretch = ridge(taut, pixel.mul(18).max(0.11)).mul(
    smoothstep(-0.05, 0.25, broken),
  );
  return broad
    .mul(0.011)
    .add(fold.mul(0.0075).mul(smoothstep(0.08, 0.02, pixel)))
    .add(stretch.mul(0.0035).mul(smoothstep(0.026, 0.008, pixel)))
    .add(spokes.mul(held).mul(0.02).mul(fine))
    .add(
      puckers
        .mul(0.009)
        .mul(fine)
        .mul(smoothstep(-0.1, 0.35, broad)),
    )
    .mul(smoothstep(0.4, 0.05, pixel));
}

function fixings(
  { id, x, inset, upper }: ReturnType<typeof ties>,
  pixel: Value,
) {
  const present = step(0.22, roll(id, 6));
  const drop = inset.sub(roll(id, 5).mul(0.02).add(0.05));
  const head = smoothstep(pixel.add(0.011), 0.006, vec2(x, drop).length())
    .mul(smoothstep(0.02, 0.006, pixel))
    .mul(present);
  const width = roll(id, 8).mul(0.014).add(0.008);
  const reach = roll(id, 9).mul(0.3).add(0.1);
  const run = smoothstep(width.add(pixel), 0, x.abs())
    .mul(exp(drop.negate().div(reach)))
    .mul(step(0, drop))
    .mul(upper)
    .mul(smoothstep(0.05, 0.01, pixel))
    .mul(present)
    .mul(roll(id, 10));
  return { head, run };
}

function scuffs({ along, rise }: Print, sheet: Value, grit: Value) {
  const at = fract(along.div(sheetLong)).sub(0.5);
  const streak = (salt: number, level: number, odds: number) => {
    const height = roll(sheet, salt).mul(0.09).add(level);
    const lean = roll(sheet, salt + 1)
      .sub(0.5)
      .mul(0.05);
    const off = rise.sub(height).sub(at.mul(lean)).add(grit.mul(0.01)).abs();
    const width = roll(sheet, salt + 2)
      .mul(0.014)
      .add(0.007);
    const middle = roll(sheet, salt + 3)
      .sub(0.5)
      .mul(0.7);
    const reach = roll(sheet, salt + 4)
      .mul(0.24)
      .add(0.08);
    return smoothstep(width, width.mul(0.25), off)
      .mul(smoothstep(reach, reach.mul(0.3), at.sub(middle).abs()))
      .mul(step(1 - odds, roll(sheet, salt + 5)));
  };
  return streak(20, 0.28, 0.5)
    .add(streak(30, 0.33, 0.35).mul(0.7))
    .add(streak(40, 0.12, 0.4).mul(0.8))
    .mul(smoothstep(-0.45, 0.1, grit))
    .clamp(0, 1);
}

const hung = { footing: 1, dripping: 0.42, matte: 0.6, chalky: 0 };
const permanent = { footing: 0.45, dripping: 0.5, matte: 0.84, chalky: 0.06 };

function traitsOf(name: string) {
  const atlas = atlasOf(name);
  const aged = /aged|stand signs/.test(name);
  return {
    ...(climates[name.replace("aged", "wall")] ?? plainClimate),
    ...(aged ? permanent : hung),
    atlas,
    aged,
    screws: atlas.bolted ? 0 : 1,
  };
}

function litFold(height: Value, strength: number) {
  const scale = float(1).div(length(positionView.fwidth()).max(0.002));
  const bent = screenBump(height.mul(scale), strength);
  const above = cameraViewMatrix.mul(vec4(0.3, 0.9, 0.3, 0)).xyz;
  return { bent, light: bent.sub(normalView).dot(above).clamp(-0.35, 0.6) };
}

export function hungSheet(along: Value, up: Value, tall: number, loose: Value) {
  const pixel = fwidth(along).max(fwidth(up));
  const sheet = floor(along.div(sheetLong / 2));
  const tied = ties(along, up, tall);
  const height = creases(tied, along, sheet, pixel, float(0.5)).mul(loose);
  const { run } = fixings(tied, pixel);
  const { bent, light } = litFold(height, 1.5);
  const soil = smoothstep(0.001, -0.007, height)
    .mul(0.14)
    .add(smoothstep(0.22, 0, up).mul(loose.mul(0.2).add(0.1)));
  const tone = roll(sheet, 7).sub(0.5).mul(0.12).add(1).sub(run.mul(0.4));
  return { bent, light, soil, tone };
}

const nearWalls = /(?:real|oasis) boards|wall wraps|barrier print/;

export function hoarding(m: Surface, { plane, grit, run, graze }: Coat) {
  const {
    dust,
    foot,
    slack,
    calm,
    damp = 0,
    atlas,
    aged,
    screws,
    footing,
    dripping,
    matte,
    chalky,
  } = traitsOf(m.name);
  const print = printOf(atlas);
  const { along, rise, drawn } = print;
  const { order, id, gap, lap, pixel, seen, inward, peel } = sheets(
    print,
    atlas,
  );
  const near = nearWalls.test(m.name) ? uv(1).x : float(0);
  const fresh = step(0.93, roll(id, 2));
  const old = fresh.oneMinus();
  const give = wave(order, "loose");
  const loose = (
    calm ? give.pow(6).mul(0.95).add(0.18) : give.mul(0.9).add(0.35)
  ).mul(slack);
  const tied = ties(along, rise.mul(printTall), printTall);
  const height = creases(
    tied,
    along,
    id,
    pixel.max(fwidth(rise).mul(printTall)),
    calm ? give.pow(6) : float(0.12),
  )
    .mul(loose)
    .mul(drawn);
  const { head, run: drip } = fixings(tied, pixel);
  const corner = smoothstep(
    0.008,
    0,
    inward.add(rise.oneMinus().mul(printTall)).sub(peel),
  )
    .mul(step(0, inward))
    .mul(step(0.001, peel))
    .mul(seen);

  const relief = height
    .sub(gap.mul(0.004))
    .add(head.mul(screws * 0.003))
    .mul(drawn);
  const { bent, light: lit } = litFold(relief, 1.5);
  const light = lit.mul(drawn);

  const ragged = mx_noise_float(vec2(plane.x.mul(1.15), 3.1));
  const reach = ragged.mul(0.14).add(run.mul(0.24)).add(0.24);
  const splash = smoothstep(reach, 0, rise);
  const valley = smoothstep(0.001, -0.007, height);
  const soil = splash
    .mul(splash)
    .mul(foot * footing)
    .mul(grit.mul(1.1).add(0.85))
    .add(valley.mul(foot * 0.16).mul(rise.oneMinus().mul(0.7).add(0.3)))
    .add(run.mul(0.008).add(0.006).max(0))
    .mul(fresh.mul(0.55).oneMinus())
    .clamp(0, 0.8);
  const rubber = aged
    ? float(0)
    : scuffs(print, id, grit)
        .mul(old)
        .mul(near)
        .mul(smoothstep(0.08, 0.015, pixel));
  const hit = nearWalls.test(m.name)
    ? tyreSmear(uv(1).y, rise.mul(printTall)).mul(drawn)
    : float(0);
  const chips = smoothstep(0.33, 0.41, grit)
    .mul(smoothstep(0.55, 0.08, rise))
    .mul(smoothstep(0.02, 0.005, pixel))
    .mul(near.mul(0.6).add(0.4));

  const tone = roll(id, 7)
    .sub(0.5)
    .mul(0.13)
    .add(fresh.mul(0.06))
    .add(run.mul(0.06))
    .add(graze.mul(0.05))
    .add(1)
    .sub(gap.mul(0.3))
    .add(lap.mul(0.05))
    .sub(drip.mul(dripping))
    .sub(rubber.mul(0.62))
    .sub(corner.mul(0.45))
    .sub(splash.mul(damp));
  const wear = mix(float(1), tone, drawn).mul(hit.mul(0.8).oneMinus());
  const veil = soil.max(corner.mul(0.7)).max(chips.mul(0.3)).mul(drawn);
  const glint = light.max(0).mul(veil.oneMinus());
  const dirt = vec3(...dust);
  const base = (m.colorNode ?? materialColor) as THREE.Node<"vec3">;
  const chalk = float(chalky).mul(rise.mul(0.7).add(0.5));
  const ink = mix(base, vec3(base.dot(vec3(0.3, 0.59, 0.11)).add(0.05)), chalk);
  const bolt = head.mul(screws * 0.55).mul(drawn);
  m.colorNode = mix(mix(ink, dirt, veil), vec3(0.42, 0.43, 0.44), bolt)
    .mul(wear)
    .mul(light.mul(0.95).add(1))
    .add(glint.mul(0.04));
  if (m.emissiveNode)
    m.emissiveNode = mix(emission(m), dirt.mul(cityGlow).mul(0.3), veil)
      .mul(wear)
      .mul(light.mul(1.5).add(1))
      .add(glint.mul(cityGlow).mul(0.03));
  m.normalNode = bent;
  m.roughnessNode = run
    .mul(0.2)
    .add(matte)
    .add(veil.mul(0.3))
    .sub(fresh.mul(0.06))
    .clamp(0.3, 0.97);
}
