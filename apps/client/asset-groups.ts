import { createHash } from "node:crypto";
import { basename } from "node:path";
import type { AssetGroup } from "./src/game/packed-files.ts";

interface Asset {
  fileName: string;
  originalFileNames: string[];
  source: string | Uint8Array;
}

interface Packed {
  index: AssetGroup;
  bytes: Buffer;
}

const grid =
  /^assets\/(?:lod-[\w-]+\.glb|(?:albedo-lod|orm-lod|crew)-[\w-]+\.jpg)$/;
const surface =
  /\/training-ground\/textures\/(?!asphalt_(?:base|normal)\.webp$)[\w-]+\.webp$/;
const scenery = /\/hill-country\/(?:cars|crowd|trees)\.bin$/;

function modelsFirst(a: Asset, b: Asset): number {
  const order =
    Number(b.fileName.endsWith(".glb")) - Number(a.fileName.endsWith(".glb"));
  return order || (a.fileName < b.fileName ? -1 : 1);
}

function group(name: string, files: Asset[], extension: string): Packed[] {
  if (files.length < 2) return [];
  const ranges: AssetGroup["ranges"] = {};
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (const file of files.sort(modelsFirst)) {
    const part =
      typeof file.source === "string" ? Buffer.from(file.source) : file.source;
    const head = Buffer.from(part.subarray(0, 32)).toString("latin1");
    if (head.startsWith("version https://git-lfs") || !part.length) return [];
    if (file.fileName.endsWith(".glb") && !head.startsWith("glTF")) return [];
    ranges[basename(file.fileName)] = [offset, offset + part.length];
    parts.push(part);
    offset += part.length;
  }
  const bytes = Buffer.concat(parts);
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return [{ index: { file: `${name}-${hash}.${extension}`, ranges }, bytes }];
}

export function groupAssets(files: Asset[]): Packed[] {
  const bySource = (pattern: RegExp) =>
    files.filter((file) =>
      file.originalFileNames.some((path) => pattern.test(path)),
    );
  return [
    ...group(
      "grid",
      files.filter((file) => grid.test(file.fileName)),
      "bin",
    ),
    ...group("surface", bySource(surface), "pack"),
    ...group("scenery", bySource(scenery), "bin"),
  ];
}
