import { roadVersion } from "../../road-version.ts";
import type { Db } from "./server-db.ts";
import type {
  LapBody,
  Profile,
  ReferenceBody,
  SessionBody,
} from "./validate.ts";

export interface Driver {
  id: string;
  firstName: string | null;
  lastName: string | null;
  nationality: string | null;
  number: number | null;
  team: string | null;
  onboarded: boolean;
}

interface DriverRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  nationality: string | null;
  number: number | null;
  team: string | null;
  onboarded_at: Date | string | null;
}

const driverColumns =
  "id, first_name, last_name, nationality, number, team, onboarded_at";

function toDriver(row: DriverRow): Driver {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    nationality: row.nationality,
    number: row.number,
    team: row.team,
    onboarded: row.onboarded_at !== null,
  };
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

export async function driverForKey(
  db: Db,
  hash: string,
): Promise<Driver | null> {
  const [row] = await db.query<DriverRow>(
    `SELECT ${driverColumns} FROM drivers WHERE key_hash = $1`,
    [hash],
  );
  return row ? toDriver(row) : null;
}

export async function joinPlayer(db: Db, hash: string): Promise<Driver> {
  const [row] = await db.query<DriverRow>(
    `WITH known AS (
       SELECT ${driverColumns} FROM drivers WHERE key_hash = $1
     ), added AS (
       INSERT INTO drivers (key_hash)
       SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM known)
       ON CONFLICT (key_hash) DO NOTHING
       RETURNING ${driverColumns}
     )
     SELECT * FROM known UNION ALL SELECT * FROM added`,
    [hash],
  );
  if (row) return toDriver(row);
  const driver = await driverForKey(db, hash);
  if (!driver) throw new Error("player was not created");
  return driver;
}

export async function updateProfile(
  db: Db,
  id: string,
  profile: Profile,
): Promise<Driver> {
  const [row] = await db.query<DriverRow>(
    `UPDATE drivers SET first_name = $2, last_name = $3, nationality = $4,
       number = $5, team = $6, onboarded_at = COALESCE(onboarded_at, now())
     WHERE id = $1 RETURNING ${driverColumns}`,
    [
      id,
      profile.firstName,
      profile.lastName,
      profile.nationality,
      profile.number,
      profile.team,
    ],
  );
  if (!row) throw new Error("driver is gone");
  return toDriver(row);
}

const owner = "(SELECT id FROM drivers WHERE key_hash = $1)";

const openSession = `INSERT INTO sessions (id, driver_id, track, car, team, kind,
    planned_laps, conditions, started_at, old_road)
  SELECT $2, id, $3::text, $4, $5, $6, $7, $8::jsonb, $9, $10 FROM drivers
  WHERE key_hash = $1 AND $3 IS NOT NULL
  ON CONFLICT (id) DO UPDATE SET driver_id = EXCLUDED.driver_id
    WHERE sessions.driver_id = EXCLUDED.driver_id
  RETURNING id, driver_id, track, car, old_road`;

function sessionValues(session: SessionBody | null): unknown[] {
  if (!session) return new Array<null>(8).fill(null);
  return [
    session.track,
    session.car,
    session.team,
    session.kind,
    session.plannedLaps,
    JSON.stringify(session.conditions),
    session.startedAt,
    session.road < roadVersion(session.track),
  ];
}

export async function createSession(
  db: Db,
  hash: string,
  id: string,
  session: SessionBody,
): Promise<boolean> {
  const owned = await db.query(openSession, [
    hash,
    id,
    ...sessionValues(session),
  ]);
  return owned.length > 0;
}

const keepFaster = `ON CONFLICT (driver_id, track, car) DO UPDATE SET
    time_ms = EXCLUDED.time_ms,
    sector_ms = EXCLUDED.sector_ms,
    trace = EXCLUDED.trace,
    updated_at = now()
  WHERE EXCLUDED.time_ms < lap_references.time_ms`;

export interface BestLap {
  track: string;
  car: string;
  timing: ReferenceBody;
}

export interface LapRecord {
  session: SessionBody | null;
  lap: LapBody;
  best: BestLap | null;
}

