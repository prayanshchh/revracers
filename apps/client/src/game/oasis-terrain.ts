import type { Part } from "./training-layout.ts";

export const height: (x: number, z: number) => number = () => 0;

export function drape(parts: Part[]): Part[] {
  return parts;
}
