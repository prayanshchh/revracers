import { chromium } from "@playwright/test";
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { brotliCompressSync, constants } from "node:zlib";
import { preview } from "vite";
import { pastSchool, seedPlayer } from "../tests/support/player.ts";

const tracks = [
  "school",
  "hill-country",
  "neon-boulevard",
  "dune-bay",
  "pearl-oasis",
  "monza",
];
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    dist: { type: "string", default: "apps/client/dist" },
    mode: { type: "string", default: "load" },
    runs: { type: "string", default: "1" },
  },
});
const dist = path.resolve(values.dist);
const courses = positionals.length ? positionals : tracks;
const runs = Number(values.runs);
if (
  !Number.isInteger(runs) ||
  runs < 1 ||
  !courses.every((name) => tracks.includes(name)) ||
  !["load", "bytes", "frames"].includes(values.mode)
)
  throw new Error(
    "Use --mode=load|bytes|frames --runs=1 and optional track names.",
  );
if (!existsSync(path.join(dist, "index.html")))
  throw new Error("Run pnpm run build first.");

const types = {
  js: "text/javascript",
  css: "text/css",
  wasm: "application/wasm",
  html: "text/html",
  json: "application/json",
  xml: "application/xml",
  svg: "image/svg+xml",
  txt: "text/plain",
  glb: "model/gltf-binary",
  bin: "application/octet-stream",
  hdr: "image/vnd.radiance",
};
const compressed = new Map();

function compress(file) {
  if (!compressed.has(file))
    compressed.set(
      file,
      brotliCompressSync(readFileSync(file), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
      }),
    );
  return compressed.get(file);
}

function serve(request, response, next) {
  const url = new URL(request.url, "http://localhost");
  const file = path.resolve(
    dist,
    url.pathname === "/" ? "index.html" : "." + url.pathname,
  );
  const ext = path.extname(file).slice(1);
  if (
    !file.startsWith(dist + path.sep) ||
    !existsSync(file) ||
    !statSync(file).isFile()
  )
    return next();
  if (url.pathname.startsWith("/assets/"))
    response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  const packed = existsSync(file + ".br");
  if (
    !Object.hasOwn(types, ext) ||
    (!packed && ["glb", "bin", "hdr"].includes(ext))
  )
    return next();
  response.setHeader("Content-Encoding", "br");
  response.setHeader("Content-Type", types[ext]);
  response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (packed) {
    response.setHeader("Content-Length", statSync(file + ".br").size);
    createReadStream(file + ".br").pipe(response);
  } else {
    const bytes = compress(file);
    response.setHeader("Content-Length", bytes.length);
    response.end(bytes);
  }
}

function traffic() {
  const resources = performance
    .getEntriesByType("resource")
    .filter((item) => item.name.startsWith(location.origin + "/"));
  const totals = (list) => ({
    bytes: list.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
    requests: list.length,
    workerAssets: list.filter((item) =>
      /\/assets\/[^/?]+\.(glb|bin|hdr)$/.test(item.name),
    ).length,
  });
  return {
    readyMs: Math.round(window.readyAt),
    atStart: totals(
      resources.filter((item) => item.responseEnd <= window.readyAt),
    ),
    total: totals(resources),
  };
}

