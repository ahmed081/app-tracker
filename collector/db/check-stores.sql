-- Read-only health check: Apple and Google Play side by side.
-- Writes nothing (the whole session is read-only). On the server:
--   docker compose --profile tools run --rm -T --entrypoint sh backup \
--     -c 'psql "$DATABASE_URL" -X -P pager=off -f -' < collector/db/check-stores.sql > check-stores.txt 2>&1
SET default_transaction_read_only = on;
\pset null '∅'

\echo '== 1. Charts per store: active, collected, last reading'
SELECT g.store,
       count(*)                                           AS charts,
       count(*) FILTER (WHERE c.active)                   AS active,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM snapshot s WHERE s.chart_id = c.id)) AS with_readings,
       max(c.last_attempt_at)                             AS last_attempt,
       max(c.last_valid_snapshot_at)                      AS last_valid
FROM chart c JOIN genre g ON g.id = c.genre_id
GROUP BY 1 ORDER BY 1;

\echo '== 2. Readings per store and status (last 3 days)'
SELECT g.store, s.status, count(*) AS readings,
       round(avg(s.entry_count)) AS avg_entries, min(s.entry_count) AS min_entries, max(s.entry_count) AS max_entries,
       count(*) FILTER (WHERE s.processed_at IS NULL) AS not_processed_by_backend
FROM snapshot s JOIN chart c ON c.id = s.chart_id JOIN genre g ON g.id = c.genre_id
WHERE s.slot_start > now() - interval '3 days'
GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== 3. Every chart that has readings: depth, interval, last reading'
SELECT v.store, v.chart_key, v.genre_name, v.active, v.depth, v.interval_minutes,
       count(s.*) AS readings,
       count(*) FILTER (WHERE s.status = 'VALID') AS valid,
       max(s.slot_start) AS last_slot,
       (array_agg(s.entry_count ORDER BY s.slot_start DESC))[1]    AS last_entries,
       (array_agg(s.expected_count ORDER BY s.slot_start DESC))[1] AS last_expected,
       (array_agg(s.status ORDER BY s.slot_start DESC))[1]         AS last_status,
       (array_agg(s.reasons ORDER BY s.slot_start DESC))[1]        AS last_reasons
FROM v_chart v LEFT JOIN snapshot s ON s.chart_id = v.id
GROUP BY v.store, v.chart_key, v.genre_name, v.active, v.depth, v.interval_minutes
HAVING count(s.*) > 0
ORDER BY v.store, v.chart_key;

\echo '== 4. Failure and incomplete reasons per store (last 3 days)'
SELECT g.store, s.status, left(s.reasons, 80) AS reasons, count(*)
FROM snapshot s JOIN chart c ON c.id = s.chart_id JOIN genre g ON g.id = c.genre_id
WHERE s.status <> 'VALID' AND s.slot_start > now() - interval '3 days'
GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC LIMIT 30;

\echo '== 5. Latest reading of each chart: ranking rows match the entry count, no rank holes'
WITH last AS (
  SELECT DISTINCT ON (s.chart_id) s.id, s.chart_id, s.entry_count, s.status
  FROM snapshot s ORDER BY s.chart_id, s.slot_start DESC)
SELECT v.store, v.chart_key, l.status, l.entry_count,
       count(r.*) AS ranking_rows, count(DISTINCT r.app_id) AS apps, min(r.rank) AS min_rank, max(r.rank) AS max_rank,
       count(*) FILTER (WHERE r.listing_version_id IS NULL) AS rows_without_listing
FROM last l JOIN v_chart v ON v.id = l.chart_id LEFT JOIN ranking r ON r.snapshot_id = l.id
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2;

\echo '== 6. Cross-store rows (should be 0): an app of one store ranked in the other store''s chart'
SELECT g.store AS chart_store, a.store AS app_store, count(*) AS ranking_rows
FROM ranking r JOIN chart c ON c.id = r.chart_id JOIN genre g ON g.id = c.genre_id JOIN app a ON a.id = r.app_id
WHERE g.store <> a.store GROUP BY 1, 2;

