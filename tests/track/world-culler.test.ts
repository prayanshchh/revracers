import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import type { SphereTest } from "../../apps/client/src/game/cell-set.ts";
import type { ListedMesh } from "../../apps/client/src/game/listed-mesh.ts";
import {
  CulledMesh,
  frustumContains,
  WorldCuller,
} from "../../apps/client/src/game/world-culler.ts";
import {
  ScatterCuller,
  scatterOf,
} from "../../apps/client/src/game/scatter-culler.ts";

const cellSize = 200;
const columns = 10;

function strip(): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < columns; i++) {
    const x = i * cellSize + 50;
    const base = positions.length / 3;
    positions.push(x, 0, 10, x + 40, 0, 10, x, 0, 50, x + 40, 0, 50);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(new THREE.Uint32BufferAttribute(indices, 1));
  return new THREE.Mesh(geometry);
}

const seenBelow = (limit: number): SphereTest => ({
  intersectsSphere: (sphere) => sphere.center.x - sphere.radius < limit,
});

const indexOf = (mesh: THREE.Mesh) =>
  Array.from((mesh.geometry.index as THREE.BufferAttribute).array);

describe("world culler in-place mode", () => {
  test("collapses hidden triangles and keeps visible ones at their original offsets", () => {
    const mesh = strip();
    const original = indexOf(mesh);
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update(seenBelow(1000));
    const now = indexOf(mesh);
    expect(now).toHaveLength(original.length);
    now.forEach((vertex, i) => {
      const column = Math.floor(i / 6);
      expect(vertex).toBe(column * cellSize + 50 < 1000 ? original[i] : 0);
    });
  });

  test("restores the exact original index when a cell returns to view", () => {
    const mesh = strip();
    const original = indexOf(mesh);
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update(seenBelow(600));
    culled.update(seenBelow(Infinity));
    expect(indexOf(mesh)).toEqual(original);
    expect(mesh.geometry.drawRange.count).toBe(original.length);
  });

  test("trims only collapsed triangles after the last visible one", () => {
    const mesh = strip();
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update(seenBelow(500));
    expect(mesh.geometry.drawRange.start).toBe(0);
    expect(mesh.geometry.drawRange.count).toBe(3 * 6);
  });

  test("skips both collapsed ends without moving the middle triangles", () => {
    const mesh = strip();
    const original = indexOf(mesh);
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update({
      intersectsSphere: ({ center, radius }) =>
        center.x + radius > 600 && center.x - radius < 1100,
    });
    expect(mesh.geometry.drawRange).toEqual({ start: 18, count: 18 });
    expect(indexOf(mesh).slice(18, 36)).toEqual(original.slice(18, 36));
    culled.update(seenBelow(-1));
    expect(mesh.geometry.drawRange).toEqual({ start: 0, count: 0 });
    culled.update(seenBelow(Infinity));
    expect(mesh.geometry.drawRange).toEqual({
      start: 0,
      count: original.length,
    });
  });

  test("hides the mesh when nothing is in view", () => {
    const mesh = strip();
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update(seenBelow(-1));
    expect(mesh.visible).toBe(false);
    culled.update(seenBelow(Infinity));
    expect(mesh.visible).toBe(true);
  });

  test("keeps a triangle in view through any of its corners, not just its centre", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [0, 0, 0, 10, 0, 0, 0, 0, 10, 5000, 0, 0, 5010, 0, 0, 900, 0, 10],
        3,
      ),
    );
    geometry.setIndex(new THREE.Uint32BufferAttribute([0, 1, 2, 3, 4, 5], 1));
    const mesh = new THREE.Mesh(geometry);
    const culled = new CulledMesh(mesh, cellSize, true);
    const corner = new THREE.Vector3(900, 0, 10);
    culled.update({
      intersectsSphere: (sphere) => sphere.containsPoint(corner),
    });
    expect(indexOf(mesh).slice(3)).toEqual([3, 4, 5]);
  });
});

