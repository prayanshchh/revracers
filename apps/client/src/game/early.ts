import { hrefOf, releaseGroups } from "./packed-files.ts";
const early = new Map<string, Promise<Response>>();
const nativeFetch = globalThis.fetch.bind(globalThis);

async function buffered(
  url: string,
  priority: RequestPriority,
): Promise<Response> {
  const response = await nativeFetch(url, { priority });
  return new Response(await response.arrayBuffer(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export function fetchEarly(
  urls: string[],
  priority: RequestPriority = "auto",
): void {
  for (const url of urls) {
    const href = hrefOf(url);
    if (early.has(href)) continue;
    const held = buffered(href, priority);
    held.catch(() => undefined);
    early.set(href, held);
  }
}

export function takeEarly(href: string): Promise<Response> | null {
  const held = early.get(href);
  if (!held) return null;
  early.delete(href);
  return held;
}

export function dropEarly(): void {
  early.clear();
  releaseGroups();
}
