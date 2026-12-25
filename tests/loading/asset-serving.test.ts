import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { pieceName } from "../../apps/client/src/game/asset-pieces.ts";
import { repoRoot } from "../support/repo.ts";

const config = path.join(repoRoot, "wrangler.jsonc");
const gamePage = "<!doctype html><title>RevRacers</title>";
const overStaticLimit = 26 * 1024 * 1024;

function bytes(length: number, seed: number): Buffer {
  const out = Buffer.alloc(length);
  for (let i = 0; i < length; i++) out[i] = (i * seed + (i >> 7)) & 255;
  return out;
}

function noise(length: number, seed: number): Buffer {
  const out = Buffer.alloc(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

const small = bytes(200_000, 3);
const plain = bytes(90_000, 5);
const modelPiece = pieceName("/assets/small.glb", 2_097_152, true);
const picturePiece = pieceName("/assets/sky.webp", 2_097_152, false);
const big = noise(overStaticLimit, 7);
const smallBrotli = brotliCompressSync(small);
const bigBrotli = brotliCompressSync(big, {
  params: { [constants.BROTLI_PARAM_QUALITY]: 1 },
});

interface DevWorker {
  fetch(path: string): Promise<{
    status: number;
    headers: Headers;
    arrayBuffer(): Promise<ArrayBuffer>;
  }>;
  stop(): Promise<void>;
}

interface Wrangler {
  unstable_dev(script: string, options: object): Promise<DevWorker>;
}

const wranglerModule = "wrangler";
const wrangler = (await import(wranglerModule)) as Wrangler;

let worker: DevWorker;
let scratch: string;

beforeAll(async () => {
  process.env["CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE"] ??=
    "postgres://revracers:revracers@127.0.0.1:9/revracers";
  scratch = mkdtempSync(path.join(tmpdir(), "revracers-serving-"));
  const assets = path.join(scratch, "dist");
  mkdirSync(path.join(assets, "assets"), { recursive: true });
  writeFileSync(path.join(assets, "index.html"), gamePage);
  writeFileSync(path.join(assets, "assets/small.glb"), small);
  writeFileSync(path.join(assets, "assets/small.glb.br"), smallBrotli);
  writeFileSync(path.join(assets, `${modelPiece}.br`), smallBrotli);
  writeFileSync(path.join(assets, picturePiece), plain);
  writeFileSync(path.join(assets, "assets/plain.hdr"), plain);
  writeFileSync(path.join(assets, "assets/big.glb"), big);
  writeFileSync(path.join(assets, "assets/big.glb.br"), bigBrotli);
  execFileSync("node", ["tools/big-files.mjs", assets], { cwd: repoRoot });
  const ignored = readFileSync(path.join(assets, ".assetsignore"), "utf8");
  for (const name of ["assets/big.glb", "assets/big.glb.br"])
    if (!ignored.split("\n").includes(name))
      throw new Error(`${name} is over the static file limit but not ignored`);
  worker = await wrangler.unstable_dev(
    path.join(repoRoot, "apps/worker/src/index.ts"),
    {
      config,
      assets,
      persistTo: path.join(scratch, "state"),
      logLevel: "error",
      experimental: { disableExperimentalWarning: true },
    },
  );
});

afterAll(async () => {
  await worker.stop();
  rmSync(scratch, { recursive: true, force: true });
});

async function body(response: {
  arrayBuffer(): Promise<ArrayBuffer>;
}): Promise<Buffer> {
  return Buffer.from(await response.arrayBuffer());
}

describe("serving the big game files", () => {
  test("a model with a brotli copy is sent brotli-encoded and decodes to the original", async () => {
    const response = await worker.fetch("/assets/small.glb");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(response.headers.get("content-type")).toBe("model/gltf-binary");
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect((await body(response)).equals(small)).toBe(true);
  });

  test("the pieces a broken download goes on from are sent whole", async () => {
    for (const [name, original] of [
      [modelPiece, small],
      [picturePiece, plain],
    ] as const) {
      const response = await worker.fetch(name);
      expect(response.status).toBe(200);
      expect((await body(response)).equals(original)).toBe(true);
    }
  });

  test("a file without a brotli copy is sent as it is", async () => {
    const response = await worker.fetch("/assets/plain.hdr");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-type")).toBe("image/vnd.radiance");
    expect((await body(response)).equals(plain)).toBe(true);
  });

  test("a brotli copy over the static file limit is stitched from its pieces and sent encoded", async () => {
    expect(bigBrotli.length).toBeGreaterThan(25 * 1024 * 1024);
    const response = await worker.fetch("/assets/big.glb");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBe("br");
    expect((await body(response)).equals(big)).toBe(true);
  });

  test("asking for the brotli copy itself returns its exact stored bytes", async () => {
    const response = await worker.fetch("/assets/big.glb.br");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(Number(response.headers.get("content-length"))).toBe(
      bigBrotli.length,
    );
    expect((await body(response)).equals(bigBrotli)).toBe(true);
  });

  test("a race link of any shape is answered with the game page, cross-origin isolated like the home page", async () => {
    for (const link of ["/race/abc234", "/race/ABC234/", "/race/not-a-code"]) {
      const response = await worker.fetch(link);
      expect(response.status, link).toBe(200);
      expect(response.headers.get("cross-origin-opener-policy")).toBe(
        "same-origin",
      );
      expect(response.headers.get("cross-origin-embedder-policy")).toBe(
        "require-corp",
      );
      expect((await body(response)).toString()).toBe(gamePage);
    }
    const nested = await worker.fetch("/race/abc234/extra");
    expect(nested.status).toBe(404);
    await nested.arrayBuffer();
  });

  test("a missing file is a 404", async () => {
    const response = await worker.fetch("/assets/missing.glb");
    expect(response.status).toBe(404);
    await response.arrayBuffer();
  });
});
