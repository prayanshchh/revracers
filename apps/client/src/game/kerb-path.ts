import { edgeBetween } from "./edge-curve.ts";

export interface KerbTrack {
  length: number;
  centerline: {
    x: number;
    z: number;
    width: number;
    left?: number;
    right?: number;
  }[];
}

interface Walk {
  length: number;
  walked: number[];
}

const paceStep = 0.5;
const lineStep = 0.05;

function between(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function beside(
  { length, centerline }: KerbTrack,
  s: number,
  sign: number,
  out: number,
): [number, number] {
  const count = centerline.length;
  const side = sign > 0 ? "left" : "right";
  const at = (k: number) => centerline[((k % count) + count) % count];
  const lined = (k: number, across: number): [number, number] => {
    const [prev, here, next] = [at(k - 1), at(k), at(k + 1)];
    if (!prev || !here || !next) throw new Error("track has no centreline");
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const share = (sign * across) / Math.hypot(dx, dz);
    return [here.x + dz * share, here.z - dx * share];
  };
  const mixed = (
    f: number,
    across: (k: number) => number,
  ): [number, number] => {
    const i = Math.floor(f);
    const [a, b] = [lined(i, across(i)), lined(i + 1, across(i + 1))];
    return [between(a[0], b[0], f - i), between(a[1], b[1], f - i)];
  };
  const line = (f: number) => {
    const i = Math.floor(f);
    const edge = edgeBetween(centerline, i, f - i, side);
    return mixed(f, () => edge);
  };
  const f = (s / length) * count;
  if (at(Math.floor(f))?.[side] === undefined)
    return mixed(f, (k) => edgeBetween(centerline, k, 0, side) + out);
  const [x, z] = line(f);
  const [prev, next] = [line(f - lineStep), line(f + lineStep)];
  const [dx, dz] = [next[0] - prev[0], next[1] - prev[1]];
  const across = (sign * out) / Math.hypot(dx, dz);
  return [x + dz * across, z - dx * across];
}

export function kerbWalk(
  track: KerbTrack,
  span: { side: string; from: number; width: number },
  length: number,
): number[] {
  const steps = Math.max(1, Math.ceil(length / paceStep));
  const sign = span.side === "left" ? 1 : -1;
  const at = (k: number) =>
    beside(track, span.from + (length * k) / steps, sign, span.width / 2);
  const walked = [0];
  let [x, z] = at(0);
  for (let k = 1; k <= steps; k++) {
    const [nextX, nextZ] = at(k);
    walked.push((walked[k - 1] ?? 0) + Math.hypot(nextX - x, nextZ - z));
    [x, z] = [nextX, nextZ];
  }
  return walked;
}

export function walkedAt({ length, walked }: Walk, done: number): number {
  const last = walked.length - 1;
  const f = Math.min(Math.max(done / length, 0), 1) * last;
  const i = Math.min(Math.floor(f), last - 1);
  return between(walked[i] ?? 0, walked[i + 1] ?? 0, f - i);
}

export function doneAt({ length, walked }: Walk, metres: number): number {
  const last = walked.length - 1;
  const found = walked.findIndex((at, i) => i > 0 && at >= metres);
  const i = found < 0 ? last : found;
  const [a, b] = [walked[i - 1] ?? 0, walked[i] ?? 0];
  return ((i - 1 + (metres - a) / (b - a)) * length) / last;
}
