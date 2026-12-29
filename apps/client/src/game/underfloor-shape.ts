const plan = [
  [-2.13, 0.525],
  [-1.46, 0.545],
  [-1.36, 0.585],
  [-1.2, 0.68],
  [-0.9, 0.74],
  [-0.4, 0.76],
  [0.2, 0.78],
  [0.55, 0.8],
  [0.64, 0.78],
  [0.68, 0.6],
  [0.715, 0.3],
  [0.96, 0.16],
] as const;
const slabBottom = 0.028;
const slabTop = 0.0635;
const slabBack = -2.13;
const slabFront = 0.96;
const diffuser = { front: -1.44, back: -2.18, side: 0.537, wall: 0.515 };
const slack = 0.012;
const edgeSlack = 0.03;

function planHalf(x: number): number {
  for (let i = 1; i < plan.length; i++) {
    const [x0, y0] = plan[i - 1] ?? [0, 0];
    const [x1, y1] = plan[i] ?? [0, 0];
    if (x <= x1) return y0 + ((y1 - y0) * Math.max(x - x0, 0)) / (x1 - x0);
  }
  return 0;
}

function oldRoof(x: number, across: number): number {
  const along = Math.max(0, (-1.45 - x) / 0.69);
  const arch = 1 - Math.min(across / 0.52, 1) ** 2;
  return 0.045 + 0.205 * along ** 1.6 + 0.03 * along * arch;
}

export function belowFloor(_x: number, _y: number, z: number): boolean {
  return z < slabTop;
}

export function hidesUnderfloor(x: number, y: number, z: number): boolean {
  const across = Math.abs(y);
  const inSlab = z > slabBottom && z < slabTop && x > slabBack && x < slabFront;
  if (inSlab && across < planHalf(x) + edgeSlack) return true;
  if (x > diffuser.front || x < diffuser.back) return false;
  if (across > diffuser.side) return false;
  const lift = across > diffuser.wall ? 0.03 : slack;
  return z < oldRoof(x, across) + lift;
}
