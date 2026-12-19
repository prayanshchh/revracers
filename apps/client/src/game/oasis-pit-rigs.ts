import {
  Kit,
  lane,
  type Spot,
  teamFinish,
  teamStops,
} from "./oasis-pit-kit.ts";
import type { PitSide } from "./street-pit.ts";
import { frontFace, frontKinds } from "./street-venue.ts";
import type { Builder, Part, Station } from "./training-layout.ts";

const { rig } = lane;

function arm(kit: Kit, s: number, front: number, tip: number, bay: number) {
  const team = teamFinish(bay, 0.35);
  const { height, mast, arm: size } = rig;
  const pivot = front - 1.52;
  kit.slab(
    [s - mast / 2, s + mast / 2],
    [front - mast, front],
    [0, height + 0.42],
    "doorDark",
  );
  kit.slab([s - 0.4, s + 0.4], [front - 0.5, front + 0.1], [0, 0.12], "steel");
  kit.slab(
    [s - mast * 0.62, s + mast * 0.62],
    [front - mast - 0.085, front + 0.035],
    [0.23, 0.54],
    team,
  );
  kit.slab(
    [s - mast * 0.75, s + mast * 0.75],
    [front - 0.52, front + 0.12],
    [height + 0.21, height + 0.66],
    team,
  );
  kit.beam(
    [s, front - 0.22, height + 0.44],
    [s, pivot, height + 0.43],
    size,
    team,
  );
  kit.beam(
    [s, pivot, height + 0.43],
    [s, tip + 0.11, height + 0.11],
    size,
    "doorDark",
  );
  kit.beam(
    [s, front - mast, height - 1.28],
    [s, pivot - 0.15, height + 0.32],
    0.14,
    team,
  );
  kit.beam(
    [s, pivot, height + 0.57],
    [s, tip + 0.16, height + 0.25],
    0.061,
    "steel",
  );
  kit.slab(
    [s - 0.18, s + 0.18],
    [tip - 0.1, tip + 0.4],
    [height - 0.18, height],
    "lamp",
  );
}

function hose(kit: Kit, from: Spot, drop: number) {
  const [s, l, h] = from;
  let previous = from;
  for (let i = 1; i <= 5; i++) {
    const t = i / 5;
    const point: Spot = [
      s + 0.26 * Math.sin(Math.PI * t * 1.24),
      l - t * t * 0.1,
      h - t * drop,
    ];
    kit.beam(previous, point, 0.04, "doorDark");
    previous = point;
  }
  kit.beam(
    previous,
    [previous[0], previous[1] - 0.04, previous[2] - 0.18],
    0.095,
    "plaque",
  );
  kit.slab([s - 0.06, s + 0.06], [l - 0.06, l + 0.06], [h - 0.12, h], "steel");
}

function rigBoard(
  kit: Kit,
  decals: Builder,
  [near, far]: [number, number],
  tip: number,
  bay: number,
) {
  const seat = seatOfBay(bay);
  if (!seat) return;
  frontFace(decals, (s) => kit.at(s), {
    from: near + 0.28,
    to: far - 0.28,
    lateral: tip - 0.051,
    low: rig.height + 0.05,
    high: rig.height + 0.55,
    kind: frontKinds.board,
    rect: boardRect(seat.team.index * seats + seat.seat),
  });
}

export function pitRigs(
  list: Station[],
  length: number,
  side: PitSide,
  stop: number,
  decals: Builder,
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
      [rig.height, rig.height + 0.58],
      teamFinish(bay, 0.35),
    );
    kit.slab(
      [near + 0.16, far - 0.16],
      [tip + 0.05, tip + 0.13],
      [rig.height - 0.03, rig.height],
      "signWhite",
    );
    rigBoard(kit, decals, [near, far], tip, bay);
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
import { boardRect, seatOfBay, seats } from "./garage-tiles.ts";
