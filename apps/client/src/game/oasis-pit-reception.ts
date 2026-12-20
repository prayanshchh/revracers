import {
  type Block,
  kinds,
  type Point,
  type PitPlan,
  plan,
} from "./oasis-pit-plan.ts";
import { Builder } from "./training-layout.ts";
import { teamOfBay, type CrewSpot } from "./street-pit.ts";

function scooter(block: Block, u: number, w: number, red: boolean) {
  for (const side of [-1, 1]) {
    const x = u + side * 0.6;
    const point = (k: number, y: number): Point => [
      x + Math.cos((k * Math.PI) / 6) * 0.21,
      w + y,
      0.24 + Math.sin((k * Math.PI) / 6) * 0.21,
    ];
    for (let k = 0; k < 12; k++) {
      block.quad(
        [
          point(k, -0.055),
          point(k + 1, -0.055),
          point(k + 1, 0.055),
          point(k, 0.055),
        ],
        "doorDark",
      );
      for (const a of [-0.055, 0.055]) {
        const hub: Point = [x, w + a, 0.24];
        block.quad([point(k, a), point(k + 1, a), hub, hub], "doorDark");
      }
    }
    block.beam(
      [x, w - 0.077, 0.24],
      [x, w + 0.077, 0.24],
      0.15,
      "rail",
      kinds.metal,
    );
    block.beam(
      [x, w, 0.24],
      [u + side * 0.39, w, 0.42],
      0.085,
      "steel",
      kinds.metal,
    );
  }
  const paint = red ? "capRed" : "white";
  block.box([u - 0.64, u - 0.04], [w - 0.22, w + 0.22], [0.44, 0.72], paint);
  block.box(
    [u - 0.69, u + 0.03],
    [w - 0.206, w + 0.206],
    [0.71, 0.79],
    "doorDark",
  );
  block.box([u - 0.42, u + 0.47], [w - 0.18, w + 0.18], [0.32, 0.41], "steel");
  block.beam([u + 0.48, w, 0.36], [u + 0.32, w, 1.02], 0.14, paint);
  block.beam(
    [u + 0.32, w - 0.36, 1.01],
    [u + 0.32, w + 0.36, 1.01],
    0.048,
    "doorDark",
  );
  block.box([u + 0.34, u + 0.49], [w - 0.11, w + 0.11], [0.93, 1.04], "lamp");
  block.beam([u, w, 0.36], [u - 0.07, w - 0.22, 0.015], 0.032, "steel");
}

function cafe(block: Block, u: number, w: number) {
  block.drum([u, w], [0.018, 0.12], [0.27, 0.065], "rail", kinds.metal);
  block.drum([u, w], [0.11, 0.78], [0.043, 0.043], "steel", kinds.metal);
  block.drum([u, w], [0.76, 0.8], [0.46, 0.46], "cream");
  block.drum([u, w], [0.8, 0.805], [0.46, 0], "white");
  for (const side of [-1, 1]) {
    const x = u + side * 0.79;
    block.box(
      [x - 0.21, x + 0.21],
      [w - 0.21, w + 0.21],
      [0.425, 0.5],
      "cream",
    );
    block.box(
      [x + side * 0.19, x + side * 0.24],
      [w - 0.22, w + 0.22],
      [0.44, 0.92],
      "cream",
    );
    for (const a of [-0.17, 0.17])
      for (const b of [-0.18, 0.18])
        block.beam(
          [x + a, w + b, 0.02],
          [x + a, w + b, 0.45],
          0.031,
          "steel",
          kinds.metal,
        );
  }
}

