declare module "*/wasm/race-engine.js" {
  const createRaceEngine: (
    options: object,
  ) => Promise<import("../../api/src/race-replay.ts").ReplayModule>;
  export default createRaceEngine;
}

declare module "*/wasm/race-files.json" {
  const raceFiles: import("../../api/src/race-replay.ts").RaceFiles;
  export default raceFiles;
}
