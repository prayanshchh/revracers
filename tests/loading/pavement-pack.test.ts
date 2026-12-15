import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { packPavement } from "../../apps/client/pavement-codec.ts";
import {
  restoreStone,
  stoneLayer,
  tileSide,
} from "../../apps/client/src/game/pavement-pack.ts";

const raw = { width: tileSide, height: tileSide, channels: 4 } as const;

describe("lossless pavement", () => {
  test("a fresh decoder and the stored differences reproduce every source pixel", async () => {
    const wasm = await readFile(
      new URL("../../apps/client/wasm/pavement.wasm", import.meta.url),
    );
    const layer = await stoneLayer(new Uint8Array(wasm).buffer);
    const pixels = Buffer.alloc(layer.length * 4, 255);
    for (const [i, value] of layer.entries()) {
      pixels[i * 4] = (value + (i % 9 === 0 ? -3 : 1)) & 255;
      pixels[i * 4 + 1] = i % 256;
      pixels[i * 4 + 2] = Math.floor(i / tileSide) % 32;
    }
    const png = await sharp(pixels, { raw }).png().toBuffer();
    const packed = await packPavement(png, wasm);
    if (!packed) throw new Error("pavement was not packed");
    expect(packed.length).toBeLessThan(png.length / 2);
    const restored = await sharp(packed).ensureAlpha().raw().toBuffer();
    restoreStone(restored, await stoneLayer(new Uint8Array(wasm).buffer));
    expect(restored.equals(pixels)).toBe(true);
  });

  test("transparent, tagged and differently sized images stay on the normal path", async () => {
    const data = Buffer.alloc(tileSide * tileSide * 4, 255);
    const tagged = await sharp(data, { raw })
      .withIccProfile("srgb")
      .png()
      .toBuffer();
    data[3] = 123;
    const transparent = await sharp(data, { raw }).png().toBuffer();
    const resized = await sharp(data, { raw }).resize(32, 32).png().toBuffer();
    for (const source of [tagged, transparent, resized])
      expect(await packPavement(source, new Uint8Array())).toBeNull();
  });
});
