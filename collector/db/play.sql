-- =====================================================================
-- Milestone 11: Google Play as a second, independent store.
--
-- Run as the database owner/admin, AFTER schema.sql and seed.sql (and, when
-- the backend is installed, after backend/db/schema.sql):
--   psql "$ADMIN_DATABASE_URL" -f db/play.sql
--
-- Safe to run again: IF NOT EXISTS, ON CONFLICT DO NOTHING, and backfills
-- that only touch rows still empty. Nothing is ever deleted.
--
-- Apple keeps working exactly as before:
--   * Apple genres, apps and developers get store = 'apple' and a
--     store_app_id / store_developer_id equal to their Apple id;
--   * Apple's country switch stays country.enabled;
--   * chart keys keep their form: Play categories get ids from 900000 up,
--     so ph/900006/top-free is a Play chart and ph/7006/top-free stays Apple's.
--
-- Deploy together with the new collector: stop the collector, run this file,
-- start the new collector (the old one does not fill store_app_id).
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Categories: a store and, for Play, its category code
-- ---------------------------------------------------------------------
ALTER TABLE genre ADD COLUMN IF NOT EXISTS store text NOT NULL DEFAULT 'apple';
ALTER TABLE genre ADD COLUMN IF NOT EXISTS code  text;   -- Play category code, e.g. GAME_CASINO
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'genre_store_check') THEN
        ALTER TABLE genre ADD CONSTRAINT genre_store_check CHECK (store IN ('apple', 'play'));
    END IF;
    -- Play rows live in their own id range and always have a code.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'genre_play_range_check') THEN
        ALTER TABLE genre ADD CONSTRAINT genre_play_range_check
            CHECK ((store = 'apple' AND id < 900000 AND code IS NULL)
                OR (store = 'play'  AND id >= 900000 AND code IS NOT NULL));
    END IF;
END
$$;
CREATE UNIQUE INDEX IF NOT EXISTS genre_store_code_key ON genre (store, code) WHERE code IS NOT NULL;

-- Play's game categories, switched off. available_on_apple only means
-- something for Apple rows; for Play it is simply true.
INSERT INTO genre (id, name, parent_id, enabled, available_on_apple, store, code) VALUES
    (900000, 'Games', NULL, false, true, 'play', 'GAME')
ON CONFLICT (id) DO NOTHING;
INSERT INTO genre (id, name, parent_id, enabled, available_on_apple, store, code) VALUES
    (900001, 'Action',       900000, false, true, 'play', 'GAME_ACTION'),
    (900002, 'Adventure',    900000, false, true, 'play', 'GAME_ADVENTURE'),
    (900003, 'Arcade',       900000, false, true, 'play', 'GAME_ARCADE'),
    (900004, 'Board',        900000, false, true, 'play', 'GAME_BOARD'),
    (900005, 'Card',         900000, false, true, 'play', 'GAME_CARD'),
    (900006, 'Casino',       900000, false, true, 'play', 'GAME_CASINO'),
    (900007, 'Casual',       900000, false, true, 'play', 'GAME_CASUAL'),
    (900008, 'Educational',  900000, false, true, 'play', 'GAME_EDUCATIONAL'),
    (900009, 'Music',        900000, false, true, 'play', 'GAME_MUSIC'),
    (900010, 'Puzzle',       900000, false, true, 'play', 'GAME_PUZZLE'),
    (900011, 'Racing',       900000, false, true, 'play', 'GAME_RACING'),
    (900012, 'Role Playing', 900000, false, true, 'play', 'GAME_ROLE_PLAYING'),
    (900013, 'Simulation',   900000, false, true, 'play', 'GAME_SIMULATION'),
    (900014, 'Sports',       900000, false, true, 'play', 'GAME_SPORTS'),
    (900015, 'Strategy',     900000, false, true, 'play', 'GAME_STRATEGY'),
    (900016, 'Trivia',       900000, false, true, 'play', 'GAME_TRIVIA'),
    (900017, 'Word',         900000, false, true, 'play', 'GAME_WORD')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Countries: a separate on/off switch per store
--    Apple keeps country.enabled; every other store uses store_country.
--    A missing row means "off".
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store_country (
    store         text         NOT NULL CHECK (store IN ('play')),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    enabled       boolean      NOT NULL DEFAULT false,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (store, country_code)
);

INSERT INTO store_country (store, country_code, enabled)
SELECT 'play', code, false FROM country
ON CONFLICT DO NOTHING;

