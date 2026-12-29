// The search itself. It knows nothing about Docker: it is given a `run` function
// that tries one memory limit, so it can be tested without any containers.

/**
 * @typedef {"ok" | "killed" | "crashed" | "failed" | "slow" | "unready"} Outcome
 * @typedef {{ limit: number, outcome: Outcome, seconds: number | null, startSeconds: number | null, detail: string }} Try
 * @typedef {{ from: number, repeat: number, margin: number }} Plan
 * @typedef {{ tries: Try[], lowest: number, breaks: Try | null, suggested: number, check: Try | null }} Result
 */

/** Docker refuses to start anything with less. */
export const FLOOR = 6;

/** Two limits this close are the same answer: 4%, and never less than 1 MB. @param {number} mb */
const gap = (mb) => Math.max(1, Math.floor(mb * 0.04));

/**
 * Finds the lowest limit that passes `repeat` times in a row, and the highest one below it that breaks.
 * The app has already passed at `plan.from`; that is the baseline, measured by the caller.
 * @param {Plan} plan
 * @param {(limit: number) => Promise<Try>} run
 * @returns {Promise<Result>}
 */
export async function search(plan, run) {
  /** @type {Try[]} */
  const tries = [];
  /** @param {number} limit */
  const once = async (limit) => {
    const result = await run(limit);
    tries.push(result);
    return result;
  };
  // Only the kernel killing the app is certain. Anything else could be a hiccup, so it has to happen twice.
  /** @param {number} limit */
  const attempt = async (limit) => {
    const first = await once(limit);
    return first.outcome === "ok" || first.outcome === "killed" ? first : once(limit);
  };

  let good = plan.from;
  /** @type {Try | null} */
  let breaks = null;
  const floor = await attempt(FLOOR);
  if (floor.outcome === "ok") good = FLOOR;
  else breaks = floor;

  while (breaks && good - breaks.limit > gap(good)) {
    // Halfway by ratio, not by difference: 1 GB and 6 MB meet at 78 MB, which saves tries.
    const middle = Math.min(good - 1, Math.max(breaks.limit + 1, Math.round(Math.sqrt(good * breaks.limit))));
    const result = await attempt(middle);
    if (result.outcome === "ok") good = middle;
    else breaks = result;
  }

  // One pass can be luck. Go up in small steps until a limit passes every time.
  for (;;) {
    let bad = null;
    const passed = tries.filter((t) => t.limit === good && t.outcome === "ok").length;
    for (let n = passed; good < plan.from && n < plan.repeat && !bad; n++) {
      const result = await once(good);
      if (result.outcome !== "ok") bad = result;
    }
    if (!bad) break;
    breaks = bad;
    good = Math.min(plan.from, good + gap(good));
  }

  const suggested = Math.min(plan.from, Math.ceil(good * (1 + plan.margin / 100)));
  const check = suggested < plan.from ? await once(suggested) : null;
  return { tries, lowest: good, breaks, suggested, check };
}
