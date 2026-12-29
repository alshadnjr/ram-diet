// Runs the app once with a given memory limit and says what happened.
// Every container is created here, and removed again by its id. Nothing else is touched.
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * @typedef {import("./search.js").Try} Try
 * @typedef {{ args: string[], test: string | null, ready: string | null, cwd: string, env: Record<string, string> }} App
 * @typedef {{ start: number, test: number, slowAfter: number }} Patience seconds to wait for the app to start, for the test to end, and when a pass counts as too slow
 */

/** @type {Set<string>} */
const live = new Set();
/** Stops each command of the person that is still running. @type {Set<() => void>} */
const running = new Set();
let count = 0;

/** A problem the person can fix. It is shown without a stack trace. */
export class Problem extends Error {}

/** @param {string[]} args */
export function docker(args) {
  const done = spawnSync("docker", args, { encoding: "utf8", maxBuffer: 1e8 });
  if (done.error) throw new Problem("Docker isn't installed, or isn't on your PATH. Get it at https://docs.docker.com/get-docker/");
  return { ok: done.status === 0, out: done.stdout.trim(), err: done.stderr.trim() };
}

/** What this machine is, for the record. Stops early if Docker can't limit memory. */
export function machine() {
  const { ok, out, err } = docker(["info", "--format", "{{json .}}"]);
  if (!ok) throw new Problem(`Docker isn't running.\n${err}`);
  const info = JSON.parse(out);
  if (info.ServerErrors?.length) throw new Problem(`Docker isn't running.\n${info.ServerErrors.join("\n")}`);
  if (!info.MemoryLimit) throw new Problem("Docker on this machine can't limit memory, so there is nothing to test.");
  return {
    docker: info.ServerVersion,
    system: info.OperatingSystem,
    cpus: info.NCPU,
    arch: info.Architecture,
    cgroup: Number(info.CgroupVersion),
    memory: Math.floor(info.MemTotal / 2 ** 20),
    swapLimit: Boolean(info.SwapLimit),
  };
}

/** @param {string} id */
function remove(id) {
  docker(["rm", "--force", "--volumes", id]);
  live.delete(id);
}

export function removeAll() {
  for (const stop of running) stop();
  for (const id of live) remove(id);
}

/** @param {App} app @param {number} limit @returns the container's id */
function create(app, limit) {
  // Swap is set to the same number, which means "no swap". Otherwise the app would spill to disk and seem fine.
  const made = docker(["create", "--name", `ram-diet-${process.pid}-${++count}`, "--memory", `${limit}m`, "--memory-swap", `${limit}m`, ...app.args]);
  if (/unknown (shorthand )?flag: ('d'|--detach)/.test(made.err)) throw new Problem("Leave out -d (--detach). RAM Diet already runs the app in the background.");
  if (!made.ok) throw new Problem(`Docker couldn't create the container:\n${made.err}`);
  const id = made.out.split("\n").at(-1) ?? "";
  live.add(id);
  return id;
}

/** Downloads the image if needed, so the first run isn't timed with a download in it. @param {App} app @param {number} limit */
export function prepare(app, limit) {
  const id = create(app, limit);
  const info = JSON.parse(docker(["inspect", id]).out)[0];
  const image = JSON.parse(docker(["image", "inspect", info.Image]).out)[0];
  remove(id);
  // Docker has read the person's options by now, so nothing has to be guessed from their text.
  const { Memory, MemorySwap, AutoRemove, RestartPolicy } = info.HostConfig;
  if (Memory !== limit * 2 ** 20 || MemorySwap !== Memory)
    throw new Problem("Leave out --memory (-m) and --memory-swap. RAM Diet sets those itself. Use --from for the memory you give the app today.");
  if (AutoRemove) throw new Problem("Leave out --rm. RAM Diet has to look at the container after it stops, and then removes it.");
  if (RestartPolicy.Name && RestartPolicy.Name !== "no") throw new Problem("Leave out --restart. A restarted app would hide the moment it broke.");
  return {
    image: info.Config.Image,
    digest: image.RepoDigests?.[0]?.split("@")[1] ?? info.Image,
    health: Boolean(info.Config.Healthcheck?.Test?.length && info.Config.Healthcheck.Test[0] !== "NONE"),
  };
}

/** @param {string} name @returns {{ Running: boolean, OOMKilled: boolean, ExitCode: number, Error: string, Health?: { Status: string } }} */
const stateOf = (name) => JSON.parse(docker(["inspect", "--format", "{{json .State}}", name]).out);

/** @param {string} name */
function lastWords(name) {
  const { out, err } = docker(["logs", "--tail", "5", name]);
  return `${out}\n${err}`.trim().slice(-600);
}

/**
 * Runs a shell command, and stops it and everything it started when time is up or `signal` fires.
 * @param {string} command @param {{ cwd: string, env: Record<string, string | undefined>, seconds: number, signal?: AbortSignal }} options
 * @returns {Promise<{ code: number | null, timedOut: boolean, output: string }>}
 */
