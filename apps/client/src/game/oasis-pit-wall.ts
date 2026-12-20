import { Kit, lane, teamFinish, teamStops } from "./oasis-pit-kit.ts";
import type { PitSide } from "./street-pit.ts";
import { graphicFace } from "./oasis-pit-signs.ts";
import type { Builder, Part, Station } from "./training-layout.ts";

const { stand } = lane;

function desk(kit: Kit, s: [number, number], l0: number, bay: number) {
  const floor = stand.floor;
  kit.slab(s, [l0, l0 + 0.62], [floor, floor + 0.95], teamFinish(bay, 0.1));
  kit.slab(s, [l0 - 0.03, l0 + 0.68], [floor + 0.95, floor + 1.0], "white");
  const [a, b] = s;
  const step = (b - a) / stand.screens;
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < stand.screens; k++) {
      const u = a + (k + 0.5) * step;
      const h = floor + 1.08 + row * 0.5;
      stripDisplay(kit, u, l0 + 0.41 - row * 0.06, h, bay + k + row);
      kit.slab(
        [u - step / 2 + 0.06, u + step / 2 - 0.06],
        [l0 + 0.32 - row * 0.06, l0 + 0.38 - row * 0.06],
        [h, h + 0.42],
        "plaque",
      );
      kit.slab(
        [u - step / 2 + 0.1, u + step / 2 - 0.1],
        [l0 + 0.39 - row * 0.06, l0 + 0.4 - row * 0.06],
        [h + 0.04, h + 0.38],
        "screen",
      );
    }
  for (let k = 0; k < stand.stools; k++) {
    const u = a + ((k + 0.5) * (b - a)) / stand.stools;
    kit.beam(
      [u, l0 + 1.05, floor],
      [u, l0 + 1.05, floor + 0.72],
      0.05,
      "steel",
    );
    kit.slab(
      [u - 0.2, u + 0.2],
      [l0 + 0.85, l0 + 1.25],
      [floor + 0.72, floor + 0.8],
      "plaque",
    );
    kit.slab(
      [u - 0.2, u + 0.2],
      [l0 + 1.22, l0 + 1.27],
      [floor + 0.8, floor + 1.3],
      "plaque",
    );
  }
}

function stripDisplay(kit: Kit, x: number, z: number, y: number, k: number) {
  for (let j = 0; j < 4; j++) {
    const end = x + 0.11 + Math.cos(k * 7 + j * 3.5) * 0.23;
    const h = y + 0.07 + 0.086 * j;
    kit.slab(
      [x - 0.52, end],
      [z - 0.013, z + 0.009],
      [h, h + 0.03],
      j === 0 ? "lamp" : "white",
    );
    kit.slab(
      [x + 0.42, x + 0.53],
      [z - 0.013, z + 0.009],
      [h, h + 0.046],
      (k + j) % 3 ? "exitGreen" : "capRed",
    );
  }
}

function pitRail(kit: Kit, x: number, z: number, bay: number) {
  for (const s of [-1, 1]) {
    const a = x + s * 3.32;
    kit.beam([a, z, 0.03], [a, z, 3.23], 0.078, "steel");
    kit.slab(
      [a - 0.22, a + 0.22],
      [z - 0.06, z + 0.08],
      [1.81, 2.28],
      "plaque",
    );
    kit.slab(
      [a - 0.15, a + 0.15],
      [z + 0.079, z + 0.105],
      [1.9, 2.18],
      "exitGreen",
    );
  }
  kit.slab(
    [x - 3.62, x + 3.62],
    [z - 0.051, z + 0.049],
    [1.15, 1.31],
    teamFinish(bay, 0.5),
  );
  kit.slab([x - 3.6, x + 3.6], [z + 0.13, z + 0.19], [3.06, 3.19], "lamp");
  for (let i = 0; i < stand.stools; i++) {
    const u = x + ((i + 0.5) / stand.stools - 0.5) * stand.length;
    kit.slab(
      [u - 0.24, u + 0.24],
      [z - 0.63, z - 0.53],
      [1.71, 2.17],
      teamFinish(bay, 0.22),
    );
  }
}

