import { cornerRise, groundEdge } from "./open-corner.ts";
import type { StreetTrack } from "./street-layout.ts";
import {
  type Builder,
  place,
  type Station,
  stationAt,
  up,
} from "./training-layout.ts";

type Point = [number, number];

const from = 886;
const to = 963.5;
const beforeWall = -0.5;
const besideTrack = 0.3;
const besideKerb = 0.2;
const columns = 8;
const flatLift = 0.016;
const wordLift = 0.026;
const origin: Point = [-595.7515, -286.0065];
const right: Point = [0.9948, 0.1018];
const ahead: Point = [0.10174, -0.99481];
const start = 880;
const grassLine = 887.5;
const greenLine = 910.5;
const wordFrom: Point = [8.7, 905];
const wordTo: Point = [29, 925];
const wordRows = 28;
const wordColumns = 4;
const cellShape = 4;

export const cornerWord = { long: 27.2, wide: 2.2, tall: 1.6, letters: 26 };
export const cornerSwatch = { green: 0.06, olive: 0.94 };
export const runoffGreen = "#1f9059";

function beyondGrass(x: number, z: number): number {
  const [dx, dz] = [x - origin[0], z - origin[1]];
  return (
    start + dx * (ahead[0] - right[0]) + dz * (ahead[1] - right[1]) - grassLine
  );
}

function pavedRows(list: Station[], track: StreetTrack) {
  const edge = groundEdge(track, beforeWall);
  const kerbs = track.surfaces.filter(
    ({ kind, side }) => kind === "kerb" && side === "right",
  );
  return list
    .filter(({ s }) => s >= from && s <= to)
    .map((station) => {
      const kerb = kerbs.find(
        (each) => station.s > each.from - 1.5 && station.s < each.to + 1.5,
      );
      const near =
        station.half + (kerb ? kerb.width + besideKerb : besideTrack);
      const at = (lateral: number) => {
        const [x = 0, , z = 0] = place(station, -lateral);
        return beyondGrass(x, z);
      };
      const fall = at(0) - at(1);
      const reach = (line: number) =>
        (at(0) - (line - grassLine)) / Math.max(fall, 1e-3);
      const far = Math.max(near, Math.min(edge(station, -1), reach(grassLine)));
      const green = Math.min(far, Math.max(near, reach(greenLine)));
      return { station, near, green, far };
    })
    .filter(({ near, far }) => far > near);
}

export function cornerPaint(
  mesh: Builder,
  list: Station[],
  track: StreetTrack,
  toCell: (u: number, v: number) => number[],
): void {
  const rise = cornerRise(track.openCorners);
  const rows = pavedRows(list, track);
  for (const colour of ["olive", "green"] as const) {
    const first = mesh.count;
    for (const { station, near, green, far } of rows) {
      const [a, b] = colour === "green" ? [near, green] : [green, far];
      for (let c = 0; c < columns; c++) {
        const lateral = -(a + ((b - a) * c) / (columns - 1));
        const p = place(station, lateral, flatLift + rise(station.s, lateral));
        mesh.vertex(p, up, [
          toCell(0.5, cornerSwatch[colour]),
          [station.s, -lateral - station.half],
        ]);
      }
    }
    mesh.grid(rows.length, columns, first);
  }

  const long = Math.hypot(wordTo[0] - wordFrom[0], wordTo[1] - wordFrom[1]);
  const along: Point = [
    (wordTo[0] - wordFrom[0]) / long,
    (wordTo[1] - wordFrom[1]) / long,
  ];
  const middle: Point = [
    (wordFrom[0] + wordTo[0]) / 2 - (along[1] * cornerWord.tall) / 2,
    (wordFrom[1] + wordTo[1]) / 2 + (along[0] * cornerWord.tall) / 2,
  ];
  const beside = (x: number, z: number) => {
    let best = stationAt(list, track.length, from);
    let least = Infinity;
    for (const { station } of rows) {
      const gap = Math.hypot(station.x - x, station.z - z);
      if (gap < least) [least, best] = [gap, station];
    }
    return {
      y: best.y + rise(best.s, -least),
      lane: [best.s, least - best.half],
    };
  };
  const first = mesh.count;
  for (let r = 0; r <= wordRows; r++)
    for (let c = 0; c <= wordColumns; c++) {
      const [u, v] = [r / wordRows, c / wordColumns];
      const [run, over] = [
        (u - 0.5) * cornerWord.long,
        (0.5 - v) * cornerWord.wide,
      ];
      const e = middle[0] + along[0] * run - along[1] * over;
      const f = middle[1] + along[1] * run + along[0] * over - start;
      const x = origin[0] + right[0] * e + ahead[0] * f;
      const z = origin[1] + right[1] * e + ahead[1] * f;
      const { y, lane } = beside(x, z);
      const band = (cornerWord.wide * cellShape) / cornerWord.long;
      mesh.vertex([x, y + wordLift, z], up, [
        toCell(u, 0.5 + (v - 0.5) * band),
        lane,
      ]);
    }
  mesh.grid(wordRows + 1, wordColumns + 1, first);
}
