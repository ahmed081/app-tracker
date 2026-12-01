// All settings come from environment variables (see .env.example).

// Load .env when present (Docker passes real env vars instead). Existing vars win.
try { process.loadEnvFile(); } catch { /* no .env file */ }

const num = (value, fallback) => (value === undefined || value === '' ? fallback : Number(value));

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/apptracker',

  // Apple endpoints. Overridable so tests can point at a local mock.
  appleBaseUrl: (process.env.APPLE_BASE_URL ?? 'https://itunes.apple.com').replace(/\/$/, ''),
  userAgent: process.env.USER_AGENT ?? 'app-tracker-collector/1.0 (contact: you@example.com)',

  http: {
    timeoutMs: num(process.env.HTTP_TIMEOUT_MS, 20_000),
    retryDelaysMs: (process.env.HTTP_RETRY_DELAYS_MS ?? '10000,30000,60000')
      .split(',')
      .filter((s) => s.trim() !== '')
      .map(Number),
    minIntervalMs: num(process.env.HTTP_MIN_INTERVAL_MS, 1_000), // at most 1 request/second
  },

  scheduler: {
    tickMs: num(process.env.SCHEDULER_TICK_MS, 60_000),
    jitterMaxSeconds: num(process.env.JITTER_MAX_SECONDS, 60),
    retryAfterMinutes: num(process.env.RETRY_AFTER_MINUTES, 5),
    genreSyncDays: num(process.env.GENRE_SYNC_DAYS, 7),
  },

  // Google Play (unofficial, through google-play-scraper). Its own throttle,
  // retry and back-off, separate from Apple's, so a Play outage never slows Apple.
  play: {
    minIntervalMs: num(process.env.PLAY_MIN_INTERVAL_MS, 2_000),    // at most 1 request / 2 s
    jitterMaxMs: num(process.env.PLAY_JITTER_MAX_MS, 1_000),        // + up to 1 s
    timeoutMs: num(process.env.PLAY_TIMEOUT_MS, 30_000),
    retryAfterMinutes: num(process.env.PLAY_RETRY_AFTER_MINUTES, 15),
    backoffAfterFailedSlots: num(process.env.PLAY_BACKOFF_AFTER_FAILED_SLOTS, 3),
    detailsPerHour: num(process.env.PLAY_DETAILS_PER_HOUR, 100),
    detailsPerPass: num(process.env.PLAY_DETAILS_PER_PASS, 10),
    // M11.1 extras: at most this many requests per pass (the hourly budget is set in Settings).
    extrasPerPass: num(process.env.PLAY_EXTRAS_PER_PASS, 10),
    lang: process.env.PLAY_LANG ?? 'en',
  },

  validation: {
    // A reading with fewer entries than this is INCOMPLETE.
    minEntries: num(process.env.MIN_ENTRIES, 25),
  },
};
