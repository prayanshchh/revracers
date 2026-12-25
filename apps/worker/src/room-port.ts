import type { PageLine, Peer } from "../../api/src/lobby-room.ts";
import { ping, pong } from "../../api/src/pad.ts";
import { OpenPeer } from "../../api/src/socket-peer.ts";

interface Seat {
  driverId: string;
  line: PageLine | null;
}

export class SocketPeer extends OpenPeer<WebSocket> {
  get open(): boolean {
    return this.key.readyState === WebSocket.READY_STATE_OPEN;
  }

  get driverId(): string | null {
    return this.seat?.driverId ?? null;
  }

  get line(): PageLine | null {
    return this.seat?.line ?? null;
  }

  private get seat(): Seat | null {
    return this.key.deserializeAttachment() as Seat | null;
  }

  identify(driverId: string, line: PageLine | null = null): void {
    this.key.serializeAttachment({ driverId, line } satisfies Seat);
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
        .map((socket) => new SocketPeer(socket))
        .filter((peer) => peer.open),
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
