import type { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { type WebSocket, WebSocketServer } from "ws";
import { listeningRoom, offersMessage, ping, pong } from "./pad.ts";
import type { PadRooms } from "./pad-rooms.ts";

export function listenForPhones(server: EventEmitter, rooms: PadRooms): void {
  const games = new Map<string, Set<WebSocket>>();
  const sockets = new WebSocketServer({ noServer: true });
  rooms.connect({
    anyOpen: (room) => games.has(room),
    tell: (room, offer) => {
      for (const game of games.get(room) ?? [])
        game.send(offersMessage([offer]));
    },
  });
  server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const room = listeningRoom(request.url ?? "/");
      if (!room) return;
      sockets.handleUpgrade(request, socket, head, (game) => {
        const listening = games.get(room) ?? new Set<WebSocket>();
        games.set(room, listening.add(game));
        game.on("message", (data) => {
          if (Buffer.isBuffer(data) && data.toString() === ping)
            game.send(pong);
        });
        game.on("close", () => {
          listening.delete(game);
          if (listening.size === 0) games.delete(room);
        });
        const waiting = rooms.offers(room);
        if (waiting.length > 0) game.send(offersMessage(waiting));
      });
    },
  );
}
