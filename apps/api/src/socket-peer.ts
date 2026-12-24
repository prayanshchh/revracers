import type { PageLine, Peer } from "./lobby-room.ts";

interface Socket {
  send(data: string | ArrayBuffer): void;
  close(code: number, reason: string): void;
}

export abstract class OpenPeer<Key extends Socket> implements Peer {
  abstract readonly open: boolean;
  abstract readonly driverId: string | null;
  abstract readonly line: PageLine | null;

  constructor(readonly key: Key) {}

  abstract identify(driverId: string, line?: PageLine | null): void;

  send(text: string): void {
    if (this.open) this.key.send(text);
  }

  sendBytes(data: ArrayBuffer): void {
    if (this.open) this.key.send(data);
  }

  close(code: number, reason: string): void {
    this.key.close(code, reason);
  }
}
