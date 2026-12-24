const rebuilt: Partial<Record<string, number>> = { "neon-boulevard": 2 };

export function roadVersion(track: string): number {
  return rebuilt[track] ?? 1;
}
