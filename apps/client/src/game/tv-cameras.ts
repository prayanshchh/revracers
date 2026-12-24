import type { Spot } from "./replay.ts";

type Span = [from: number, to: number, left: number, right: number];

export interface TvCamera {
  eye: Spot;
  sees: Span[];
}

export interface TvPlan {
  cameras: TvCamera[];
  skyStep: number;
  sky: number[][];
}

interface Window {
  left: number;
  right: number;
}

const skyMargin = 3;
const surveyMargin = 1.2;

export function ahead(from: number, to: number, length: number): number {
  const d = (((to - from) % length) + length) % length;
  return d > length / 2 ? d - length : d;
}

function runway(
  [from, to]: Readonly<Span>,
  distance: number,
  length: number,
): number {
  const size = (((to - from) % length) + length) % length;
  const into = (((distance - from) % length) + length) % length;
  return into <= size ? size - into : -1;
}

export class TvCoverage {
  constructor(
    readonly plan: TvPlan,
    readonly length: number,
  ) {}

  leftToSee(camera: TvCamera, distance: number): number {
    return Math.max(
      ...camera.sees.map((span) => runway(span, distance, this.length)),
    );
  }

  clears(
    camera: TvCamera,
    distance: number,
    carWidth: number,
    { left, right }: Window,
  ): boolean {
    const least = (carWidth * surveyMargin) / 2;
    return camera.sees.some(
      (span) =>
        runway(span, distance, this.length) >= 0 &&
        left <= least + span[2] &&
        right <= least + span[3],
    );
  }

  sees(camera: TvCamera, distances: number[]): boolean {
    return camera.sees.some((span) =>
      distances.every((d) => runway(span, d, this.length) >= 0),
    );
  }

  clearSky(distance: number, bearing: number, elevation: number): boolean {
    const { sky, skyStep } = this.plan;
    const turn = ((distance % this.length) + this.length) % this.length;
    const row = sky[Math.round(turn / skyStep) % sky.length];
    if (!row) return true;
    const sector = Math.floor((bearing / (2 * Math.PI)) * row.length);
    return [-1, 0, 1, 2].every((k) => {
      const at = (((sector + k) % row.length) + row.length) % row.length;
      return elevation > (row[at] ?? 0) + skyMargin;
    });
  }
}
