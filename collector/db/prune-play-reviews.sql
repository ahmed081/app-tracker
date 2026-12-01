-- Milestone 11.1: review texts are kept 90 days. Run by the admin (never by
-- the application roles, which have no DELETE), e.g. from a monthly cron:
--   psql "$ADMIN_DATABASE_URL" -f collector/db/prune-play-reviews.sql
-- Daily counts (play_review_day) are kept: only the texts go.
DELETE FROM play_review_text WHERE date < now() - interval '90 days';
