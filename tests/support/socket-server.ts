import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface SocketServer {
  server: Server;
  base: string;
  close: () => void;
}

export async function socketServer(
  attach: (server: Server) => void,
): Promise<SocketServer> {
  const server = createServer();
  attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    server,
    base: `ws://127.0.0.1:${String(port)}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
