import type { LampSpot } from "./desert-lamps.ts";
import { box, type Builder, up } from "./training-layout.ts";

export interface Kit {
  spots: LampSpot[];
  white: Builder;
  paint: Builder;
  shade: Builder;
  glass: Builder;
  dark: Builder;
  yellow: Builder;
  blue: Builder;
  lamps: Builder;
}

export interface Frame {
  centre: number[];
  along: number[];
  across: number[];
}

const downlightEvery = 2.6;

export function at(frame: Frame, a: number, h: number, c: number): number[] {
  return frame.centre.map(
    (v, i) =>
      v +
      (frame.along[i] ?? 0) * a +
      (i === 1 ? h : 0) +
      (frame.across[i] ?? 0) * c,
  );
}

export function solid(
  builder: Builder,
  frame: Frame,
  a: number,
  h: number,
  c: number,
  half: number[],
): void {
  box(
    builder,
    at(frame, a, h, c),
    half,
    [frame.along, up, frame.across],
    builder.uvs.map(() => [0, 0]),
  );
}

export function lamp(
  kit: Kit,
  frame: Frame,
  a: number,
  h: number,
  c: number,
  half: number[],
): void {
  const centre = at(frame, a, h, c);
  const [x = 0, , z = 0] = centre;
  const unit = (Math.floor(Math.abs(x * 3 + z)) + 0.5) * downlightEvery;
  box(kit.lamps, centre, half, [frame.along, up, frame.across], [[unit, 0]]);
}