\echo '== 7. Apps per store: identity and listing quality'
SELECT a.store, count(*) AS apps,
       count(*) FILTER (WHERE a.store = 'apple' AND a.store_app_id !~ '^[0-9]+$')            AS bad_apple_id,
       count(*) FILTER (WHERE a.store = 'play'  AND a.store_app_id !~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$') AS bad_play_id,
       count(*) FILTER (WHERE a.store = 'play'  AND a.apple_app_id IS NOT NULL)              AS play_with_apple_id,
       count(*) FILTER (WHERE a.developer_id IS NULL)                                        AS no_developer,
       count(*) FILTER (WHERE a.release_date IS NULL)                                        AS no_release_date,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app_listing_version l WHERE l.app_id = a.id)) AS no_listing,
       min(a.first_seen_at) AS first_seen, max(a.last_seen_at) AS last_seen
FROM app a GROUP BY 1 ORDER BY 1;

\echo '== 8. Latest listing per app: empty fields per store'
WITH l AS (SELECT DISTINCT ON (app_id, country_code) * FROM app_listing_version ORDER BY app_id, country_code, first_seen_at DESC)
SELECT a.store, count(*) AS listings,
       count(*) FILTER (WHERE coalesce(l.name, '') = '')      AS no_name,
       count(*) FILTER (WHERE l.icon_url IS NULL)              AS no_icon,
       count(*) FILTER (WHERE l.store_url IS NULL)             AS no_store_url,
       count(*) FILTER (WHERE l.summary IS NULL)               AS no_summary,
       count(*) FILTER (WHERE l.category_id IS NULL)           AS no_category,
       count(*) FILTER (WHERE l.price_amount IS NULL)          AS no_price,
       count(DISTINCT l.category_id)                           AS distinct_categories
FROM l JOIN app a ON a.id = l.app_id GROUP BY 1 ORDER BY 1;

\echo '== 9. Developers per store'
SELECT d.store, count(*) AS developers,
       count(*) FILTER (WHERE d.store_developer_id IS NULL OR d.store_developer_id = '') AS no_id
FROM developer d GROUP BY 1 ORDER BY 1;

\echo '== 10. Events per store and type (last 3 days)'
SELECT g.store, e.event_type, count(*) AS events, count(*) FILTER (WHERE e.gap) AS gap_events
FROM chart_event e JOIN chart c ON c.id = e.chart_id JOIN genre g ON g.id = c.genre_id
WHERE e.occurred_at > now() - interval '3 days'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;

\echo '== 11. Details: Play queue and the backend''s details versions per store'
SELECT count(*) AS raw_play_details, count(*) FILTER (WHERE error IS NOT NULL) AS with_error,
       count(*) FILTER (WHERE processed_at IS NULL) AS not_processed, count(DISTINCT app_id) AS apps,
       max(collected_at) AS last_collected, max(processed_at) AS last_processed
FROM raw_play_details;
SELECT left(error, 100) AS error, count(*) FROM raw_play_details WHERE error IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 10;
SELECT a.store, count(DISTINCT m.app_id) AS apps_with_details, count(*) AS versions,
       count(*) FILTER (WHERE m.installs_min IS NOT NULL) AS with_installs,
       count(*) FILTER (WHERE m.description IS NULL) AS no_description,
       count(*) FILTER (WHERE m.version IS NULL) AS no_version,
       max(m.last_seen_at) AS last_seen
FROM app_metadata_version m JOIN app a ON a.id = m.app_id GROUP BY 1 ORDER BY 1;
SELECT a.store, count(DISTINCT r.app_id) AS apps_with_ratings, max(r.day) AS last_day,
       count(*) FILTER (WHERE r.rating_count IS NULL) AS no_count
FROM app_rating_daily r JOIN app a ON a.id = r.app_id GROUP BY 1 ORDER BY 1;

\echo '== 12. Ranked apps without details (Apple: Lookup; Play: details queue), latest readings only'
WITH last AS (SELECT DISTINCT ON (chart_id) id, chart_id FROM snapshot WHERE status = 'VALID' ORDER BY chart_id, slot_start DESC)
SELECT a.store, count(DISTINCT r.app_id) AS ranked_apps,
       count(DISTINCT r.app_id) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app_metadata_version m WHERE m.app_id = r.app_id)) AS without_details
