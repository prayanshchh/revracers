import {
  type Ground,
  type StandParts,
  type StandSpec,
  tierFrames,
} from "./grandstand.ts";
import { planted } from "./stand-footing.ts";
import { footAt, girder } from "./stand-structure.ts";
import { box, place, type Station, stationAt, up } from "./training-layout.ts";

const first = -2;
const last = 197;
const pitch = (last - first) / 12;
const suiteFront = 48.1;
const suiteBack = 59.4;
const roofLevel = 20;

type Grade = (d: number, along?: number) => number;

interface Truss {
  parts: StandParts;
  point: (s: number, d: number, h: number) => number[];
  axes: number[][];
  s: number;
}

function columns(truss: Truss, grade: Grade) {
  const { parts, point, axes, s } = truss;
  const [side = [], , out = []] = axes;
  const section = {
    at: (d: number, h: number) => point(s, d, h),
    grade,
    side,
    out,
  };
  for (const d of [suiteFront, suiteBack])
    planted(parts, footAt(section, d), {
      size: [0.7, 0.8],
      top: roofLevel,
      cast: true,
      main: true,
    });
  for (const h of [16.17, 19.71])
    girder(parts, point(s, 47.7, h), point(s, 60, h), 0.69);
}

function bearings(truss: Truss) {
  const { parts, point, axes, s } = truss;
  for (const offset of [-5.2, 0, 5.2]) {
    const x = s + offset;
    if (x < first || x > last) continue;
    box(
      parts.frame,
      point(x, offset === 0 ? 52 : 50, 20.03),
      [0.62, 0.13, 0.59],
      axes,
    );
  }
}

function bay(truss: Truss) {
  const { parts, point, axes, s } = truss;
  const next = s + pitch;
  if (next > last + 0.01) return;
  for (const d of [50, 52])
    girder(parts, point(s, d, 19.75), point(next, d, 19.75), 0.59);
  box(
    parts.aisle,
    point(s + pitch / 2, 53.55, 16.39),
    [pitch / 2 + 0.03, 0.21, 6.45],
    axes,
  );
}

export function suiteSupports(
  parts: StandParts,
  list: Station[],
  length: number,
  ground: Ground,
  upper?: StandSpec,
) {
  if (upper)
    tierFrames(
      list,
      length,
      upper,
      parts,
      ground,
      suiteFront - (upper.lateral ?? 0),
    );
  const station = (s: number) => stationAt(list, length, s);
  const point = (s: number, d: number, h: number) => place(station(s), -d, h);
  for (let i = 0; i <= 12; i++) {
    const s = first + pitch * i;
    const st = station(s);
    const truss: Truss = {
      parts,
      point,
      axes: [[st.lz, 0, -st.lx], up, [-st.lx, 0, -st.lz]],
      s,
    };
    const [side = []] = truss.axes;
    columns(truss, (d, along = 0) => {
      const x = st.x + (side[0] ?? 0) * along;
      const z = st.z + (side[2] ?? 0) * along;
      return ground({ ...st, x, z }, -d) - st.y;
    });
    bearings(truss);
    bay(truss);
  }
}
