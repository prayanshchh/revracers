import {
  chance,
  finishKind,
  member,
  plate,
  round,
  seedAt,
  type Site,
  type Tag,
  tube,
} from "./stand-members.ts";
import { Builder, type Part } from "./training-layout.ts";

export type LampSite = Site | "gulf";

export interface LampKit {
  site: Site;
  sodium: boolean;
  steel: Builder;
  footing: Builder;
  lens: Builder;
}

interface PostPlan {
  foot: [number, number];
  tips: [number, number][];
  base: number;
  height: number;
  girth?: number;
  head?: number;
  steady?: boolean;
}

const compartment = 1.3;
const armRise = 0.55;
const headHalf = 0.31;
const headSide = 0.12;
const darkShare = 0.022;

export function lampKit(site: LampSite): LampKit {
  const sodium = site === "gulf";
  return {
    site: sodium ? "sand" : site,
    sodium,
    steel: new Builder(3),
    footing: new Builder(3),
    lens: new Builder(2),
  };
}

function arm(
  kit: LampKit,
  from: number[],
  tip: number[],
  tag: Tag,
): [number, number] {
  const [x = 0, y = 0, z = 0] = from;
  const [tx = 0, ty = 0, tz = 0] = tip;
  const reach = Math.hypot(tx - x, tz - z);
  const along: [number, number] = [(tx - x) / reach, (tz - z) / reach];
  const at = (share: number) => {
    const lift = Math.sin(share * Math.PI * 0.5);
    return [x + (tx - x) * share, y + (ty - y) * lift, z + (tz - z) * share];
  };
  const stops = [0, 0.22, 0.5, 1];
  for (let i = 0; i + 1 < stops.length; i++)
    member(
      kit.steel,
      at(stops[i] ?? 0),
      at(stops[i + 1] ?? 1),
      round(0.03, 6),
      {
        ...tag,
        kind: finishKind.fitting,
      },
    );
  return along;
}

function luminaire(
  kit: LampKit,
  tip: number[],
  [dx, dz]: [number, number],
  seed: number,
  dark: boolean,
  size: number,
): void {
  const [x = 0, y = 0, z = 0] = tip;
  const roll = (chance(seed * 3.1) - 0.5) * 0.05;
  const tag = {
    site: kit.site,
    seed: 0.1 + 0.8 * chance(seed * 5.7),
    kind: finishKind.fitting,
  };
  const [headLong, headWide] = [headHalf * size, headSide * size];
  const spot = (out: number, lift: number) => [
    x + dx * out,
    y + lift * size + out * roll,
    z + dz * out,
  ];
  const lateral = [-dz, 0, dx];
  member(
    kit.steel,
    spot(-headLong - 0.06, 0.005),
    spot(headLong * 0.5, 0.02),
    tube(headWide * 1.5, 0.1 * size),
    tag,
    [0, 1, 0],
    1.25,
  );
  member(
    kit.steel,
    spot(headLong * 0.5, 0.02),
    spot(headLong + 0.04, 0.005),
    tube(headWide * 1.88, 0.125 * size),
    tag,
    [0, 1, 0],
    0.45,
  );
  member(kit.steel, spot(-0.02, 0.06), spot(-0.02, 0.13), round(0.035, 6), tag);
  const first = kit.lens.count;
  const level = dark ? 0 : 0.72 + 0.42 * chance(seed * 7.9);
  const warmth =
    chance(seed * 11.3) * (kit.sodium ? 0.4 : 1) + (kit.sodium ? 1.6 : 0);
  for (const [out, side] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const at = spot(out * headLong * 0.72, -0.052);
    kit.lens.vertex(
      at.map((v, i) => v + (lateral[i] ?? 0) * side * headWide * 0.8),
      [0, -1, 0],
      [
        [(out + 1) / 2, (side + 1) / 2],
        [level, warmth],
      ],
    );
  }
  kit.lens.quad(first, first + 1, first + 2, first + 3);
}

