import type { Peer } from "../../api/src/lobby-room.ts";
import { ping, pong } from "../../api/src/pad.ts";

export class SocketPeer implements Peer {
  constructor(readonly key: WebSocket) {}

  get driverId(): string | null {
    const attached = this.key.deserializeAttachment() as {
      driverId?: string;
    } | null;
    return attached?.driverId ?? null;
  }

  identify(driverId: string): void {
    this.key.serializeAttachment({ driverId });
  }

  send(text: string): void {
    if (this.key.readyState === WebSocket.READY_STATE_OPEN) this.key.send(text);
  }

  sendBytes(data: ArrayBuffer): void {
    if (this.key.readyState === WebSocket.READY_STATE_OPEN) this.key.send(data);
  }

  close(code: number, reason: string): void {
    this.key.close(code, reason);
  }
}

export interface StoredPort<State> {
  load(): Promise<State | null>;
  save(state: State): Promise<void>;
  erase(): Promise<void>;
  peers(): Peer[];
  wake(at: number | null): Promise<void>;
}

export function storedPort<State>(
  ctx: DurableObjectState,
  key: string,
): StoredPort<State> {
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(ping, pong));
  const { storage } = ctx;
  return {
    load: async () => (await storage.get<State>(key)) ?? null,
    save: (state) => storage.put(key, state),
    erase: async () => {
      await storage.deleteAlarm();
      await storage.deleteAll();
    },
    peers: () =>
      ctx
        .getWebSockets()
        .filter((socket) => socket.readyState === WebSocket.READY_STATE_OPEN)
        .map((socket) => new SocketPeer(socket)),
    wake: async (at) => {
      if ((await storage.getAlarm()) === at) return;
      if (at === null) await storage.deleteAlarm();
      else await storage.setAlarm(at);
    },
  };
}

export async function acceptSocket(
  ctx: DurableObjectState,
  join: (peer: SocketPeer) => Promise<void>,
): Promise<Response> {
  const { 0: driver, 1: socket } = new WebSocketPair();
  ctx.acceptWebSocket(socket);
  await join(new SocketPeer(socket));
  return new Response(null, { status: 101, webSocket: driver });
}

export function socketOnly(): Response {
  return new Response("Open this address as a WebSocket.", { status: 426 });
}
