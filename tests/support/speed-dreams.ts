import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { repoRoot } from "./repo.ts";

export interface SpeedDreams {
  HEAPF64: Float64Array;
  HEAPF32: Float32Array;
  cwrap: (
    name: string,
    result: string,
    args: string[],
  ) => (...values: (string | number)[]) => number;
  _malloc: (size: number) => number;
  _sdStep: (count: number) => void;
  _sdTelemetry: (pointer: number) => void;
  _sdAudio: (pointer: number) => void;
  _sdFrame: () => number;
  _sdHudInfo: (pointer: number) => void;
  _sdTrackLocal2Global: (d: number, l: number, out: number) => number;
  _sdInputSpeedLimit: (limit: number) => void;
  _sdInputSteerDirect: (on: number) => void;
  _sdInputStick: (kind: number) => void;
  _sdInputAssist: (on: number) => void;
  _sdKey: (code: number, down: number) => void;
  _sdInputPitHold: (on: number) => void;
  _sdPitService: (fuel: number, frontWing: number) => void;
  _sdInputAnalog: (
    active: number,
    steer: number,
    throttle: number,
    brake: number,
  ) => void;
}

export const wasm = path.join(repoRoot, "apps/client/wasm/speed-dreams.js");

const trackFiles: Record<string, [string, string][]> = {
  "training-ground": [
    [
      "content/tracks/training-ground/training-ground.xml",
      "tracks/circuit/training-ground/training-ground.xml",
    ],
  ],
  "hill-country": [
    [
      "content/tracks/hill-country/hill-country.xml",
      "tracks/circuit/hill-country/hill-country.xml",
    ],
    [
      "apps/client/wasm/hill-country-ai.txt",
      "tracks/circuit/hill-country/ai.dat",
    ],
  ],
  "neon-boulevard": [
    [
      "content/tracks/neon-boulevard/neon-boulevard.xml",
      "tracks/circuit/neon-boulevard/neon-boulevard.xml",
    ],
    [
      "apps/client/wasm/neon-boulevard-ai.txt",
      "tracks/circuit/neon-boulevard/ai.dat",
    ],
  ],
  "dune-bay": [
    [
      "content/tracks/dune-bay/dune-bay.xml",
      "tracks/circuit/dune-bay/dune-bay.xml",
    ],
    ["apps/client/wasm/dune-bay-ai.txt", "tracks/circuit/dune-bay/ai.dat"],
  ],
  "pearl-oasis": [
    [
      "content/tracks/pearl-oasis/pearl-oasis.xml",
      "tracks/circuit/pearl-oasis/pearl-oasis.xml",
    ],
    [
      "apps/client/wasm/pearl-oasis-ai.txt",
      "tracks/circuit/pearl-oasis/ai.dat",
    ],
  ],
  monza: [
    ["content/tracks/monza/monza.xml", "tracks/circuit/monza/monza.xml"],
    ["apps/client/wasm/monza-ai.txt", "tracks/circuit/monza/ai.dat"],
  ],
};

interface Files {
  FS: {
    mkdirTree: (path: string) => void;
    writeFile: (path: string, data: Uint8Array) => void;
  };
}

export function installTrack(
  m: SpeedDreams,
  track: string,
  root = repoRoot,
): void {
  const { FS: fs } = m as unknown as Files;
  for (const [from, to] of trackFiles[track] ?? []) {
    const target = `/sd/data/${to}`;
    fs.mkdirTree(target.slice(0, target.lastIndexOf("/")));
    fs.writeFile(target, readFileSync(path.join(root, from)));
  }
}

export async function createEngine<M extends SpeedDreams>(): Promise<M> {
  const url = pathToFileURL(wasm).href;
  const loaded = (await import(url)) as {
    default: (options: object) => Promise<M>;
  };
  return loaded.default({
    print: () => undefined,
    printErr: () => undefined,
  });
}

export function startEngine(m: SpeedDreams, track: string): void {
  m.cwrap("sdInit", "number", [
    "string",
    "string",
    "string",
    "string",
    "number",
  ])("circuit", track, "config/raceman/quickrace.xml", "revracer-26", 0);
}

export async function startCircuit<M extends SpeedDreams = SpeedDreams>(
  prepare?: (module: M) => void,
  track = "hill-country",
  root = repoRoot,
): Promise<M> {
  const m = await createEngine<M>();
  prepare?.(m);
  installTrack(m, track, root);
  startEngine(m, track);
  return m;
}
