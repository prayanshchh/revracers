import path from "node:path";
import { createServer, loadConfigFromFile } from "vite";

const publicTunnel = "f1-phone-tunnel";

export async function serveGame(root, players) {
  process.env["REVRACERS_DATA_DIR"] ??= players;
  const client = path.join(root, "apps/client");
  const { config } = await loadConfigFromFile(
    { command: "serve", mode: "development" },
    path.join(client, "vite.config.ts"),
  );
  const server = await createServer({
    ...config,
    configFile: false,
    root: client,
    logLevel: "error",
    plugins: config.plugins.flat().filter(({ name }) => name !== publicTunnel),
    server: { ...config.server, host: "127.0.0.1", hmr: false, watch: null },
  });
  await server.listen();
  return {
    base: new URL(server.resolvedUrls.local[0]).origin,
    close: () => server.close(),
  };
}