describe("world culler compact mode", () => {
  test.each([16, 32])(
    "preserves interleaved runs with %i-bit indices",
    (bits) => {
      const mesh = strip();
      const vertices = indexOf(mesh);
      const order = [3, 0, 5, 4, 3, 0, 8, 1, 9, 4];
      const indices = order.flatMap((column, i) => {
        const first = column * 6 + (i % 2) * 3;
        return vertices.slice(first, first + 3);
      });
      const Attribute =
        bits === 16 ? THREE.Uint16BufferAttribute : THREE.Uint32BufferAttribute;
      mesh.geometry.setIndex(new Attribute(indices, 1));
      const culled = new CulledMesh(mesh, cellSize, false);
      for (const limit of [1000, 200, 0, 600, Infinity]) {
        culled.update(seenBelow(limit));
        const visible = indices.filter(
          (vertex) => Math.floor(vertex / 4) * cellSize < limit,
        );
        expect(mesh.geometry.drawRange).toEqual({
          start: 0,
          count: visible.length,
        });
        expect(indexOf(mesh).slice(0, visible.length)).toEqual(visible);
      }
    },
  );

  test("shrinking a visible prefix only changes the draw length", () => {
    const mesh = strip();
    const culled = new CulledMesh(mesh, cellSize, false);
    culled.update(seenBelow(1000));
    expect(mesh.geometry.drawRange.count).toBe(30);
    expect(mesh.geometry.index?.updateRanges).toEqual([]);
    culled.update(seenBelow(Infinity));
    expect(mesh.geometry.index?.updateRanges).toEqual([
      { start: 30, count: 30 },
    ]);
  });

  test("keeps only visible triangles in their original order", () => {
    const mesh = strip();
    const original = indexOf(mesh);
    const culled = new CulledMesh(mesh, cellSize, false);
    culled.update(seenBelow(500));
    const count = mesh.geometry.drawRange.count;
    expect(count).toBe(3 * 6);
    expect(indexOf(mesh).slice(0, count)).toEqual(original.slice(0, count));
  });
});

describe("world culler uploads", () => {
  test("only uploads ranges WebGPU accepts for 16-bit indices", () => {
    const mesh = strip();
    const wide = indexOf(mesh);
    mesh.geometry.setIndex(new THREE.Uint16BufferAttribute(wide, 1));
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.update(seenBelow(450));
    const index = mesh.geometry.index as THREE.BufferAttribute;
    expect(index.updateRanges.length).toBeGreaterThan(0);
    for (const range of index.updateRanges) {
      expect((range.start * 2) % 4).toBe(0);
      expect((range.count * 2) % 4).toBe(0);
    }
  });
});

describe("scattered instances", () => {
  const count = 3000;

  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }

  function scattered() {
    const next = random(11);
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(2, 2),
      undefined,
      count,
    );
    const names = new THREE.InstancedBufferAttribute(
      new Float32Array(count),
      1,
    );
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [next() * 3000, next() * 20, next() * 3000];
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z));
      names.setX(i, i);
    }
    const placed = mesh.instanceMatrix.array.slice();
    const culler = new ScatterCuller(scatterOf(mesh, 80, [names]));
    return { mesh, names, placed, culler };
  }

  function within(x: number, z: number, reach: number) {
    return {
      intersectsSphere: ({ center, radius }: THREE.Sphere) =>
        Math.hypot(center.x - x, center.z - z) < reach + radius,
    };
  }

  function upload(gpu: Float32Array, attribute: THREE.BufferAttribute): void {
    for (const { start, count: size } of attribute.updateRanges)
      gpu.set(attribute.array.slice(start, start + size), start);
    attribute.clearUpdateRanges();
  }

  test("draws everything in sight, main view first, each with its own placement and tint", () => {
    const { mesh, names, placed, culler } = scattered();
    const matrices = new Float32Array(mesh.instanceMatrix.array);
    const tints = new Float32Array(names.array);
    let fewest = count;
    let fewestBehind = count;
    for (let step = 0; step < 80; step++) {
      const ahead = within(step * 40, 1500 + Math.sin(step / 5) * 900, 350);
      const rear = within(step * 40 - 500, 1500, 300);
      culler.update(ahead, rear);
      upload(matrices, mesh.instanceMatrix);
      upload(tints, names);
      const drawn = (view: SphereTest) => {
        const shown = new Set<number>();
        const misplaced: number[] = [];
        const { firstInstance } = mesh as { firstInstance?: number };
        const from = firstInstance ?? 0;
        for (let i = from; i < from + mesh.count; i++) {
          const name = Number(tints[i]);
          shown.add(name);
          for (let k = 0; k < 16; k++)
            if (matrices[i * 16 + k] !== placed[name * 16 + k])
              misplaced.push(name);
        }
        const missing: number[] = [];
        const sphere = new THREE.Sphere(new THREE.Vector3(), Math.SQRT2);
        for (let i = 0; i < count; i++) {
          sphere.center.fromArray(placed, i * 16 + 12);
          if (view.intersectsSphere(sphere) && !shown.has(i)) missing.push(i);
        }
        expect({ misplaced, missing, twice: mesh.count - shown.size }).toEqual({
          misplaced: [],
          missing: [],
          twice: 0,
        });
      };
      drawn(ahead);
      fewest = Math.min(fewest, mesh.count);
      culler.focus(true);
      drawn(rear);
      fewestBehind = Math.min(fewestBehind, mesh.count);
      culler.focus(false);
    }
    expect(fewest).toBeLessThan(count / 4);
    expect(fewestBehind).toBeLessThan(count / 4);
  });
});

