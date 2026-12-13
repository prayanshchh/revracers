import { execFileSync } from "node:child_process";
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pieceBigFiles } from "./big-files.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "apps/client/dist");
const bucket = "revracers-assets";
const partSize = 16 * 1024 * 1024;
const uploadTries = 4;
const headers = `/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

function run(command, args) {
  execFileSync(command, args, { cwd: root, stdio: "inherit" });
}

function wrangler(args) {
  execFileSync("pnpm", ["exec", "wrangler", ...args], {
    cwd: root,
    stdio: "inherit",
  });
}

function upload(key, file) {
  for (let attempt = 1; ; attempt++) {
    try {
      wrangler([
        "r2",
        "object",
        "put",
        `${bucket}/${key}`,
        "--file",
        file,
        "--remote",
      ]);
      return;
    } catch (error) {
      if (attempt >= uploadTries) throw error;
    }
  }
}

function uploadInParts(key, file) {
  const scratch = mkdtempSync(path.join(tmpdir(), "revracers-part-"));
  const input = openSync(file, "r");
  const buffer = Buffer.alloc(partSize);
  try {
    for (let index = 0; ; index++) {
      const read = readSync(input, buffer, 0, partSize, index * partSize);
      if (read === 0) return;
      const part = path.join(scratch, String(index));
      writeFileSync(part, buffer.subarray(0, read));
      upload(`${key}/${String(index).padStart(3, "0")}`, part);
      rmSync(part);
    }
  } finally {
    closeSync(input);
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (!process.env.GITHUB_ACTIONS) {
  process.stderr.write(
    "Deploys run only on GitHub Actions, one at a time. Use `pnpm run deploy`, or `pnpm run deploy -- -f commit=<sha>` to roll back.\n",
  );
  process.exit(1);
}

run("pnpm", ["run", "build"]);
const served = pieceBigFiles(dist);
const workerReadsR2 = readFileSync(
  path.join(root, "wrangler.jsonc"),
  "utf8",
).includes('"r2_buckets"');
if (workerReadsR2)
  for (const key of served) uploadInParts(key, path.join(dist, key));
writeFileSync(path.join(dist, "_headers"), headers);
wrangler(["deploy"]);
