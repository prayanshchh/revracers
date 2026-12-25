export interface LinePace {
  beat: number;
  answer: number;
  streamAnswer: number;
}

export interface LineEvents {
  text(text: string): void;
  bytes?(data: ArrayBuffer): void;
  lost(): void;
  reopen(): void;
}

const ping = "ping";
const pong = "pong";
const firstRetry = 1000;
const lastRetry = 30_000;
const longestOpening = 10_000;
const quickOpenings = 6;
const longestAnswer = 30_000;
const appCodes = 4000;

export class SteadyLine {
  private socket: WebSocket | null = null;
  private listening = new AbortController();
  private readonly stopped = new AbortController();
  private joined = false;
  private streaming = false;
  private heardAt = 0;
  private asked = false;
  private askedAt = 0;
  private beatsSince = 0;
  private beatTimer = 0;
  private retryTimer = 0;
  private retry = firstRetry;
  private unopened = 0;
  private slowness = 1;

  constructor(
    private readonly pace: LinePace,
    private readonly events: LineEvents,
  ) {
    window.addEventListener(
      "online",
      () => {
        if (this.retryTimer) this.reopen();
      },
      { signal: this.stopped.signal },
    );
  }

  connect(url: string): void {
    this.drop()?.close();
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.listening = new AbortController();
    this.ask();
    this.beatTimer = window.setInterval(() => {
      this.beat(socket);
    }, this.pace.beat);
    const { signal } = this.listening;
    socket.addEventListener(
      "open",
      () => {
        this.answered();
      },
      { signal },
    );
    socket.addEventListener(
      "message",
      (event: MessageEvent<unknown>) => {
        this.take(event.data);
      },
      { signal },
    );
    socket.addEventListener(
      "close",
      (event) => {
        this.drop();
        if (event.code >= appCodes) return;
        this.events.lost();
        this.later();
      },
      { signal },
    );
  }

  send(command: object): boolean {
    if (!this.joined || this.socket?.readyState !== WebSocket.OPEN)
      return false;
    this.socket.send(JSON.stringify(command));
    return true;
  }

  settled(): void {
    this.retry = firstRetry;
    this.unopened = 0;
  }

  later(): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.reopen();
    }, this.retry);
    this.retry = Math.min(this.retry * 2, lastRetry);
  }

  close(): void {
    this.stopped.abort();
    window.clearTimeout(this.retryTimer);
    this.drop()?.close();
  }

  private reopen(): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = 0;
    this.events.reopen();
  }

  private take(data: unknown): void {
    this.answered();
    if (data instanceof ArrayBuffer) {
      this.streaming = true;
      this.events.bytes?.(data);
    } else if (data !== pong) {
      this.joined = true;
      this.events.text(String(data));
    }
  }

  private ask(): void {
    this.asked = true;
    this.askedAt = performance.now();
    this.beatsSince = 0;
  }

  private answered(): void {
    this.asked = false;
    this.heardAt = performance.now();
  }

  private beat(socket: WebSocket): void {
    const now = performance.now();
    if (!this.asked) {
      if (now - this.heardAt < this.pace.beat) return;
      this.ask();
      socket.send(ping);
      return;
    }
    this.beatsSince += 1;
    const open = socket.readyState === WebSocket.OPEN;
    const allowed = open ? this.answerTime() : longestOpening;
    const beats = document.hidden ? 1 : 2;
    if (this.beatsSince >= beats && now - this.askedAt >= allowed)
      this.abandon(socket, open);
  }

  private answerTime(): number {
    const { answer, streamAnswer } = this.pace;
    return Math.min(
      (this.streaming ? streamAnswer : answer) * this.slowness,
      longestAnswer,
    );
  }

  private abandon(socket: WebSocket, opened: boolean): void {
    this.drop();
    if (opened) this.watchLateClose(socket);
    else this.unopened += 1;
    socket.close();
    this.events.lost();
    if (this.unopened > quickOpenings) this.later();
    else this.events.reopen();
  }

  private watchLateClose(socket: WebSocket): void {
    const left = performance.now();
    socket.addEventListener("close", (event) => {
      if (event.wasClean && performance.now() - left < longestAnswer)
        this.slowness *= 2;
    });
  }

  private drop(): WebSocket | null {
    const { socket } = this;
    this.listening.abort();
    window.clearInterval(this.beatTimer);
    this.socket = null;
    this.joined = false;
    this.streaming = false;
    return socket;
  }
}
