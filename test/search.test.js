import assert from "node:assert/strict";
import test from "node:test";
import { FLOOR, search } from "../src/search.js";

/** A pretend app that needs `needs` MB. @param {number} needs @param {import("../src/search.js").Outcome} [how] */
const app = (needs, how = "killed") => {
  /** @type {number[]} */
  const asked = [];
  return {
    asked,
    run: async (/** @type {number} */ limit) => {
      asked.push(limit);
      return { limit, outcome: limit >= needs ? /** @type {const} */ ("ok") : how, seconds: 1, startSeconds: 1, detail: "" };
    },
  };
};
const plan = { from: 1024, repeat: 3, margin: 25 };

test("finds the lowest limit for every need between the minimum and what it gets today", async () => {
  for (const from of [64, 512, 1024, 8192])
    for (let needs = FLOOR + 1; needs <= from; needs += Math.ceil(needs / 9)) {
      const { asked, run } = app(needs);
      const found = await search({ ...plan, from }, run);
      assert.ok(found.lowest >= needs, `${needs} of ${from}: ${found.lowest} would break`);
      assert.ok(found.lowest <= Math.max(needs + 1, needs * 1.05), `${needs} of ${from}: ${found.lowest} is too much`);
      assert.ok(found.breaks && found.breaks.limit < needs);
      assert.ok(found.suggested >= found.lowest && found.suggested <= from);
      assert.ok(asked.length < 22, `${asked.length} tries`);
      assert.ok(asked.every((limit) => limit >= FLOOR && limit <= from));
    }
});

test("an app that is happy with the minimum has no breaking point", async () => {
  const found = await search(plan, app(1).run);
  assert.deepEqual([found.lowest, found.breaks, found.suggested, found.tries.length], [FLOOR, null, 8, 4]);
});

test("an app that needs all it has gets no smaller limit, and no extra check", async () => {
  const found = await search(plan, app(1024).run);
  assert.deepEqual([found.lowest, found.suggested, found.check], [1024, 1024, null]);
});

test("the lowest limit passed the asked number of times in a row, also when the edge is a gamble", async () => {
  // Between 100 and 120 MB this app dies every second time.
  let n = 0;
  const found = await search(plan, async (limit) => ({ limit, outcome: limit >= 120 || (limit >= 100 && n++ % 2 === 0) ? "ok" : "killed", seconds: 1, startSeconds: 1, detail: "" }));
  const there = found.tries.filter((t) => t.limit === found.lowest);
  assert.ok(there.length >= 3 && there.every((t) => t.outcome === "ok"));
  assert.ok(found.lowest >= 115, String(found.lowest));
  assert.ok(found.breaks && found.breaks.limit < found.lowest);
});

test("one failed test is tried again, one kill is not", async () => {
  let hiccup = true;
  const steady = app(50);
  const found = await search(plan, async (limit) => {
    if (limit > 60 && hiccup) {
      hiccup = false;
      return { limit, outcome: "failed", seconds: 1, startSeconds: 1, detail: "" };
    }
    return steady.run(limit);
  });
  assert.equal(hiccup, false);
  assert.ok(found.lowest <= 53, String(found.lowest));
  const kills = found.tries.filter((t) => t.outcome === "killed").map((t) => t.limit);
  assert.equal(new Set(kills).size, kills.length);
});

test("the margin is added, and the suggested limit is checked", async () => {
  const found = await search({ ...plan, margin: 50 }, app(100).run);
  assert.equal(found.suggested, Math.ceil(found.lowest * 1.5));
  assert.equal(found.check?.limit, found.suggested);
});
