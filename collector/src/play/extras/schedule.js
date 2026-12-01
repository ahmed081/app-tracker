// Scheduling rules of the Play extras (Milestone 11.1 §1, §3). Pure
// functions, unit-tested: the budget, the pause after repeated failures,
// the fair order between extras, and review paging.

/** Failures in a row that pause an extra, and for how long. */
export const PAUSE_AFTER_FAILURES = 3;
export const PAUSE_HOURS = 6;

/**
 * Requests the extras may make in this pass: what is left of the hourly
 * budget, capped per pass so a pass stays short and the next chart slot is
 * never delayed. 0 = wait for the next hour.
 */
export function extrasBudget(usedLastHour, { perHour, perPass }) {
  return Math.max(0, Math.min(perPass, perHour - usedLastHour));
}

/**
 * When an extra is paused: its last PAUSE_AFTER_FAILURES attempts (newest
 * first, `{ at: Date, ok: boolean }`) all failed and the newest is less than
 * PAUSE_HOURS old. Returns the end of the pause, or null.
 */
export function pausedUntil(recent, now, { failures = PAUSE_AFTER_FAILURES, hours = PAUSE_HOURS } = {}) {
  if (recent.length < failures) return null;
  const last = recent.slice(0, failures);
  if (last.some((r) => r.ok)) return null;
  const until = new Date(new Date(last[0].at).getTime() + hours * 3_600_000);
  return until > now ? until : null;
}

/**
 * Takes items from several queues in turn (one from each, then again), so
 * one extra never uses the whole budget. `cost(item)` is the requests an
 * item may use (reviews can use several pages). Returns `[queueName, item]`.
 */
export function interleave(queues, budget, cost = () => 1) {
  const names = Object.keys(queues);
  const positions = Object.fromEntries(names.map((n) => [n, 0]));
  const out = [];
  let left = budget;
  let progressed = true;
  while (left > 0 && progressed) {
    progressed = false;
    for (const name of names) {
      const queue = queues[name];
      if (positions[name] >= queue.length || left <= 0) continue;
      const item = queue[positions[name]];
      const c = cost(name, item);
      if (c > left) continue;
      positions[name] += 1;
      out.push([name, item]);
      left -= c;
      progressed = true;
    }
  }
  return out;
}

/** Is an item due: never fetched, or its last success is older than the period. */
export function isDue(lastOk, now, periodHours) {
  return !lastOk || new Date(lastOk).getTime() <= now.getTime() - periodHours * 3_600_000;
}

/**
 * Fetches review pages, newest first, until a page holds a review already
 * stored (`knownIds`), there is no next page, or `maxPages` is reached.
 * `fetchPage(token)` returns a client response whose body is
 * `{ data, nextPaginationToken }`. Returns { ok, reviews, pages, error }.
 * Reviews already known are dropped from the result.
 */
export async function fetchNewReviews(fetchPage, knownIds, maxPages) {
  const reviews = [];
  let token = null;
  let pages = 0;
  while (pages < maxPages) {
    const response = await fetchPage(token);
    pages += 1;
    if (!response.ok) return { ok: false, reviews, pages, error: response.error };
    const page = JSON.parse(response.body);
    const data = page?.data ?? [];
    let reachedKnown = false;
    for (const r of data) {
      if (knownIds.has(r.id)) reachedKnown = true;
      else reviews.push(r);
    }
    token = page?.nextPaginationToken ?? null;
    if (reachedKnown || !token || data.length === 0) break;
  }
  return { ok: true, reviews, pages, error: null };
}
