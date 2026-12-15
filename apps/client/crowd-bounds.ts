import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { spriteBounds } from "./src/game/sprite-bounds.ts";

export async function crowdBounds() {
  const atlas = await readFile(
    new URL("../../content/scenery/crowd/people.webp", import.meta.url),
  );
  if (atlas.toString("latin1", 0, 24).startsWith("version https://git-lfs"))
    return null;
  const { data, info } = await sharp(atlas)
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const alpha = Float32Array.from(data, (value) => value / 255);
  const boxes = spriteBounds(alpha, info.width, info.height);
  if (boxes.every(({ x, y, z, w }) => x === 0 && y === 1 && z === 0 && w === 1))
    return null;
  return boxes.map((box) => box.toArray());
}
