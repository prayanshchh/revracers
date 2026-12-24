import { Vector3 } from "three";
import { type Kit, lane, type Spot, teamFinish } from "./oasis-pit-kit.ts";
import { finish, kinds } from "./oasis-pit-plan.ts";
import { disc, prism, tube } from "./oasis-pit-shapes.ts";
import { backRect, backTile, seatOfBay } from "./garage-tiles.ts";
import type { Builder } from "./training-layout.ts";

const { stand, platform } = lane;
const floor = platform.height;
const half = stand.length / 2;
const top = floor + stand.roof;
const deskTop = floor + stand.desk;
const seat = floor + 0.73;
const dark = finish("cabinDark");
const steel = finish("tube", kinds.metal);
const rubber = finish("reel");
const nameCrop = [316, 708, 130, 262] as const;
const wallPrint = 1;

function screens(kit: Kit, s: number, l: number, bay: number) {
  const wide = (stand.length - 0.7) / stand.screens;
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < stand.screens; k++) {
      const u = s - half + 0.35 + (k + 0.5) * wide;
      const h = deskTop + 0.16 + row * 0.44;
      const w = l + 0.2 - row * 0.05;
      kit.slab(
        [u - wide / 2 + 0.03, u + wide / 2 - 0.03],
        [w - 0.05, w],
        [h, h + 0.4],
        "doorDark",
      );
      kit.slab(
        [u - wide / 2 + 0.05, u + wide / 2 - 0.05],
        [w, w + 0.006],
        [h + 0.02, h + 0.38],
        "screen",
      );
      figures(kit, [u, w + 0.012, h], wide, bay * 13 + row * 5 + k);
    }
}

function figures(kit: Kit, [u, w, h]: Spot, wide: number, seed: number) {
  const left = u - wide / 2 + 0.09;
  const room = wide - 0.18;
  if (seed % 4 === 1) {
    kit.slab(
      [left, left + room],
      [w - 0.004, w],
      [h + 0.06, h + 0.2],
      "plaque",
    );
    kit.slab(
      [left, left + room * 0.7],
      [w - 0.004, w + 0.001],
      [h + 0.22, h + 0.34],
      "exitGreen",
    );
    return;
  }
  for (let j = 0; j < 5; j++) {
    const reach = 0.3 + 0.6 * Math.abs(Math.sin(seed * 2.3 + j * 1.7));
    const y = h + 0.06 + j * 0.062;
    kit.slab(
      [left, left + room * reach],
      [w - 0.004, w],
      [y, y + 0.022],
      (seed + j) % 5 === 0 ? "exitGreen" : j === 4 ? "lamp" : "white",
    );
  }
}

function desk(kit: Kit, s: number, l: number, bay: number) {
  const span: [number, number] = [s - half + 0.14, s + half - 0.14];
  kit.slab(span, [l, l + 0.62], [deskTop - 0.05, deskTop], "caseGrey");
  kit.slab(
    span,
    [l + 0.6, l + 0.625],
    [deskTop - 0.075, deskTop + 0.003],
    teamFinish(bay, 0.25),
  );
  kit.slab(span, [l + 0.05, l + 0.11], [floor, deskTop - 0.05], dark);
  tube(
    kit,
    [
      [s - half, l + 0.58, floor + 0.28],
      [s + half, l + 0.58, floor + 0.28],
    ],
    0.024,
    steel,
  );
  kit.slab(span, [l + 0.02, l + 0.1], [deskTop, top - 0.42], dark);
  screens(kit, s, l, bay);
  for (let k = 0; k < stand.stools * 2; k++) {
    const u = s - half + 0.55 + (k * (stand.length - 1.1)) / 9;
    kit.slab(
      [u - 0.13, u + 0.13],
      [l + 0.34, l + 0.52],
      [deskTop, deskTop + 0.035],
      k % 3 === 0 ? "screen" : "doorDark",
    );
  }
}

export function stoolAt(s: number, k: number): number {
  const { stools, length } = stand;
  return s + ((k + 0.5) / stools - 0.5) * (length - 0.9);
}

export const seatLine = 0.98;

function stools(kit: Kit, s: number, l: number, bay: number) {
  const w = l + seatLine;
  for (let k = 0; k < stand.stools; k++) {
    const u = stoolAt(s, k);
    tube(
      kit,
      [
        [u, w, floor],
        [u, w, seat - 0.05],
      ],
      0.028,
      steel,
    );
    kit.slab(
      [u - 0.19, u + 0.19],
      [w - 0.19, w + 0.19],
      [floor, floor + 0.025],
      "tube",
    );
    kit.slab(
      [u - 0.2, u + 0.2],
      [w - 0.19, w + 0.19],
      [seat - 0.07, seat],
      dark,
    );
    kit.slab(
      [u - 0.18, u + 0.18],
      [w + 0.16, w + 0.2],
      [seat + 0.05, seat + 0.32],
      teamFinish(bay, 0.05),
    );
  }
}

