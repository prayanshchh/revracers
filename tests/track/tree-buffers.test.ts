import * as THREE from "three/webgpu";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Dress, Trees } from "../../apps/client/src/game/scenery-trees.ts";

vi.mock("../../apps/client/src/game/asset-store.ts", () => ({}));

const everyDevice = 8;
const matricesAsBuffer = 1100;

interface Built {
  scene: THREE.Scene;
  material: THREE.Material;
  camera: THREE.Camera;
  context: { material: THREE.Material };
  build(): void;
  getAttributesArray(): { name: string; node?: { attribute?: Slot } }[];
}

type Slot = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function vertexBuffers(renderer: THREE.WebGPURenderer, mesh: THREE.Mesh) {
  const { backend } = renderer as unknown as {
    backend: {
      createNodeBuilder(mesh: THREE.Mesh, on: THREE.WebGPURenderer): Built;
    };
  };
  const builder = backend.createNodeBuilder(mesh, renderer);
  const material = mesh.material as THREE.Material;
  builder.scene = new THREE.Scene();
  builder.material = material;
  builder.camera = new THREE.PerspectiveCamera();
  builder.context.material = material;
  builder.build();
  const slots = builder
    .getAttributesArray()
    .map(
      ({ name, node }) => node?.attribute ?? mesh.geometry.getAttribute(name),
    );
  return new Set(
    slots.map((slot) =>
      slot instanceof THREE.InterleavedBufferAttribute ? slot.data : slot,
    ),
  ).size;
}

beforeEach(() => {
  const picture = { width: 3072, height: 2048, close: () => undefined };
  vi.spyOn(THREE.ImageBitmapLoader.prototype, "loadAsync").mockResolvedValue(
    picture,
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { drawImage: () => undefined };
      }
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const dresses: Record<string, Dress> = {
  "trees on uneven ground": { shadowAtFoot: true, shadeOn: () => 0 },
  "trees on flat ground": { shadowAtFoot: true, shadeOn: "flat" },
  "trees under lamps": { lamplit: [1, 1, 1] },
};

test.each(Object.entries(dresses))(
  "%s are drawn with few enough vertex buffers for every graphics card",
  async (_, dress) => {
    const rows = Array.from({ length: matricesAsBuffer * 2 }, (_, i) => [
      ...[i % 1400, 0, 0, 8],
      ...[4, 0.3, i % 2, 0],
    ]);
    const trees = await Trees.load(
      Promise.resolve(Float32Array.from(rows.flat())),
      1,
      ["palm"],
      dress,
    );
    trees.update(
      new THREE.Vector3(0, 2, 40),
      new THREE.Vector3(0.6, 0.76, 0.2),
      new THREE.Color(1, 1, 1),
    );
    const renderer = new THREE.WebGPURenderer({
      canvas: { style: {}, addEventListener: () => undefined } as never,
    });
    vi.spyOn(renderer, "hasFeature").mockReturnValue(false);
    Object.assign(renderer.backend, {
      device: {
        limits: { maxUniformBufferBindingSize: 65536 },
        features: new Set(),
      },
    });
    const counts = trees.root.children.map((mesh) =>
      vertexBuffers(renderer, mesh as THREE.Mesh),
    );
    expect(Math.max(...counts)).toBeLessThanOrEqual(everyDevice);
  },
);
