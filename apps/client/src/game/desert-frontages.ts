import type { Vector2 } from "three";
import type { Footprint } from "./desert-buildings.ts";
import {
  amber,
  bronze,
  charcoal,
  Frame,
  lagoon,
  pearl,
  wine,
} from "./desert-frame.ts";
import type { Paint } from "./street-pit.ts";
import type { Builder, Station } from "./training-layout.ts";

function portal(face: Frame, w: number, trim: Paint, storeys: number) {
  const half = Math.min(w * 0.36, storeys > 1 ? 3.72 : 2.3);
  face.bar(0, 1.56, -0.08, half * 2 + 0.4, 3.12, 0.19, charcoal);
  face.bar(0, 1.43, -0.2, half * 2, 2.86, 0.11, lagoon);
  face.bar(0, 3.12, -0.83, half * 2 + 0.75, 0.29, 1.81, trim);
  face.bar(0, 2.957, -1.56, half * 2 + 0.48, 0.07, 0.08, amber);
  for (const d of [-1, 1]) {
    face.bar(d * half, 1.48, -0.41, 0.22, 3.05, 0.89, trim);
    face.bar(d * half * 0.53, 1.45, -0.28, 0.08, 2.93, 0.12, pearl);
  }
  face.bar(0, 1.42, -0.28, 0.07, 2.86, 0.13, bronze);
}

function villa(face: Frame, span: number, h: number) {
  const width = span - 0.37;
  const half = width / 2;
  portal(face, width, wine, 2);
  face.bar(0, 4.05, -0.68, width, 0.4, 1.54, pearl);
  face.bar(0, 4.26, -1.48, width, 0.09, 0.11, amber);
  face.bar(0, 5.87, -0.12, width, 3.26, 0.33, lagoon);
  for (const side of [-1, 1]) {
    face.bar(side * (half - 0.34), 4.05, -0.55, 0.66, h, 1.32, pearl);
    for (let k = 0; k < 6; k++)
      face.bar(
        side * (half - 1.05 - k * 0.4),
        5.9,
        -0.58,
        0.19,
        3.44,
        0.87,
        bronze,
      );
  }
  for (let k = -2; k <= 2; k++)
    face.bar(k * 1.62, 5.91, -0.31, 0.085, 3.37, 0.21, pearl);
  for (let i = 0; i < 8; i++) {
    const x0 = width * (i / 8 - 0.5);
    const x1 = x0 + width / 8;
    const arch = (x: number) => -0.72 - 1.58 * (1 - (x / half) ** 2);
    face.bar(
      (x0 + x1) / 2,
      h - 0.19,
      arch((x0 + x1) / 2) / 2,
      width / 8 + 0.025,
      0.48,
      -arch((x0 + x1) / 2) + 0.5,
      charcoal,
    );
    face.beam([x0, h, arch(x0)], [x1, h, arch(x1)], 0.68, pearl, 0.89);
    face.beam(
      [x0, h - 0.3, arch(x0) - 0.35],
      [x1, h - 0.3, arch(x1) - 0.35],
      0.065,
      amber,
      0.072,
    );
  }
  face.bar(0, h + 0.42, 2, width - 0.6, 0.94, 0.18, bronze);
}

export function paddockSide(s: Station, a: Vector2, b: Vector2) {
  const x = (a.x + b.x) / 2 - s.x;
  const z = (a.y + b.y) / 2 - s.z;
  const along = z * s.lx - x * s.lz;
  const across = -s.lx * x - s.lz * z;
  return (
    across > 65 &&
    across < 78 &&
    along > 65 &&
    along < 397 &&
    (b.y - a.y) * s.lx - (b.x - a.x) * s.lz > 12
  );
}

function frontage(
  face: Frame,
  span: number,
  h: number,
  trim: Paint,
  main: boolean,
) {
  const levels = Math.max(1, Math.floor(h / 3.6));
  face.bar(0, h - 0.12, -0.07, span, 0.34, 0.29, trim);
  if (span < 6) return;
  if (main) portal(face, span, trim, levels);
  if (span < 11 || levels < 2) return;
  face.bar(0, 3.62, -0.21, span, 0.18, 0.5, pearl);
  face.bar(0, 3.45, -0.33, span - 0.4, 0.09, 0.11, trim);
  const n = Math.ceil(span / 7.8);
  for (let k = 0; k <= n; k++) {
    const x = (span - 0.3) * (k / n - 0.5);
    face.bar(x, (h + 3.62) / 2, -0.16, 0.28, h - 3.62, 0.42, trim);
  }
}

export function frontages(
  mesh: Builder,
  ring: Vector2[],
  building: Footprint,
  origin: Station,
  index: number,
) {
  const { height, kind } = building;
  const trim = [bronze, wine, pearl, lagoon, charcoal][index % 5] ?? pearl;
  const spans = ring.map((a, i) =>
    a.distanceTo(ring[(i + 1) % ring.length] ?? a),
  );
  const longest = Math.max(...spans);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const w = spans[i] ?? 0;
    if (w < 1.8) return;
    const face = new Frame(
      mesh,
      [(a.x + b.x) / 2, origin.y, (a.y + b.y) / 2],
      (b.x - a.x) / w,
      (b.y - a.y) / w,
    );
    if (kind === "carport") {
      face.bar(0, 3.05, 0, w, 0.17, 0.16, wine);
      if (w >= longest * 0.89) face.bar(0, 2.95, 0, w, 0.08, 0.1, amber);
    } else if (paddockSide(origin, a, b)) villa(face, w, height);
    else frontage(face, w, height, trim, w >= longest * 0.86);
  });
}
