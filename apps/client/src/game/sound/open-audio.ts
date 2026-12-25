import { persist } from "../resuming-fetch.ts";
import workletUrl from "./worklet.ts?worker&url";

export function openAudio(): AudioContext {
  const context = new AudioContext({
    latencyHint: "interactive",
    sampleRate: 48000,
  });
  void context.audioWorklet.addModule(workletUrl).catch(() => undefined);
  return context;
}

export function soundModule(context: AudioContext): Promise<void> {
  const address = new URL(workletUrl, location.href);
  let tries = 0;
  return persist(async () => {
    if (tries > 0) address.searchParams.set("try", String(tries));
    tries += 1;
    await context.audioWorklet.addModule(address.href).catch(() => {
      throw new TypeError("the car sound could not load");
    });
  });
}
