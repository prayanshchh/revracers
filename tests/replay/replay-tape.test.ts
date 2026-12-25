import { describe, expect, test } from "vitest";
import {
  carField,
  carStride,
  frameIndex,
} from "../../apps/client/src/game/frame-layout.ts";
import { energySignal } from "../../apps/client/src/game/lamps.ts";
import type {
  PitControl,
  PitPhase,
} from "../../apps/client/src/game/pitstop.ts";
import { ReplayTape, tapeRate } from "../../apps/client/src/game/replay.ts";

const idlePit: PitControl = {
  phase: "track",
  limit: 0,
  hold: false,
  drive: null,
  serviceNow: false,
  serviceProgress: 0,
  serviceTime: 0,
  plan: null,
  countdown: null,
  grade: null,
  pitTime: null,
  stopTime: null,
  estimate: null,
  wingChange: false,
  choosingTyres: false,
  distanceToBox: null,
  queued: false,
  penalty: { kind: "none", seconds: 0 },
  penaltyLeft: null,
};
const spinAngle = frameIndex.wheels + 4;

function frameAt(time: number, x: number, heading: number, spin: number) {
  const frame = new Float64Array(frameIndex.size);
  frame[frameIndex.time] = time;
  const p = frameIndex.posMat;
  frame.set(
    [
      Math.cos(heading),
      Math.sin(heading),
      0,
      0,
      -Math.sin(heading),
      Math.cos(heading),
      0,
      0,
      0,
      0,
      1,
      0,
      x,
      0,
      0,
      1,
    ],
    p,
  );
  frame[spinAngle] = spin;
  return frame;
}

function carsAt(x: number): Float64Array {
  const cars = new Float64Array(2 * carStride);
  cars.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1], carStride);
  return cars;
}

