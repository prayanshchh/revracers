import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { welded } from "../../apps/client/src/game/weld.ts";

function soup(): THREE.BufferGeometry {
  const box = new THREE.SphereGeometry(40, 12, 8).toNonIndexed();
  const count = box.getAttribute("position").count;
  const tint = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    tint[i * 2] = i % 6 < 3 ? 0.1 : 0.1 + 1e-8;
    tint[i * 2 + 1] = i % 12 < 6 ? 0 : 1;
  }
  box.setAttribute("tint", new THREE.BufferAttribute(tint, 2));
  return box;
}

describe("welding identical vertices", () => {
  test("keeps every corner's exact values and drops only true duplicates", () => {
    const before = soup();
    const after = welded(before);
    const index = after.index?.array ?? [];
    expect(index.length).toBe(before.getAttribute("position").count);
    for (const name of Object.keys(before.attributes)) {
      const { array, itemSize } = before.getAttribute(name);
      const kept = after.getAttribute(name);
      const wrong: number[] = [];
      for (let i = 0; i < index.length; i++)
        for (let k = 0; k < itemSize; k++)
          if (
            !Object.is(
              kept.array[Number(index[i]) * itemSize + k],
              array[i * itemSize + k],
            )
          )
            wrong.push(i);
      expect({ name, wrong }).toEqual({ name, wrong: [] });
    }
    const rows = new Set<string>();
    const count = after.getAttribute("position").count;
    for (let i = 0; i < count; i++)
      rows.add(
        Object.values(after.attributes)
          .flatMap(({ array, itemSize }) =>
            Array.from(array.slice(i * itemSize, (i + 1) * itemSize), (v) =>
              Object.is(v, -0) ? "-0" : String(v),
            ),
          )
          .join(" "),
      );
    expect(rows.size).toBe(count);
    expect(count).toBeLessThan(index.length);
  });
});
