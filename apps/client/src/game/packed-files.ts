export interface AssetGroup {
  file: string;
  ranges: Record<string, [number, number]>;
}

const groups: AssetGroup[] =
  typeof document === "undefined"
    ? []
    : (JSON.parse(
        document.querySelector("[data-asset-groups]")?.textContent ?? "[]",
      ) as AssetGroup[]);

export function packedFile(original: string): string {
  if (!groups.length || original.startsWith("data:")) return original;
  const url = new URL(original, location.href);
  const name = url.pathname.split("/").pop();
  if (!name) return original;
  const group = groups.find((pack) => Object.hasOwn(pack.ranges, name));
  return group ? new URL(`${group.file}#${name}`, url).href : original;
}

export function hrefOf(url: string): string {
  const source = new URL(url, location.href);
  source.hash = "";
  return source.href;
}

class Download {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  private readonly waiting = new Map<() => void, number>();
  private received = 0;
  private done = false;

  constructor(group: AssetGroup) {
    this.bytes = new Uint8Array(
      Math.max(...Object.values(group.ranges).map(([, end]) => end)),
    );
  }

  private wake(): void {
    for (const [resolve, end] of this.waiting) {
      if (!this.done && end > this.received) continue;
      this.waiting.delete(resolve);
      resolve();
    }
  }

  async read(file: string): Promise<void> {
    try {
      const response = await fetch(file);
      if (!response.ok || !response.body) return;
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        this.bytes.set(value, this.received);
        this.received += value.byteLength;
        this.wake();
      }
    } finally {
      this.done = true;
      this.wake();
    }
  }

  async part([start, end]: [number, number], type: string): Promise<Response> {
    if (this.received < end && !this.done) {
      await new Promise<void>((resolve) => {
        this.waiting.set(resolve, end);
      });
    }
    if (this.received < end) throw new Error("incomplete race files");
    return new Response(this.bytes.subarray(start, end), {
      headers: { "content-type": type },
    });
  }
}

const loading = new Map<string, Download>();

export function releaseGroups(): void {
  loading.clear();
}

function contents(file: string, group: AssetGroup): Download {
  const known = loading.get(file);
  if (known) return known;
  const download = new Download(group);
  loading.set(file, download);
  void download.read(file).catch(() => undefined);
  return download;
}

function groupOf(url: URL): AssetGroup | undefined {
  return groups.find((pack) => url.pathname.endsWith(`/${pack.file}`));
}

async function assemble(
  group: AssetGroup,
  url: URL,
  kept: Pick<Cache, "keys" | "match">,
): Promise<Response | null> {
  const saved = new Set((await kept.keys()).map((entry) => entry.url));
  const members = Object.keys(group.ranges).map(
    (name) => new URL(name, url).href,
  );
  if (!members.every((name) => saved.has(name))) return null;
  const parts = await Promise.all(
    members.map(async (name) => (await kept.match(name))?.blob()),
  );
  const bytes = await new Blob(
    parts.filter((part) => part !== undefined),
  ).arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = new DataView(digest)
    .getBigUint64(0)
    .toString(16)
    .padStart(16, "0");
  if (!group.file.includes(`-${hash}.`)) return null;
  return new Response(bytes, {
    headers: { "content-type": "application/octet-stream" },
  });
}

export function savedGroup(
  href: string,
  kept: Pick<Cache, "keys" | "match">,
): Promise<Response | null> | null {
  const group = groups.find((pack) => href.endsWith(`/${pack.file}`));
  return group ? assemble(group, new URL(href), kept).catch(() => null) : null;
}

export function primeGroup(file: string): boolean {
  const group = groupOf(new URL(file));
  if (!group) return false;
  contents(file, group);
  return true;
}

const types: Record<string, string> = {
  jpg: "image/jpeg",
  webp: "image/webp",
  glb: "model/gltf-binary",
};

export function packedMember(url: URL): Promise<Response> | null {
  if (!url.hash) return null;
  const name = url.hash.slice(1);
  const group = groupOf(url);
  const range = group?.ranges[name];
  if (!group || !range || !Array.isArray(range)) return null;
  const type = types[name.split(".").pop() ?? ""] ?? "application/octet-stream";
  return contents(hrefOf(url.href), group)
    .part(range, type)
    .catch(() => fetch(new URL(name, url)));
}
