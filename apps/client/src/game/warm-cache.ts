import { savingData, warm } from "./asset-store.ts";
import { circuitOf, engineDownloads } from "./circuits.ts";
import { startHour } from "./event-art.ts";
import type { WebGPURenderer } from "three/webgpu";
import { forgetPrimed } from "./prime.ts";
import { raceFiles, sceneFiles } from "./race-files.ts";
import { groundPrimes, primeGround } from "./scene.ts";
import { carOf, type Settings, tracks } from "./settings.ts";
import { primeSky, skyFor, skyPrimes } from "./skybox.ts";
import { upgradeAll } from "./upgrades.ts";

function skyOf(settings: Settings, trackHour: number, now: Date): string[] {
  const hour = startHour(settings.timeOfDay, trackHour, now);
  return hour === null ? [] : skyFor(hour, settings.track);
}

export function eventFiles(settings: Settings, now = new Date()): string[] {
  const track = tracks.find((each) => each.id === settings.track);
  if (!track) return [];
  return [
    ...raceFiles(circuitOf(track.id), carOf(settings).id, []),
    ...skyOf(settings, track.hour, now),
  ];
}

export function loadingFiles(settings: Settings, now = new Date()): string[] {
  const track = tracks.find((each) => each.id === settings.track);
  if (!track) return [];
  const circuit = circuitOf(track.id);
  const hour = startHour(settings.timeOfDay, track.hour, now);
  const skyKnown = hour !== null && settings.timeOfDay !== "now";
  return [
    ...engineDownloads(circuit),
    ...sceneFiles(circuit, carOf(settings).id, []),
    ...(skyKnown ? skyFor(hour, circuit.id) : []),
  ];
}

export type EventStep = "hub" | "circuits" | "conditions" | "settings";

export function warmEvent(settings: Settings): void {
  warm(savingData() ? [] : eventFiles(settings));
}

export function dropPrimes(): void {
  forgetPrimed(() => false);
}

export function primeEvent(
  renderer: WebGPURenderer,
  settings: Settings,
  step: EventStep,
): void {
  const track = tracks.find((each) => each.id === settings.track);
  if (!track || step === "hub" || step === "circuits" || savingData()) return;
  const circuit = circuitOf(track.id);
  const hour = startHour(settings.timeOfDay, track.hour, new Date());
  const sky = step === "settings" && hour !== null;
  const wanted = new Set([
    ...groundPrimes(circuit),
    ...(sky ? skyPrimes(hour, circuit.id) : []),
  ]);
  forgetPrimed((key) => wanted.has(key));
  primeGround(renderer, circuit);
  if (sky) primeSky(hour, circuit.id);
}

export async function warmGame(
  settings: Settings | null,
  upgraded: () => void,
): Promise<void> {
  if ((await upgradeAll()) > 0) upgraded();
  if (settings) warmEvent(settings);
}
