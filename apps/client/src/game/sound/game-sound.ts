import { sessionSignal } from "../session-life.ts";
import type { CarAudio } from "./sound-state.ts";
import { soundState } from "./sound-state.ts";
import startBeep from "./start-beep.json";
import { renderStartBeep } from "./start-beep.ts";
import { openAudio, soundModule } from "./open-audio.ts";

const fullVolume = 1;
const suspendDelay = 400;
const unlockEvents = [
  "keydown",
  "keyup",
  "pointerdown",
  "pointerup",
  "mousedown",
  "click",
  "touchend",
];

export class GameSound {
  private readonly context: AudioContext;
  private readonly node: AudioWorkletNode;
  private previous: CarAudio | null = null;
  private muted = false;
  private suspendTimer = 0;
  private beep: AudioBuffer | null = null;

  private constructor(context: AudioContext, node: AudioWorkletNode) {
    this.context = context;
    this.node = node;
  }

  static async start(context = openAudio()): Promise<GameSound> {
    await soundModule(context);
    const node = new AudioWorkletNode(context, "revracers-car-sound", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.connect(context.destination);
    const sound = new GameSound(context, node);
    sound.unlock();
    return sound;
  }

  private unlock(): void {
    const resume = () => {
      if (!this.silent) void this.context.resume();
    };
    resume();
    const signal = sessionSignal();
    for (const event of unlockEvents)
      window.addEventListener(event, resume, { capture: true, signal });
    const follow = () => {
      this.send();
    };
    document.addEventListener("visibilitychange", follow, { signal });
    signal.addEventListener("abort", () => {
      this.end();
    });
  }

  private end(): void {
    window.clearTimeout(this.suspendTimer);
    this.node.port.postMessage(null);
    this.node.disconnect();
  }

  private get silent(): boolean {
    return this.muted || document.hidden;
  }

  private send(): void {
    window.clearTimeout(this.suspendTimer);
    if (this.silent)
      this.suspendTimer = window.setTimeout(() => {
        void this.context.suspend();
      }, suspendDelay);
    else void this.context.resume();
    if (!this.previous) return;
    this.node.port.postMessage(
      soundState(this.previous, this.previous, this.silent ? 0 : fullVolume),
    );
  }

  startLight(): void {
    if (this.silent) return;
    this.beep ??= this.beepBuffer();
    const source = new AudioBufferSourceNode(this.context, {
      buffer: this.beep,
    });
    source.connect(this.context.destination);
    source.start();
  }

  private beepBuffer(): AudioBuffer {
    const samples = renderStartBeep(startBeep, this.context.sampleRate);
    const buffer = new AudioBuffer({
      length: samples.length,
      numberOfChannels: 1,
      sampleRate: this.context.sampleRate,
    });
    buffer.copyToChannel(samples, 0);
    return buffer;
  }

  update(car: CarAudio): void {
    const volume = this.silent ? 0 : fullVolume;
    this.node.port.postMessage(soundState(car, this.previous, volume));
    this.previous = car;
  }

  mute(muted: boolean): void {
    this.muted = muted;
    this.send();
  }
}
