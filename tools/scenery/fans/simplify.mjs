import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [folder, client] = process.argv.slice(2);
const require = createRequire(`${client}/package.json`);
const { MeshoptSimplifier } = await import(
  pathToFileURL(require.resolve("meshoptimizer")).href
);
await MeshoptSimplifier.ready;
const jobs = JSON.parse(readFileSync(`${folder}/jobs.json`, "utf8"));
const weights = [0.35, 0.35, 0.35, 1.2, 1.2, 0.6, 0.6, 0.6];

function read(name, Kind) {
  const bytes = readFileSync(`${folder}/${name}`);
  return new Kind(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  );
}

for (const { name, targets } of jobs) {
  const positions = read(`${name}.positions`, Float32Array);
  const attributes = read(`${name}.attributes`, Float32Array);
  const index = read(`${name}.index`, Uint32Array);
  targets.forEach((target, level) => {
    const [kept] = MeshoptSimplifier.simplifyWithAttributes(
      index,
      positions,
      3,
      attributes,
      weights.length,
      weights,
      null,
      target * 3,
      1,
      level === 0 ? ["Prune"] : ["Prune", "Permissive"],
    );
    writeFileSync(`${folder}/${name}.lod${level}`, kept);
  });
}