export async function recordLap(
  db: Db,
  hash: string,
  id: string,
  number: number,
  { session, lap, best }: LapRecord,
): Promise<boolean> {
  const current =
    best && best.timing.road >= roadVersion(best.track) ? best : null;
  const owned = await db.query(
    `WITH opened AS (${openSession}), owned AS (
       SELECT * FROM opened
       UNION ALL
       SELECT id, driver_id, track, car, old_road FROM sessions
       WHERE $3 IS NULL AND id = $2 AND driver_id = ${owner}
     ), saved AS (
       INSERT INTO laps (session_id, lap, driver_id, track, car, time_ms,
         sector_ms, compound, valid, flashback, old_road)
       SELECT id, $11, driver_id, track, car, $12, $13::integer[], $14, $15,
         $16, old_road
       FROM owned
       ON CONFLICT (session_id, lap) DO NOTHING
     ), best AS (
       INSERT INTO lap_references (driver_id, track, car, time_ms, sector_ms,
         trace)
       SELECT driver_id, $17::text, $18, $19, $20::integer[],
         decode($21, 'base64')
       FROM owned WHERE $17 IS NOT NULL
       ${keepFaster}
     )
     SELECT 1 FROM owned`,
    [
      hash,
      id,
      ...sessionValues(session),
      number,
      lap.timeMs,
      lap.sectorsMs,
      lap.compound,
      lap.valid,
      lap.flashback,
      current?.track,
      current?.car,
      current?.timing.timeMs,
      current?.timing.sectorsMs,
      current?.timing.trace,
    ],
  );
  return owned.length > 0;
}

export async function finishSession(
  db: Db,
  hash: string,
  id: string,
): Promise<boolean> {
  const rows = await db.query(
    `UPDATE sessions SET finished_at = COALESCE(finished_at, now())
     WHERE id = $2 AND driver_id = ${owner} RETURNING id`,
    [hash, id],
  );
  return rows.length > 0;
}

export async function saveReference(
  db: Db,
  driverId: string,
  track: string,
  car: string,
  body: ReferenceBody,
): Promise<boolean> {
  if (body.road < roadVersion(track)) return false;
  const rows = await db.query(
    `INSERT INTO lap_references (driver_id, track, car, time_ms, sector_ms, trace)
     VALUES ($1, $2, $3, $4, $5::integer[], decode($6, 'base64'))
     ${keepFaster} RETURNING time_ms`,
    [driverId, track, car, body.timeMs, body.sectorsMs, body.trace],
  );
  return rows.length > 0;
}

const bestTimes = `ARRAY(SELECT min(u.value)::int
  FROM laps l, unnest(l.sector_ms) WITH ORDINALITY AS u(value, position)
  WHERE l.driver_id = r.driver_id AND l.valid AND NOT l.legacy_sectors AND NOT l.old_road
    AND l.track = r.track AND l.car = r.car
  GROUP BY u.position ORDER BY u.position)`;

export interface Reference {
  timeMs: number;
  sectorsMs: number[];
  bestSectorsMs: number[];
  trace: string;
}

export async function loadReference(
  db: Db,
  driverId: string,
  track: string,
  car: string,
): Promise<Reference | null> {
  const [row] = await db.query<{
    time_ms: number;
    sector_ms: number[];
    fastest: number[];
    trace: string;
  }>(
    `SELECT time_ms, sector_ms, ${bestTimes} AS fastest, encode(trace, 'base64') AS trace
     FROM lap_references r WHERE driver_id = $1 AND track = $2 AND car = $3`,
    [driverId, track, car],
  );
  if (!row) return null;
  return {
    timeMs: row.time_ms,
    sectorsMs: row.sector_ms,
    bestSectorsMs: row.sector_ms.map((own, index) =>
      Math.min(own, row.fastest[index] ?? own),
    ),
    trace: row.trace.replaceAll("\n", ""),
  };
}

export interface ProfileSummary {
  totals: { sessions: number; races: number; laps: number; timeMs: number };
  bests: {
    track: string;
    car: string;
    team: string;
    timeMs: number;
    sectorsMs: (number | null)[];
    bestSectorsMs: number[];
    setAt: string;
  }[];
}

