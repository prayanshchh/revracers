import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { minifyTrack } from "./minify-track.mjs";

export const raceCircuits = ["hill-country", "neon-boulevard", "dune-bay"];

function walk(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const full = path.join(dir, entry);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
}

function hashed(file) {
  if (!existsSync(file)) return [];
  if (!statSync(file).isDirectory()) return [file];
  return readdirSync(file)
    .filter((entry) => entry.endsWith(".h"))
    .sort()
    .map((entry) => path.join(file, entry));
}

export function sourceDigest(root, files, settings) {
  const hash = createHash("sha256");
  for (const file of [...new Set(files.flatMap(hashed))].sort()) {
    hash.update(path.relative(root, file));
    hash.update(readFileSync(file));
  }
  hash.update(JSON.stringify(settings));
  return hash.digest("hex");
}

export function writeRaceFiles(root, options) {
  const common = walk(path.join(options.data, "sd"))
    .map((file) => "/" + path.relative(options.data, file))
    .filter((target) => !options.skip.includes(target))
    .map((target) => [
      target,
      readFileSync(path.join(options.data, target), "utf8"),
    ]);
  const tracks = Object.fromEntries(
    raceCircuits.map((id) => {
      const folder = `/sd/data/tracks/circuit/${id}`;
      const xml = readFileSync(
        path.join(root, `content/tracks/${id}/${id}.xml`),
        "utf8",
      );
      return [
        id,
        [
          [`${folder}/${id}.xml`, minifyTrack(xml)],
          [
            `${folder}/ai.dat`,
            readFileSync(path.join(options.ai, `${id}-ai.txt`), "utf8"),
          ],
        ],
      ];
    }),
  );
  const fingerprint = createHash("sha256")
    .update(options.digest)
    .update(readFileSync(path.join(root, "tools/minify-track.mjs")))
    .update(JSON.stringify({ common, tracks }))
    .update(
      raceCircuits
        .map((id) =>
          readFileSync(path.join(root, `content/tracks/${id}/${id}.xml`)),
        )
        .join(""),
    )
    .digest("hex")
    .slice(0, 24);
  mkdirSync(options.out, { recursive: true });
  writeFileSync(
    path.join(options.out, "race-files.json"),
    JSON.stringify({ fingerprint, common, tracks }),
  );
  writeFileSync(
    path.join(options.ai, "engine.json"),
    JSON.stringify({ fingerprint }),
  );
  return fingerprint;
}