describe("replay tape", () => {
  test("plays back between samples, turning the short way round", () => {
    const tape = new ReplayTape(2);
    const step = 1 / tapeRate;
    tape.record(frameAt(0, 0, 0, 3.0), carsAt(10));
    tape.record(frameAt(step, 3, 0.2, -3.0), carsAt(13));
    const frame = new Float64Array(frameIndex.size);
    const cars = new Float64Array(2 * carStride);
    expect(tape.sample(step / 2, frame, cars)).toBe(true);
    expect(frame[frameIndex.posMat + 12]).toBeCloseTo(1.5, 6);
    expect(cars[carStride + 12]).toBeCloseTo(11.5, 6);
    const spin = frame[spinAngle] ?? 0;
    expect(Math.abs(Math.abs(spin) - Math.PI)).toBeLessThan(0.2);
    const forwardX = frame[frameIndex.posMat] ?? 0;
    const forwardY = frame[frameIndex.posMat + 1] ?? 0;
    expect(Math.hypot(forwardX, forwardY)).toBeCloseTo(1, 6);
    expect(Math.atan2(forwardY, forwardX)).toBeCloseTo(0.1, 2);
  });

  test("a flashback cuts the tape and recording carries on from there", () => {
    const tape = new ReplayTape(2);
    for (let i = 0; i <= 90; i++)
      tape.record(frameAt(i / tapeRate, i, 0, 0), carsAt(i));
    expect(tape.end).toBeCloseTo(3, 6);
    tape.cut(1.5);
    expect(tape.end).toBeLessThanOrEqual(1.5);
    tape.record(frameAt(1.6, 500, 0, 0), carsAt(500));
    const frame = new Float64Array(frameIndex.size);
    const cars = new Float64Array(2 * carStride);
    tape.sample(1.6, frame, cars);
    expect(frame[frameIndex.posMat + 12]).toBeCloseTo(500, 6);
    tape.sample(99, frame, cars);
    expect(frame[frameIndex.time]).toBeCloseTo(1.6, 6);
  });

  test("a moment already looked at is shown anew once it is driven again", () => {
    const tape = new ReplayTape(2);
    const placeAt = (time: number) => tape.spot(time, 1)[0];
    for (let i = 0; i <= 60; i++)
      tape.record(frameAt(i / tapeRate, i, 0, 0), carsAt(i));
    expect(placeAt(1.5)).toBeCloseTo(45, 6);
    tape.cut(1);
    expect(placeAt(1.5)).toBeCloseTo(30, 6);
    tape.record(frameAt(1.5, 500, 0, 0), carsAt(500));
    expect(placeAt(1.5)).toBeCloseTo(500, 6);
  });

  test("energy signals play back as recorded, never as a blend of two signals", () => {
    const tape = new ReplayTape(2);
    const step = 1 / tapeRate;
    const signalled = (time: number, signal: number) => {
      const frame = frameAt(time, 0, 0, 0);
      const cars = carsAt(0);
      frame[frameIndex.energySignal] = signal;
      cars[carStride + carField.energySignal] = signal;
      return [frame, cars] as const;
    };
    tape.record(...signalled(0, energySignal.single));
    tape.record(...signalled(step, energySignal.clipping));
    const frame = new Float64Array(frameIndex.size);
    const cars = new Float64Array(2 * carStride);
    const shown = (at: number) => {
      tape.sample(at, frame, cars);
      return [
        frame[frameIndex.energySignal],
        cars[carStride + carField.energySignal],
      ];
    };
    expect(shown(step * 0.3)).toEqual([
      energySignal.single,
      energySignal.single,
    ]);
    expect(shown(step * 0.7)).toEqual([
      energySignal.clipping,
      energySignal.clipping,
    ]);
  });

  test("slow motion moves a braking, turning car without steps at the samples", () => {
    const tape = new ReplayTape(2);
    const path = (time: number) => 80 * time - 11 * time * time;
    for (let i = 0; i <= 60; i++)
      tape.record(
        frameAt(i / tapeRate, path(i / tapeRate), 0, 0),
        carsAt(path(i / tapeRate)),
      );
    const step = 1 / 180;
    const x = (time: number) => tape.spot(time, 1)[0];
    let worst = 0;
    for (let time = 0.2; time < 1.8; time += step)
      worst = Math.max(
        worst,
        Math.abs(x(time + step) - 2 * x(time) + x(time - step)) / step ** 2,
      );
    expect(worst).toBeLessThan(23);
  });

  test("wheels at speed keep rolling forward, however far they turn between two samples", () => {
    const tape = new ReplayTape(2);
    const spinning = 230;
    for (let i = 0; i <= 10; i++) {
      const time = i / tapeRate;
      const frame = frameAt(time, 0, 0, (spinning * time) % (2 * Math.PI));
      frame[spinAngle + 2] = spinning;
      tape.record(frame, carsAt(0));
    }
    const frame = new Float64Array(frameIndex.size);
    const cars = new Float64Array(2 * carStride);
    const angle = (time: number) => {
      tape.sample(time, frame, cars);
      return frame[spinAngle] ?? 0;
    };
    const moved = 1 / 400;
    for (let time = 0.1; time < 0.2; time += 0.007) {
      const turned = angle(time + moved) - angle(time);
      const crossed =
        Math.floor((time + moved) * tapeRate) > Math.floor(time * tapeRate);
      if (!crossed) expect(turned).toBeCloseTo(spinning * moved, 1);
    }
  });

  test("a pit stop comes back with the crew's clock running between samples, and the lane clear afterwards", () => {
    const tape = new ReplayTape(2);
    const stopped = 1;
    const away = 3.4;
    const phaseAt = (time: number): PitPhase => {
      if (time < stopped) return "lane";
      return time < away ? "service" : "track";
    };
    for (let i = 0; i <= 120; i++) {
      const time = i / tapeRate;
      const control: PitControl = {
        ...idlePit,
        phase: phaseAt(time),
        serviceTime: Math.max(0, time - stopped),
      };
      tape.record(frameAt(time, 0, 0, 0), carsAt(0), null, {
        control,
        tyre: 2,
      });
    }
    for (const time of [1.51, 2.02, 2.777])
      expect(tape.pit(time)?.control.serviceTime).toBeCloseTo(
        time - stopped,
        4,
      );
    expect(tape.pit(0.5)?.control.phase).toBe("lane");
    expect(tape.pit(3.8)).toBeNull();
  });
});