FROM last JOIN ranking r ON r.snapshot_id = last.id JOIN app a ON a.id = r.app_id GROUP BY 1 ORDER BY 1;

\echo '== 13. Top 10 of the latest VALID reading of each Play chart'
WITH last AS (
  SELECT DISTINCT ON (s.chart_id) s.id, s.chart_id FROM snapshot s JOIN chart c ON c.id = s.chart_id
  WHERE s.status = 'VALID' AND c.genre_id >= 900000 ORDER BY s.chart_id, s.slot_start DESC)
SELECT v.chart_key, r.rank, a.store_app_id, left(l.name, 40) AS name, left(d.name, 25) AS developer,
       l.icon_url IS NOT NULL AS icon, l.category_id, l.price_amount AS price, r.slot_start
FROM last JOIN v_chart v ON v.id = last.chart_id
JOIN ranking r ON r.snapshot_id = last.id AND r.rank <= 10
JOIN app a ON a.id = r.app_id
LEFT JOIN app_listing_version l ON l.id = r.listing_version_id
LEFT JOIN developer d ON d.id = a.developer_id
ORDER BY v.chart_key, r.rank;

\echo '== 14. Same check for Apple (for comparison)'
WITH last AS (
  SELECT DISTINCT ON (s.chart_id) s.id, s.chart_id FROM snapshot s JOIN chart c ON c.id = s.chart_id
  WHERE s.status = 'VALID' AND c.genre_id < 900000 ORDER BY s.chart_id, s.slot_start DESC)
SELECT v.chart_key, r.rank, a.store_app_id, left(l.name, 40) AS name, left(d.name, 25) AS developer,
       l.icon_url IS NOT NULL AS icon, l.category_id, l.price_amount AS price, r.slot_start
FROM last JOIN v_chart v ON v.id = last.chart_id
JOIN ranking r ON r.snapshot_id = last.id AND r.rank <= 5
JOIN app a ON a.id = r.app_id
LEFT JOIN app_listing_version l ON l.id = r.listing_version_id
LEFT JOIN developer d ON d.id = a.developer_id
ORDER BY v.chart_key, r.rank;

\echo '== 15. Play rank stability: rank changes between the last two VALID readings of each Play chart'
WITH s2 AS (
  SELECT s.id, s.chart_id, row_number() OVER (PARTITION BY s.chart_id ORDER BY s.slot_start DESC) AS n
  FROM snapshot s JOIN chart c ON c.id = s.chart_id WHERE s.status = 'VALID' AND c.genre_id >= 900000)
SELECT v.chart_key,
       count(*) FILTER (WHERE a.rank IS NOT NULL AND b.rank IS NOT NULL)           AS in_both,
       count(*) FILTER (WHERE a.rank = b.rank)                                     AS same_rank,
       round(avg(abs(a.rank - b.rank)) FILTER (WHERE a.rank IS NOT NULL AND b.rank IS NOT NULL), 1) AS avg_move,
       count(*) FILTER (WHERE b.rank IS NULL)                                      AS new_in_last,
       count(*) FILTER (WHERE a.rank IS NULL)                                      AS gone_in_last
FROM (SELECT r.* FROM ranking r JOIN s2 ON s2.id = r.snapshot_id AND s2.n = 1) a
FULL JOIN (SELECT r.* FROM ranking r JOIN s2 ON s2.id = r.snapshot_id AND s2.n = 2) b
  ON a.chart_id = b.chart_id AND a.app_id = b.app_id
JOIN v_chart v ON v.id = coalesce(a.chart_id, b.chart_id)
GROUP BY 1 ORDER BY 1;

\echo '== 16. Configuration: Play countries on, Play tracking rows'
SELECT store, count(*) FILTER (WHERE enabled) AS countries_on FROM store_country GROUP BY 1;
SELECT t.id, g.name, g.code, g.enabled AS genre_on, t.chart_type, t.depth, t.interval_minutes, t.active, t.all_countries
FROM tracking t JOIN genre g ON g.id = t.genre_id WHERE g.store = 'play' ORDER BY g.name, t.chart_type;
