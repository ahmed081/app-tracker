-- =====================================================================
-- Milestone 11.2: Google Play app page. Google Play only: no Apple table
-- changes meaning.
--
-- Run as the database owner/admin, AFTER collector/db/play_extras.sql:
--   psql "$ADMIN_DATABASE_URL" -f collector/db/play_app_page.sql
--
-- Safe to run again (IF NOT EXISTS everywhere). Nothing is ever deleted.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Store listing changes (ASO history), written by the backend while it
--    processes Play details: each change between two consecutive details
--    of an app in a country. Images are stored as addresses only; the
--    description as its first 300 characters (changes are found on a hash
--    of the whole text).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS play_listing_change (
    app_id        bigint       NOT NULL REFERENCES app (id),
    country_code  varchar(2)   NOT NULL REFERENCES country (code),
    changed_at    timestamptz  NOT NULL,
    field         text         NOT NULL CHECK (field IN ('title', 'summary', 'icon', 'headerImage',
                                                         'screenshots', 'video', 'description')),
    old_value     text,
    new_value     text,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (app_id, country_code, changed_at, field)
);
CREATE INDEX IF NOT EXISTS play_listing_change_recent_idx ON play_listing_change (app_id, country_code, changed_at DESC);

-- ---------------------------------------------------------------------
-- 2. When the developer replied to a review (for the median reply time).
--    The collector already keeps replyDate in the raw reviews.
-- ---------------------------------------------------------------------
ALTER TABLE play_review_text ADD COLUMN IF NOT EXISTS reply_at timestamptz;

-- ---------------------------------------------------------------------
-- 3. Rights (least privilege; no DELETE). Only for roles that exist.
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_collector') THEN
        GRANT SELECT ON play_listing_change TO app_collector;
        REVOKE DELETE, TRUNCATE ON play_listing_change FROM app_collector;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT SELECT, INSERT, UPDATE ON play_listing_change TO app_backend;
        REVOKE DELETE, TRUNCATE ON play_listing_change FROM app_backend;
    ELSE
        RAISE NOTICE 'No app_backend role: no grants needed, the owner runs the backend';
    END IF;
END
$$;

COMMIT;