function frame(kit: Kit, s: [number, number], [l0, l1]: [number, number]) {
  const { floor, roof } = stand;
  const [a, b] = s;
  for (const u of [a + 0.08, b - 0.08])
    for (const l of [l0 + 0.08, l1 - 0.08])
      kit.beam([u, l, floor], [u, l, roof], 0.1, "steel");
  for (const l of [l1 - 0.02])
    for (const h of [floor + 0.5, floor + 1.05])
      kit.slab(s, [l - 0.03, l + 0.03], [h - 0.025, h + 0.025], "rail");
}

function roof(
  kit: Kit,
  s: [number, number],
  [l0, l1]: [number, number],
  bay: number,
) {
  const { roof: h, overhang, peak } = stand;
  const span: [number, number] = [s[0] - overhang, s[1] + overhang];
  const across: [number, number] = [l0 - overhang, l1 + overhang];
  kit.slab(span, across, [h, h + 0.12], "white");
  kit.slab(
    span,
    [across[1], across[1] + 0.04],
    [h - 0.22, h + 0.12],
    teamFinish(bay, 0.4),
  );
  kit.slab(
    span,
    [across[0] - 0.04, across[0]],
    [h - 0.22, h + 0.12],
    teamFinish(bay, 0.4),
  );
  kit.slab(
    [span[0] + 0.3, span[1] - 0.3],
    [l0 + 0.3, l1 - 0.3],
    [h - 0.06, h],
    "lamp",
  );
  kit.peak(span, across, h + 0.12, h + peak, "white");
  const mid = (s[0] + s[1]) / 2;
  const centre = (l0 + l1) / 2;
  kit.beam(
    [mid, centre, h + peak - 0.2],
    [mid, centre, h + peak + 0.7],
    0.06,
    "steel",
  );
}

function cladding(kit: Kit, signs: Builder, s: number, l: number, bay: number) {
  const print = (
    from: number,
    to: number,
    h: number,
    top: number,
    w: number,
    art: "event" | "timing",
  ) => {
    graphicFace(
      signs,
      [
        kit.point([from, w, h]),
        kit.point([to, w, h]),
        kit.point([to, w, top]),
        kit.point([from, w, top]),
      ],
      art,
    );
  };
  for (const dir of [-1, 1]) {
    const u = s + dir * 2.403;
    kit.slab(
      [u - 0.91, u + 0.91],
      [l + 0.043, l + 0.094],
      [0.119, 0.754],
      "pylon",
    );
    print(u - 0.85, u + 0.85, 0.173, 0.702, l + 0.101, "timing");
    kit.slab(
      [s + dir * 3.572 - 0.062, s + dir * 3.572 + 0.062],
      [l + 0.06, l + 0.21],
      [0.12, 3.18],
      "white",
    );
    for (let j = 0; j < 3; j++)
      kit.beam(
        [u + 0.18 * j, l, stand.roof + 0.21],
        [u + 0.18 * j, l, stand.roof + 1.46 + j * 0.21],
        0.029,
        "steel",
      );
  }
  print(s - 1.4, s + 1.4, 0.114, 0.781, l + 0.027, "event");
  const z = l + stand.overhang;
  kit.slab(
    [s - 1.54, s + 1.54],
    [z - 0.024, z + 0.079],
    [stand.roof - 0.327, stand.roof + 0.444],
    teamFinish(bay, 0.19),
  );
  print(
    s - 1.44,
    s + 1.44,
    stand.roof - 0.256,
    stand.roof + 0.38,
    z + 0.088,
    "event",
  );
}

export function pitWallStands(
  list: Station[],
  length: number,
  side: PitSide,
  signs: Builder,
): Part {
  const kit = new Kit(list, length, side.sign ?? 1);
  const l0 = side.wall + stand.back;
  const l1 = l0 + stand.depth;
  for (const { bay, centre } of teamStops(side)) {
    const s: [number, number] = [
      centre - stand.length / 2,
      centre + stand.length / 2,
    ];
    kit.slab(s, [l0, l1], [0, stand.floor], "plaque");
    kit.slab(
      s,
      [l1 - 0.01, l1 + 0.01],
      [0.05, stand.floor - 0.05],
      teamFinish(bay, 0.15),
    );
    desk(kit, s, l0, bay);
    pitRail(kit, centre, l1, bay);
    frame(kit, s, [l0, l1]);
    roof(kit, s, [l0, l1], bay);
    cladding(kit, signs, centre, l1, bay);
  }
  return kit.out.part("pit wall stands", "track oasis pit paint");
}
