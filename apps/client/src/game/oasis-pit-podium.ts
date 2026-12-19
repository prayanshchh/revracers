import { type Block, kinds, type PitPlan, plan } from "./oasis-pit-plan.ts";
import { podiumPrint } from "./oasis-pit-signs.ts";

const pod = plan.podium;
const { storeys: level, facade } = plan;

function finishU(pit: PitPlan, block: Block): number {
  const line = pit.site.list[0];
  if (!line) return pit.length / 2;
  const [u] = block.local(line.x, line.z);
  const inner = pit.cores.filter((core) => !core.end);
  let best = u;
  let gap = Infinity;
  for (const core of inner) {
    const mid = (core.u0 + core.u1) / 2;
    if (Math.abs(mid - u) < gap) {
      gap = Math.abs(mid - u);
      best = mid;
    }
  }
  return best;
}

function steps(block: Block, u: number, out: number, floor: number) {
  const [third = 0, first = 0, second = 0] = pod.steps;
  const heights = [second, first, third];
  heights.forEach((rise, k) => {
    const centre = u + (k - 1) * pod.step;
    block.box(
      [centre - pod.step / 2 + 0.05, centre + pod.step / 2 - 0.05],
      [out + 1.4, out + 3.0],
      [floor, floor + rise],
      "white",
    );
    block.box(
      [centre - pod.step / 2 + 0.05, centre + pod.step / 2 - 0.05],
      [out + 1.38, out + 1.4],
      [floor + rise - 0.25, floor + rise - 0.05],
      "capRed",
    );
  });
}

function balustrade(
  block: Block,
  span: [number, number],
  out: number,
  floor: number,
) {
  block.box(
    span,
    [out, out + 0.04],
    [floor + 0.1, floor + 1.05],
    "glass",
    kinds.glass,
  );
  block.box(
    span,
    [out - 0.04, out + 0.08],
    [floor + 1.05, floor + 1.12],
    "rail",
    kinds.metal,
  );
  for (let u = span[0]; u <= span[1] + 0.01; u += (span[1] - span[0]) / 8)
    block.box(
      [u - 0.04, u + 0.04],
      [out, out + 0.06],
      [floor, floor + 1.05],
      "rail",
      kinds.metal,
    );
}

export function podium(pit: PitPlan, block: Block, signs: Block) {
  const u = finishU(pit, block);
  const span: [number, number] = [u - pod.along / 2, u + pod.along / 2];
  const out = -pod.reach;
  const floor = level.slab;
  block.box(
    span,
    [out, -facade.overhang],
    [floor - 0.45, floor],
    "cream",
    kinds.stone,
  );
  block.box(span, [out, 0.4], [floor, floor + 0.03], "carpet");
  for (const k of [0.15, 0.5, 0.85]) {
    const at = span[0] + (span[1] - span[0]) * k;
    block.beam(
      [at, out + 0.3, floor - 0.45],
      [at, 0.5, floor - 2.4],
      0.22,
      "steel",
      kinds.metal,
    );
  }
  steps(block, u, out, floor + 0.03);
  balustrade(block, span, out, floor);
  for (const end of span)
    balustrade(block, [end - 0.02, end + 0.02], out, floor);
  block.box(span, [0.4, 0.7], [floor, floor + pod.canopy - 0.4], "white");
  block.box(
    [u - 4.5, u + 4.5],
    [-0.7, -0.42],
    [floor + 1.6, floor + 3.9],
    "screen",
  );
  podiumPrint(signs, [u - 4.42, u + 4.42], [floor + 1.65, floor + 3.85], -0.71);
  block.box(
    [span[0] - 0.5, span[1] + 0.5],
    [out - 0.6, 0.7],
    [floor + pod.canopy, floor + pod.canopy + 0.35],
    "white",
  );
  block.box(
    [span[0] - 0.5, span[1] + 0.5],
    [out - 0.62, out - 0.58],
    [floor + pod.canopy - 0.5, floor + pod.canopy + 0.35],
    "capRed",
  );
  for (const offset of [-5.1, -1.7, 1.7, 5.1]) {
    const x = u + offset;
    const soffit = floor + pod.canopy;
    block.box(
      [x - 0.48, x + 0.48],
      [out + 0.84, out + 1.18],
      [soffit - 0.15, soffit],
      "steel",
      kinds.metal,
    );
    block.box(
      [x - 0.41, x + 0.41],
      [out + 0.88, out + 1.14],
      [soffit - 0.16, soffit - 0.14],
      "lamp",
    );
  }
  for (const end of span)
    block.beam(
      [end, out + 0.2, floor],
      [end, out + 0.2, floor + pod.canopy],
      0.1,
      "white",
      kinds.metal,
    );
}
