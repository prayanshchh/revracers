export const span = 204;
export const bow = 14;
export const bowTurns = 3 * Math.PI;
export const barge = 17;
const curtain = 0;
const oarsman = 1;
const shooter = 2;

interface Nozzle {
  x: number;
  z: number;
  along: number;
  kind: number;
}

function row(count: number, kind: number, offset: number): Nozzle[] {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1) - 0.5;
    return {
      x: bow * Math.cos(t * bowTurns) + offset,
      z: t * span,
      along: t,
      kind,
    };
  });
}

function ring(count: number, centre: number, kind: number): Nozzle[] {
  return Array.from({ length: count }, (_, i) => {
    const turn = (i / count) * Math.PI * 2;
    const z = centre + Math.sin(turn) * barge;
    return {
      x: -bow * 1.6 + Math.cos(turn) * barge,
      z,
      along: z / span,
      kind,
    };
  });
}

export const nozzles: Nozzle[] = [
  ...row(168, curtain, 0),
  ...row(64, oarsman, -3.2),
  ...ring(26, 0, oarsman),
  ...ring(22, -span * 0.31, oarsman),
  ...ring(22, span * 0.31, oarsman),
  ...row(30, shooter, -5.5),
];