export function shell(command, { cwd, env, seconds, signal }) {
  return new Promise((resolve) => {
    const windows = process.platform === "win32";
    const child = spawn(command, { shell: true, cwd, env, detached: !windows, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let timedOut = false;
    const keep = (/** @type {Buffer} */ data) => {
      output = (output + data).slice(-4000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const kill = (/** @type {NodeJS.Signals} */ how) => {
      if (!child.pid) return;
      if (windows) return spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
      try {
        process.kill(-child.pid, how);
      } catch {} // it ended by itself
    };
    /** @type {NodeJS.Timeout[]} */
    const timers = [];
    const stop = () => {
      kill("SIGTERM");
      timers.push(setTimeout(() => kill("SIGKILL"), 3000));
    };
    timers.push(
      setTimeout(() => {
        timedOut = true;
        stop();
      }, seconds * 1000),
    );
    signal?.addEventListener("abort", stop, { once: true });
    running.add(stop);
    child.on("error", (error) => keep(Buffer.from(String(error))));
    child.on("close", (code) => {
      for (const timer of timers) clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      running.delete(stop);
      resolve({ code, timedOut, output: output.trim() });
    });
  });
}

/** Notes the most memory Docker reports while the app runs. It looks about once a second, so short peaks are missed. @param {string} name */
function watchMemory(name) {
  let most = 0;
  const child = spawn("docker", ["stats", "--format", "{{.MemUsage}}", name], { stdio: ["ignore", "pipe", "ignore"] });
  child.on("error", () => {});
  child.stdout.on("data", (data) => {
    for (const [, number, unit] of String(data).matchAll(/([\d.]+)([KMG]?i?B) \//g)) {
      const size = Number(number) * ({ B: 2 ** -20, KiB: 2 ** -10, MiB: 1, GiB: 1024 }[unit ?? ""] ?? 0);
      if (size > most) most = size;
    }
  });
  return () => {
    child.kill();
    return Math.round(most);
  };
}

/**
 * One try. Without a test command the app is a job: it has to finish by itself, without an error.
 * @param {App} app @param {number} limit @param {Patience} patience @param {boolean} health the image has its own health check
 * @returns {Promise<Try & { peak: number }>}
 */
export async function runOnce(app, limit, patience, health) {
  const id = create(app, limit);
  const env = { ...process.env, ...app.env, CONTAINER: id };
  const stopWatching = watchMemory(id);
  const began = performance.now();
  /** @type {number | null} */
  let startSeconds = null;
  /** @type {number | null} */
  let seconds = null;
  /** @param {Try["outcome"]} outcome @param {string} detail */
  const answer = (outcome, detail) => ({ limit, outcome, seconds, startSeconds, detail, peak: stopWatching() });
  /** The app stopped, or part of it was killed. @param {ReturnType<typeof stateOf>} state */
  const death = (state) => {
    if (state.OOMKilled) return answer("killed", state.Running ? "Linux killed part of the app, because it needed more memory" : "Linux killed the app, because it needed more memory");
    return answer("crashed", `the app stopped with code ${state.ExitCode}\n${lastWords(id)}`.trim());
  };

  try {
    const started = docker(["start", id]);
    if (!started.ok) {
      const memory = /OOM|memory limit too low|cannot allocate memory/i.test(started.err);
      return answer(memory ? "killed" : "crashed", memory ? "there wasn't enough memory to start the app at all" : started.err);
    }

    if (app.test === null) {
      const done = await shell(`docker wait ${id}`, { cwd: app.cwd, env, seconds: patience.test });
      seconds = (performance.now() - began) / 1000;
      const state = stateOf(id);
      if (done.timedOut) return state.OOMKilled ? death(state) : answer("slow", "it was still running when time ran out");
      if (state.OOMKilled || state.ExitCode !== 0) return death(state);
    } else {
      for (let ready = false; !ready; ) {
        const state = stateOf(id);
        if (!state.Running || state.OOMKilled) return death(state);
        if (app.ready) ready = (await shell(app.ready, { cwd: app.cwd, env, seconds: 10 })).code === 0;
        else if (health) ready = state.Health?.Status === "healthy";
        else ready = performance.now() - began > 3000;
        if (ready) break;
        if ((performance.now() - began) / 1000 > patience.start) return answer("unready", `it wasn't ready after ${Math.round(patience.start)} seconds\n${lastWords(id)}`.trim());
        await sleep(200);
      }
      startSeconds = (performance.now() - began) / 1000;

      // If the app dies, a test can hang for minutes waiting for it. Give it 2 seconds, then stop it.
      const died = new AbortController();
      const waiting = spawn("docker", ["wait", id], { stdio: "ignore" });
      waiting.on("error", () => {});
      waiting.on("exit", (code) => code === 0 && setTimeout(() => died.abort(), 2000).unref());
      const testBegan = performance.now();
      const test = await shell(app.test, { cwd: app.cwd, env, seconds: patience.test, signal: died.signal });
      seconds = (performance.now() - testBegan) / 1000;
      waiting.removeAllListeners("exit");
      waiting.kill();
      const state = stateOf(id);
      if (state.OOMKilled || !state.Running) return death(state);
      if (test.timedOut) return answer("slow", "the test was still running when time ran out");
      if (test.code !== 0) return answer("failed", `the test failed with code ${test.code}\n${test.output.slice(-600)}`.trim());
    }
    if (seconds > patience.slowAfter) return answer("slow", `it passed, but took ${seconds.toFixed(1)} seconds`);
    return answer("ok", "");
  } finally {
    stopWatching();
    remove(id);
  }
}
