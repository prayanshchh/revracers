import { describe, expect, it } from "vitest";
import {
  hungBanner,
  hungWall,
  printLong,
} from "../../apps/client/src/game/hung-print.ts";
import type { Part } from "../../apps/client/src/game/training-layout.ts";

const tall = 1.1;
const wallAt = 8;
const sheetLong = printLong / 2;
const list = Array.from({ length: 200 }, (_, k) => ({ x: 0, z: k * 2 }));

function flatPrint(way: 1 | -1): Part {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= 100; k++)
    for (const height of [0, tall]) {
      position.push(wallAt, height, k * 2);
      normal.push(-1, 0, 0);
      uv.push((way * k * 2) / printLong + 300, height ? 0.1 : 0.2);
    }
  for (let a = 0; a < 200; a += 2)
    index.push(
      ...(way > 0
        ? [a, a + 2, a + 3, a, a + 3, a + 1]
        : [a, a + 1, a + 3, a, a + 3, a + 2]),
    );
  return {
    name: "print",
    material: "track wall wraps",
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    uvs: [new Float32Array(uv)],
    index: new Uint32Array(index),
  };
}

function pointsOf(part: Part) {
  return Array.from({ length: part.position.length / 3 }, (_, k) => ({
    out: wallAt - (part.position[k * 3] ?? 0),
    height: part.position[k * 3 + 1] ?? 0,
    along: part.position[k * 3 + 2] ?? 0,
  }));
}

function backFacing(part: Part): number {
  const corners = pointsOf(part);
  const points = Array.from(part.index, (k) => corners[k]);
  let wrong = 0;
  for (let k = 0; k < points.length; k += 3) {
    const [a, b, c] = points.slice(k, k + 3);
    if (!a || !b || !c) throw new Error("triangle without corners");
    const facing =
      (b.height - a.height) * (c.along - a.along) -
      (b.along - a.along) * (c.height - a.height);
    if (facing > 1e-7) wrong++;
  }
  return wrong;
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

describe.each([1, -1] as const)("prints hung along a wall (%i)", (way) => {
  const [board, foot] = hungWall(flatPrint(way), list as never) as [Part, Part];
  const [cloth, top] = hungBanner(flatPrint(way)) as [Part, Part];

  it("keeps every board in front of its wall and off the road", () => {
    for (const { out } of [...pointsOf(board), ...pointsOf(cloth)]) {
      expect(out).toBeGreaterThan(0.002);
      expect(out).toBeLessThan(0.07);
    }
  });

  it("leaves no neighbouring sheets in one plane", () => {
    const depths = Array.from({ length: 44 }, (_, k) =>
      mean(
        pointsOf(board)
          .filter(
            ({ along, height }) =>
              height > 1 &&
              along > (k + 0.2) * sheetLong &&
              along < (k + 0.8) * sheetLong,
          )
          .map(({ out }) => out),
      ),
    );
    const steps = depths.slice(1).map((d, k) => Math.abs(d - (depths[k] ?? 0)));
    expect(steps.filter((step) => step > 0.004).length).toBeGreaterThan(
      steps.length * 0.7,
    );
  });

  it("carries the lettering across every joint without a step", () => {
    const points = pointsOf(board);
    const uvs = board.uvs[0] ?? new Float32Array();
    let joints = 0;
    for (let k = 0; k + 3 < points.length; k += 3) {
      const [a, b] = [points[k + 1], points[k + 4]];
      if (!a || !b || a.along !== b.along) continue;
      joints++;
      expect(Math.abs(a.out - b.out)).toBeLessThan(0.001);
      const printed = (point: typeof a, at: number) =>
        point.height - (tall * ((uvs[at * 2 + 1] ?? 0) - 0.2)) / -0.1;
      expect(printed(a, k + 1)).toBeCloseTo(printed(b, k + 4), 4);
    }
    expect(joints).toBeGreaterThan(40);
  });

  it("covers the gap a raised hem or a sagging top opens", () => {
    const hem = pointsOf(board).filter(({ height }) => height < 0.2);
    const sag = pointsOf(cloth).filter(({ height }) => height > 0.9);
    const footTop = Math.max(...pointsOf(foot).map(({ height }) => height));
    const topFoot = Math.min(...pointsOf(top).map(({ height }) => height));
    expect(Math.max(...hem.map(({ height }) => height))).toBeLessThan(footTop);
    expect(Math.min(...sag.map(({ height }) => height))).toBeGreaterThan(
      topFoot,
    );
  });

  it("faces the road everywhere", () => {
    for (const part of [board, foot, cloth, top])
      expect(backFacing(part)).toBe(0);
  });
});
