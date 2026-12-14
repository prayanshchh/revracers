import type { Peer } from "./lobby-room.ts";

export abstract class MemoryPort<
  State,
  Room extends { alarm(): Promise<void> },
> {
  abstract readonly room: Room;
  readonly sockets = new Set<Peer>();
  private state: State | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(protected readonly now: () => number) {}

  run<T>(work: (room: Room) => Promise<T>): Promise<T> {
    const done = this.queue.then(() => work(this.room));
    this.queue = done.then(
      () => undefined,
      () => undefined,
    );
    return done;
  }

  load(): Promise<State | null> {
    return Promise.resolve(this.state && structuredClone(this.state));
  }

  save(state: State): Promise<void> {
    this.state = structuredClone(state);
    return Promise.resolve();
  }

  erase(): Promise<void> {
    clearTimeout(this.timer);
    this.state = null;
    return Promise.resolve();
  }

  peers(): Peer[] {
    return [...this.sockets];
  }

  wake(at: number | null): Promise<void> {
    clearTimeout(this.timer);
    if (at !== null) {
      this.timer = setTimeout(
        () => void this.run((room) => room.alarm()),
        Math.max(0, at - this.now()),
      );
    }
    return Promise.resolve();
  }
}
