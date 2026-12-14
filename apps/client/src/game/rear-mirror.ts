export const rearCentre = [0.5154, 0.0782] as const;
export const rearHigh = 0.0329;
export const rearWide = 0.1148;

export function rearMirrorBox(
  width: number,
  height: number,
): { left: number; right: number; top: number; bottom: number } {
  return {
    left: (rearCentre[0] - rearWide) * width,
    right: (rearCentre[0] + rearWide) * width,
    top: (rearCentre[1] - rearHigh) * height,
    bottom: (rearCentre[1] + rearHigh) * height,
  };
}
