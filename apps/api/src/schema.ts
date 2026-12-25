const cleanLap =
  "valid AND NOT flashback AND NOT old_road AND array_position(sector_ms, NULL) IS NULL";

export const migrations = [
  `
  CREATE TABLE IF NOT EXISTS drivers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL,
    username_key text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    first_name text,
    last_name text,
    nationality text,
    number integer CHECK (number BETWEEN 1 AND 99),
    team text,
    failed_logins integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    onboarded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash text PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES drivers ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS auth_tokens_driver ON auth_tokens (driver_id);

  CREATE TABLE IF NOT EXISTS sessions (
    id uuid PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES drivers ON DELETE CASCADE,
    track text NOT NULL,
    car text NOT NULL,
    team text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('practice', 'race')),
    planned_laps integer,
    conditions jsonb NOT NULL DEFAULT '{}',
    started_at timestamptz NOT NULL,
    finished_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS sessions_driver_started
    ON sessions (driver_id, started_at DESC);

  CREATE TABLE IF NOT EXISTS laps (
    session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
    lap integer NOT NULL CHECK (lap > 0),
    driver_id uuid NOT NULL REFERENCES drivers ON DELETE CASCADE,
    track text NOT NULL,
    car text NOT NULL,
    time_ms integer NOT NULL CHECK (time_ms > 0),
    sector_ms integer[] NOT NULL,
    compound text,
    set_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, lap)
  );
  CREATE INDEX IF NOT EXISTS laps_driver_best
    ON laps (driver_id, track, car, time_ms);

  CREATE TABLE IF NOT EXISTS lap_references (
    driver_id uuid NOT NULL REFERENCES drivers ON DELETE CASCADE,
    track text NOT NULL,
    car text NOT NULL,
    time_ms integer NOT NULL CHECK (time_ms > 0),
    sector_ms integer[] NOT NULL,
    trace bytea NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (driver_id, track, car)
  );
  `,
  `
  ALTER TABLE laps ADD COLUMN IF NOT EXISTS valid boolean NOT NULL DEFAULT true;
  `,
  `
  ALTER TABLE drivers ADD COLUMN IF NOT EXISTS key_hash text UNIQUE;
  ALTER TABLE drivers
    DROP COLUMN IF EXISTS username,
    DROP COLUMN IF EXISTS username_key,
    DROP COLUMN IF EXISTS password_hash,
    DROP COLUMN IF EXISTS failed_logins,
    DROP COLUMN IF EXISTS locked_until;
  DROP TABLE IF EXISTS auth_tokens;
  `,
  `
  ALTER TABLE laps
    ADD COLUMN IF NOT EXISTS legacy_sectors boolean NOT NULL DEFAULT false;
  UPDATE laps SET legacy_sectors = true WHERE track = 'hill-country';
  `,
  `
  ALTER TABLE laps ADD COLUMN IF NOT EXISTS flashback boolean NOT NULL DEFAULT false;
  CREATE INDEX IF NOT EXISTS laps_leaderboard
    ON laps (track, car, driver_id, time_ms) WHERE valid AND NOT flashback;
  `,
  `
  ALTER TABLE sessions ADD COLUMN IF NOT EXISTS old_road boolean NOT NULL DEFAULT false;
  ALTER TABLE laps ADD COLUMN IF NOT EXISTS old_road boolean NOT NULL DEFAULT false;
  UPDATE sessions SET old_road = true WHERE track = 'neon-boulevard';
  UPDATE laps SET old_road = true WHERE track = 'neon-boulevard';
  UPDATE lap_references SET track = 'neon-boulevard@1' WHERE track = 'neon-boulevard';
  DROP INDEX IF EXISTS laps_leaderboard;
  CREATE INDEX laps_leaderboard ON laps (track, car, driver_id, time_ms)
    WHERE valid AND NOT flashback AND NOT old_road;
  `,
  `
  LOCK TABLE drivers, laps IN SHARE ROW EXCLUSIVE MODE;
  CREATE TABLE circuit_bests (
    driver_id uuid NOT NULL REFERENCES drivers ON DELETE CASCADE,
    track text NOT NULL,
    car text NOT NULL,
    time_ms integer NOT NULL,
    set_at timestamptz NOT NULL,
    compound text,
    PRIMARY KEY (driver_id, track, car)
  );
  INSERT INTO circuit_bests
    SELECT DISTINCT ON (driver_id, track, car)
      driver_id, track, car, time_ms, set_at, compound
    FROM laps WHERE ${cleanLap}
    ORDER BY driver_id, track, car, time_ms, set_at;
  CREATE INDEX circuit_bests_order
    ON circuit_bests (track, car, time_ms, set_at, driver_id);

  CREATE FUNCTION add_circuit_best() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO circuit_bests AS best
    VALUES (NEW.driver_id, NEW.track, NEW.car, NEW.time_ms, NEW.set_at,
      NEW.compound)
    ON CONFLICT (driver_id, track, car) DO UPDATE SET
      time_ms = EXCLUDED.time_ms,
      set_at = EXCLUDED.set_at,
      compound = EXCLUDED.compound
    WHERE (EXCLUDED.time_ms, EXCLUDED.set_at) < (best.time_ms, best.set_at);
    RETURN NULL;
  END $$;

  CREATE FUNCTION redo_circuit_bests() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    PERFORM FROM drivers WHERE id IN (SELECT driver_id FROM edited)
      ORDER BY id FOR UPDATE;
    DELETE FROM circuit_bests best USING edited
    WHERE (best.driver_id, best.track, best.car)
        = (edited.driver_id, edited.track, edited.car)
      AND (edited.time_ms, edited.set_at) <= (best.time_ms, best.set_at);
    INSERT INTO circuit_bests
      SELECT gap.driver_id, gap.track, gap.car, l.time_ms, l.set_at, l.compound
      FROM (
        SELECT DISTINCT driver_id, track, car FROM edited
        WHERE NOT EXISTS (SELECT FROM circuit_bests best
          WHERE (best.driver_id, best.track, best.car)
            = (edited.driver_id, edited.track, edited.car))
      ) gap, LATERAL (
        SELECT time_ms, set_at, compound FROM laps
        WHERE (driver_id, track, car) = (gap.driver_id, gap.track, gap.car)
          AND ${cleanLap}
        ORDER BY time_ms, set_at LIMIT 1
      ) l;
    RETURN NULL;
  END $$;

  CREATE TRIGGER laps_added AFTER INSERT ON laps FOR EACH ROW
    WHEN (NEW.valid AND NOT NEW.flashback AND NOT NEW.old_road
      AND array_position(NEW.sector_ms, NULL) IS NULL)
    EXECUTE FUNCTION add_circuit_best();
  CREATE TRIGGER laps_deleted AFTER DELETE ON laps
    REFERENCING OLD TABLE AS edited EXECUTE FUNCTION redo_circuit_bests();
  CREATE TRIGGER laps_edited_from AFTER UPDATE ON laps
    REFERENCING OLD TABLE AS edited EXECUTE FUNCTION redo_circuit_bests();
  CREATE TRIGGER laps_edited_to AFTER UPDATE ON laps
    REFERENCING NEW TABLE AS edited EXECUTE FUNCTION redo_circuit_bests();
  `,
  `
  DROP INDEX IF EXISTS laps_leaderboard;
  `,
];
