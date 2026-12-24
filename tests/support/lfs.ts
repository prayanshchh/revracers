import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./repo.ts";

const pointerPrefix = "version https://git-lfs";

export function lfsMissing(...names: string[]): boolean {
  return names.some((name) =>
    readFileSync(path.join(repoRoot, name))
      .subarray(0, pointerPrefix.length)
      .equals(Buffer.from(pointerPrefix)),
  );
}