-- Same columns as before, plus `store` at the end. For Apple genres the
-- result is exactly the old one (country.enabled); for Play it uses
-- store_country.
CREATE OR REPLACE VIEW v_tracking_target AS
SELECT t.id AS tracking_id,
       c.code AS country_code,
       t.genre_id,
       t.chart_type,
       t.depth,
       t.interval_minutes,
       g.store
FROM tracking t
JOIN genre g    ON g.id = t.genre_id
CROSS JOIN country c
LEFT JOIN store_country sc
       ON sc.store = g.store
      AND sc.country_code = c.code
LEFT JOIN tracking_country tc
       ON tc.tracking_id = t.id
      AND tc.country_code = c.code
WHERE t.active
  AND g.enabled
  AND g.available_on_apple
  AND CASE WHEN g.store = 'apple' THEN c.enabled ELSE sc.enabled IS TRUE END
  AND (t.all_countries OR tc.active IS TRUE);

-- ---------------------------------------------------------------------
-- 3. Apps and developers: identity is (store, store id)
--    Apple: the Apple ID (apple_app_id stays, equal to store_app_id).
--    Play : the package name, e.g. com.example.game (apple_app_id NULL).
-- ---------------------------------------------------------------------
ALTER TABLE app ADD COLUMN IF NOT EXISTS store        text NOT NULL DEFAULT 'apple';
ALTER TABLE app ADD COLUMN IF NOT EXISTS store_app_id text;
UPDATE app SET store_app_id = apple_app_id WHERE store_app_id IS NULL;
ALTER TABLE app ALTER COLUMN store_app_id SET NOT NULL;
ALTER TABLE app ALTER COLUMN apple_app_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS app_store_app_key ON app (store, store_app_id);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_store_check') THEN
        ALTER TABLE app ADD CONSTRAINT app_store_check CHECK (
            (store = 'apple' AND apple_app_id IS NOT DISTINCT FROM store_app_id)
         OR (store = 'play'  AND apple_app_id IS NULL));
    END IF;
END
$$;

-- Play's chart lists give only the developer's name, so a Play developer's
-- identity is that name.
ALTER TABLE developer ADD COLUMN IF NOT EXISTS store              text NOT NULL DEFAULT 'apple';
ALTER TABLE developer ADD COLUMN IF NOT EXISTS store_developer_id text;
UPDATE developer SET store_developer_id = apple_developer_id WHERE store_developer_id IS NULL;
ALTER TABLE developer ALTER COLUMN store_developer_id SET NOT NULL;
ALTER TABLE developer ALTER COLUMN apple_developer_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS developer_store_key ON developer (store, store_developer_id);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'developer_store_check') THEN
        ALTER TABLE developer ADD CONSTRAINT developer_store_check CHECK (
            (store = 'apple' AND apple_developer_id IS NOT DISTINCT FROM store_developer_id)
         OR (store = 'play'  AND apple_developer_id IS NULL));
    END IF;
END
$$;

-- Code written before this script (the deployed collector, older tests) inserts
-- Apple rows with the Apple id only: fill the store id from it, so that code
-- keeps working while the new version is being deployed.
CREATE OR REPLACE FUNCTION fill_apple_store_ids() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'app' THEN
        IF NEW.store = 'apple' AND NEW.store_app_id IS NULL THEN NEW.store_app_id := NEW.apple_app_id; END IF;
    ELSIF NEW.store = 'apple' AND NEW.store_developer_id IS NULL THEN
        NEW.store_developer_id := NEW.apple_developer_id;
    END IF;
    RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS app_fill_store_id ON app;
CREATE TRIGGER app_fill_store_id BEFORE INSERT ON app
    FOR EACH ROW EXECUTE FUNCTION fill_apple_store_ids();
DROP TRIGGER IF EXISTS developer_fill_store_id ON developer;
CREATE TRIGGER developer_fill_store_id BEFORE INSERT ON developer
    FOR EACH ROW EXECUTE FUNCTION fill_apple_store_ids();

