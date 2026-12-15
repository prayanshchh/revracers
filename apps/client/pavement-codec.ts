import sharp from "sharp";
import { pngInfo, webpReady } from "./asset-codec.ts";
import {
  restoreStone,
  stoneLayer,
  tileSide,
} from "./src/game/pavement-pack.ts";

async function opaqueTile(png: Uint8Array): Promise<Buffer | null> {
  const info = pngInfo(png);
  if (
    info?.width !== tileSide ||
    info.height !== tileSide ||
    !webpReady(png, true)
  )
    return null;
  const pixels = await sharp(png).ensureAlpha().raw().toBuffer();
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return null;
  return pixels;
}

export async function packPavement(
  png: Uint8Array,
  wasm: Uint8Array,
): Promise<Uint8Array | null> {
  const pixels = await opaqueTile(png);
  if (!pixels) return null;
  const stone = await stoneLayer(new Uint8Array(wasm).buffer);
  const residual = Buffer.from(pixels);
  for (let i = 0; i < stone.length; i++) {
    const at = i * 4;
    residual[at] = (pixels[at] ?? 0) - (stone[i] ?? 0);
  }
  const packed = await sharp(residual, {
    raw: { width: tileSide, height: tileSide, channels: 4 },
  })
    .webp({ lossless: true, exact: true, effort: 4, quality: 95 })
    .toBuffer();
  const decoded = await sharp(packed).ensureAlpha().raw().toBuffer();
  restoreStone(decoded, stone);
  return decoded.equals(pixels) && packed.length < png.length ? packed : null;
}
