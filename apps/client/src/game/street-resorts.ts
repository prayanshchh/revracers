import type { Building } from "./street-facades.ts";
import {
  basalt,
  brass,
  facade,
  type Frame,
  honey,
  Ornaments,
  pearl,
  slate,
  type Tint,
} from "./street-ornaments.ts";
import { centroid, cornerOf, ringOf, signedArea } from "./street-shell.ts";

const limestone: Tint = [0.67, 0.42, 0.21];
const copper: Tint = [0.034, 0.16, 0.14];
const pink: Tint = [2.7, 0.021, 0.45];
const violet: Tint = [0.49, 0.08, 2.45];
const azure: Tint = [0.03, 0.42, 2.9];
const cream: Tint = [0.99, 0.78, 0.55];
const tau = Math.PI * 2;

function arches(
  m: Ornaments,
  at: Frame,
  width: number,
  y: number,
  bays: number,
  rise: number,
  depth: number,
) {
  const pitch = width / bays;
  for (let k = 0; k <= bays; k++) {
    const x = pitch * k - width / 2;
    const spring = y + rise - pitch * 0.44;
    m.tube(at(x, y, depth), at(x, spring, depth), 0.62, limestone);
    m.tube(
      at(x, spring - 0.32, depth),
      at(x, spring + 0.06, depth),
      0.9,
      pearl,
    );
    if (k === bays) break;
    m.curve(
      13,
      (t) =>
        at(
          x + pitch * (0.5 - 0.5 * Math.cos(Math.PI * t)),
          spring + 0.44 * pitch * Math.sin(Math.PI * t),
          depth,
        ),
      0.4,
      pearl,
    );
  }
}

function belfry(m: Ornaments, around: Frame, top: number) {
  const radius = Math.SQRT2;
  for (const [y, r, h, next, col] of [
    [-1, 8.4, 1, 9.2, limestone],
    [1, 9.2, 2, 9.2, pearl],
    [11, 9.1, 12, 9.4, pearl],
    [12, 9.4, 13, 8.5, brass],
    [13, 8.3, 18, 8.3, limestone],
    [18, 8.3, 19, 8.75, pearl],
    [19, 8.75, 33, 0, copper],
  ] as const)
    m.tier(
      around,
      top + y,
      r * radius,
      top + h,
      next * radius,
      4,
      col,
      y === 19 ? honey : undefined,
    );
  for (let side = 0; side < 4; side++) {
    const theta = (side * Math.PI) / 2;
    const at: Frame = (u, v, d = 0) =>
      around(
        u * Math.cos(theta) + (8.4 + d) * Math.sin(theta),
        top + v,
        (8.4 + d) * Math.cos(theta) - u * Math.sin(theta),
      );
    m.panel(at, 0, 6.5, 16.6, 9.4, -2.9, basalt);
    arches(m, at, 16.4, 1.9, 5, 9.2, 0.18);
    for (let k = -3; k <= 3; k++) {
      m.panel(at, k * 2.24, -25, 0.28, 47, 0.12, [0.57, 0.15, 0.043]);
      m.panel(at, k * 2.24, 15.5, 0.46, 3.2, 0.06, brass);
    }
    for (let i = 0; i < 18; i++)
      m.panel(at, i * 0.94 - 8, -1.18, 0.45, 0.77, 0.9, honey);
  }
  m.tube(around(0, top + 32), around(0, top + 35), 0.5, honey);
}