async function sampleFrames() {
  const { engine, scene } = window.f1Debug;
  const pass = GPURenderPassEncoder.prototype;
  const queue = GPUQueue.prototype;
  const draw = pass.drawIndexed,
    write = queue.writeBuffer;
  let indices = 0,
    uploads = 0,
    draws = 0;
  pass.drawIndexed = function (count, instances = 1, ...args) {
    indices += count * instances;
    draws++;
    return draw.call(this, count, instances, ...args);
  };
  queue.writeBuffer = function (...args) {
    const [, , data, offset = 0, size] = args;
    const width = data.BYTES_PER_ELEMENT ?? 1;
    uploads +=
      size === undefined ? data.byteLength - offset * width : size * width;
    return write.apply(this, args);
  };
  const frames = 240;
  try {
    for (let i = 1; i <= frames; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const distance = 125 + i * 1.4;
      const eye = engine.trackPoint(distance, 0),
        target = engine.trackPoint(distance + 24, 0);
      eye[2] += 2;
      target[2] += 1;
      scene.setCinematic({ eye, target, fov: 57 });
    }
    return {
      frames,
      indices: Math.round(indices / frames),
      draws: Math.round(draws / frames),
      bufferBytes: Math.round(uploads / frames),
    };
  } finally {
    pass.drawIndexed = draw;
    queue.writeBuffer = write;
  }
}

async function settled(page) {
  const start = Date.now();
  let latest = start;
  const activity = () => {
    latest = Date.now();
  };
  page.on("request", activity);
  page.on("requestfinished", activity);
  do {
    if (Date.now() - start > 120_000)
      throw new Error("Background downloads did not settle");
    await page.waitForTimeout(500);
    await page.waitForLoadState("networkidle", { timeout: 120_000 });
  } while (Date.now() - latest < 3000);
}

function courseUrl(track) {
  const race = track === "school" ? "" : "&autostart=1&track=" + track;
  const size = values.mode === "frames" ? "&fullres=1" : "";
  return "/?intro=off&debug=1" + race + size;
}

async function sample(context, track) {
  const school = track === "school";
  if (!school) {
    await seedPlayer(context);
    await pastSchool(context);
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error));
  const cdp = await context.newCDPSession(page);
  if (values.mode === "load") {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 75,
      downloadThroughput: ((school ? 10 : 60) * 1e6) / 8,
      uploadThroughput: 1e6,
    });
  }
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(3000);
    const observer = new MutationObserver(() => {
      if (document.body?.dataset.driveStatus !== "running") return;
      window.readyAt = performance.now();
      observer.disconnect();
    });
    observer.observe(document, {
      attributes: true,
      subtree: true,
      attributeFilter: ["data-drive-status"],
    });
  });
  await page.goto(courseUrl(track), { waitUntil: "commit" });
  await page.waitForFunction(() => window.readyAt, null, { timeout: 240_000 });
  if (values.mode === "bytes") await settled(page);
  if (values.mode === "frames") await page.waitForTimeout(1350);
  const result = await page.evaluate(
    values.mode === "frames" ? sampleFrames : traffic,
  );
  if (errors.length) throw errors[0];
  if (values.mode === "load")
    return { readyMs: result.readyMs, atStart: result.atStart };
  return result;
}

async function measure(baseURL, track, run) {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--mute-audio",
      "--disable-speech-api",
      "--disable-blink-features=SpeechSynthesis",
    ],
  });
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
    });
    const result = await sample(context, track);
    process.stdout.write(
      JSON.stringify({ track, mode: values.mode, run, ...result }) + "\n",
    );
  } finally {
    await browser.close();
  }
}

const directory = mkdtempSync(path.join(tmpdir(), "revracers-measure-"));
process.env.REVRACERS_DATA_DIR = directory;
process.env.DATABASE_URL = "";
delete process.env.REVRACERS_HOSTED;
let server;
try {
  server = await preview({
    root: path.resolve("apps/client"),
    build: { outDir: dist },
    logLevel: "error",
    plugins: [
      {
        name: "measure-compressed",
        enforce: "pre",
        configurePreviewServer(s) {
          s.middlewares.use(serve);
        },
      },
    ],
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  const baseURL = "http://127.0.0.1:" + server.httpServer.address().port;
  for (let run = 1; run <= runs; run++)
    for (const track of courses) {
      if (values.mode === "frames" && track === "school") continue;
      await measure(baseURL, track, run);
    }
} finally {
  await server?.close();
  rmSync(directory, { recursive: true, force: true });
}
