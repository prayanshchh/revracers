import { type APIRequestContext, expect } from "@playwright/test";
import { roadVersion } from "../../apps/road-version.ts";

export async function bestLap(
  request: APIRequestContext,
  headers: { authorization: string },
  track: string,
  team: string,
  timeMs: number,
): Promise<void> {
  const session = crypto.randomUUID();
  const opened = await request.put(`/api/sessions/${session}`, {
    headers,
    data: {
      track,
      car: "revracer-26",
      team,
      kind: "practice",
      startedAt: new Date().toISOString(),
      road: roadVersion(track),
    },
  });
  expect(opened.ok()).toBe(true);
  const sent = await request.put(`/api/sessions/${session}/laps/1`, {
    headers,
    data: {
      timeMs,
      sectorsMs: [30_000, 30_000, timeMs - 60_000],
      compound: "soft",
    },
  });
  expect(sent.ok()).toBe(true);
}
