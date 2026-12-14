const knockouts = [6, 6, 0];
export const sessionCount = knockouts.length;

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

export function knockedOut(order: number[], session: number): number[] {
  const out = knockouts[session] ?? 0;
  return out > 0 ? order.slice(Math.max(0, order.length - out)) : [];
}

export function finalGrid(orders: number[][]): number[] {
  const grid: number[] = [];
  for (let session = orders.length - 1; session >= 0; session--) {
    for (const index of orders[session] ?? [])
      if (!grid.includes(index)) grid.push(index);
  }
  return grid;
}