export function lampPost(kit: LampKit, plan: PostPlan): boolean {
  const {
    foot: [x, z],
    tips,
    base,
    height,
    girth = 1,
  } = plan;
  const seed = seedAt([x, 0, z]);
  const roll = (salt: number) => chance(seed * 41.3 + salt * 2.17);
  const tag: Tag = { site: kit.site, seed, kind: finishKind.section };
  const turn = roll(1) * Math.PI * 2;
  const lean = 0.011 * roll(2) ** 2 * height;
  const at = (lift: number, out = 0, side = 0) => [
    x + Math.cos(turn) * out - Math.sin(turn) * side + (lean * lift) / height,
    base + lift,
    z + Math.sin(turn) * out + Math.cos(turn) * side,
  ];
  const axes = {
    along: [Math.cos(turn), 0, Math.sin(turn)],
    out: [-Math.sin(turn), 0, Math.cos(turn)],
  };
  const bolt = 0.125 * girth;
  const wide = (0.27 + 0.05 * roll(3)) * girth;
  plate(kit.footing, at(-0.02), [wide, 0.075, wide * 1.04], axes, {
    ...tag,
    kind: finishKind.concrete,
  });
  plate(kit.steel, at(0.067), [0.165 * girth, 0.011, 0.165 * girth], axes, {
    ...tag,
    kind: finishKind.plate,
  });
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    member(
      kit.steel,
      at(0.07, a * bolt, b * bolt),
      at(0.125 + 0.03 * roll(a + b * 3), a * bolt, b * bolt),
      round(0.017, 5),
      { ...tag, kind: finishKind.plate },
    );
  member(kit.steel, at(0.06), at(compartment), round(0.088 * girth, 10), tag);
  member(
    kit.steel,
    at(compartment),
    at(compartment + 0.07),
    round(0.088 * girth, 10),
    tag,
    undefined,
    0.76,
  );
  const top = height - (tips.length > 0 ? armRise : 0);
  member(
    kit.steel,
    at(compartment + 0.06),
    at(top + 0.05),
    round(0.067 * girth, 10),
    { ...tag, seed: 0.05 + 0.9 * roll(6) },
    undefined,
    0.62,
  );
  plate(kit.steel, at(0.62, 0.086 * girth), [0.011, 0.24, 0.05], axes, {
    ...tag,
    kind: finishKind.fitting,
  });
  if (roll(4) < 0.55)
    plate(
      kit.steel,
      at(1.9 + 0.3 * roll(5), 0.063 * girth),
      [0.006, 0.1, 0.07],
      axes,
      {
        ...tag,
        kind: finishKind.painted,
      },
    );
  const dark = !plan.steady && roll(7) < darkShare;
  tips.forEach(([tx, tz], i) => {
    const tip = [tx, base + height - 0.06, tz];
    const along = arm(kit, at(top), tip, tag);
    luminaire(kit, tip, along, seed + i * 0.31, dark, plan.head ?? 1);
  });
  return !dark;
}

export function wallLamp(
  kit: LampKit,
  at: number[],
  [dx, dz]: [number, number],
): void {
  const [x = 0, y = 0, z = 0] = at;
  const seed = seedAt(at);
  const roll = (salt: number) => chance(seed * 37.7 + salt * 1.93);
  const nod = 0.02 * roll(1);
  const spot = (out: number, lift: number, side = 0) => [
    x + dx * out - dz * side,
    y + lift,
    z + dz * out + dx * side,
  ];
  const axes = { along: [-dz, 0, dx], out: [dx, 0, dz] };
  const tag: Tag = { site: kit.site, seed, kind: finishKind.fitting };
  plate(kit.steel, spot(0.02, 0.02), [0.15, 0.12, 0.02], axes, tag);
  member(
    kit.steel,
    spot(0.03, 0.05),
    spot(0.25, -0.035 - nod),
    tube(0.27, 0.14),
    tag,
    [0, 1, 0],
    0.86,
  );
  member(
    kit.steel,
    spot(0.02, 0.12, 0.05),
    spot(0.02, 0.35 + 0.5 * roll(2), 0.05),
    round(0.012, 5),
    tag,
  );
  const dark = roll(3) < darkShare;
  const level = dark ? 0 : 0.6 + 0.5 * roll(4);
  const warmth = kit.sodium ? 1.6 + 0.4 * roll(5) : roll(5);
  const first = kit.lens.count;
  for (const [out, side] of [
    [0, -1],
    [1, -1],
    [1, 1],
    [0, 1],
  ] as const)
    kit.lens.vertex(
      spot(0.05 + 0.18 * out, -0.032 - 0.075 * out - nod * out, side * 0.105),
      [0, -1, 0],
      [
        [out, (side + 1) / 2],
        [level, warmth],
      ],
    );
  kit.lens.quad(first, first + 1, first + 2, first + 3);
}

export function lampParts(
  kit: LampKit,
  name: string,
  lens = "track lamp lens",
): Part[] {
  return [
    kit.steel.part(`${name} posts`, "track stand steelwork"),
    kit.footing.part(`${name} footings`, "track stand pads"),
    kit.lens.part(`${name}s`, lens),
  ].filter(({ index }) => index.length > 0);
}
