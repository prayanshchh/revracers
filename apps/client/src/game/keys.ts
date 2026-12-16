import { inputSlot } from "../../../api/src/race-inputs.ts";
import type { ControlAction } from "./key-bindings.ts";

const scancodeMask = 1 << 30;
const sdlUp = scancodeMask | 82;
const sdlDown = scancodeMask | 81;
const sdlLeft = scancodeMask | 80;
const sdlRight = scancodeMask | 79;
const sdlHome = scancodeMask | 74;
const sdlEnd = scancodeMask | 77;
const firstCamera = 2;
const lastCamera = 11;

const engineKeys: Partial<Record<ControlAction, number>> = {
  accelerate: sdlUp,
  brake: sdlDown,
  steerLeft: sdlLeft,
  steerRight: sdlRight,
  gearUp: "e".charCodeAt(0),
  gearDown: "q".charCodeAt(0),
};

const keySlots = new Map<number, number>([
  [sdlUp, inputSlot.accelerate],
  [sdlDown, inputSlot.decelerate],
  [sdlLeft, inputSlot.left],
  [sdlRight, inputSlot.right],
  ["e".charCodeAt(0), inputSlot.gearUp],
  ["q".charCodeAt(0), inputSlot.gearDown],
]);

export function keySlot(code: number): number | undefined {
  return keySlots.get(code);
}

export const cameraKey = "c".charCodeAt(0);

export function engineKey(action: ControlAction): number | undefined {
  return engineKeys[action];
}

const plainView: Readonly<Record<string, number>> = {
  Home: sdlHome,
  End: sdlEnd,
  "*": "*".charCodeAt(0),
};
const zoomKeys = new Set(["+", "=", "-"]);

export function viewOnlyKey(event: KeyboardEvent): number | null {
  const camera = Number(/^F(\d{1,2})$/.exec(event.key)?.[1] ?? 0);
  if (camera >= firstCamera && camera <= lastCamera)
    return scancodeMask | (57 + camera);
  if (event.ctrlKey)
    return zoomKeys.has(event.key) ? event.key.charCodeAt(0) : null;
  return plainView[event.key] ?? null;
}
