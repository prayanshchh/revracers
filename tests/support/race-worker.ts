import path from "node:path";
import { repoRoot } from "./repo.ts";
import { wranglerDev } from "./wrangler-dev.ts";

const port = Number(process.argv[2] ?? "8799");

const worker = wranglerDev(
  "race-room-e2e",
  {
    main: path.join(repoRoot, "apps/worker/test/race-entry.ts"),
    durable_objects: {
      bindings: [{ name: "RACE_ROOMS", class_name: "RaceRoom" }],
    },
    migrations: [{ tag: "v1", new_sqlite_classes: ["RaceRoom"] }],
  },
  port,
  false,
);
worker.stdout?.pipe(process.stdout);
worker.stderr?.pipe(process.stderr);
worker.on("exit", (code) => {
  process.exit(code ?? 1);
});
