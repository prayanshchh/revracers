export interface Finisher {
  index: number;
  position: number;
  finishTime: number;
  lapsDown: number;
}

export interface WinnerResult {
  time: number;
  margin: string | null;
  gained: number;
  fastest: number | null;
}

interface Fastest {
  car: number;
  time: number;
}

function marginOf(winner: Finisher, second: Finisher | undefined) {
  if (!second) return null;
  if (second.lapsDown > 0)
    return second.lapsDown === 1 ? "1 lap" : `${String(second.lapsDown)} laps`;
  const gap = second.finishTime - winner.finishTime;
  return gap > 0 ? `${gap.toFixed(3)} s` : null;
}

export function winnerResult(
  top: Finisher[],
  slots: number[],
  fastest: Fastest | null,
): WinnerResult | null {
  const [winner, second] = top;
  if (!winner) return null;
  const slot = slots[winner.index] ?? 0;
  return {
    time: winner.finishTime,
    margin: marginOf(winner, second),
    gained: Math.max(0, slot + 1 - winner.position),
    fastest: fastest?.car === winner.index ? fastest.time : null,
  };
}
