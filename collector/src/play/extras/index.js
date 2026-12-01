// The Play extras (Milestone 11.1), run at the end of each collector pass,
// after the charts and M11's app details: charts > details > extras. Each
// pass uses at most PLAY_EXTRAS_PER_PASS requests and what is left of the
// hourly budget set in Settings; an extra whose last 3 attempts failed
// pauses for 6 hours. Failures end up in the raw rows, never in a crash.

import { config } from '../../config.js';
import { loadExtrasSettings } from './settings.js';
import { extrasBudget, interleave, pausedUntil } from './schedule.js';
import { extrasRequestsLastHour, recentAttempts } from './store.js';
import { detailsQueue, runDetails } from './details.js';
import { similarQueue, runSimilar } from './similar.js';
import { developerQueue, runDeveloper } from './developer.js';
import { reviewsQueue, runReviews } from './reviews.js';
import { suggestQueue, runSuggest } from './suggest.js';

/** Extras grouped by the job that collects them. Details serves extras 1, 2 and 7. */
export const JOBS = {
  details: { extras: ['preregistration', 'installs', 'business'], queue: detailsQueue, run: runDetails },
  similar: { extras: ['similar'], queue: similarQueue, run: runSimilar },
  developer: { extras: ['developer'], queue: developerQueue, run: runDeveloper },
  reviews: { extras: ['reviews'], queue: reviewsQueue, run: runReviews },
  suggest: { extras: ['suggest'], queue: suggestQueue, run: runSuggest },
};

/**
 * One pass of the extras. `play` is a Play client or a function returning one
 * (none is created when there is nothing to do).
 */
export async function collectPlayExtras({ play, now = new Date(), log = console.log, cfg = config, settings = null }) {
  const s = settings ?? await loadExtrasSettings();
  const active = Object.entries(JOBS).filter(([, job]) => job.extras.some((id) => s.extras[id].enabled));
  if (active.length === 0) return { requests: 0, ok: 0, failed: 0 };

  const budget = extrasBudget(await extrasRequestsLastHour(now), { perHour: s.budgetPerHour, perPass: cfg.play.extrasPerPass });
  if (budget === 0) return { requests: 0, ok: 0, failed: 0 };

  const recent = await recentAttempts();
  const queues = {};
  for (const [name, job] of active) {
    const until = pausedUntil(recent[name] ?? [], now);
    if (until) {
      log(`play extras: ${name} paused until ${until.toISOString()} after repeated failures`);
      continue;
    }
    queues[name] = await job.queue(s, now);
  }
  const reviewPages = s.extras.reviews.maxPages;
  const plan = interleave(queues, budget, (name) => (name === 'reviews' ? reviewPages : 1));
  if (plan.length === 0) return { requests: 0, ok: 0, failed: 0 };

  const client = typeof play === 'function' ? play() : play;
  let ok = 0;
  let failed = 0;
  for (const [name, item] of plan) {
    try {
      if (await JOBS[name].run(item, client, s)) ok += 1; else failed += 1;
    } catch (err) {
      failed += 1;
      log(`play extras: ${name} error: ${err.message}`);
    }
  }
  log(`play extras: ${ok} ok, ${failed} failed (${plan.map(([n]) => n).join(',')})`);
  return { requests: plan.length, ok, failed };
}
