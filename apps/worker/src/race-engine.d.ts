declare module "*/wasm/race-engine.js" {
  const createRaceEngine: (
    options: object,
  ) => Promise<import("../../api/src/race-replay.ts").ReplayModule>;
  export default createRaceEngine;
}
