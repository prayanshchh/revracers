import { Builder, type Part, up } from "./training-layout.ts";

export interface Raceway {
  line: number[];
  width: number;
  kind?: string;
}

type Ground = (x: number, z: number) => number;

const lift = 0.05;
const karting = 1;

export function oasisRaceways(raceways: Raceway[], ground: Ground): Part {
  const mesh = new Builder(2);
  for (const way of raceways) {
    const points: [number, number][] = [];
    for (let i = 0; i + 1 < way.line.length; i += 2)
      points.push([way.line[i] ?? 0, way.line[i + 1] ?? 0]);
    if (points.length < 2) continue;
    const half = way.width / 2;
    const kind = way.kind === "karting" ? karting : 0;
    const first = mesh.count;
    let run = 0;
    points.forEach(([x, z], i) => {
      const [px, pz] = points[Math.max(0, i - 1)] ?? [x, z];
      const [nx, nz] = points[Math.min(points.length - 1, i + 1)] ?? [x, z];
      const length = Math.hypot(nx - px, nz - pz) || 1;
      const lx = (nz - pz) / length;
      const lz = -(nx - px) / length;
      if (i > 0) run += Math.hypot(x - px, z - pz);
      for (const side of [-1, 1]) {
        const vx = x + lx * half * side;
        const vz = z + lz * half * side;
        mesh.vertex([vx, ground(vx, vz) + lift, vz], up, [
          [run, half * side],
          [half, kind],
        ]);
      }
    });
    for (let i = 0; i + 1 < points.length; i++) {
      const a = first + i * 2;
      mesh.quad(a, a + 2, a + 3, a + 1);
    }
  }
  return mesh.part("other circuits", "track oasis raceway");
}
