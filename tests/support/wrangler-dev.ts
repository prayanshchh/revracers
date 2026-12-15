import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { repoRoot } from "./repo.ts";

const ready = /Ready on (http:\/\/\S+)/;

export interface DevWorker {
  process: ChildProcess;
  address: Promise<string>;
}

export function deployedConfig(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(repoRoot, "wrangler.jsonc"), "utf8").replace(
      /,(\s*[}\]])/g,
      "$1",
    ),
  ) as Record<string, unknown>;
}

export function wranglerDev(
  name: string,
  config: Record<string, unknown>,
  port: number,
  detached: boolean,
): ChildProcess {
  const directory = mkdtempSync(path.join(tmpdir(), `${name}-`));
  const deployed = deployedConfig();
  const file = path.join(directory, "wrangler.json");
  writeFileSync(
    file,
    JSON.stringify({
      name,
      compatibility_date: deployed["compatibility_date"],
      compatibility_flags: deployed["compatibility_flags"],
      ...config,
    }),
  );
  return spawn(
    path.join(repoRoot, "node_modules/.bin/wrangler"),
    [
      "dev",
      "--config",
      file,
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: directory,
      detached,
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
}

export function startWorker(
  name: string,
  config: Record<string, unknown>,
): DevWorker {
  const worker = wranglerDev(name, config, 0, true);
  const address = new Promise<string>((resolve, reject) => {
    let log = "";
    worker.stdout?.on("data", (chunk: Buffer) => {
      log += chunk.toString();
      const found = ready.exec(log)?.[1];
      if (found) resolve(found);
    });
    worker.stderr?.on("data", (chunk: Buffer) => {
      log += chunk.toString();
    });
    worker.on("exit", () => {
      reject(new Error(`wrangler dev stopped:\n${log}`));
    });
  });
  return { process: worker, address };
}

export function stopWorker(worker: DevWorker | undefined): void {
  if (worker?.process.pid) process.kill(-worker.process.pid);
}
