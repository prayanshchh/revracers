type EngineStartCalls = import("../../../api/src/engine-start.ts").EngineStart;

declare module "*/wasm/speed-dreams.js" {
  export interface SpeedDreamsModule extends EngineStartCalls {
    HEAPF64: Float64Array;
    HEAPF32: Float32Array;
    cwrap(
      name: "sdInit",
      returns: "number",
      args: ["string", "string", "string", "string", "number"],
    ): (
      category: string,
      track: string,
      race: string,
      car: string,
      now: number,
    ) => number;
    cwrap(
      name: "sdPrepareTrack",
      returns: null,
      args: ["string", "string"],
    ): (category: string, track: string) => void;
    cwrap(
      name: "sdFieldAdd",
      returns: null,
      args: [
        "string",
        "string",
        "string",
        "number",
        "number",
        "number",
        "number",
        "number",
        "number",
      ],
    ): (
      name: string,
      code: string,
      team: string,
      teamIndex: number,
      seat: number,
      slot: number,
      speed: number,
      raceSpeed: number,
      racecraft: number,
    ) => void;
    cwrap(
      name: "sdCarParamStr",
      returns: "string",
      args: ["string", "string"],
    ): (path: string, key: string) => string;
    cwrap(
      name: "sdCarParamNum",
      returns: "number",
      args: ["string", "string", "number"],
    ): (path: string, key: string, fallback: number) => number;
    cwrap(
      name: "sdCarLimits",
      returns: "number",
      args: ["string", "string", "string", "string", "number"],
    ): (
      car: string,
      path: string,
      key: string,
      unit: string,
      out: number,
    ) => number;
    cwrap(
      name: "sdCarParamCount",
      returns: "number",
      args: ["string"],
    ): (path: string) => number;
    _sdFieldAutopilot(on: number): void;
    _sdAiLine(sample: number, out: number): void;
    _sdAiLineCount(): number;
    _sdFieldCarAutopilot(index: number, on: number): void;
    _sdCarInput(index: number, values: number): number;
    _sdCarAids(index: number, assist: number, antiLock: number): void;
    _sdCarStateSize(index: number): number;
    _sdCarStateRead(index: number, out: number): number;
    _sdCarStateWrite(index: number, data: number): number;
    _sdCarStateHash(index: number, out: number): void;
    _sdCarPhysicsHash(index: number, out: number): void;
    _sdAiFuel(index: number, litres: number): void;
    _sdSessionShared(on: number): void;
    _sdCarStateAdopt(index: number, state: number): number;
    _sdCarsNet(out: number): number;
    _sdCarsPose(values: number, count: number): void;
    _sdFieldPuppet(index: number, on: number): void;
    _sdRaceClock(out: number): void;
    _sdRaceControlShare(out: number): void;
    _sdRaceControlImpose(values: number): void;
    _sdCarResimBegin(currentTime: number, lastRobot: number): void;
    _sdCarResimStep(index: number): void;
    _sdCarResimEnd(): void;
    _sdCarPitService(
      index: number,
      fuel: number,
      frontWing: number,
      compound: number,
    ): void;
    _sdAiCarPit(index: number, phase: number, serviceLeft: number): void;
    _sdSessionCarRun(index: number): number;
    _sdSessionCarStartTyres(index: number, compound: number): number;
    _sdSessionCarPitCompound(index: number, compound: number): void;
    _sdSessionLoneRun(
      segment: number,
      runner: number,
      compound: number,
      knocked: number,
      flag: number,
    ): number;
    _sdCarDriving(
      index: number,
      assist: number,
      antiLock: number,
      sequential: number,
    ): number;
    _sdFieldPlayerBox(): number;
    _sdFieldPits(out: number): void;
    _sdPitTeamBox(garage: number): number;
    _sdObstacles(circles: number, count: number): void;
    _sdSessionInfo(out: number): void;
    _sdAiPlayerLaneClear: () => number;
    _sdAiPlayerBoxTaken: () => number;
    _sdAiPlayerSideBlocked: () => number;
    _sdAiPlayerGrip: () => number;
    _sdAiPlayerPit: (phase: number, serviceLeft: number) => void;
    _sdSessionAdvance(): number;
    _sdSessionSimulate(): void;
    _sdSessionPlayerRun(): number;
    _sdSessionPitCompound(compound: number): void;
    _sdQualifyingTimes(index: number, out: number): void;
    _sdRunBest(index: number, out: number): void;
    _sdTiming(out: number): void;
    _sdSessionGrid(out: number): number;
    _sdStewardsMessages(out: number, max: number, after: number): number;
    _sdSessionPasses(out: number, max: number, from: number): number;
    _sdFieldSectors(out: number): number;
    _sdSessionBestTrace(out: number): number;
    _sdSessionStartTyres(compound: number): number;
    _sdStewardsCar(index: number, out: number): void;
    _sdStewardsFlags(out: number, max: number): number;
    _sdRaceControlInfo(out: number): void;
    _sdSafetyCarPose(out: number): number;
    _sdCars(out: number): void;
    _sdTimeScale(scale: number): void;
    _sdPlayerSlowTo(speed: number): void;
    _sdKey(key: number, state: number): void;
    _sdUpdate(now: number): number;
    _sdStep(count: number): number;
    _sdFrame(): number;
    _sdTrackLength(): number;
    _sdTrackLocal2Global(
      toStart: number,
      toMiddle: number,
      out: number,
    ): number;
    _sdTrackInfo(out: number): void;
    _sdCarInfo(out: number): void;
    _sdTelemetry(out: number): void;
    _sdHudInfo(out: number): void;
    _sdAudio(out: number): void;
    _sdWakeInfo(index: number, out: number): void;
    _sdTrackSectors(out: number, max: number): number;
    _sdInputSpeedLimit(metresPerSecond: number): void;
    _sdInputSteerDirect(on: number): void;
    _sdInputStick(on: number): void;
    _sdInputPitHold(on: number): void;
    _sdPitService(fuel: number, frontWing: number): void;
    _sdInputAnalog(
      active: number,
      steer: number,
      throttle: number,
      brake: number,
    ): void;
    _sdWeatherInfo(out: number): void;
    _sdResync(now: number): void;
    _sdInputRelease(): void;
    _sdCarsDamage(out: number): number;
    _sdGroundHeight(x: number, y: number): number;
    _sdTrackBarrier(x: number, y: number, out: number): void;
    _sdCarsTyres(out: number): number;
    _sdTyresInfo(out: number): void;
    _sdCarsGravel(out: number, limit: number): number;
    _sdCarsDust(out: number, limit: number): number;
    _sdCarsKerb(out: number, limit: number): number;
    _sdCarPlace(
      index: number,
      distance: number,
      lateral: number,
      speed: number,
    ): void;
    _sdEnergyMode(mode: number): void;
    _sdEnergyFuelMix(mix: number): void;
    _sdEnergyOvertake(armed: number): void;
    _sdEnergyBrakeBias(share: number): void;
    _sdEnergyInfo(out: number): void;
    _sdCarStatus(out: number): void;
    _sdEnergyDifferential(percent: number): void;
    _sdCarName(): number;
    _sdViewKey(key: number, ctrl: number): number;
    _sdViewResize(width: number, height: number): void;
    UTF8ToString(pointer: number): string;
    _malloc(size: number): number;
    _free(pointer: number): void;
    FS: {
      readFile(path: string, options: { encoding: "utf8" }): string;
      readFile(path: string): Uint8Array;
      readdir(path: string): string[];
      stat(path: string): { mode: number };
      isDir(mode: number): boolean;
      unlink(path: string): void;
      writeFile(path: string, data: string | Uint8Array): void;
      analyzePath(path: string): { exists: boolean };
      mkdirTree(path: string): void;
    };
  }
  export default function createSpeedDreams(options?: {
    print?: (text: string) => void;
    printErr?: (text: string) => void;
  }): Promise<SpeedDreamsModule>;
}