function dome(m: Ornaments, at: Frame, y: number, r: number) {
  const shell = (
    h: number,
    w: number,
    nextH: number,
    nextW: number,
    col: Tint,
    ribs?: Tint,
  ) => {
    m.tier(at, y + h * r, w * r, y + nextH * r, nextW * r, 20, col, ribs);
  };
  shell(0, 1, 0.15, 1.06, limestone);
  shell(0.15, 1.06, 0.2, 1.06, pearl);
  shell(0.2, 0.9, 0.82, 0.9, basalt, cream);
  shell(0.82, 1.04, 0.93, 1.03, honey);
  for (let k = 0; k < 7; k++) {
    const a = (k * Math.PI) / 14,
      b = ((k + 1) * Math.PI) / 14;
    shell(
      0.93 + Math.sin(a),
      Math.cos(a),
      0.93 + Math.sin(b),
      Math.cos(b),
      copper,
      brass,
    );
  }
  shell(1.91, 0.18, 2.32, 0.14, pearl);
  shell(2.32, 0.22, 2.63, 0, honey);
}

function pavilion(m: Ornaments, at: Frame, y: number, r: number) {
  m.tier(at, y - 1, r * 1.44, y + 1, r * 1.46, 4, limestone);
  m.tier(at, y + 1, r * 1.46, y + 1.38, r * 1.46, 4, pearl);
  m.tier(at, y + 1.38, r * 1.43, y + r * 1.17, r * 1.05, 4, slate, brass);
  m.tier(at, y + r * 1.17, r * 1.05, y + 1.53 * r, 0, 4, slate, brass);
  m.tube(at(0, y + 1.44 * r), at(0, y + 1.96 * r), 0.28, honey);
}

function pediment(m: Ornaments, at: Frame, y: number, width: number) {
  const edge = width / 2;
  const a = at(-edge, y),
    b = at(edge, y),
    c = at(0, y + width * 0.19);
  m.quad(a, b, c, c, limestone);
  m.tube(a, b, 1.15, cream);
  m.tube(a, c, 0.8, pearl);
  m.tube(b, c, 0.8, pearl);
  m.tube(at(-edge, y - 1.7), at(edge, y - 1.7), 0.42, honey);
  m.curve(
    24,
    (t) => at(1.62 * Math.cos(t * tau), y + 3 + 1.62 * Math.sin(t * tau), 0.17),
    0.37,
    brass,
  );
}

function dormers(m: Ornaments, at: Frame, width: number, building: Building) {
  const { height, style } = building;
  if (style === "chateau" || style === "versailles") {
    m.quad(
      at(-width / 2, height, 0.9),
      at(width / 2, height, 0.9),
      at(width / 2, height + 6, -1.7),
      at(-width / 2, height + 6, -1.7),
      slate,
    );
    m.panel(at, 0, height, width, 0.55, 1.05, honey);
    const n = Math.round(width / 5.8);
    for (let j = 0; j < n; j++) {
      const x = ((j + 0.5) / n - 0.5) * width;
      m.panel(at, x, height + 1.7, 1.67, 3, 0.8, limestone);
      m.panel(at, x, height + 1.5, 1.13, 2.4, 0.86, slate);
      for (const side of [-1, 1])
        m.tube(
          at(x + side, height + 3, 0.89),
          at(x, height + 4.17, 0.89),
          0.25,
          pearl,
        );
    }
    if (width > 16 && width < 26)
      pavilion(m, (u, v, d = 0) => at(u, v, d - 7.6), height, width * 0.43);
  }
}

function arcade(m: Ornaments, at: Frame, width: number, building: Building) {
  const { height, style } = building;
  if (["palazzo", "lagoon", "lake", "forum"].includes(style)) {
    const golden = style === "palazzo" || style === "lake";
    m.panel(at, 0, height - 5, width, 9.6, 0.69, basalt);
    arches(m, at, width, height - 9, Math.round(width / 4.3), 8.3, 1.24);
    for (const h of [height - 9.8, height - 9.1, height - 0.3])
      m.panel(at, 0, h, width, 0.41, 1.32, golden ? honey : pearl);
    if (style === "forum" && width > 55)
      pediment(m, at, height, Math.min(width * 0.82, 56));
    if (["lagoon", "palazzo"].includes(style)) {
      const n = Math.max(1, Math.round(width / 4.1));
      for (let k = 0; k < n; k++)
        m.panel(
          at,
          width * (k / n - 0.5),
          height / 2 + 4,
          0.45,
          height - 27,
          0.57,
          golden ? [0.94, 0.51, 0.22] : cream,
        );
    }
  }
}

