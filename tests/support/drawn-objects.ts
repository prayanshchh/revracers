import type { Page } from "@playwright/test";
import type { BufferAttribute, InstancedMesh, Object3D } from "three";

function readDrawn(): string[] {
  const { scene } = window.f1Debug as unknown as {
    scene: { scene: Object3D };
  };
  const digest = ({ array, itemSize }: BufferAttribute, used: number) => {
    const { BYTES_PER_ELEMENT: size, buffer, byteOffset } = array;
    const bytes = Math.min(array.length, used * itemSize) * size;
    let hash = 2166136261;
    for (const byte of new Uint8Array(buffer, byteOffset, bytes))
      hash = Math.imul(hash ^ byte, 16777619);
    return String(hash >>> 0);
  };
  const drawn: string[] = [];
  const read = (object: Object3D, path: string) => {
    if (!object.visible) return;
    const at = `${path}/${object.name || object.type}`;
    object.children.forEach((child, i) => {
      read(child, `${at}.${String(i)}`);
    });
    const mesh = object as Partial<InstancedMesh>;
    const { geometry, count, instanceMatrix, instanceColor } = mesh;
    if (!geometry || count === 0) return;
    const { instanceCount } = geometry as { instanceCount?: number };
    const copies = count ?? instanceCount ?? 1;
    const parts = Object.entries({
      ...geometry.attributes,
      ...(instanceMatrix ? { instanceMatrix } : {}),
      ...(instanceColor ? { instanceColor } : {}),
    }).map(([name, attribute]) => {
      const each = attribute as BufferAttribute & {
        isInstancedBufferAttribute?: boolean;
        isInterleavedBufferAttribute?: boolean;
      };
      if (each.isInterleavedBufferAttribute) return name;
      const instanced = each.isInstancedBufferAttribute === true;
      return `${name} ${digest(each, instanced ? copies : each.count)}`;
    });
    const { start, count: length } = geometry.drawRange;
    const place = object.matrixWorld.elements.map((v) => v.toFixed(4)).join();
    drawn.push([at, copies, start, length, place, ...parts].join(" "));
  };
  read(scene.scene, "");
  return drawn;
}

export async function drawnObjects(page: Page): Promise<string[]> {
  return page.evaluate(readDrawn);
}