function shell(kit: Kit, s: number, l0: number, bay: number) {
  const l1 = l0 + stand.depth;
  const team = teamFinish(bay, 0.3);
  const pale = teamFinish(bay, 0.12);
  prism(
    kit,
    [s - half - 0.02, s + half + 0.02],
    [
      [l0 - 0.1, top + 0.05],
      [l1 + 0.05, top],
      [l1 + 0.05, top + 0.11],
      [l1 - 0.25, top + 0.19],
      [l0 - 0.1, top + 0.15],
    ],
    finish("cabinRoof"),
  );
  for (const u of [-1.55, 1.55])
    for (const [a, b] of [
      [0.2, 0.52],
      [0.6, 0.74],
      [0.82, 1.14],
    ] as const)
      kit.slab(
        [s + u - 1.05, s + u + 1.05],
        [l0 + a, l0 + b],
        [top + 0.15, top + 0.186],
        "caseGrey",
      );
  for (const way of [-1, 1]) {
    const u = s + way * half;
    const thick: [number, number] = [u - 0.035, u + 0.035];
    prism(
      kit,
      thick,
      [
        [l0, floor],
        [l0 + 0.92, floor],
        [l1 + 0.02, top],
        [l0 - 0.06, top],
      ],
      pale,
    );
    prism(
      kit,
      [u - 0.04, u + 0.04],
      [
        [l0 + 0.34, floor + 0.98],
        [l0 + 0.94, floor + 0.98],
        [l1 - 0.2, top - 0.22],
        [l0 + 0.34, top - 0.22],
      ],
      dark,
    );
  }
  const front = l1 + 0.06;
  tube(
    kit,
    [
      [s - half - 0.03, front - 0.05, top - 0.95],
      [s - half - 0.03, front, top - 0.1],
      [s - half + 0.03, front, top + 0.02],
      [s - half + 0.16, front, top + 0.08],
      [s + half - 0.16, front, top + 0.08],
      [s + half - 0.03, front, top + 0.02],
      [s + half + 0.03, front, top - 0.1],
      [s + half + 0.03, front - 0.05, top - 0.95],
    ],
    0.075,
    team,
    8,
  );
  for (const way of [-1, 1])
    kit.beam(
      [s + way * (half + 0.03), front - 0.05, top - 0.92],
      [s + way * (half - 0.72), l1 - 0.12, floor],
      0.11,
      "shutter",
    );
  kit.slab(
    [s - half + 0.2, s + half - 0.2],
    [l1 - 0.2, l1 - 0.12],
    [top - 0.045, top - 0.015],
    "lamp",
  );
  kit.slab(
    [s - half + 0.2, s + half - 0.2],
    [l0 + 0.34, l0 + 0.4],
    [top - 0.05, top - 0.02],
    "warmLamp",
  );
}

function namePlate(
  kit: Kit,
  out: Builder,
  corners: [Spot, Spot, Spot, Spot],
  index: number,
) {
  const [u0, v0, u1, v1] = backRect(index);
  const [wide, tall] = backTile;
  const [left, right, up, down] = nameCrop;
  const u = [left, right].map((x) => u0 + ((u1 - u0) * x) / wide);
  const v = [down, up].map((y) => v1 - ((v1 - v0) * y) / tall);
  const points = corners.map((corner) => new Vector3(...kit.point(corner)));
  const [a, b, c] = points;
  if (!a || !b || !c) return;
  const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  const first = out.count;
  points.forEach((point, k) => {
    out.vertex(point.toArray(), normal.toArray(), [
      [u[k === 1 || k === 2 ? 1 : 0] ?? 0, v[k > 1 ? 1 : 0] ?? 0],
      [0, 0],
      [0, wallPrint],
    ]);
  });
  out.quad(first, first + 1, first + 2, first + 3);
}

function names(kit: Kit, out: Builder, s: number, l: number, bay: number) {
  const index = seatOfBay(bay)?.team.index;
  if (index === undefined) return;
  const near = s - half - 0.046;
  const [a, b, low, high] = [l + 0.4, l + 1.22, floor + 1.5, floor + 1.78];
  namePlate(
    kit,
    out,
    [
      [near, a, low],
      [near, b, low],
      [near, b, high],
      [near, a, high],
    ],
    index,
  );
  const front = l + stand.depth + 0.142;
  namePlate(
    kit,
    out,
    [
      [s - 0.62, front, top - 0.24],
      [s + 0.62, front, top - 0.24],
      [s + 0.62, front, top + 0.17],
      [s - 0.62, front, top + 0.17],
    ],
    index,
  );
  kit.slab(
    [s - 0.65, s + 0.65],
    [front - 0.05, front - 0.004],
    [top - 0.26, top + 0.19],
    dark,
  );
}

