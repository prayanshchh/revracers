import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import type { Plugin, Rolldown } from "vite";
import { losslessWebp, packGlb, pngInfo } from "./asset-codec.ts";
import { packPavement } from "./pavement-codec.ts";
import { hillModel, hillSources } from "./hill-model.ts";
import { packSky } from "./sky-codec.ts";
import { groupAssets } from "./asset-groups.ts";
import type { AssetGroup } from "./src/game/packed-files.ts";
import { pieceName, pieceSize, splitFile } from "./src/game/asset-pieces.ts";

const packVersion = "1";
const modelVersion = "2";
const packable = /\.(?:glb|png|hdr)\?url$/;
const compressible = /\.(?:glb|hdr|bin)$/;
const unchanged = "unchanged";
const brotliShare = 0.95;
const squeeze = promisify(brotliCompress);

function digest(kind: string, bytes: Uint8Array): string {
  return createHash("sha256")
    .update(`${kind}:${packVersion}:`)
    .update(bytes)
    .digest("hex");
}

function stored(file: string): Promise<Buffer | null> {
  return readFile(file).catch(() => null);
}

async function store(file: string, bytes: Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${String(process.pid)}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, file);
}

async function pack(
  source: Buffer,
  hill: Awaited<ReturnType<typeof hillSources>> | null,
): Promise<Uint8Array | null> {
  if (pngInfo(source)) return losslessWebp(source, true);
  const magic = source.subarray(0, 4).toString("latin1");
  if (magic.startsWith("#?")) return packSky(source);
  if (magic !== "glTF") return null;
  return packGlb(hill ? await hillModel(source, hill) : source);
}

async function packingMode(file: string, source: Buffer) {
  const hill =
    file.endsWith("/tracks/hill-country/road.glb") &&
    source.toString("latin1", 0, 4) === "glTF"
      ? await hillSources()
      : null;
  const pavement =
    file.endsWith("/tracks/pavement.png") && pngInfo(source)
      ? await readFile(new URL("./wasm/pavement.wasm", import.meta.url))
      : null;
  const kind = pavement
    ? digest("stone", pavement)
    : hill
      ? digest("hill-v4", Buffer.concat(Object.values(hill)))
      : path.extname(file) === ".glb"
        ? `glb:${modelVersion}`
        : path.extname(file);
  return { hill, pavement, kind };
}

class AssetCache {
  private readonly used = new Set<string>();

  constructor(private readonly root: string) {}

  private entry(kind: string, name: string): string {
    const entry = path.join(this.root, kind, name);
    this.used.add(entry);
    return entry;
  }

  async packed(file: string): Promise<string | null> {
    const source = await readFile(file);
    const { hill, pavement, kind } = await packingMode(file, source);
    const folder = this.entry("packed", digest(kind, source));
    if (await stored(path.join(folder, unchanged))) return null;
    const name = path
      .basename(file)
      .replace(/\.png$/, pavement ? ".pave" : ".webp")
      .replace(/\.hdr$/, "-sky.webp");
    const target = path.join(folder, name);
    if (await stored(target)) return target;
    const bytes = pavement
      ? await packPavement(source, pavement)
      : await pack(source, hill);
    await store(
      bytes ? target : path.join(folder, unchanged),
      bytes ?? new Uint8Array([1]),
    );
    return bytes ? target : null;
  }

  async brotli(source: Uint8Array): Promise<Uint8Array | null> {
    const file = this.entry("brotli", digest("br", source));
    const hit = await stored(file);
    if (hit) return hit.length > 0 ? hit : null;
    const squeezed = await squeeze(source, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
        [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
      },
    });
    const kept = squeezed.length <= source.length * brotliShare;
    await store(file, kept ? squeezed : new Uint8Array());
    return kept ? squeezed : null;
  }

  async prune(): Promise<void> {
    for (const kind of ["packed", "brotli"]) {
      const folder = path.join(this.root, kind);
      const entries = await readdir(folder).catch(() => []);
      await Promise.all(
        entries
          .map((entry) => path.join(folder, entry))
          .filter((entry) => !this.used.has(entry))
          .map((entry) => rm(entry, { recursive: true, force: true })),
      );
    }
  }
}

function assetBytes(asset: Pick<Rolldown.OutputAsset, "source">): Uint8Array {
  return typeof asset.source === "string"
    ? Buffer.from(asset.source)
    : asset.source;
}

export function assetPack(): Plugin {
  let cache = new AssetCache("");
  let groups: AssetGroup[] = [];
  const packing = new Map<string, Promise<string | null>>();
  return {
    name: "revracers-asset-pack",
    apply: "build",
    enforce: "pre",
    configResolved(config) {
      cache = new AssetCache(path.join(config.cacheDir, "revracers-assets"));
    },
    async resolveId(source, importer, options) {
      if (!packable.test(source)) return null;
      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true,
      });
      const file = resolved?.id.split("?")[0];
      if (!resolved || !file) return resolved;
      if (!packing.has(file)) packing.set(file, cache.packed(file));
      const packed = await packing.get(file);
      return packed ? `${packed}?url` : resolved;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, context) {
        if (!groups.length || context.path !== "/index.html") return [];
        return [
          {
            tag: "script",
            attrs: { type: "application/json", "data-asset-groups": true },
            children: JSON.stringify(groups),
            injectTo: "head",
          },
        ];
      },
    },
    generateBundle: {
      order: "pre",
      async handler(_options, bundle) {
        const assets = Object.values(bundle).filter(
          (file): file is Rolldown.OutputAsset => file.type === "asset",
        );
        const packed = groupAssets(assets);
        groups = packed.map((group) => group.index);
        const archives = packed.map(({ index, bytes }) => ({
          fileName: `assets/${index.file}`,
          source: bytes,
        }));
        for (const archive of archives)
          this.emitFile({ type: "asset", ...archive });
        const emit = (fileName: string, source: Uint8Array) =>
          this.emitFile({ type: "asset", fileName, source });
        const emitPiece = async (
          name: string,
          bytes: Uint8Array,
          packed: boolean,
        ) => {
          const squeezed = packed ? await cache.brotli(bytes) : null;
          if (squeezed) emit(`${name}.br`, squeezed);
          else emit(name, bytes);
        };
        await Promise.all(
          [...assets, ...archives].map(async (asset) => {
            const { fileName } = asset;
            const bytes = assetBytes(asset);
            const squeezed = compressible.test(fileName)
              ? await cache.brotli(bytes)
              : null;
            if (squeezed) emit(`${fileName}.br`, squeezed);
            if (!splitFile(fileName, bytes.byteLength)) return;
            const starts = Array.from(
              { length: Math.ceil(bytes.byteLength / pieceSize) },
              (_, index) => index * pieceSize,
            );
            await Promise.all(
              starts.map((start) =>
                emitPiece(
                  pieceName(fileName, start, squeezed !== null),
                  bytes.subarray(start, start + pieceSize),
                  squeezed !== null,
                ),
              ),
            );
          }),
        );
        await cache.prune();
      },
    },
  };
}
