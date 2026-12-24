import type { Part } from "./training-layout.ts";

const keySpan = 67108864;

export function refined(part: Part, longestEdge: number): Part {
  const position = Array.from(part.position);
  const normal = Array.from(part.normal);
  const uvs = part.uvs.map((uv) => Array.from(uv));
  const index: number[] = [];
  const middles = new Map<number, number>();
  const between = (list: number[], size: number, a: number, b: number) => {
    for (let k = 0; k < size; k++)
      list.push(((list[a * size + k] ?? 0) + (list[b * size + k] ?? 0)) / 2);
  };
  const middle = (a: number, b: number): number => {
    const key = Math.min(a, b) * keySpan + Math.max(a, b);
    const known = middles.get(key);
    if (known !== undefined) return known;
    const made = position.length / 3;
    between(position, 3, a, b);
    between(normal, 3, a, b);
    for (const uv of uvs) between(uv, 2, a, b);
    middles.set(key, made);
    return made;
  };
  const reach = (a: number, b: number) =>
    Math.hypot(
      (position[a * 3] ?? 0) - (position[b * 3] ?? 0),
      (position[a * 3 + 2] ?? 0) - (position[b * 3 + 2] ?? 0),
    );
  const waiting = Array.from(part.index);
  while (waiting.length >= 3) {
    const c = waiting.pop() ?? 0;
    const b = waiting.pop() ?? 0;
    const a = waiting.pop() ?? 0;
    const ab = reach(a, b);
    const bc = reach(b, c);
    const ca = reach(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= longestEdge) index.push(a, b, c);
    else if (ab === longest) {
      const m = middle(a, b);
      waiting.push(a, m, c, m, b, c);
    } else if (bc === longest) {
      const m = middle(b, c);
      waiting.push(a, b, m, a, m, c);
    } else {
      const m = middle(c, a);
      waiting.push(a, b, m, m, b, c);
    }
  }
  return {
    ...part,
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    uvs: uvs.map((uv) => new Float32Array(uv)),
    index: new Uint32Array(index),
  };
}