describe("world culler hierarchy", () => {
  function scattered(count: number, seed: number): THREE.Mesh {
    let state = seed;
    const random = () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
    const positions: number[] = [];
    for (let i = 0; i < count; i++) {
      const x = (random() - 0.5) * 30000;
      const z = (random() - 0.5) * 30000;
      const y = random() * 300;
      const size = 1 + random() * 150;
      positions.push(x, y, z, x + size, y, z, x, y + size * 0.3, z + size);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setIndex(
      new THREE.Uint32BufferAttribute(
        Array.from({ length: count * 3 }, (_, i) => i),
        1,
      ),
    );
    return new THREE.Mesh(geometry);
  }

  function view(seed: number): THREE.Frustum {
    const camera = new THREE.PerspectiveCamera(
      40 + (seed % 5) * 12,
      1.7,
      1,
      41000,
    );
    const angle = seed * 1.37;
    camera.position.set(
      Math.cos(angle) * 4000,
      40 + seed * 3,
      Math.sin(angle) * 6000,
    );
    camera.lookAt(
      Math.cos(angle * 2.1) * 9000,
      0,
      Math.sin(angle * 0.7) * 9000,
    );
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
  }

  test("culls exactly the same triangles as testing every cell on its own", () => {
    const fast = scattered(6000, 7);
    const slow = scattered(6000, 7);
    const fastCulled = new CulledMesh(fast, cellSize, true);
    const slowCulled = new CulledMesh(slow, cellSize, true);
    let calls = 0;
    for (let seed = 0; seed < 40; seed++) {
      const frustum = view(seed);
      fastCulled.update({
        intersectsSphere: (sphere) => {
          calls++;
          return frustum.intersectsSphere(sphere);
        },
        containsSphere: (sphere) => frustumContains(frustum, sphere),
      });
      slowCulled.update({
        intersectsSphere: (sphere) => frustum.intersectsSphere(sphere),
      });
      expect(indexOf(fast)).toEqual(indexOf(slow));
      expect(fast.geometry.drawRange.count).toBe(slow.geometry.drawRange.count);
      expect(fast.visible).toBe(slow.visible);
    }
    expect(calls / 40).toBeLessThan(6000 / 4);
  });

  test("matches every cell on its own for planes cutting through the world", () => {
    const fast = scattered(4000, 11);
    const slow = scattered(4000, 11);
    const fastCulled = new CulledMesh(fast, cellSize, true);
    const slowCulled = new CulledMesh(slow, cellSize, true);
    for (let seed = 0; seed < 300; seed++) {
      const angle = seed * 2.399;
      const plane = new THREE.Plane(
        new THREE.Vector3(Math.cos(angle), 0.1, Math.sin(angle)).normalize(),
        ((seed % 13) - 6) * 2000,
      );
      const seen = (sphere: THREE.Sphere) =>
        plane.distanceToPoint(sphere.center) >= -sphere.radius;
      fastCulled.update({
        intersectsSphere: seen,
        containsSphere: (sphere) =>
          plane.distanceToPoint(sphere.center) >= sphere.radius,
      });
      slowCulled.update({ intersectsSphere: seen });
      expect(indexOf(fast)).toEqual(indexOf(slow));
    }
  });

  test("brings back cells that come into view after a long time hidden", () => {
    const mesh = strip();
    const original = indexOf(mesh);
    const culled = new CulledMesh(mesh, cellSize, true);
    for (let i = 0; i < 5; i++) culled.update(seenBelow(-1));
    expect(mesh.visible).toBe(false);
    culled.update(seenBelow(1000));
    culled.update(seenBelow(-1));
    culled.update(seenBelow(Infinity));
    expect(indexOf(mesh)).toEqual(original);
  });
});

describe("world culler narrow views", () => {
  function placed(): { root: THREE.Group; mesh: THREE.Mesh } {
    const root = new THREE.Group();
    const mesh = strip();
    root.add(mesh);
    return { root, mesh };
  }

  const narrowOf = (root: THREE.Group, mesh: THREE.Mesh) =>
    root.children.find((child) => child !== mesh) as THREE.Mesh;

  test("large opaque sections stay in place across turns and mirror views without rewriting the index", () => {
    const { root, mesh } = placed();
    const length = 18000;
    const original = indexOf(mesh);
    const data = Uint32Array.from(
      { length: columns * length },
      (_, at) => original[Math.floor(at / length) * 6 + (at % 6)] ?? 0,
    );
    const index = new THREE.BufferAttribute(data, 1);
    mesh.geometry.setIndex(index);
    const culled = new CulledMesh(mesh, cellSize, false);
    culled.addNarrowView();
    const groups = (item: THREE.Mesh) =>
      item.geometry.groups.map(({ start, count }) => [
        start / length,
        count / length,
      ]);
    const sees = (parity: number) => ({
      intersectsSphere: (sphere: THREE.Sphere) =>
        sphere.radius > 100 ||
        Math.floor(sphere.center.x / cellSize) % 2 === parity,
    });
    culled.update(seenBelow(Infinity), sees(0));
    expect(groups(mesh)).toEqual([
      [0, 1],
      [2, 1],
      [4, 1],
      [6, 1],
      [8, 1],
    ]);
    culled.focus(seenBelow(500));
    expect(groups(narrowOf(root, mesh))).toEqual([[0, 3]]);
    culled.focus(null);
    culled.update(sees(1));
    expect(groups(mesh)).toEqual([
      [1, 1],
      [3, 1],
      [5, 1],
      [7, 1],
      [9, 1],
    ]);
    culled.update(seenBelow(-1));
    expect(mesh.visible).toBe(false);
    culled.focus(seenBelow(500));
    expect(narrowOf(root, mesh).visible).toBe(true);
    expect(groups(narrowOf(root, mesh))).toEqual([[0, 3]]);
    culled.focus(null);
    expect(mesh.visible).toBe(false);
    culled.update(seenBelow(Infinity));
    expect(groups(mesh)).toEqual([[0, columns]]);
    expect(index.version).toBe(0);
    expect(index.updateRanges).toEqual([]);
  });

  test("draws every triangle of the cells the narrow view sees", () => {
    const { root, mesh } = placed();
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.addNarrowView();
    culled.update({ intersectsSphere: () => true });
    const sees = (sphere: THREE.Sphere) =>
      sphere.center.x + sphere.radius > 1100 &&
      sphere.center.x - sphere.radius < 1500;
    culled.focus({ intersectsSphere: sees });
    const narrow = narrowOf(root, mesh);
    expect(mesh.visible).toBe(false);
    expect(narrow.visible).toBe(true);
    const drawn = new Set<number>();
    for (const group of narrow.geometry.groups)
      for (let i = group.start; i < group.start + group.count; i++)
        drawn.add(i);
    for (let column = 0; column < columns; column++) {
      const x = column * cellSize + 50;
      const inView = x + 40 > 1100 && x < 1500;
      for (let i = column * 6; i < column * 6 + 6; i++)
        if (inView) expect(drawn.has(i)).toBe(true);
    }
    expect(drawn.size).toBeLessThan(columns * 6);
  });

  test("the mirror uses the compacted offsets when hidden columns disappear and return", () => {
    const { root, mesh } = placed();
    mesh.material = new THREE.MeshBasicMaterial({ transparent: true });
    const culled = new CulledMesh(mesh, cellSize, false);
    culled.addNarrowView();
    const focus = () => {
      culled.focus({
        intersectsSphere: ({ center, radius }) =>
          center.x + radius > 800 && center.x - radius < 1190,
      });
      const groups = narrowOf(root, mesh).geometry.groups.slice();
      culled.focus(null);
      return groups;
    };
    culled.update({
      intersectsSphere: ({ center, radius }) => center.x + radius > 600,
    });
    expect(focus()).toEqual([{ start: 6, count: 12, materialIndex: 0 }]);
    culled.update(seenBelow(Infinity));
    expect(focus()).toEqual([{ start: 24, count: 12, materialIndex: 0 }]);
    culled.update(seenBelow(500));
    expect(focus()).toEqual([]);
  });

  test("hands the scene back to the main mesh after the narrow render", () => {
    const { root, mesh } = placed();
    const culled = new CulledMesh(mesh, cellSize, true);
    culled.addNarrowView();
    culled.update(seenBelow(500));
    culled.focus({ intersectsSphere: () => true });
    culled.focus(null);
    expect(mesh.visible).toBe(true);
    expect(narrowOf(root, mesh).visible).toBe(false);
    culled.update(seenBelow(-1));
    culled.focus({ intersectsSphere: () => true });
    culled.focus(null);
    expect(mesh.visible).toBe(false);
  });
});

describe("world culler shadow cascades", () => {
  function wall(): THREE.Group {
    const positions: number[] = [];
    const indices: number[] = [];
    const count = 6000;
    for (let i = 0; i < count; i++) {
      const x = (i / count) * 3000;
      const base = positions.length / 3;
      positions.push(x, 0, 0, x + 0.4, 0, 0, x, 2, 0);
      indices.push(base, base + 1, base + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setIndex(new THREE.Uint32BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry);
    mesh.castShadow = true;
    const root = new THREE.Group();
    root.add(mesh);
    root.updateMatrixWorld(true);
    return root;
  }

  const casters = (root: THREE.Group, layer: number) =>
    root.children.filter(
      (child) => child.layers.mask === 1 << layer,
    ) as THREE.Mesh[];

  const drawnX = (mesh: THREE.Mesh) => {
    const index = mesh.geometry.index as THREE.BufferAttribute;
    const position = mesh.geometry.getAttribute("position");
    const { starts, counts, size } = (mesh as ListedMesh).drawList;
    const xs: number[] = [];
    for (let run = 0; run < size; run++)
      for (let i = 0; i < (counts[run] ?? 0); i += 3)
        xs.push(position.getX(index.getX((starts[run] ?? 0) + i)));
    return xs;
  };

  test("a reused shadow skips visibility work and catches up on the next redraw", () => {
    const root = wall();
    const culler = new WorldCuller(root, [2]);
    culler.bake();
    const main = { intersectsSphere: () => true };
    let redraw = true;
    let x = 0;
    let checks = 0;
    const shadow = {
      needsUpdate: () => redraw,
      intersectsSphere: (sphere: THREE.Sphere) => {
        checks++;
        return Math.abs(sphere.center.x - x) < sphere.radius + 150;
      },
    };
    culler.update(main, [shadow]);
    const [mesh] = casters(root, 2);
    if (!mesh) throw new Error("missing shadow caster");
    expect(drawnX(mesh)).toContain(0);
    x = 3000;
    checks = 0;
    redraw = false;
    culler.update(main, [shadow]);
    expect(checks).toBe(0);
    expect(drawnX(mesh)).toContain(0);
    redraw = true;
    culler.update(main, [shadow]);
    expect(checks).toBeGreaterThan(0);
    expect(Math.min(...drawnX(mesh))).toBeGreaterThan(2600);
    expect(drawnX(mesh)).toContain(2999.5);
  });

  test("gives each cascade its own caster culled by that cascade alone", () => {
    const root = wall();
    const culler = new WorldCuller(root, [2, 3]);
    culler.bake();
    const near = (sphere: THREE.Sphere) =>
      sphere.center.x - sphere.radius < 200;
    const far = (sphere: THREE.Sphere) =>
      sphere.center.x + sphere.radius > 2500;
    culler.update({ intersectsSphere: () => true }, [
      { intersectsSphere: near },
      { intersectsSphere: far },
    ]);
    const [first] = casters(root, 2);
    const [second] = casters(root, 3);
    if (!first || !second) throw new Error("missing cascade casters");
    expect(first.castShadow && second.castShadow).toBe(true);
    const nearX = drawnX(first);
    const farX = drawnX(second);
    expect(nearX.length).toBeGreaterThan(0);
    expect(farX.length).toBeGreaterThan(0);
    expect(Math.max(...nearX)).toBeLessThan(400);
    expect(Math.min(...farX)).toBeGreaterThan(2300);
    expect(nearX).toContain(0);
    expect(farX.some((x) => x > 2990)).toBe(true);
  });

  test("casts every triangle in reach once, where its mesh stands", () => {
    const root = new THREE.Group();
    const triangles = (count: number, size: number, shift: number) => {
      const points = Array.from(
        { length: count * 9 },
        (_, i) => ((i * 7919) % 997) * (size / 997) + shift,
      );
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(points, 3),
      );
      geometry.setIndex(Array.from({ length: count * 3 }, (_, i) => i));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry);
      mesh.castShadow = true;
      root.add(mesh);
      return mesh;
    };
    const big = triangles(6000, 3000, 0);
    const small = triangles(50, 80, 400);
    small.position.set(10, 20, 30);
    small.rotation.set(0.4, 1.1, -0.3);
    const silent = triangles(40, 60, 100);
    silent.castShadow = false;
    root.updateMatrixWorld(true);
    const cornersOf = (mesh: THREE.Mesh) => {
      const position = mesh.geometry.getAttribute("position");
      return Array.from({ length: position.count }, (_, i) =>
        new THREE.Vector3()
          .fromBufferAttribute(position, i)
          .applyMatrix4(mesh.matrixWorld),
      );
    };
    const keys = (corners: THREE.Vector3[]) =>
      Array.from({ length: corners.length / 3 }, (_, t) =>
        corners
          .slice(t * 3, t * 3 + 3)
          .map(({ x, y, z }) => [x, y, z].map((v) => v.toFixed(2)).join())
          .join(" "),
      ).sort();
    const bigCorners = keys(cornersOf(big));
    const smallCorners = keys(cornersOf(small));
    const culler = new WorldCuller(root, [2, 3], (mesh) =>
      mesh === big ? 1 : 2,
    );
    culler.bake();
    const everywhere = { intersectsSphere: () => true };
    culler.update(everywhere, [everywhere, everywhere]);
    const drawn = (layer: number) => {
      const [mesh] = casters(root, layer) as ListedMesh[];
      if (!mesh) throw new Error("missing caster");
      const index = mesh.geometry.index as THREE.BufferAttribute;
      const all = cornersOf(mesh);
      const { starts, counts, size } = mesh.drawList;
      const corners: THREE.Vector3[] = [];
      for (let run = 0; run < size; run++)
        for (let i = 0; i < (counts[run] ?? 0); i++)
          corners.push(
            all[index.getX((starts[run] ?? 0) + i)] as THREE.Vector3,
          );
      return keys(corners);
    };
    expect(drawn(2)).toEqual([...bigCorners, ...smallCorners].sort());
    expect(drawn(3)).toEqual(smallCorners);
    expect([big, small, silent].some((mesh) => mesh.castShadow)).toBe(false);
  });
});