function trim(m: Ornaments, at: Frame, width: number, building: Building) {
  const { height, style } = building;
  if (style === "nocturne" || style === "encore" || style === "signature") {
    m.panel(at, 0, height - 2, width, 4.2, 0.13, brass);
    for (let k = 0; k < 4; k++)
      m.panel(at, 0, height - k * 1.12, width, 0.42, 0.24, honey);
  }
  if (style === "plume") {
    for (const x of [-1, 1])
      m.panel(at, x * (width / 2 - 1), height / 2, 2.1, height, 0.31, pink);
  }
}

function fins(m: Ornaments, at: Frame, width: number, building: Building) {
  const { height, style } = building;
  if (
    [
      "link",
      "skyline",
      "horseshoe",
      "aria",
      "terraces",
      "studio",
      "crystal",
      "carnival",
      "island",
    ].includes(style)
  ) {
    const tint =
      style === "island" ? honey : style === "carnival" ? violet : azure;
    const n = Math.ceil(width / 21);
    for (let k = 0; k < n; k++) {
      const h = style === "terraces" ? height * 0.21 : height - 15;
      m.panel(
        at,
        width * (k / n - 0.5),
        height - h / 2,
        0.48,
        h,
        1.38,
        tint,
        k,
      );
    }
  }
}

function roof(m: Ornaments, building: Building) {
  const { base, height, style } = building;
  const ring = ringOf(building.ring);
  const top = base + height;
  const centre = centroid(ring);

  if (style === "cupola") dome(m, facade(centre.x, 0, centre.y, 0), top, 11);
  if (style === "campanile")
    belfry(m, facade(centre.x, 0, centre.y, Math.PI / 2 + 0.154), top);
  const sign = signedArea(ring) > 0 ? 1 : -1;
  ring.forEach((a, i) => {
    const b = cornerOf(ring, i + 1);
    const width = a.distanceTo(b);
    if (width < 3) return;
    const at = facade(
      (a.x + b.x) / 2,
      base,
      (a.y + b.y) / 2,
      Math.atan2((b.x - a.x) * sign, (b.y - a.y) * sign),
    );
    if (["nocturne", "encore"].includes(style)) {
      for (let y = height - 28; y > 12; y -= 10.65)
        m.panel(at, 0, y, width, 0.64, 0.4, [1.24, 0.54, 0.15]);
    }
    dormers(m, at, width, building);
    if (width < 12) return;
    arcade(m, at, width, building);
    trim(m, at, width, building);
    fins(m, at, width, building);
  });
}

function verandas(m: Ornaments, b: Building) {
  const ring = ringOf(b.ring);
  const sign = signedArea(ring) > 0 ? 1 : -1;
  const tile = b.style === "courtyard";
  const tint: Tint = tile ? [0.44, 0.18, 0.075] : [0.41, 0.33, 0.22];
  ring.forEach((a, i) => {
    const next = cornerOf(ring, i + 1);
    const width = a.distanceTo(next);
    if (width < 9) return;
    const at = facade(
      (a.x + next.x) / 2,
      b.base,
      (a.y + next.y) / 2,
      Math.atan2((next.x - a.x) * sign, (next.y - a.y) * sign),
    );
    const floors = tile ? 2 : 4;
    const n = Math.max(1, Math.round(width / (tile ? 4.2 : 4.67)));
    for (let j = 0; j <= n; j++) {
      const x = width * (j / n - 0.5);
      m.panel(at, x, b.height / 2, 0.26, b.height, 1.47, tint);
      if (j % 3 === 0) m.panel(at, x, b.height - 0.68, 0.3, 0.45, 1.55, pearl);
    }
    for (let k = 1; k <= floors; k++) {
      const h = (b.height * k) / floors;
      m.quad(
        at(-width / 2, h),
        at(width / 2, h),
        at(width / 2, h, 1.5),
        at(-width / 2, h, 1.5),
        tint,
      );
      m.panel(at, 0, h, width, 0.25, 1.51, tint);
      if (k < floors) m.panel(at, 0, h + 0.77, width, 0.12, 1.52, brass);
    }
  });
}