export function reception(block: Block, u: number, w: number, index: number) {
  for (const sign of [-1, 1]) {
    cafe(block, u + sign * 14, w - 1.45);
    block.drum(
      [u + sign * 10.8, w - 1.32],
      [0, 0.64],
      [0.31, 0.43],
      "sandstone",
      kinds.stone,
    );
    block.drum(
      [u + sign * 10.8, w - 1.32],
      [0.61, 1.45],
      [0.39, 0.05],
      "hedge",
      kinds.leaves,
    );
  }
  scooter(block, u - 3.7, w - 1.44, index % 2 === 0);
  if (index % 3 === 1) scooter(block, u - 3.1, w - 2.31, false);
}

export function accessControl(block: Block, u: number, w: number) {
  for (const z of [w - 6.45, w - 0.59]) {
    block.box(
      [u - 0.27, u + 0.27],
      [z - 0.27, z + 0.27],
      [0.035, 1.27],
      "steel",
      kinds.metal,
    );
    block.box(
      [u - 0.28, u + 0.28],
      [z - 0.28, z + 0.28],
      [1.26, 1.34],
      "capRed",
    );
  }
  for (let k = 0; k < 14; k++) {
    const z = w - 6.45 + k * 0.42;
    block.box(
      [u - 0.053, u + 0.053],
      [z, z + 0.42],
      [1.01, 1.14],
      k % 2 ? "white" : "capRed",
    );
  }
  for (const x of [u - 1.5, u + 1.5])
    for (let i = 0; i < 6; i++) {
      const z = w - 6.91 + i * 1.2;
      block.box([x - 0.14, x + 0.14], [z, z + 0.57], [0.037, 0.05], "white");
    }
  for (let i = 0; i <= 3; i++) {
    const z = w + 0.25 + i * 1.05;
    block.box(
      [u - 0.43, u + 0.43],
      [z, z + 0.21],
      [0.01, 1.01],
      "rail",
      kinds.metal,
    );
    block.box(
      [u - 0.39, u + 0.39],
      [z + 0.03, z + 0.18],
      [1.01, 1.08],
      "glass",
    );
    if (i < 3)
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        block.beam(
          [u, z + 0.16, 0.68],
          [u + Math.sin(a) * 0.43, z + 0.89, 0.68 + Math.cos(a) * 0.36],
          0.037,
          "steel",
          kinds.metal,
        );
      }
  }
}

export function visitors(pit: PitPlan): CrewSpot[] {
  const block = pit.block(new Builder(1));
  const out: CrewSpot[] = [];
  for (const bay of pit.bays) {
    const team = teamOfBay(bay.index);
    if (!team) continue;
    const lane = pit.site.track.pitLane;
    for (const [du, w, heading] of [
      [1.64, 8.94, 1.66],
      [-0.96, -1.4, -1.1],
    ] as const) {
      out.push({
        team: team.car,
        s:
          (lane.garageStart + (bay.index + 0.5) * lane.baySpacing) %
          pit.site.length,
        position: block.at((bay.u0 + bay.u1) / 2 + du, w, 0.028),
        heading,
        pose: bay.index % 2 ? "talking" : "arms_folded",
        garage: true,
      });
    }
  }
  plan.paddock.teams.forEach((team, i) => {
    const car = teamOfBay(i * 2 + 1);
    if (!car) return;
    const [u, w] = block.local(team.at[0] ?? 0, team.at[1] ?? 0);
    const row = w - team.across / 2;
    for (let j = 0; j < 3 + (i % 2); j++) {
      const x = u + (j < 2 ? 9.5 : -7.6) + (j % 2) * 1.1;
      const position = block.at(
        x,
        row - 2.66 + 0.36 * Math.sin(i * 9 + j),
        0.023,
      );
      const s = pit.bays.find((b) => x > b.u0 && x < b.u1)?.index ?? 0;
      const lane = pit.site.track.pitLane;
      out.push({
        team: car.car,
        s: (lane.garageStart + s * lane.baySpacing) % pit.site.length,
        position,
        heading: (j % 2 ? Math.PI : 0) + i * 0.084,
        pose: j % 2 ? "talking" : "arms_folded",
        garage: true,
      });
    }
  });
  return out;
}
