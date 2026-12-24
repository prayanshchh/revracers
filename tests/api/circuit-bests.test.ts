import { afterAll, beforeAll, expect, test } from "vitest";
import { type Db, embeddedDb, migrate } from "../../apps/api/src/index.ts";
import { migrations } from "../../apps/api/src/schema.ts";
import { leaderboard, rankingScore } from "../../apps/api/src/store.ts";

const lapsOnly = 6;
const tracks = ["hill-country", "neon-boulevard", "monza", "monza@1"];
const cars = ["revracer-26", "older"];
const nobody = "00000000-0000-4000-8000-000000000000";

interface Best {
  driver_id: string;
  track: string;
  car: string;
  time_ms: number;
  compound: string | null;
  set_at: Date;
}

let db: Db;

beforeAll(() => {
  db = embeddedDb();
});

afterAll(() => db.close());

const drive = (from: number, to: number) =>
  db.exec(`INSERT INTO laps (session_id, lap, driver_id, track, car, time_ms,
      sector_ms, compound, valid, flashback, old_road, set_at)
    SELECT id, lap, driver_id, track, car,
      1000 * (9 - lap + floor(random() * 5)::int),
      CASE WHEN random() < 0.15 THEN ARRAY[1, NULL, 2] ELSE ARRAY[1, 2, 3] END,
      (ARRAY['soft', 'medium', NULL])[1 + floor(random() * 3)::int],
      random() < 0.8, random() < 0.15, random() < 0.15,
      started_at + lap * interval '1 minute'
    FROM sessions, generate_series(${String(from)}, ${String(to)}) lap
    WHERE random() < 0.7`);

async function boardsFromEveryLap(): Promise<
  { track: string; car: string; bests: Best[] }[]
> {
  const laps = await db.query<Best>(
    `SELECT driver_id, track, car, time_ms, compound, set_at FROM laps
     WHERE valid AND NOT flashback AND NOT old_road
       AND array_position(sector_ms, NULL) IS NULL
     ORDER BY time_ms, set_at, driver_id`,
  );
  return tracks.flatMap((track) =>
    cars.map((car) => {
      const seen = new Set<string>();
      const bests = laps.filter((lap) => {
        if (lap.track !== track || lap.car !== car || seen.has(lap.driver_id))
          return false;
        seen.add(lap.driver_id);
        return true;
      });
      return { track, car, bests };
    }),
  );
}

async function expectBoard(
  track: string,
  car: string,
  board: Best[],
): Promise<void> {
  const entries = board.map((best, place) => ({
    position: place + 1,
    timeMs: best.time_ms,
    compound: best.compound,
    setAt: best.set_at.toISOString(),
  }));
  const last = board.at(-1)?.driver_id ?? nobody;
  for (const [viewer, you] of [
    [last, entries.at(-1) ?? null],
    [nobody, null],
  ] as const)
    for (const offset of [0, 3, 100])
      expect(
        await leaderboard(db, track, car, viewer, offset, 5),
      ).toMatchObject({
        drivers: board.length,
        entries: entries.slice(offset, offset + 5),
        you,
      });
}

async function expectBoardsToMatchEveryLap(): Promise<void> {
  const boards = await boardsFromEveryLap();
  const drivers = await db.query<{ id: string }>("SELECT id FROM drivers");
  expect(boards.flatMap((board) => board.bests).length).toBeGreaterThan(
    drivers.length,
  );
  for (const { id } of drivers) {
    const score = boards.reduce((sum, { bests }) => {
      const index = bests.findIndex((best) => best.driver_id === id);
      return index < 0 ? sum : sum + (bests.length - index) / bests.length;
    }, 0);
    expect(await rankingScore(db, id)).toBeCloseTo(score, 9);
  }
  for (const { track, car, bests } of boards)
    await expectBoard(track, car, bests);
}

test("boards and ranking scores always equal the best clean lap of every driver, before and after laps are added, edited and deleted", async () => {
  await db.exec(`CREATE TABLE schema_migrations (version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now())`);
  for (const [version, sql] of migrations.slice(0, lapsOnly).entries())
    await db.exec(
      `${sql} INSERT INTO schema_migrations VALUES (${String(version)});`,
    );
  await db.exec(`SELECT setseed(0.26);
    INSERT INTO drivers (key_hash) SELECT i::text FROM generate_series(1, 24) i;
    INSERT INTO sessions (id, driver_id, track, car, team, kind, started_at)
    SELECT gen_random_uuid(), id,
      (ARRAY['hill-country', 'neon-boulevard', 'monza'])[1 + floor(random() * 3)::int],
      (ARRAY['revracer-26', 'older'])[1 + (random() * 0.7)::int],
      'corvus', 'race', timestamptz '2026-12-01' + n * interval '1 second'
    FROM drivers, generate_series(1, 6) n`);
  await drive(1, 4);
  await migrate(db);
  await expectBoardsToMatchEveryLap();

  await drive(5, 8);
  await expectBoardsToMatchEveryLap();

  const best = `(session_id, lap) IN (SELECT DISTINCT ON (driver_id, track, car)
    session_id, lap FROM laps WHERE valid AND NOT flashback AND NOT old_road
    ORDER BY driver_id, track, car, time_ms, set_at)`;
  for (const edit of [
    `DELETE FROM laps WHERE ${best}`,
    `UPDATE laps SET valid = false WHERE ${best}`,
    "UPDATE laps SET valid = true, flashback = false WHERE random() < 0.3",
    `UPDATE laps SET time_ms = time_ms + 2000 WHERE ${best}`,
    "UPDATE laps SET time_ms = time_ms - 500 WHERE random() < 0.2",
    "UPDATE laps SET track = 'monza@1' WHERE track = 'monza' AND lap < 5",
    "UPDATE laps SET old_road = true WHERE track = 'neon-boulevard'",
    "DELETE FROM sessions WHERE random() < 0.3",
    "DELETE FROM drivers WHERE key_hash::int < 6",
  ]) {
    await db.exec(edit);
    await expectBoardsToMatchEveryLap();
  }
});

test("a second server that started before the migration finished does not run it again", async () => {
  await migrate(db);
  const rows = () => db.query("SELECT * FROM schema_migrations ORDER BY 1");
  const before = await rows();
  const late: Db = { ...db, query: () => Promise.resolve([]) };
  await migrate(late);
  expect(await rows()).toEqual(before);
});
