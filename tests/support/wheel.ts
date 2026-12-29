import type { Pad } from "../../apps/client/src/game/controller.ts";

export const g29Id =
  "G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)";

export class RawWheel {
  axes: number[] = [0, 1, 1, 0, 0, 1, 0, 0, 0, 9 / 7];
  readonly buttons: boolean[];
  connected = true;

  constructor(
    readonly id = g29Id,
    readonly index = 0,
    buttons = 25,
  ) {
    this.buttons = Array.from({ length: buttons }, () => false);
  }

  get gamepad(): Pad {
    return {
      id: this.id,
      index: this.index,
      mapping: "",
      connected: this.connected,
      axes: [...this.axes],
      buttons: this.buttons.map((pressed) => ({
        pressed,
        value: pressed ? 1 : 0,
      })),
    };
  }
}