function masts(kit: Kit, s: number, l: number) {
  const u = s + half - 0.4;
  for (const [ds, height, radius] of [
    [0, 1.9, 0.024],
    [-0.35, 1.3, 0.014],
    [-0.62, 1.0, 0.014],
  ] as const)
    tube(
      kit,
      [
        [u + ds, l + 0.12, top],
        [u + ds, l + 0.12, top + height],
      ],
      radius,
      steel,
    );
  kit.slab(
    [u - 0.08, u + 0.08],
    [l + 0.04, l + 0.2],
    [top + 0.9, top + 1.3],
    "shutter",
  );
}

function reel(kit: Kit, s: number, l: number, radius: number) {
  const h = floor + radius + 0.02;
  for (const d of [-0.13, 0.13])
    disc(kit, [s, l + d, h], [0, 1], [radius, 0.014], rubber, 16);
  disc(kit, [s, l, h], [0, 1], [radius * 0.72, 0.12], finish("cabinDark"), 14);
}

function flightCase(
  kit: Kit,
  s: number,
  l: number,
  [wide, deep, high]: [number, number, number],
) {
  const low = floor + 0.09;
  kit.slab(
    [s - wide / 2, s + wide / 2],
    [l - deep / 2, l + deep / 2],
    [low, low + high],
    "caseGrey",
  );
  for (const h of [low, low + high * 0.62, low + high])
    kit.slab(
      [s - wide / 2 - 0.008, s + wide / 2 + 0.008],
      [l - deep / 2 - 0.008, l + deep / 2 + 0.008],
      [h - 0.012, h + 0.012],
      "tube",
    );
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      kit.slab(
        [s + a * (wide / 2 - 0.08) - 0.03, s + a * (wide / 2 - 0.08) + 0.03],
        [l + b * (deep / 2 - 0.08) - 0.03, l + b * (deep / 2 - 0.08) + 0.03],
        [floor, low],
        "reel",
      );
}

function extinguisher(kit: Kit, s: number, l: number) {
  tube(
    kit,
    [
      [s, l, floor],
      [s, l, floor + 0.44],
      [s, l, floor + 0.5],
    ],
    0.08,
    finish("fireRed"),
    10,
  );
  kit.slab(
    [s - 0.03, s + 0.03],
    [l - 0.05, l + 0.09],
    [floor + 0.5, floor + 0.57],
    "reel",
  );
}

function cables(kit: Kit, s: number, l: number, bay: number) {
  for (let k = 0; k < 3; k++) {
    const path: Spot[] = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return [
        s + (t - 0.5) * (4.4 + k),
        l + 0.06 * k + 0.09 * Math.sin(t * 7 + bay + k * 2),
        floor + 0.012,
      ];
    });
    tube(kit, path, 0.012, rubber, 4);
  }
}

function pitBoard(kit: Kit, s: number, l: number, bay: number) {
  kit.beam([s, l, floor], [s, l, floor + 1.32], 0.035, "boardLime");
  kit.slab(
    [s - 0.26, s + 0.26],
    [l - 0.02, l + 0.02],
    [floor + 0.98, floor + 1.62],
    "boardLime",
  );
  kit.slab(
    [s - 0.2, s + 0.2],
    [l - 0.026, l + 0.026],
    [floor + 1.04, floor + 1.56],
    "doorDark",
  );
  kit.slab(
    [s - 0.1, s + 0.1],
    [l - 0.032, l + 0.032],
    [floor + 1.2, floor + 1.4],
    teamFinish(bay, 0.6),
  );
}

export function pitCabin(
  kit: Kit,
  labels: Builder,
  s: number,
  wall: number,
  bay: number,
) {
  const l = wall + stand.back;
  const back = l + 0.35;
  desk(kit, s, l, bay);
  stools(kit, s, l, bay);
  shell(kit, s, l, bay);
  names(kit, labels, s, l, bay);
  masts(kit, s, l);
  cables(kit, s + half + 2.1, back, bay);
  flightCase(kit, s + half + 0.85, back + 0.05, [1.05, 0.62, 0.78]);
  flightCase(kit, s - half - 0.8, back, [0.72, 0.6, 1.02]);
  reel(kit, s + half + 2, back + 0.1, 0.27);
  reel(kit, s + half + 2.75, back - 0.05, 0.22);
  extinguisher(kit, s - half - 1.5, back - 0.08);
  pitBoard(kit, s + half - 0.7, wall + stand.board, bay);
}
