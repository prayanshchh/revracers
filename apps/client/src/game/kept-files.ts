import { pieceSize, splitFile } from "./asset-pieces.ts";

type Sizes = Record<string, number>;

function savedPiece(href: string, start: number): string {
  return `${href}?from=${String(start)}`;
}

function headersOf(response: Response): Headers {
  const type = response.headers.get("content-type");
  return new Headers(type ? { "content-type": type } : {});
}

export class KeptFiles {
  constructor(
    private readonly cache: Cache,
    private readonly sizes: Sizes,
  ) {}

  private splitSize(href: string): number {
    const { pathname } = new URL(href);
    const size = this.sizes[pathname] ?? 0;
    return splitFile(pathname, size) ? size : 0;
  }

  keys(): Promise<readonly Request[]> {
    return this.cache.keys();
  }

  delete(entry: Request): Promise<boolean> {
    return this.cache.delete(entry);
  }

  private lastPiece(href: string): string {
    const size = this.splitSize(href);
    return savedPiece(href, size - (size % pieceSize || pieceSize));
  }

  async complete(): Promise<Set<string>> {
    const saved = new Set((await this.keys()).map((entry) => entry.url));
    for (const path of Object.keys(this.sizes)) {
      const { href } = new URL(path, location.href);
      if (this.splitSize(href) > 0 && saved.has(this.lastPiece(href)))
        saved.add(href);
    }
    return saved;
  }

  private async read(href: string, to: number): Promise<Response | undefined> {
    const starts = Array.from(
      { length: Math.ceil(to / pieceSize) },
      (_, index) => index * pieceSize,
    );
    const saved = await Promise.all(
      starts.map(async (start) => {
        const piece = await this.cache.match(savedPiece(href, start));
        return piece?.blob();
      }),
    );
    const parts = saved.filter((part) => part !== undefined);
    if (parts.length < starts.length) return undefined;
    return new Response(new Blob(parts, { type: parts[0]?.type ?? "" }));
  }

  async match(href: string): Promise<Response | undefined> {
    const whole = await this.cache.match(href);
    const size = this.splitSize(href);
    if (whole || size === 0) return whole;
    const last = await this.cache.match(this.lastPiece(href));
    return last && this.read(href, size);
  }

  async begun(href: string): Promise<number> {
    const size = this.splitSize(href);
    let start = 0;
    while (start < size && (await this.cache.match(savedPiece(href, start))))
      start += pieceSize;
    return start < size ? start : 0;
  }

  async joined(href: string, from: number, rest: Response): Promise<Response> {
    const saved = await this.read(href, from);
    if (!saved?.body || !rest.body) throw new Error(`lost a part of ${href}`);
    const { readable, writable } = new TransformStream<
      Uint8Array,
      Uint8Array
    >();
    const flow = async (first: ReadableStream, second: ReadableStream) => {
      await first.pipeTo(writable, { preventClose: true });
      await second.pipeTo(writable);
    };
    flow(saved.body, rest.body).catch(() => undefined);
    return new Response(readable, { headers: saved.headers });
  }

  async put(href: string, response: Response): Promise<void> {
    const size = this.splitSize(href);
    if (size === 0 || !response.body) return this.cache.put(href, response);
    const headers = headersOf(response);
    const reader = response.body.getReader();
    const piece = new Uint8Array(pieceSize);
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      for (let used = 0; used < value.byteLength;) {
        const filled = at % pieceSize;
        const part = value.subarray(used, used + pieceSize - filled);
        piece.set(part, filled);
        used += part.byteLength;
        at += part.byteLength;
        if (at % pieceSize !== 0 && at !== size) continue;
        const start = at - filled - part.byteLength;
        const address = savedPiece(href, start);
        if (await this.cache.match(address)) continue;
        try {
          await this.cache.put(
            address,
            new Response(piece.subarray(0, at - start), { headers }),
          );
        } catch (error) {
          await this.forget(href);
          void reader.cancel();
          throw error;
        }
      }
    }
  }

  private async forget(href: string): Promise<void> {
    const size = this.splitSize(href);
    for (let start = 0; start < size; start += pieceSize)
      await this.cache.delete(savedPiece(href, start)).catch(() => false);
  }
}
