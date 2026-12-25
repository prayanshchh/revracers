import { pieceName, pieceSize, splitFile } from "./asset-pieces.ts";

export interface Download {
  input: RequestInfo | URL;
  init: RequestInit;
  url: URL;
  size: number;
  packed: boolean;
  from: number;
  patience: number;
}

export const racePatience = 90_000;
const shortestPause = 250;
const longestPause = 4000;
const mostUnderWay = 4_500_000;
const mostTurns = 16;
const plainFetch = globalThis.fetch.bind(globalThis);
let lastArrival = 0;
let nextPause = shortestPause;
let paused: Promise<void> | null = null;
let careful = false;
let underWay = 0;
let busy = 0;
const line: { bytes: number; enter: () => void }[] = [];

function fits(bytes: number): boolean {
  if (busy === 0) return true;
  return !careful && busy < mostTurns && underWay + bytes <= mostUnderWay;
}

function admit(): void {
  for (let next = line[0]; next && fits(next.bytes); next = line[0]) {
    line.shift();
    busy += 1;
    underWay += next.bytes;
    next.enter();
  }
}

async function inTurn<T>(bytes: number, job: () => Promise<T>): Promise<T> {
  await new Promise<void>((enter) => {
    line.push({ bytes, enter });
    admit();
  });
  try {
    const result = await job();
    careful = false;
    return result;
  } finally {
    busy -= 1;
    underWay -= bytes;
    admit();
  }
}

function connected(): void {
  lastArrival = performance.now();
  nextPause = shortestPause;
}

async function connectionLost(
  error: unknown,
  lostAt: number,
  patience: number,
): Promise<void> {
  if (!(error instanceof TypeError)) throw error;
  careful = true;
  const quiet = performance.now() - Math.max(lostAt, lastArrival);
  if (quiet >= patience) throw error;
  paused ??= new Promise((resolve) => {
    setTimeout(() => {
      paused = null;
      resolve();
    }, nextPause);
    nextPause = Math.min(nextPause * 2, longestPause);
  });
  await paused;
}

export async function persist<T>(
  job: () => Promise<T>,
  patience = racePatience,
): Promise<T> {
  let lostAt = Infinity;
  for (;;) {
    try {
      const result = await job();
      connected();
      return result;
    } catch (error) {
      lostAt = Math.min(lostAt, performance.now());
      await connectionLost(error, lostAt, patience);
    }
  }
}

function piece(
  { url, size, packed, init, patience }: Download,
  start: number,
): Promise<Uint8Array | null> {
  const wanted = Math.min(pieceSize, size - start);
  const arriving = persist(
    () =>
      inTurn(packed ? wanted / 2 : wanted, async () => {
        const response = await plainFetch(
          pieceName(url.href, start, packed),
          init,
        );
        if (!response.ok) return null;
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.byteLength === wanted ? bytes : null;
      }),
    patience,
  );
  arriving.catch(() => undefined);
  return arriving;
}

async function* pieces(
  download: Download,
  from: number,
): AsyncGenerator<Uint8Array, void> {
  const { size } = download;
  let start = from - (from % pieceSize);
  let coming = piece(download, start);
  while (start < size) {
    const next = start + pieceSize;
    const after = next < size ? piece(download, next) : null;
    const bytes = await coming;
    if (!bytes) return;
    yield bytes.subarray(Math.max(0, from - start));
    if (!after) return;
    start = next;
    coming = after;
  }
}

function wholeFile(download: Download): Promise<Uint8Array> {
  const { input, init, url, size, patience } = download;
  return persist(
    () =>
      inTurn(size, async () => {
        const response = await plainFetch(input, init);
        if (!response.ok) throw new Error(`failed to load ${url.pathname}`);
        return new Uint8Array(await response.arrayBuffer());
      }),
    patience,
  );
}

async function* remainder(
  download: Download,
  from: number,
): AsyncGenerator<Uint8Array, void> {
  let at = from;
  if (splitFile(download.url.pathname, download.size))
    for await (const bytes of pieces(download, at)) {
      at += bytes.byteLength;
      yield bytes;
    }
  if (at < download.size) yield (await wholeFile(download)).subarray(at);
}

async function* unbroken(
  download: Download,
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array, void> {
  const reader = body.getReader();
  let at = 0;
  for (;;) {
    try {
      const { done, value } = await reader.read();
      if (done) return;
      connected();
      at += value.byteLength;
      yield value;
    } catch (error) {
      await connectionLost(error, performance.now(), download.patience);
      break;
    }
  }
  yield* remainder(download, at);
}

function streamOf(
  chunks: AsyncGenerator<Uint8Array, void>,
  cancel: () => void,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const { done, value } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
}

async function* startingWith(
  first: IteratorResult<Uint8Array, void>,
  rest: AsyncGenerator<Uint8Array, void>,
): AsyncGenerator<Uint8Array, void> {
  if (first.done) return;
  yield first.value;
  yield* rest;
}

export async function resumingFetch(asked: Download): Promise<Response> {
  const { input, init } = asked;
  const stop = new AbortController();
  const given = init.signal ?? (input instanceof Request ? input.signal : null);
  const cancel = () => {
    stop.abort(given?.reason);
  };
  if (given?.aborted) cancel();
  given?.addEventListener("abort", cancel, { signal: stop.signal });
  const download = { ...asked, init: { ...init, signal: stop.signal } };
  if (download.from > 0) {
    const rest = remainder(download, download.from);
    return new Response(
      streamOf(startingWith(await rest.next(), rest), cancel),
    );
  }
  const response = await persist(
    () => plainFetch(download.input, download.init),
    download.patience,
  );
  if (!response.ok || !response.body) return response;
  return new Response(streamOf(unbroken(download, response.body), cancel), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
