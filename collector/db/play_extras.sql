-- =====================================================================
-- Milestone 11.1: Google Play extras (pre-registration, installs, similar
-- apps, developer catalogues, review activity, search suggestions,
-- business model). Google Play only: no Apple table changes meaning.
--
-- Run as the database owner/admin, AFTER collector/db/play.sql and the
-- backend scripts (schema.sql, management.sql, watchlist.sql, radar.sql):
--   psql "$ADMIN_DATABASE_URL" -f collector/db/play_extras.sql
--
-- Safe to run again (IF NOT EXISTS everywhere). Nothing is ever deleted;
-- the only pruning is play_review_text, by the admin script
-- collector/db/prune-play-reviews.sql (never by the application roles).
--
-- Deploy before the new collector and backend: both use these tables.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Raw responses (collector-owned, append-only)
-- ---------------------------------------------------------------------
-- app() calls made for the extras go to M11's raw_play_details like the
-- others; requested_by tells them apart for the extras' request budget.
ALTER TABLE raw_play_details ADD COLUMN IF NOT EXISTS requested_by text;   -- NULL = M11 details queue, 'extras' = M11.1

-- similar(), developer(), reviews() and suggest(). Bodies are stored after
-- the collector stripped personal data (no reviewer names, images or links).
CREATE TABLE IF NOT EXISTS raw_play_extra (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind          text         NOT NULL CHECK (kind IN ('similar', 'developer', 'reviews', 'suggest')),
    app_id        bigint       REFERENCES app (id),      -- similar, developer (the app it came from), reviews
    term          text,                                  -- suggest: the term; developer: Google's developer id
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    collected_at  timestamptz  NOT NULL,
    source        text         NOT NULL,                 -- e.g. google-play-scraper@10.1.4
    requests      integer      NOT NULL DEFAULT 1 CHECK (requests >= 0),   -- pages fetched (reviews)
    body          text,                                  -- JSON, personal data stripped
    error         text,
    processed_at  timestamptz,                           -- set by the backend
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CHECK ((kind = 'suggest' AND term IS NOT NULL AND app_id IS NULL)
        OR (kind = 'developer' AND term IS NOT NULL)
        OR (kind IN ('similar', 'reviews') AND app_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS raw_play_extra_app_idx ON raw_play_extra (kind, app_id, country_code, collected_at DESC);
CREATE INDEX IF NOT EXISTS raw_play_extra_term_idx ON raw_play_extra (kind, term, country_code, collected_at DESC);
CREATE INDEX IF NOT EXISTS raw_play_extra_unprocessed_idx ON raw_play_extra (id) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS raw_play_extra_collected_idx ON raw_play_extra (collected_at);

-- ---------------------------------------------------------------------
-- 2. Derived tables (backend-owned; can be rebuilt from the raw tables)
-- ---------------------------------------------------------------------
-- Daily status from app(): pre-registration, launch, business model.
CREATE TABLE IF NOT EXISTS play_app_status_day (
    app_id        bigint       NOT NULL REFERENCES app (id),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    day           date         NOT NULL,
    preregister   boolean,
    early_access  boolean,
    released      date,                     -- as shown by Google; often empty, never used to date a launch
    play_pass     boolean,
    offers_iap    boolean,
    iap_range     text,                     -- as shown, e.g. "₱3.00 - ₱9,999.00 per item"
    iap_min       numeric(14, 2),
    iap_max       numeric(14, 2),
    currency      text,
    ad_supported  boolean,
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (app_id, country_code, day)
);
CREATE INDEX IF NOT EXISTS play_app_status_day_prereg_idx ON play_app_status_day (country_code, day) WHERE preregister;

-- Install history: the range ("1,000,000+") and Google's precise count.
CREATE TABLE IF NOT EXISTS play_installs_day (
    app_id         bigint       NOT NULL REFERENCES app (id),
    country_code   varchar(2)   NOT NULL REFERENCES country (code),
    day            date         NOT NULL,
    min_installs   bigint,
    max_installs   bigint,
    installs_text  text,
    updated_at     timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (app_id, country_code, day)
);

-- Google's "similar apps" links. App rows exist for every similar app (the
-- collector creates them); title and icon are as listed.
CREATE TABLE IF NOT EXISTS play_similar (
    app_id          bigint       NOT NULL REFERENCES app (id),
    similar_app_id  bigint       NOT NULL REFERENCES app (id),
    country_code    varchar(2)   NOT NULL REFERENCES country (code),
    position        integer,
    title           text,
    icon            text,
    first_seen_at   timestamptz  NOT NULL,
    last_seen_at    timestamptz  NOT NULL,
    PRIMARY KEY (app_id, similar_app_id, country_code)
);
CREATE INDEX IF NOT EXISTS play_similar_target_idx ON play_similar (similar_app_id, country_code);

-- A developer's catalogue, including apps never charted. developer_id is
-- Google's id (app().developerId), not developer.id.
CREATE TABLE IF NOT EXISTS play_developer_app (
    developer_id   text         NOT NULL,
    app_id         bigint       NOT NULL REFERENCES app (id),
    country_code   varchar(2)   NOT NULL REFERENCES country (code),
    title          text,
    icon           text,
    first_seen_at  timestamptz  NOT NULL,
    last_seen_at   timestamptz  NOT NULL,
    PRIMARY KEY (developer_id, app_id, country_code)
);
CREATE INDEX IF NOT EXISTS play_developer_app_app_idx ON play_developer_app (app_id, country_code);

-- Daily review activity (counts only), from the review texts below.
CREATE TABLE IF NOT EXISTS play_review_day (
    app_id        bigint       NOT NULL REFERENCES app (id),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    day           date         NOT NULL,
    new_reviews   integer      NOT NULL,
    avg_score     numeric(3, 2),
    score_1       integer      NOT NULL DEFAULT 0,
    score_2       integer      NOT NULL DEFAULT 0,
    score_3       integer      NOT NULL DEFAULT 0,
    score_4       integer      NOT NULL DEFAULT 0,
    score_5       integer      NOT NULL DEFAULT 0,
    dev_replies   integer      NOT NULL DEFAULT 0,
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (app_id, country_code, day)
);

-- Review texts WITHOUT any user data (no name, image or link). Kept 90 days:
-- the one table the admin may prune (collector/db/prune-play-reviews.sql).
CREATE TABLE IF NOT EXISTS play_review_text (
    review_id     text         PRIMARY KEY,
    app_id        bigint       NOT NULL REFERENCES app (id),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    date          timestamptz  NOT NULL,
    score         smallint     CHECK (score BETWEEN 1 AND 5),
    text          text,
    version       text,
    thumbs_up     integer,
    replied       boolean      NOT NULL DEFAULT false,
    created_at    timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS play_review_text_app_idx ON play_review_text (app_id, country_code, date DESC);

-- Search suggestions per term and day.
CREATE TABLE IF NOT EXISTS play_suggest (
    term          text         NOT NULL,
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    day           date         NOT NULL,
    suggestions   text[]       NOT NULL,
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (term, country_code, day)
);

-- Precise installs next to M11's installs_min (Play only; null for Apple).
ALTER TABLE IF EXISTS app_metadata_version ADD COLUMN IF NOT EXISTS installs_max bigint;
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
-- 3. Rights (least privilege; no DELETE for either role). Granted only
--    when the roles exist: a database with a single owner login needs none.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    derived text[] := ARRAY['play_app_status_day', 'play_installs_day', 'play_similar', 'play_developer_app',
                            'play_review_day', 'play_review_text', 'play_suggest'];
    t text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_collector') THEN
        GRANT SELECT, INSERT ON raw_play_extra TO app_collector;
        GRANT USAGE ON SEQUENCE raw_play_extra_id_seq TO app_collector;
        FOREACH t IN ARRAY derived LOOP
            EXECUTE format('GRANT SELECT ON %I TO app_collector', t);
        END LOOP;
        -- The collector reads its switches (setting 'play_extras'), the followed apps and the Radar themes.
        IF to_regclass('public.setting') IS NOT NULL THEN GRANT SELECT ON setting TO app_collector; END IF;
        IF to_regclass('public.watch') IS NOT NULL THEN GRANT SELECT ON watch TO app_collector; END IF;
        IF to_regclass('public.radar_theme') IS NOT NULL THEN GRANT SELECT ON radar_theme TO app_collector; END IF;
        REVOKE DELETE, TRUNCATE ON raw_play_extra FROM app_collector;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT SELECT ON raw_play_extra TO app_backend;
        GRANT UPDATE (processed_at) ON raw_play_extra TO app_backend;
        FOREACH t IN ARRAY derived LOOP
            EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO app_backend', t);
            EXECUTE format('REVOKE DELETE, TRUNCATE ON %I FROM app_backend', t);
        END LOOP;
        REVOKE DELETE, TRUNCATE ON raw_play_extra FROM app_backend;
    ELSE
        RAISE NOTICE 'No app_backend role: no grants needed, the owner runs the backend';
    END IF;
END
$$;

COMMIT;
