import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  ControllerBindingStore,
  wheelProfile,
} from "../../apps/client/src/game/controller-bindings.ts";
import { Controller } from "../../apps/client/src/game/controller.ts";
import { InputSources } from "../../apps/client/src/game/input-sources.ts";
import { Wheels } from "../../apps/client/src/game/wheel.ts";
import { driveLap } from "../support/pilot.ts";
import { wasm } from "../support/speed-dreams.ts";
import { RawWheel } from "../support/wheel.ts";

type Analog = (on: number, steer: number, gas: number, brake: number) => void;

const pedal = (value: number) => 1 - (2 * Math.round(value * 255)) / 255;

function throughWheel(send: Analog): Analog {
  const wheel = new RawWheel();
  const controller = new Controller(
    new ControllerBindingStore(),
    new InputSources(null, () => 0),
    new ControllerBindingStore(wheelProfile),
    new Wheels(),
    { drive: () => undefined, rest: () => undefined },
  );
  controller.use({
    gamepads: () => [wheel.gamepad],
    emit: () => undefined,
    menu: () => ({ keys: {}, overlay: false }),
    paint: () => undefined,
  });
  let now = 0;
  return (_on, steer, gas, brake) => {
    const turned = (-steer * 180) / 450;
    wheel.axes[0] = Math.round((turned + 1) * 32767.5) / 32767.5 - 1;
    wheel.axes[2] = pedal(gas);
    wheel.axes[5] = pedal(brake);
    controller.tick(now++, true);
    const drive = controller.analog();
    if (!drive) throw new Error("the wheel is not driving");
    send(1, drive.steer, drive.throttle, drive.brake);
  };
}

describe.runIf(existsSync(wasm))("a lap on a steering wheel", () => {
  test("a driver on a G29 gets round as fast as one with perfect input", async () => {
    const [perfect, wheel] = await Promise.all([
      driveLap(null),
      driveLap(throughWheel),
    ]);
    expect(perfect).toBeGreaterThan(60);
    expect(Math.abs(wheel - perfect)).toBeLessThan(1.5);
  }, 120_000);
});
