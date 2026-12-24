import { describe, expect, test } from "vitest";
import { planRace } from "../../apps/api/src/race-plan.ts";
import { tracks } from "../../apps/client/src/game/settings.ts";
import { lobbyDrivers, raceSettings } from "../support/race-room.ts";

describe("multiplayer race plan", () => {
  test("a room set to start now picks each circuit's own local time of day", () => {
    const at = new Date("2026-11-15T13:00:00Z");
    const local = Object.fromEntries(
      tracks.map((track) => [
        track.id,
        planRace(
          { ...raceSettings(track.id), timeOfDay: "now" },
          lobbyDrivers(2),
          1,
          at,
        ).conditions.timeOfDay,
      ]),
    );
    expect(local).toEqual({
      "hill-country": "dawn",
      "neon-boulevard": "dawn",
      "dune-bay": "afternoon",
      "pearl-oasis": "afternoon",
      monza: "afternoon",
    });
  });
});