-- ---------------------------------------------------------------------
-- 4. Play app details, as returned by the library (append-only archive).
--    The backend turns them into app_metadata_version / app_rating_daily.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS raw_play_details (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    app_id        bigint       NOT NULL REFERENCES app (id),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    collected_at  timestamptz  NOT NULL,
    source        text         NOT NULL,          -- e.g. google-play-scraper@10.1.4
    body          text,                           -- the library's JSON output, as received
    error         text,
    processed_at  timestamptz,                    -- set by the backend
    created_at    timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS raw_play_details_app_idx ON raw_play_details (app_id, country_code, collected_at DESC);
CREATE INDEX IF NOT EXISTS raw_play_details_unprocessed_idx ON raw_play_details (id) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS raw_play_details_collected_idx ON raw_play_details (collected_at);

-- Installs are a range on Play ("1,000,000+"); keep its lower bound.
ALTER TABLE IF EXISTS app_metadata_version ADD COLUMN IF NOT EXISTS installs_min bigint;

-- ---------------------------------------------------------------------
-- 5. Read helpers: expose the store (new columns at the end only)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_chart AS
SELECT ch.*,
       ch.country_code || '/' || ch.genre_id || '/' ||
       lower(replace(ch.chart_type, '_', '-')) AS chart_key,
       g.name AS genre_name,
       co.name AS country_name,
       g.store
FROM chart ch
JOIN genre g    ON g.id = ch.genre_id
JOIN country co ON co.code = ch.country_code;

CREATE OR REPLACE VIEW v_ranking_history AS
SELECT vc.chart_key,
       r.slot_start,
       r.rank,
       a.apple_app_id,
       lv.name AS app_name,
       d.name  AS developer_name,
       r.chart_id,
       r.app_id,
       r.snapshot_id,
       a.store,
       a.store_app_id
FROM ranking r
JOIN v_chart vc ON vc.id = r.chart_id
JOIN app a      ON a.id  = r.app_id
LEFT JOIN app_listing_version lv ON lv.id = r.listing_version_id
LEFT JOIN developer d ON d.id = a.developer_id;

CREATE OR REPLACE VIEW v_rank_change_24h AS
WITH latest AS (
    SELECT DISTINCT ON (chart_id) id, chart_id, slot_start
    FROM snapshot
    WHERE status = 'VALID'
    ORDER BY chart_id, slot_start DESC
),
day_before AS (
    SELECT DISTINCT ON (l.chart_id) s.id, s.chart_id
    FROM latest l
    JOIN snapshot s
      ON s.chart_id = l.chart_id
     AND s.status = 'VALID'
     AND s.slot_start <= l.slot_start - interval '24 hours'
    ORDER BY l.chart_id, s.slot_start DESC
)
SELECT vc.chart_key,
       l.slot_start AS as_of,
       now_r.rank   AS current_rank,
       old_r.rank   AS previous_rank,
       old_r.rank - now_r.rank AS change,
       a.apple_app_id,
       lv.name AS app_name,
       a.store,
       a.store_app_id
FROM latest l
JOIN v_chart vc        ON vc.id = l.chart_id
JOIN ranking now_r     ON now_r.snapshot_id = l.id
JOIN app a             ON a.id = now_r.app_id
LEFT JOIN app_listing_version lv ON lv.id = now_r.listing_version_id
LEFT JOIN day_before d ON d.chart_id = l.chart_id
LEFT JOIN ranking old_r
       ON old_r.snapshot_id = d.id
      AND old_r.app_id = now_r.app_id;

-- The backend's "latest details" view picks up installs_min (it was created
-- with SELECT *, which PostgreSQL expands once, at creation).
DO $$
BEGIN
    IF to_regclass('public.v_app_metadata_latest') IS NOT NULL THEN
        CREATE OR REPLACE VIEW v_app_metadata_latest AS
        SELECT DISTINCT ON (app_id, country_code) *
        FROM app_metadata_version
        ORDER BY app_id, country_code, first_seen_at DESC, id DESC;
    END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 6. Rights (least privilege; no DELETE anywhere). Granted only when the
--    roles exist: a database with a single owner login needs nothing.
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_collector') THEN
        GRANT SELECT ON store_country, raw_play_details TO app_collector;
        -- New columns on genre/app/developer are covered by the existing
        -- table-level INSERT, UPDATE grants.
        GRANT INSERT ON raw_play_details TO app_collector;
        GRANT USAGE ON SEQUENCE raw_play_details_id_seq TO app_collector;
        REVOKE DELETE, TRUNCATE ON store_country, raw_play_details FROM app_collector;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT SELECT ON store_country, raw_play_details TO app_backend;
        GRANT INSERT ON store_country TO app_backend;
        GRANT UPDATE (enabled, updated_at) ON store_country TO app_backend;
        GRANT UPDATE (processed_at) ON raw_play_details TO app_backend;
        REVOKE DELETE, TRUNCATE ON store_country, raw_play_details FROM app_backend;
    ELSE
        RAISE NOTICE 'No app_backend role: no grants needed, the owner runs the backend';
    END IF;
END
$$;

COMMIT;