export async function profileSummary(
  db: Db,
  hash: string,
): Promise<ProfileSummary | null> {
  const [[totals], bests] = await Promise.all([
    db.query<{
      sessions: number;
      races: number;
      laps: number;
      time_ms: number;
    }>(
      `SELECT count(s.id)::int AS sessions,
         count(s.id) FILTER (WHERE s.kind = 'race')::int AS races,
         COALESCE(sum(l.laps), 0)::int AS laps,
         COALESCE(sum(l.time_ms), 0)::float8 AS time_ms
       FROM drivers d LEFT JOIN (
         SELECT driver_id, session_id, count(*) AS laps,
           sum(time_ms) AS time_ms
         FROM laps WHERE driver_id = ${owner} GROUP BY driver_id, session_id
       ) l ON l.driver_id = d.id LEFT JOIN sessions s ON s.id = l.session_id
       WHERE d.key_hash = $1 GROUP BY d.id`,
      [hash],
    ),
    db.query<{
      track: string;
      car: string;
      team: string;
      time_ms: number;
      sector_ms: (number | null)[];
      set_at: Date | string;
      fastest: number[];
    }>(
      `SELECT r.*, s.team, ${bestTimes} AS fastest FROM (
         SELECT DISTINCT ON (track, car) driver_id, session_id, track, car,
           time_ms, sector_ms, set_at
         FROM laps WHERE driver_id = ${owner} AND valid AND NOT old_road
         ORDER BY track, car, time_ms, set_at
       ) r JOIN sessions s ON s.id = r.session_id ORDER BY r.track, r.car`,
      [hash],
    ),
  ]);
  if (!totals) return null;
  return {
    totals: {
      sessions: totals.sessions,
      races: totals.races,
      laps: totals.laps,
      timeMs: totals.time_ms,
    },
    bests: bests.map((row) => {
      const { fastest } = row;
      return {
        track: row.track,
        car: row.car,
        team: row.team,
        timeMs: row.time_ms,
        sectorsMs: row.sector_ms,
        bestSectorsMs:
          fastest.length > 0 ? fastest : row.sector_ms.map((ms) => ms ?? 0),
        setAt: iso(row.set_at),
      };
    }),
  };
}

export interface SessionSummary {
  id: string;
  kind: "practice" | "race";
  track: string;
  team: string;
  plannedLaps: number | null;
  conditions: Record<string, unknown>;
  startedAt: string;
  finished: boolean;
  laps: number;
  bestMs: number;
  totalMs: number;
}

interface SessionRow {
  id: string;
  kind: "practice" | "race";
  track: string;
  team: string;
  planned_laps: number | null;
  conditions: Record<string, unknown>;
  started_at: Date | string;
  finished_at: Date | string | null;
  laps: number;
  best_ms: number;
  total_ms: number;
}

function toSummary(row: SessionRow): SessionSummary {
  return {
    id: row.id,
    kind: row.kind,
    track: row.track,
    team: row.team,
    plannedLaps: row.planned_laps,
    conditions: row.conditions,
    startedAt: iso(row.started_at),
    finished: row.finished_at !== null,
    laps: row.laps,
    bestMs: row.best_ms,
    totalMs: row.total_ms,
  };
}

const sessionSelect = `SELECT s.id, s.kind, s.track, s.team, s.planned_laps,
    s.conditions, s.started_at, s.finished_at, count(l.lap)::int AS laps,
    min(l.time_ms)::int AS best_ms, sum(l.time_ms)::float8 AS total_ms
  FROM sessions s JOIN laps l ON l.session_id = s.id`;

export async function listSessions(
  db: Db,
  driverId: string,
  before: string | null,
  limit: number,
): Promise<{ sessions: SessionSummary[]; next: string | null }> {
  const rows = await db.query<SessionRow>(
    `${sessionSelect}
     WHERE s.driver_id = $1 AND ($2::timestamptz IS NULL OR s.started_at < $2)
     GROUP BY s.id ORDER BY s.started_at DESC LIMIT $3`,
    [driverId, before, limit + 1],
  );
  const page = rows.slice(0, limit).map(toSummary);
  return {
    sessions: page,
    next: rows.length > limit ? (page.at(-1)?.startedAt ?? null) : null,
  };
}

export interface SessionDetail extends SessionSummary {
  lapTimes: {
    lap: number;
    timeMs: number;
    sectorsMs: (number | null)[];
    compound: string | null;
  }[];
}

