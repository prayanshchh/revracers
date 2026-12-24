import { block, type Paint } from "./pit-kit.ts";
import { boardRow, wrapAspect, wrapV } from "./trackside-plan.ts";
import { Builder, place, type Station } from "./training-layout.ts";

export interface BannerPlan {
  face?: string;
  rail?: string[];
}

interface Edge {
  station: Station;
  s: number;
  lateral: number;
}

const railTall = 0.95;
const railLong = (railTall * wrapAspect) / 2;
const railGap = 0.35;
const backing: Paint = { colour: [0.05, 0.053, 0.06], glow: 0 };

function panel(
  faces: Builder,
  name: string,
  rows: Edge[],
  [low, high]: [number, number],
  sign: number,
): void {
  const row = boardRow(name);
  const from = rows[0]?.s ?? 0;
  const long = (high - low) * wrapAspect;
  const first = faces.count;
  for (const { station, s, lateral } of rows)
    for (const rise of [0, 1])
      faces.vertex(
        place(station, lateral, low + rise * (high - low)),
        [station.lx, 0, station.lz],
        [
          [(-sign * (s - from)) / long, wrapV(row, rise)],
          [s, rise],
        ],
      );
  faces.grid(rows.length, 2, first, sign > 0);
}

export function faceBanner(
  faces: Builder,
  name: string,
  rows: Edge[],
  tall: number,
  sign: number,
): void {
  panel(faces, name, rows, [0, tall], sign);
}

export function railBanners(
  kit: Builder,
  faces: Builder,
  at: (s: number) => Station,
  names: string[],
  middle: number,
  edge: number,
  step: number,
  sign: number,
): void {
  const pitch = railLong + railGap;
  names.forEach((name, k) => {
    const centre = middle + (k - (names.length - 1) / 2) * pitch;
    const rows = [centre - railLong / 2, centre + railLong / 2].map((s) => ({
      station: at(s),
      s,
      lateral: edge - 0.01,
    }));
    const low = step + 0.08;
    panel(faces, name, rows, [low, low + railTall], sign);
    block(
      kit,
      at(centre),
      edge - 0.06,
      low,
      [railLong, railTall, 0.05],
      backing,
    );
  });
}
