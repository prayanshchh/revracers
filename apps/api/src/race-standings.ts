const cutLines = [16, 10];
export const qualifyingMinutes = 5;

export function survivorCuts(drivers: number): number[] {
  return cutLines.filter((cut) => cut < drivers);
}

export function sessionCount(drivers: number): number {
  return survivorCuts(drivers).length + 1;
}

export interface Timed {
  index: number;
  lap: number | null;
}

export function classify(rows: Timed[]): number[] {
  return [...rows]
    .sort((a, b) => {
      const at = a.lap !== null && a.lap > 0;
      const bt = b.lap !== null && b.lap > 0;
      if (at !== bt) return at ? -1 : 1;
      if (at && bt && a.lap !== b.lap) return (a.lap ?? 0) - (b.lap ?? 0);
      return a.index - b.index;
    })
    .map((row) => row.index);
}

export function knockedOut(
  order: number[],
  session: number,
  drivers: number,
): number[] {
  const cut = survivorCuts(drivers)[session];
  return cut === undefined ? [] : order.slice(cut);
}

export function finalGrid(orders: number[][]): number[] {
  const grid: number[] = [];
  for (let session = orders.length - 1; session >= 0; session--) {
    for (const index of orders[session] ?? [])
      if (!grid.includes(index)) grid.push(index);
  }
  return grid;
}
