let life = new AbortController();

export function sessionSignal(): AbortSignal {
  return life.signal;
}

export function endSession(): void {
  life.abort();
  life = new AbortController();
}

export function sessionInterval(run: () => void, every: number): number {
  const timer = window.setInterval(run, every);
  life.signal.addEventListener("abort", () => {
    window.clearInterval(timer);
  });
  return timer;
}
