declare module "*/wasm/race-engine.js" {
  const createRaceEngine: (
    options: object,
  ) => Promise<import("../../api/src/race-replay.ts").ReplayModule>;
  export default createRaceEngine;
}

declare module "*/wasm/race-circuits.js" {
  const raceCircuits: Record<string, ArrayBuffer>;
  export default raceCircuits;
}

declare module "*/wasm/race-build.json" {
  const raceBuild: { fingerprint: string };
  export default raceBuild;
}
