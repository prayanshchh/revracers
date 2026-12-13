import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const assetLimit = 25 * 1024 * 1024;
const pieceSize = 20 * 1024 * 1024;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full) : [full];
  });
}

function writePieces(dist, key) {
  const file = path.join(dist, key);
  const size = statSync(file).size;
  const input = openSync(file, "r");
  const buffer = Buffer.alloc(pieceSize);
  const pieces = [];
  try {
    for (let at = 0; at < size; at += pieceSize) {
      const read = readSync(input, buffer, 0, pieceSize, at);
      const piece = `${key}.${pieces.length}`;
      writeFileSync(path.join(dist, piece), buffer.subarray(0, read));
      pieces.push(`/${piece}`);
    }
  } finally {
    closeSync(input);
  }
  writeFileSync(
    path.join(dist, `${key}.pieces.json`),
    JSON.stringify({ size, pieces }),
  );
}

export function pieceBigFiles(dist) {
  const big = files(dist)
    .filter((file) => statSync(file).size > assetLimit)
    .map((file) => path.relative(dist, file).split(path.sep).join("/"));
  const served = big.filter((key) => !existsSync(path.join(dist, `${key}.br`)));
  for (const key of served) writePieces(dist, key);
  writeFileSync(path.join(dist, ".assetsignore"), `${big.join("\n")}\n`);
  return served;
}

if (import.meta.main) {
  const dist = process.argv[2];
  if (!dist) {
    process.stderr.write("usage: node tools/big-files.mjs <build folder>\n");
    process.exit(1);
  }
  pieceBigFiles(path.resolve(dist));
}
