export interface PadOffer {
  id: string;
  seq: number;
  sdp: string;
}

export const sensitivities = [
  0.5, 0.65, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3,
];
export const inputChannel = "input";
export const controlChannel = "control";
export const peerConfig: RTCConfiguration = { iceServers: [] };
export const ping = "ping";
const pong = "pong";
const noGame = 404;
const phoneVersion = "v=2";
const gatherTimeout = 2000;
const retryDelay = 1000;

function path(room: string, rest: string): string {
  return `/api/pad/${encodeURIComponent(room)}/${rest}`;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function gathered(pc: RTCPeerConnection): Promise<string> {
  if (pc.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      const timer = setTimeout(finish, gatherTimeout);
      function finish() {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
      function check() {
        if (pc.iceGatheringState === "complete") finish();
      }
      pc.addEventListener("icegatheringstatechange", check);
    });
  return pc.localDescription?.sdp ?? "";
}

async function send(
  method: string,
  url: string,
  sdp: string,
): Promise<Response> {
  return fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sdp }),
  });
}

export async function postOffer(
  room: string,
  sdp: string,
): Promise<string | null> {
  const response = await send(
    "POST",
    `${path(room, "offers")}?${phoneVersion}`,
    sdp,
  );
  if (response.status === noGame) return null;
  if (!response.ok)
    throw new Error(`offer refused: ${String(response.status)}`);
  const body = (await response.json()) as { id: string };
  return body.id;
}

export async function waitAnswer(
  room: string,
  id: string,
): Promise<string | null> {
  for (;;) {
    const response = await fetch(path(room, `answers/${id}`));
    if (response.status === 404) return null;
    if (response.status === 200) {
      const body = (await response.json()) as { sdp: string };
      return body.sdp;
    }
    if (response.status !== 204) await delay(retryDelay);
  }
}

export function listenAddress(room: string): string {
  const url = new URL(path(room, "listen"), location.href);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  return url.href;
}

export function heardOffers(data: unknown): PadOffer[] {
  if (typeof data !== "string" || data === pong) return [];
  const message = JSON.parse(data) as { offers?: PadOffer[] };
  return message.offers ?? [];
}

export async function postAnswer(
  room: string,
  id: string,
  sdp: string,
): Promise<boolean> {
  const response = await send("PUT", path(room, `answers/${id}`), sdp);
  return response.ok;
}
