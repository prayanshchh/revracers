import { creamLight, ivory, red, redLight } from "./oasis-structure.ts";
import { charcoal, Frame, type Point } from "./desert-frame.ts";
import { lampGains, type LampSpot } from "./desert-lamps.ts";
import { Builder } from "./training-layout.ts";

export const villageCentre: Point = [-100, 0, -150];

function kiosks(row: Frame, spots: LampSpot[]) {
  for (let n = -2; n <= 2; n++) {
    const x = 6.2 * n;
    row.bar(x, 1.57, 0, 5.8, 3.26, 4.8, ivory);
    row.bar(x, 1.89, -2.42, 4.75, 1.84, 0.1, charcoal);
    row.bar(x, 1.01, -2.64, 5, 0.17, 0.68, red);
    row.bar(x, 2.77, -2.76, 4.74, 0.13, 0.16, creamLight);
    for (let stripe = -4; stripe <= 4; stripe++) {
      const cloth = stripe % 2 ? ivory : red;
      row.bar(x + stripe * 0.66, 3.34, -0.72, 0.66, 0.35, 6.66, cloth);
      row.bar(x + stripe * 0.66, 3.04, -4.01, 0.66, 0.35, 0.11, cloth);
    }
    spots.push({
      head: row.at(x, 2.8, -3.7),
      aim: row.at(x, 0, -5),
      gain: lampGains.cabin,
      reach: 10,
    });
  }
}

export function fanVillage(spots: LampSpot[]) {
  const mesh = new Builder(3);
  const square = new Frame(mesh, villageCentre, 0.6, -0.8);
  square.bar(0, -0.15, 0, 40, 0.42, 42, {
    colour: [0.39, 0.29, 0.19],
    glow: 0.1,
  });
  square.bar(0, 0.37, 0, 27, 0.63, 16, charcoal);
  for (const sign of [-1, 1]) {
    const row = new Frame(
      mesh,
      square.at(0, 0, sign * 17),
      sign * 0.6,
      -sign * 0.8,
    );
    kiosks(row, spots);
    for (let x = -16; x <= 16; x += 8) {
      row.bar(x, 2.96, -6, 0.11, 6, 0.11, ivory);
      if (x >= 16) continue;
      const wire = (t: number): Point => [
        x + 8 * t,
        5.94 - 3.8 * t * (1 - t),
        -6,
      ];
      for (let i = 0; i < 12; i++) {
        row.beam(wire(i / 12), wire((i + 1) / 12), 0.04, charcoal);
        const [u, h, z] = wire(i / 12);
        row.bar(
          u,
          h - 0.08,
          z,
          0.12,
          0.19,
          0.12,
          i % 2 ? redLight : creamLight,
        );
      }
    }
  }
  return mesh.part("fan village", "track dune trim");
}
