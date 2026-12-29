import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { label, size, words } from "../src/label.js";

const root = fileURLToPath(new URL("..", import.meta.url));
/** @param {string[]} args @param {Record<string, string>} [env] */
const cli = (args, env = {}) => {
  const done = spawnSync(process.execPath, [`${root}src/cli.js`, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { code: done.status, out: done.stdout, err: done.stderr };
};

for (const [name, args, says] of /** @type {[string, string[], RegExp][]} */ ([
  ["no app", [], /Which app\?/],
  ["an unknown option", ["--nope"], /--help/],
  ["a size without a unit", ["--from", "512", "--", "nginx"], /512m or 2g/],
  ["a size that is too small", ["--from", "5m", "--", "nginx"], /minimum is 6m/],
  ["a size with a fraction of a MB", ["--from", "10.5m", "--", "nginx"], /512m or 2g/],
  ["a margin that isn't a number", ["--margin", "lots", "--", "nginx"], /--margin lots/],
  ["a slow below normal", ["--slow", "1", "--", "nginx"], /--slow 1/],
  ["a file in a folder that isn't there", ["--json", "no-such-folder/r.json", "--", "nginx"], /folder doesn't exist/],
  ["an unknown ready-made app", ["--app", "../package"], /no ready-made app/],
  ["a ready-made app with its own test", ["--app", "redis", "--test", "true"], /leave out --test/],
]))
  test(`refuses ${name}, and says why`, () => {
    const { code, err } = cli(args);
    assert.equal(code, 1);
    assert.match(err, says);
    assert.doesNotMatch(err, /at .*\.js:\d+/);
  });

test("says so when Docker isn't there", () => {
  const { code, err } = cli(["--", "nginx"], { PATH: "/nowhere", Path: "/nowhere" });
  assert.equal(code, 1);
  assert.match(err, /Docker isn't installed/);
});

test("--help and --version", () => {
  assert.match(cli(["--help"]).out, /redis/);
  assert.equal(cli(["--version"]).out.trim(), JSON.parse(readFileSync(`${root}package.json`, "utf8")).version);
});

test("sizes read well", () => assert.deepEqual([512, 1023, 1024, 1536, 1300, 4096].map(size), ["512 MB", "1023 MB", "1 GB", "1.5 GB", "1.27 GB", "4 GB"]));

test("the label keeps its shape with a very long name", () => {
  const facts = {
    image: "registry.example.com/team/a-very-long-name/that-goes-on:2026-12-29",
    from: 1024,
    peak: 0,
    baseline: [1],
    repeat: 3,
    margin: 25,
    tries: [],
    lowest: 1024,
    breaks: null,
    suggested: 1024,
    check: null,
  };
  const lines = label(facts).split("\n");
  assert.equal(new Set(lines.map((line) => line.length)).size, 1);
  assert.match(lines.join("\n"), /no saving found/);
});

test("every ready-made app has a recorded result that adds up", () => {
  const apps = readdirSync(`${root}apps`).filter((file) => file.endsWith(".json"));
  assert.deepEqual(readdirSync(`${root}results`).sort(), apps.sort());
  for (const file of apps) {
    const recipe = JSON.parse(readFileSync(`${root}apps/${file}`, "utf8"));
    const result = JSON.parse(readFileSync(`${root}results/${file}`, "utf8"));
    assert.ok(recipe.args.includes(result.image), `${file}: measured another image than the recipe uses`);
    assert.match(result.image, /@sha256:/);
    const passes = result.tries.filter((/** @type {any} */ t) => t.limit === result.lowest);
    assert.ok(passes.length >= 3 && passes.every((/** @type {any} */ t) => t.outcome === "ok"), `${file}: not three passes`);
    assert.ok(!result.breaks || result.breaks.limit < result.lowest);
    assert.equal(result.suggested, Math.ceil(result.lowest * 1.25));
    assert.equal(result.check.outcome, "ok");
  }
});

test("the README shows the recorded numbers", () => {
  const readme = readFileSync(`${root}README.md`, "utf8").replaceAll("\u00a0", " ");
  for (const file of readdirSync(`${root}results`)) {
    const { title, app, peak, breaks, lowest, suggested } = JSON.parse(readFileSync(`${root}results/${file}`, "utf8"));
    const row = readme.split("\n").find((line) => line.startsWith(`| **${title}**`)) ?? "";
    for (const part of [size(peak), `${size(breaks.limit)}, ${words[/** @type {import("../src/search.js").Outcome} */ (breaks.outcome)]}`, size(lowest), `**${size(suggested)}**`])
      assert.ok(row.includes(part), `${title}: ${part} is not in its row`);
    assert.ok(readme.includes(`\`--app ${app}\``), `--app ${app} is not in the README`);
  }
});
