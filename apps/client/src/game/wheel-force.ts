const vendor = 0x046d;
const products = [0xc24f, 0xc266, 0xc29b, 0xc29a, 0xc299];
const joystick = { usagePage: 0x01, usage: 0x04 };
const centreEvery = 0.05;
const centreSteps = 40;
const calmCentre = 0.15;
const strongestCentre = 0.8;
const strongestShake = 40;
const shakeFloor = 0.03;
const stallAfter = 250;
const knee = 0xaaaa / 0xffff;
const stopShake = [0x13, 0, 0, 0, 0, 0, 0];

interface HidDevice {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly collections: readonly {
    usagePage?: number;
    usage?: number;
    outputReports?: readonly unknown[];
  }[];
  open(): Promise<void>;
  sendReport(id: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
}

interface Hid {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(options: { filters: object[] }): Promise<HidDevice[]>;
  addEventListener(
    type: "connect" | "disconnect",
    listener: (event: { device: HidDevice }) => void,
  ): void;
}

export type ForceState = "unsupported" | "off" | "on" | "blocked";

function drivable(device: HidDevice): boolean {
  return (
    device.vendorId === vendor &&
    products.includes(device.productId) &&
    device.collections.some(
      (c) =>
        c.usagePage === joystick.usagePage &&
        c.usage === joystick.usage &&
        (c.outputReports?.length ?? 0) > 0,
    )
  );
}

export function centreCommands(strength: number): number[][] {
  const m = Math.min(1, Math.max(0, strength));
  if (m === 0) return [[0xf5, 0, 0, 0, 0, 0, 0]];
  const low = Math.min(m, knee) / knee;
  const high = Math.max(0, m - knee) / knee;
  const hold = Math.floor((0x0c * low + 0x06 * high) / 2);
  const rise = Math.min(0xff, Math.floor(0x80 * low + 0xff * high));
  return [
    [0xfe, 0x0d, hold, hold, rise, 0, 0],
    [0x14, 0, 0, 0, 0, 0, 0],
  ];
}

export function shakeCommand(strength: number, right: boolean): number[] {
  const m = Math.min(1, Math.max(0, strength));
  if (m < shakeFloor) return stopShake;
  const push = Math.round(m * strongestShake) * (right ? 1 : -1);
  return [0x11, 0x08, 0x80 + push, 0x80, 0, 0, 0];
}

export function steeringWeight(
  speed: number,
  wheels: readonly { skid: number }[],
): number {
  const front = wheels.slice(0, 2);
  const slide =
    front.reduce((sum, wheel) => sum + wheel.skid, 0) /
    Math.max(1, front.length);
  const pace = Math.min(1, Math.max(0, speed) / 70);
  const grip = 1 - 0.6 * Math.min(1, Math.max(0, slide));
  return (0.25 + 0.75 * pace) * grip;
}

function browserHid(): Hid | null {
  return (globalThis.navigator as { hid?: Hid } | undefined)?.hid ?? null;
}

export class WheelForce {
  private device: HidDevice | null = null;
  private refused = false;
  private busy = false;
  private turn = 0;
  private calm = 0;
  private centre = 0;
  private sentCentre = -1;
  private centreAt = -Infinity;
  private shake = 0;
  private shaking = false;
  private right = false;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly hid: Hid | null = browserHid()) {
    hid?.addEventListener("connect", () => {
      void this.resume();
    });
    hid?.addEventListener("disconnect", ({ device }) => {
      if (device === this.device) this.drop();
    });
  }

  get state(): ForceState {
    if (!this.hid) return "unsupported";
    if (this.device) return "on";
    return this.refused ? "blocked" : "off";
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async resume(): Promise<void> {
    if (!this.hid || this.device) return;
    const known = await this.hid.getDevices().catch(() => []);
    await this.start(known, false);
  }

  async ask(): Promise<void> {
    if (!this.hid || this.device) return;
    try {
      const filters = products.map((productId) => ({
        vendorId: vendor,
        productId,
        ...joystick,
      }));
      await this.start(await this.hid.requestDevice({ filters }), true);
    } catch {
      this.refused = true;
      this.notify();
    }
  }

  drive(weight: number, shake: number, now: number): void {
    this.centre = this.stepped(weight);
    this.shake = shake;
    this.pump(now);
    clearTimeout(this.watchdog);
    if (this.device && this.shaking)
      this.watchdog = setTimeout(() => {
        this.stop();
      }, stallAfter);
  }

  rest(weight: number, now: number): void {
    this.calm = Math.min(calmCentre, weight);
    this.centre = this.stepped(this.calm);
    this.shake = 0;
    this.pump(now);
  }

  stop(): void {
    this.shake = 0;
    this.shaking = false;
    if (!this.device) return;
    this.centre = this.stepped(this.calm);
    this.sentCentre = this.centre;
    this.turn++;
    void this.send(this.device, [stopShake, ...centreCommands(this.centre)]);
  }

  private stepped(weight: number): number {
    const limited = Math.min(1, Math.max(0, weight)) * strongestCentre;
    return Math.round(limited * centreSteps) / centreSteps;
  }

  private async start(found: HidDevice[], asked: boolean): Promise<void> {
    const device = found.find(drivable);
    if (!device) return;
    try {
      if (!device.opened) await device.open();
      this.device = device;
      this.refused = false;
      this.sentCentre = -1;
      this.centreAt = -Infinity;
      this.stop();
    } catch {
      this.refused = asked;
    }
    this.notify();
  }

  private due(now: number): number[][] {
    const commands: number[][] = [];
    if (
      this.centre !== this.sentCentre &&
      Math.abs(now - this.centreAt) >= centreEvery
    ) {
      this.sentCentre = this.centre;
      this.centreAt = now;
      commands.push(...centreCommands(this.centre));
    }
    const shaking = this.shake >= shakeFloor;
    if (shaking || this.shaking) {
      this.right = !this.right;
      commands.push(shakeCommand(this.shake, this.right));
    }
    this.shaking = shaking;
    return commands;
  }

  private pump(now: number): void {
    if (!this.device || this.busy) return;
    const commands = this.due(now);
    if (commands.length === 0) return;
    void this.send(this.device, commands);
  }

  private async send(device: HidDevice, commands: number[][]): Promise<void> {
    const turn = this.turn;
    this.busy = true;
    try {
      for (const command of commands) {
        if (turn !== this.turn) return;
        await device.sendReport(0, new Uint8Array(command));
      }
    } catch {
      if (device === this.device) this.drop();
    }
    if (turn !== this.turn) return;
    this.busy = false;
    if (this.shaking && this.shake < shakeFloor) this.pump(this.centreAt);
  }

  private drop(): void {
    this.device = null;
    this.turn++;
    this.busy = false;
    this.shaking = false;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const wheelForce = new WheelForce();
