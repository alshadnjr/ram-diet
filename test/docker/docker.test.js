// These need Docker. They use a tiny shell "app" whose memory need is known, so the answers can be checked.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const cliFile = fileURLToPath(new URL("../../src/cli.js", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "ram-diet-"));
const image = "redis:7.4.12-alpine";
let count = 0;
const all = () => spawnSync("docker", ["ps", "--all", "--quiet", "--no-trunc"], { encoding: "utf8" }).stdout.split("\n").sort().join();
const before = all();

/** @param {string[]} args */
const diet = (args) =>
  /** @type {Promise<{ code: number | null, text: string, result: any }>} */ (
    new Promise((resolve) => {
      const file = join(folder, `${++count}.json`);
      const child = spawn(process.execPath, [cliFile, "--json", file, ...args]);
      let text = "";
      child.stdout.on("data", (d) => (text += d));
      child.stderr.on("data", (d) => (text += d));
      child.on("close", (code) => {
        let result = null;
        try {
          result = JSON.parse(readFileSync(file, "utf8"));
        } catch {} // a refused run writes nothing
        resolve({ code, text, result });
      });
    })
  );
/** Holds this many MB in memory for a moment. @param {number} mb */
const eat = (mb) => `head -c ${mb * 1048576} /dev/zero | tail -c ${mb * 1048576} | wc -c`;

after(() => assert.equal(all(), before, "a container was left behind, or one that isn't ours is gone"));

test("a job that holds 40 MB breaks just around there", async () => {
  const { code, text, result } = await diet(["--from", "256m", "--", image, "sh", "-c", eat(40)]);
  assert.equal(code, 0, text);
  assert.equal(result.breaks.outcome, "killed");
  assert.ok(result.breaks.limit >= 38 && result.lowest <= 60, `${result.breaks.limit} to ${result.lowest}`);
  assert.equal(result.check.outcome, "ok");
  assert.match(text, /SUGGESTED LIMIT/);
});

test("a killed helper counts, even when the app itself survives and the test passes", async () => {
  const { text, result } = await diet(["--from", "128m", "--repeat", "1", "--ready", "true", "--test", "sleep 1.5", "--", image, "sh", "-c", `(${eat(30)}); sleep 60`]);
  assert.equal(result?.breaks.outcome, "killed", text);
  // Some machines (cgroup 2) kill the whole container at once, others only the helper.
  assert.match(result.breaks.detail, /^Linux killed/);
  assert.ok(result.lowest >= 30);
});

test("wrong answers count as broken, without any crash", async () => {
  // This app reads its own limit and gives a wrong answer below 60 MB.
  const app = 'm=$(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes); [ "$m" -ge 62914560 ] && echo right > /answer; sleep 60';
  const { text, result } = await diet(["--from", "256m", "--repeat", "1", "--ready", "true", "--test", "sleep 0.5; docker exec $CONTAINER grep right /answer", "--", image, "sh", "-c", app]);
  assert.equal(result?.breaks.outcome, "failed", text);
  assert.ok(result.breaks.limit < 60 && result.lowest >= 60 && result.lowest <= 63);
});

test("too slow counts as broken, and a hanging app is stopped", async () => {
  const slow = 'm=$(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes); [ "$m" -ge 104857600 ] || sleep 300';
  const { text, result } = await diet(["--from", "128m", "--repeat", "1", "--", image, "sh", "-c", slow]);
  assert.equal(result?.breaks.outcome, "slow", text);
  assert.ok(result.lowest >= 100);
});

test("options for the app itself, such as -m, are left alone", async () => {
  const { code, text } = await diet(["--from", "64m", "--repeat", "1", "--", image, "sh", "-c", "test $1 = -m", "sh", "-m"]);
  assert.equal(code, 0, text);
});

for (const [name, args, says] of /** @type {[string, string[], RegExp][]} */ ([
  ["memory options", ["--", "-m", "100m", image], /Leave out --memory/],
  ["-d", ["--", "-dp", "8080:80", image], /Leave out -d/],
  ["--rm", ["--", "--rm", image], /Leave out --rm/],
  ["--restart", ["--", "--restart", "always", image], /Leave out --restart/],
  ["an image that doesn't exist", ["--", "ram-diet-no-such-image-here"], /couldn't create/],
  ["an app that fails with plenty of memory", ["--from", "64m", "--", image, "sh", "-c", "echo oh no; exit 3"], /has to pass its test with 64 MB[\s\S]*code 3[\s\S]*oh no/],
  ["more memory than there is", ["--from", "9000g", "--", image], /more than this machine has/],
]))
  test(`refuses ${name}, and says why`, async () => {
    const { code, text } = await diet(args);
    assert.equal(code, 1);
    assert.match(text, says);
  });

test("Ctrl C removes the container, and stops the test", { skip: process.platform === "win32" }, async () => {
  const child = spawn(process.execPath, [cliFile, "--from", "64m", "--ready", "true", "--test", "sleep 97.531", "--", image, "sleep", "100"]);
  const testing = () => spawnSync("pgrep", ["-f", "^sleep 97.531"], { encoding: "utf8" }).stdout.trim();
  await new Promise((done) => setTimeout(done, 3000));
  assert.ok(testing(), "the test had not started yet");
  child.kill("SIGINT");
  const code = await new Promise((done) => child.on("close", done));
  assert.equal(code, 130);
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(testing(), "", "the test is still running");
});
