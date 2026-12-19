import {
  Kit,
  lane,
  type Spot,
  teamFinish,
  teamStops,
} from "./oasis-pit-kit.ts";
import type { PitSide } from "./street-pit.ts";
import type { Part, Station } from "./training-layout.ts";

const { rig } = lane;

function arm(kit: Kit, s: number, front: number, tip: number, bay: number) {
  const team = teamFinish(bay, 0.35);
  const { height, mast, arm: size } = rig;
  kit.slab(
    [s - mast / 2, s + mast / 2],
    [front - mast, front],
    [0, height + 0.3],
    team,
  );
  kit.slab([s - 0.4, s + 0.4], [front - 0.5, front + 0.1], [0, 0.12], "steel");
  kit.slab(
    [s - size / 2, s + size / 2],
    [tip, front],
    [height, height + size],
    team,
  );
  kit.slab(
    [s - size / 2 + 0.03, s + size / 2 - 0.03],
    [tip + 0.4, front - 0.3],
    [height - 0.35, height - 0.3],
    "steel",
  );
  kit.beam(
    [s, front - mast, height - 1.4],
    [s, front - 2.2, height],
    0.08,
    "steel",
  );
  for (let l = tip + 0.5; l < front - 0.6; l += 0.9)
    kit.beam([s, l, height - 0.3], [s, l + 0.45, height], 0.04, "steel");
  kit.slab(
    [s - 0.18, s + 0.18],
    [tip - 0.1, tip + 0.4],
    [height - 0.18, height],
    "lamp",
  );
}

function hose(kit: Kit, from: Spot, drop: number) {
  const [s, l, h] = from;
  kit.beam(from, [s, l, h - drop], 0.05, "plaque");
  kit.beam(
    [s, l, h - drop],
    [s + 0.12, l - 0.15, h - drop - 0.35],
    0.05,
    "plaque",
  );
  kit.slab([s - 0.06, s + 0.06], [l - 0.06, l + 0.06], [h - 0.12, h], "steel");
}

export function pitRigs(
  list: Station[],
  length: number,
  side: PitSide,
  stop: number,
): Part {
  const kit = new Kit(list, length, side.sign ?? 1);
  const front = side.front - 0.15;
  const tip = Math.max(front - rig.reach, stop - 1.2);
  for (const { bay, centre } of teamStops(side)) {
    const near = centre - rig.spread;
    const far = centre + rig.spread;
    arm(kit, near, front, tip, bay);
    arm(kit, far, front, tip, bay);
    kit.slab(
      [near, far],
      [tip - 0.04, tip + 0.2],
      [rig.height, rig.height + 0.36],
      teamFinish(bay, 0.35),
    );
    kit.slab(
      [near + 0.16, far - 0.16],
      [tip + 0.05, tip + 0.13],
      [rig.height - 0.03, rig.height],
      "signWhite",
    );
    for (const ds of [-1.8, 1.8])
      for (const dl of [-0.9, 0.9])
        hose(kit, [centre + ds, stop + dl, rig.height], rig.drop);
    for (const s of [near, far])
      for (const dl of [-0.9, 0.9])
        kit.beam(
          [s, stop + dl, rig.height],
          [centre + Math.sign(centre - s) * 1.8, stop + dl, rig.height],
          0.06,
          "steel",
        );
  }
  return kit.out.part("pit rigs", "track oasis pit paint");
}
