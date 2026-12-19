import { Kit, lane, teamFinish, teamStops } from "./oasis-pit-kit.ts";
import type { PitSide } from "./street-pit.ts";
import type { Part, Station } from "./training-layout.ts";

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

export function pitWallStands(
  list: Station[],
  length: number,
  side: PitSide,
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
    frame(kit, s, [l0, l1]);
    roof(kit, s, [l0, l1], bay);
  }
  return kit.out.part("pit wall stands", "track oasis pit paint");
}
