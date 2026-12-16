import * as THREE from "three/webgpu";
import { expect, test } from "vitest";
import { flatWelded } from "../../apps/client/src/game/flat-weld.ts";

const rounded = (values: number[]) =>
  values.map((value) => (Math.abs(value) < 1e-6 ? 0 : value).toFixed(5)).join();

function read(geometry: THREE.BufferGeometry, name: string, vertex: number) {
  const attribute = geometry.getAttribute(name);
  return rounded(
    Array.from({ length: attribute.itemSize }, (_, k) =>
      Number(attribute.array[vertex * attribute.itemSize + k]),
    ),
  );
}

function faces(geometry: THREE.BufferGeometry, perFace: string[]): string[] {
  const { index } = geometry;
  const count = index?.count ?? geometry.getAttribute("position").count;
  const at = (i: number) => (index ? index.getX(i) : i);
  const list: string[] = [];
  for (let i = 0; i < count; i += 3) {
    const corners = [0, 1, 2].map((k) => read(geometry, "position", at(i + k)));
    const turns = [0, 1, 2].map((k) =>
      [0, 1, 2].map((s) => corners[(k + s) % 3]).join(" "),
    );
    const flat = perFace.map((name) => read(geometry, name, at(i)));
    list.push([turns.sort()[0], ...flat].join(" | "));
  }
  return list.sort();
}

test("each face keeps its place, winding and tint with fewer vertices", () => {
  const shapes = [
    new THREE.BoxGeometry(2, 1, 4).toNonIndexed(),
    new THREE.OctahedronGeometry(1, 1),
    new THREE.ConeGeometry(1, 1, 7, 1).toNonIndexed(),
  ];
  for (const shape of shapes) {
    shape.deleteAttribute("uv");
    shape.deleteAttribute("normal");
    const { count } = shape.getAttribute("position");
    shape.setAttribute(
      "glazed",
      new THREE.Float32BufferAttribute(
        Array.from({ length: count }, (_, i) => Math.floor(i / 6) % 3),
        1,
      ),
    );
    const perFace = ["glazed"];
    const result = flatWelded(shape, perFace);
    expect(faces(result, perFace)).toEqual(faces(shape, perFace));
    expect(result.getAttribute("position").count).toBeLessThan(count / 2);
  }
});
