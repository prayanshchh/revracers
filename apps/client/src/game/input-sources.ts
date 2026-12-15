export type InputSource = "keyboard" | "phone" | "controller";
type Linked = Exclude<InputSource, "keyboard">;

const linked: readonly Linked[] = ["phone", "controller"];
const storeKey = "revracers.inputSources";
const rejoinWindow = 240_000;

interface Joined {
  since: number;
  left: number;
}

type Store = Pick<Storage, "getItem" | "setItem">;

function isJoined(value: unknown): value is Joined {
  if (typeof value !== "object" || value === null) return false;
  const { since, left } = value as Record<string, unknown>;
  return Number.isFinite(since) && Number.isFinite(left);
}

function readJoined(store: Store | null): Map<Linked, Joined> {
  const joined = new Map<Linked, Joined>();
  try {
    const saved: unknown = JSON.parse(store?.getItem(storeKey) ?? "{}");
    for (const source of linked) {
      const entry = (saved as Record<string, unknown> | null)?.[source];
      if (isJoined(entry)) joined.set(source, entry);
    }
  } catch {
    return joined;
  }
  return joined;
}

export class InputSources {
  private readonly since = new Map<Linked, number>();
  private readonly earlier: Map<Linked, Joined>;

  constructor(
    private readonly store: Store | null,
    private readonly clock: () => number = Date.now,
  ) {
    this.earlier = readJoined(store);
  }

  get active(): InputSource {
    const phone = this.since.get("phone");
    const pad = this.since.get("controller");
    if (phone === undefined)
      return pad === undefined ? "keyboard" : "controller";
    return pad !== undefined && pad > phone ? "controller" : "phone";
  }

  set(source: Linked, on: boolean): void {
    if (on === this.since.has(source)) return;
    if (!on) {
      this.since.delete(source);
      return;
    }
    const now = this.clock();
    const before = this.earlier.get(source);
    this.earlier.delete(source);
    const rejoined = before !== undefined && now - before.left < rejoinWindow;
    this.since.set(source, rejoined ? before.since : now);
  }

  leave(): void {
    const now = this.clock();
    const saved: Partial<Record<Linked, Joined>> = {};
    for (const [source, joined] of this.earlier)
      if (now - joined.left < rejoinWindow) saved[source] = joined;
    for (const [source, since] of this.since)
      saved[source] = { since, left: now };
    try {
      this.store?.setItem(storeKey, JSON.stringify(saved));
    } catch {
      return;
    }
  }
}

function sessionStore(): Store | null {
  try {
    return globalThis.sessionStorage;
  } catch {
    return null;
  }
}

export const inputSources = new InputSources(sessionStore());

if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    inputSources.leave();
  });
