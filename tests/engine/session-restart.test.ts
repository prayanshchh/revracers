import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import {
  EngineImage,
  type EngineMemory,
} from "../../apps/client/src/game/engine-image.ts";
import {
  carPoses,
  configureField,
  type FieldOptions,
  sessionKind,
  startField,
  type Weekend,
} from "../support/race-weekend.ts";
import {
  createEngine,
  installTrack,
  startEngine,
} from "../support/speed-dreams.ts";

const frameFields = 120;
const fieldSize = 22;
const track = "hill-country";

const wreckedRace: FieldOptions = {
  kind: sessionKind.race,
  laps: 5,
  seed: 5,
  rain: "heavy",
  compound: 3,
};
const nextRace: FieldOptions = {
  kind: sessionKind.race,
  laps: 3,
  seed: 21,
};

function drive(m: Weekend, seconds: number): string {
  const hash = createHash("sha256");
  for (let second = 0; second < seconds; second++) {
    m._sdStep(500);
    const frame = m._sdFrame();
    hash.update(new Uint8Array(m.HEAPF64.buffer, frame, frameFields * 8));
    hash.update(JSON.stringify(carPoses(m, fieldSize)));
  }
  return hash.digest("hex");
}

test("a restart on the kept engine runs the same race as a fresh one", async () => {
  const fresh = await startField(nextRace);

  const kept = await createEngine<Weekend>();
  installTrack(kept, track);
  kept.cwrap("sdPrepareTrack", "null", ["string", "string"])("circuit", track);
  const image = new EngineImage(kept as unknown as EngineMemory);
  configureField(kept, wreckedRace);
  startEngine(kept, track);
  drive(kept, 40);
  image.restore();
  configureField(kept, nextRace);
  startEngine(kept, track);

  expect(drive(kept, 90)).toBe(drive(fresh, 90));
}, 240_000);
