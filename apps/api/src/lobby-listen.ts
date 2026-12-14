import type { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  lobbySocket,
  lobbySocketPath,
  type MemoryLobbies,
  type Peer,
} from "./lobby-room.ts";
import { ping, pong } from "./pad.ts";
import { raceSocket, raceSocketPath } from "./race-room.ts";
import type { MemoryRaceRooms } from "./race-rooms.ts";

class NodePeer implements Peer {
  driverId: string | null = null;

  constructor(readonly key: WebSocket) {}

  identify(driverId: string): void {
    this.driverId = driverId;
  }

  send(text: string): void {
    if (this.key.readyState === WebSocket.OPEN) this.key.send(text);
  }

  sendBytes(data: ArrayBuffer): void {
    if (this.key.readyState === WebSocket.OPEN) this.key.send(data);
  }

  close(code: number, reason: string): void {
    this.key.close(code, reason);
  }
}

interface Seat {
  join(peer: Peer): Promise<void>;
  message(peer: Peer, text: string): Promise<void>;
  closed(peer: Peer): Promise<void>;
}

function listen(
  server: EventEmitter,
  owns: (url: string) => boolean,
  seat: (url: string) => Seat | null,
): void {
  const sockets = new WebSocketServer({ noServer: true });
  server.on(
    "upgrade",
    (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = request.url ?? "/";
      if (!owns(url)) return;
      const found = seat(url);
      if (!found) {
        socket.destroy();
        return;
      }
      sockets.handleUpgrade(request, socket, head, (driver) => {
        const peer = new NodePeer(driver);
        driver.on("message", (data) => {
          if (!Buffer.isBuffer(data)) return;
          const text = data.toString();
          if (text === ping) driver.send(pong);
          else void found.message(peer, text);
        });
        driver.on("close", () => {
          void found.closed(peer);
        });
        void found.join(peer);
      });
    },
  );
}

export function listenForDrivers(
  server: EventEmitter,
  lobbies: MemoryLobbies,
): void {
  listen(server, lobbySocketPath, (url) => {
    const asked = lobbySocket(url);
    return (
      asked && {
        join: (peer) => lobbies.join(asked.code, asked.ticket, peer),
        message: (peer, text) => lobbies.message(asked.code, peer, text),
        closed: (peer) => lobbies.closed(asked.code, peer),
      }
    );
  });
}

export function listenForRacers(
  server: EventEmitter,
  races: MemoryRaceRooms,
): void {
  listen(server, raceSocketPath, (url) => {
    const asked = raceSocket(url);
    return (
      asked && {
        join: (peer) => races.join(asked, peer),
        message: (peer, text) => races.message(asked.id, peer, text),
        closed: (peer) => races.closed(asked.id, peer),
      }
    );
  });
}
