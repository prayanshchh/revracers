import * as THREE from "three/webgpu";

const answers = new Map<PropertyKey, unknown>([
  ["then", undefined],
  [Symbol.toPrimitive, () => 1],
  ["features", new Set<string>()],
  ["limits", { maxStorageBuffersPerShaderStage: 8 }],
  ["lost", new Promise(() => undefined)],
  ["width", 4],
  ["height", 4],
  ["popErrorScope", () => Promise.resolve(null)],
  ["getMappedRange", () => new ArrayBuffer(4096)],
]);

function pretend(): object {
  return new Proxy(() => undefined, {
    get: (_, key) => (answers.has(key) ? answers.get(key) : pretend()),
    set: () => true,
    apply: () => pretend(),
  });
}

export interface DrawnRecord {
  object: THREE.Object3D;
}

export async function pretendRenderer(): Promise<{
  renderer: THREE.WebGPURenderer;
  records: () => DrawnRecord[];
}> {
  const usage = new Proxy({}, { get: () => 1 });
  Object.assign(globalThis, {
    GPUTextureUsage: usage,
    GPUBufferUsage: usage,
    GPUShaderStage: usage,
    GPURenderBundleEncoder: Object,
    self: { requestAnimationFrame: () => 0 },
  });
  Object.assign(navigator, {
    gpu: { getPreferredCanvasFormat: () => "rgba8unorm" },
  });
  const canvas = Object.assign(new EventTarget(), {
    width: 4,
    height: 4,
    style: {},
    getContext: () => pretend(),
  });
  const renderer = new THREE.WebGPURenderer({
    canvas: canvas as unknown as HTMLCanvasElement,
    device: pretend(),
  });
  await renderer.init();
  const { _objects } = renderer as unknown as {
    _objects: { _renderObjects: Set<DrawnRecord> };
  };
  return { renderer, records: () => [..._objects._renderObjects] };
}
