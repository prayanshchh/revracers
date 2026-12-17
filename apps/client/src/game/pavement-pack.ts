export const tileSide = 1024;

export async function stoneLayer(wasm: ArrayBuffer): Promise<Uint8Array> {
  const { instance } = await WebAssembly.instantiate(wasm);
  const { memory, stone } = instance.exports as {
    memory: WebAssembly.Memory;
    stone: () => number;
  };
  return new Uint8Array(memory.buffer, stone(), tileSide * tileSide);
}

export function restoreStone(
  pixels: Uint8ClampedArray | Uint8Array,
  stone: Uint8Array,
): void {
  for (let i = 0; i < stone.length; i++) {
    const at = i * 4;
    pixels[at] = ((pixels[at] ?? 0) + (stone[i] ?? 0)) & 255;
  }
}