export async function sessionDetail(
  db: Db,
  driverId: string,
  id: string,
): Promise<SessionDetail | null> {
  const [[row], laps] = await Promise.all([
    db.query<SessionRow>(
      `${sessionSelect} WHERE s.driver_id = $1 AND s.id = $2 GROUP BY s.id`,
      [driverId, id],
    ),
    db.query<{
      lap: number;
      time_ms: number;
      sector_ms: (number | null)[];
      compound: string | null;
      valid: boolean;
    }>(
      `SELECT lap, time_ms, sector_ms, compound, valid FROM laps
       WHERE session_id = $1 ORDER BY lap`,
      [id],
    ),
  ]);
  if (!row) return null;
  return {
    ...toSummary(row),
    lapTimes: laps.map((lap) => ({
      lap: lap.lap,
      timeMs: lap.time_ms,
      sectorsMs: lap.sector_ms,
      compound: lap.compound,
      valid: lap.valid,
    })),
  };
}

export interface BoardEntry {
  position: number;
  firstName: string | null;
  lastName: string | null;
  nationality: string | null;
  number: number | null;
  timeMs: number;
  compound: string | null;
  setAt: string;
  you: boolean;
}

export interface Leaderboard {
  drivers: number;
  entries: BoardEntry[];
  you: BoardEntry | null;
  next: number | null;
}

interface BoardRow {
  drivers: number;
  driver_id: string | null;
  position: number | null;
  first_name: string | null;
  last_name: string | null;
  nationality: string | null;
  number: number | null;
  time_ms: number;
  compound: string | null;
  set_at: Date | string;
}

const cleanLap =
  "l.valid AND NOT l.flashback AND NOT l.old_road AND array_position(l.sector_ms, NULL) IS NULL";

export async function rankingScore(db: Db, driverId: string): Promise<number> {
  const rows = await db.query<{ score: number | null }>(
    `WITH best AS (
       SELECT DISTINCT ON (l.track, l.car, l.driver_id) l.track, l.car,
         l.driver_id, l.time_ms, l.set_at
       FROM laps l JOIN drivers d ON d.id = l.driver_id
       WHERE ${cleanLap}
       ORDER BY l.track, l.car, l.driver_id, l.time_ms, l.set_at
     ), ranked AS (
       SELECT driver_id,
         row_number() OVER (PARTITION BY track, car
           ORDER BY time_ms, set_at, driver_id) AS position,
         count(*) OVER (PARTITION BY track, car) AS drivers
       FROM best
     )
     SELECT sum((drivers - position + 1)::float8 / drivers) AS score
     FROM ranked WHERE driver_id = $1::uuid`,
    [driverId],
  );
  return rows[0]?.score ?? 0;
}

export async function leaderboard(
  db: Db,
  track: string,
  car: string,
  viewer: string | null,
  offset: number,
  limit: number,
): Promise<Leaderboard> {
  const rows = await db.query<BoardRow>(
    `WITH best AS (
       SELECT DISTINCT ON (l.driver_id) l.driver_id, l.time_ms, l.compound,
         l.set_at
       FROM laps l
       WHERE l.track = $1 AND l.car = $2 AND ${cleanLap}
       ORDER BY l.driver_id, l.time_ms, l.set_at
     ), ranked AS (
       SELECT b.*, d.first_name, d.last_name, d.nationality, d.number,
         row_number() OVER (ORDER BY b.time_ms, b.set_at, b.driver_id)::int
           AS position
       FROM best b JOIN drivers d ON d.id = b.driver_id
     )
     SELECT t.drivers, r.* FROM (SELECT count(*)::int AS drivers FROM ranked) t
     LEFT JOIN ranked r
       ON (r.position > $3 AND r.position <= $3 + $4) OR r.driver_id = $5::uuid
     ORDER BY r.position`,
    [track, car, offset, limit, viewer],
  );
  const drivers = rows[0]?.drivers ?? 0;
  const entries = rows.flatMap((row): BoardEntry[] =>
    row.position === null
      ? []
      : [
          {
            position: row.position,
            firstName: row.first_name,
            lastName: row.last_name,
            nationality: row.nationality,
            number: row.number,
            timeMs: row.time_ms,
            compound: row.compound,
            setAt: iso(row.set_at),
            you: row.driver_id === viewer,
          },
        ],
  );
  const end = offset + limit;
  return {
    drivers,
    entries: entries.filter(
      (entry) => entry.position > offset && entry.position <= end,
    ),
    you: entries.find((entry) => entry.you) ?? null,
    next: end < drivers ? end : null,
  };
}
