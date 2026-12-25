import { compactTrace, expandTrace } from "../../../trace-codec.ts";
import type { RoomSummary, TicketAnswer } from "../../../api/src/lobby.ts";
import type { RaceSettings } from "../../../api/src/lobby-settings.ts";
import type { Leaderboard } from "../../../api/src/store.ts";
import { PlayerError } from "./player-error.ts";
import {
  type Deliver,
  type PendingCall,
  type LapReference,
  Outbox,
} from "./race-log.ts";

export type { BoardEntry, Leaderboard } from "../../../api/src/store.ts";

export interface Driver {
  id: string;
  firstName: string | null;
  lastName: string | null;
  nationality: string | null;
  number: number | null;
  team: string | null;
  onboarded: boolean;
}

export interface DriverProfile {
  firstName: string;
  lastName: string;
  nationality: string;
  number: number;
  team: string;
}

export interface ServerReference extends LapReference {
  bestSectorsMs: number[];
}

type WireReference =
  ServerReference | (Omit<ServerReference, "trace"> & { traceDeltas: string });

interface PersonalBest {
  track: string;
  car: string;
  team: string;
  timeMs: number;
  sectorsMs: (number | null)[];
  bestSectorsMs: number[];
  setAt: string;
}

export interface ProfileSummary {
  totals: { sessions: number; races: number; laps: number; timeMs: number };
  bests: PersonalBest[];
}

export class ApiError extends PlayerError {
  constructor(
    message: string,
    readonly status: number,
    readonly field: string | null,
  ) {
    super(message);
  }
}

const unreachable = "The server could not be reached.";
const gone = 404;
const refused = 409;
const requestTimeoutMs = 10_000;
const playerKeyName = "revracers.player";

function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function playerKey(): string {
  const stored = localStorage.getItem(playerKeyName);
  if (stored) return stored;
  const key = newKey();
  localStorage.setItem(playerKeyName, key);
  void navigator.storage.persist().catch(() => false);
  return key;
}