function podium(m: Ornaments, b: Building) {
  const ring = ringOf(b.ring);
  const sign = signedArea(ring) > 0 ? 1 : -1;
  ring.forEach((a, i) => {
    const next = cornerOf(ring, i + 1);
    const width = a.distanceTo(next);
    if (width < 6) return;
    const x = (a.x + next.x) / 2,
      z = (a.y + next.y) / 2;
    const at = facade(
      x,
      b.base,
      z,
      Math.atan2((next.x - a.x) * sign, (next.y - a.y) * sign),
    );
    const tint = frontageTints[b.style] ?? honey;
    const h = b.height;
    if (
      [
        "terraces",
        "studio",
        "link",
        "horseshoe",
        "carnival",
        "plume",
        "club",
      ].includes(b.style)
    ) {
      m.panel(at, 0, h - 1, width, 2.6, 1.07, basalt);
      for (const dy of [0, -1.85])
        m.panel(at, 0, h + dy, width, 0.37, 1.19, tint);
      const n = Math.ceil(width / 2.7);
      for (let k = 0; k < n; k++) {
        const u = width * ((k + 0.5) / n - 0.5);
        m.panel(at, u, h * 0.51, 0.29, h - 4.8, 1.12, tint, k * 0.7);
        m.panel(at, u, h - 0.87, 1.8, 0.31, 1.14, pearl, k * 0.7);
      }
    } else {
      for (const j of [0, 1.1]) m.panel(at, 0, h - j, width, 0.26, 1.25, tint);
      if (h > 10 && width > 16)
        arches(m, at, width, 1, Math.ceil(width / 7), Math.min(h - 3, 9), 1.51);
    }
  });
}

const frontageTints: Record<string, Tint> = {
  terraces: azure,
  studio: violet,
  link: [0.07, 1.64, 2.1],
  plume: pink,
  club: [2.7, 0.045, 0.016],
  horseshoe: azure,
  carnival: violet,
  lagoon: pearl,
  forum: pearl,
  lake: honey,
  chateau: honey,
  palazzo: honey,
  nocturne: honey,
  canal: cream,
  casino: honey,
  arcade: pearl,
  mall: violet,
  mirage: honey,
};

export function decorateHotels(m: Ornaments, buildings: Building[]) {
  for (const b of buildings) {
    if (b.kind === "tower") roof(m, b);
    else if (b.style === "courtyard" || b.style === "villas") verandas(m, b);
    else if (b.style in frontageTints && b.height >= 6) podium(m, b);
  }
  lakeside(m);
}

function lakeside(m: Ornaments) {
  for (const [x, z] of [
    [-1007, -610],
    [-1042, -599],
    [-1079, -599],
    [-1114, -580],
  ] as const)
    dome(m, facade(x, 0, z, 0), 27, x === -1042 ? 5.4 : 4.2);

  for (const [x, z] of [
    [-884, -474],
    [-883, -452],
    [-878, -391],
    [-879, -362],
    [-845, -375],
  ] as const)
    pavilion(m, facade(x, 0, z, 0), 26, 8.1);
  const forum = facade(-1004, 8, -945, 0.39);
  pediment(m, forum, 27, 53);
  for (let j = -4; j <= 4; j++) {
    const x = j * 5.65;
    m.tube(forum(x, 0), forum(x, 26.6), 1.65, limestone);
    m.tube(forum(x, 23), forum(x, 25.8), 2.42, cream);
    m.tube(forum(x, 2, 0.85), forum(x, 23, 0.85), 0.23, honey);
  }
}