function headers(json: boolean): Record<string, string> {
  return {
    authorization: `Bearer ${playerKey()}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}

function requestInit(method: string, path: string, body: unknown): RequestInit {
  const signal = AbortSignal.timeout(requestTimeoutMs);
  if (body === undefined) return { method, signal, headers: headers(false) };
  const joining = path === "/api/players";
  return {
    method,
    signal,
    headers: joining ? { "content-type": "application/json" } : headers(true),
    body: JSON.stringify(body),
  };
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  answered: number[] = [],
): Promise<T> {
  const response = await fetch(path, requestInit(method, path, body)).catch(
    () => {
      throw new ApiError(unreachable, 0, null);
    },
  );
  const payload = (await response.json().catch(() => null)) as
    (T & { error?: string; field?: string }) | null;
  const fine = response.ok || answered.includes(response.status);
  if (!fine || payload === null)
    throw new ApiError(
      payload?.error ?? unreachable,
      response.status,
      payload?.field ?? null,
    );
  return payload;
}

export const roomApi = {
  async create(settings: RaceSettings): Promise<string> {
    return (await request<{ code: string }>("POST", "/api/rooms", settings))
      .code;
  },
  async summary(code: string): Promise<RoomSummary | null> {
    const answer = await request<{ room?: RoomSummary }>(
      "GET",
      `/api/rooms/${code}`,
      undefined,
      [gone],
    );
    return answer.room ?? null;
  },
  async ticket(code: string): Promise<TicketAnswer | null> {
    const answer = await request<TicketAnswer | { error: string }>(
      "POST",
      `/api/rooms/${code}/tickets`,
      undefined,
      [gone, refused],
    );
    return "ticket" in answer || "refused" in answer ? answer : null;
  },
};

export const api = {
  async join(): Promise<Driver> {
    return (
      await request<{ driver: Driver }>("POST", "/api/players", {
        key: playerKey(),
      })
    ).driver;
  },
  async saveProfile(profile: DriverProfile): Promise<Driver> {
    return (await request<{ driver: Driver }>("PUT", "/api/me", profile))
      .driver;
  },
  async reference(track: string, car: string): Promise<ServerReference | null> {
    const { reference } = await request<{ reference: WireReference | null }>(
      "GET",
      `/api/references/${track}/${car}?trace=delta`,
    );
    if (!reference || "trace" in reference) return reference;
    const { traceDeltas, ...rest } = reference;
    const trace = expandTrace(traceDeltas);
    return trace ? { ...rest, trace } : null;
  },
  profile(): Promise<ProfileSummary> {
    return request("GET", "/api/profile");
  },
  leaderboard(
    track: string,
    car: string,
    offset: number,
  ): Promise<Leaderboard> {
    const query = offset > 0 ? `?offset=${String(offset)}` : "";
    return request("GET", `/api/leaderboards/${track}/${car}${query}`);
  },
};

function uploadBody(call: PendingCall): unknown {
  if (!call.path.startsWith("/api/references/")) return call.body;
  const reference = call.body as Partial<LapReference> | null;
  if (typeof reference?.trace !== "string") return call.body;
  const { trace, ...rest } = reference;
  const traceDeltas = compactTrace(trace);
  return traceDeltas ? { ...rest, traceDeltas } : call.body;
}

const lapPath = /^\/api\/sessions\/[\da-f-]+\/laps\/\d+$/i;
const bestPath = /^\/api\/references\/([a-z0-9-]+)\/([a-z0-9-]+)$/;

function queuedBest(next: PendingCall | undefined) {
  if (next?.method !== "PUT") return undefined;
  const best = bestPath.exec(next.path);
  return best
    ? { track: best[1], car: best[2], timing: uploadBody(next) }
    : undefined;
}

function combineLap(queue: readonly PendingCall[]) {
  const [first, second] = queue;
  if (first?.method !== "PUT" || second?.method !== "PUT") return null;
  const opening = second.path.startsWith(first.path + "/laps/");
  const lap = opening ? second : first;
  if (!lapPath.test(lap.path)) return null;
  const following = 1 + Number(opening);
  const reference = queuedBest(queue[following]);
  const count = following + Number(!!reference);
  if (count < 2) return null;
  const call: PendingCall = {
    method: "PUT",
    path: lap.path + "/record",
    body: {
      session: opening ? first.body : undefined,
      lap: lap.body,
      reference,
    },
  };
  return { call, count };
}

const deliver: Deliver = async (call) => {
  const send = (body: unknown) =>
    fetch(call.path, {
      method: call.method,
      signal: AbortSignal.timeout(requestTimeoutMs),
      headers: headers(true),
      body: JSON.stringify(body),
    });
  const payload = uploadBody(call);
  let response = await send(payload);
  if (response.status === 400 && payload !== call.body)
    response = await send(call.body);
  if (response.ok) return "done";
  return response.status >= 500 || [401, 408, 429].includes(response.status)
    ? "retry"
    : "drop";
};

const retrySeconds = 30;

const driverKey = "revracers.driver";

function cachedDriver(): Driver | null {
  try {
    return JSON.parse(
      localStorage.getItem(driverKey) ?? "null",
    ) as Driver | null;
  } catch {
    return null;
  }
}

export function rememberDriver(driver: Driver): void {
  localStorage.setItem(driverKey, JSON.stringify(driver));
}

export async function currentDriver(): Promise<Driver | null> {
  try {
    const driver = await api.join();
    rememberDriver(driver);
    return driver;
  } catch {
    return cachedDriver();
  }
}

const outboxes = new Map<string, Outbox>();

export function driverOutbox(driverId: string): Outbox {
  const opened = outboxes.get(driverId);
  if (opened) return opened;
  const outbox = new Outbox(
    `revracers.outbox.${driverId}`,
    localStorage,
    deliver,
    combineLap,
  );
  window.addEventListener("online", () => {
    void outbox.flush();
  });
  window.setInterval(() => {
    void outbox.flush();
  }, retrySeconds * 1000);
  void outbox.flush();
  outboxes.set(driverId, outbox);
  return outbox;
}
