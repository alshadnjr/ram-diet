#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { machine, Problem, prepare, removeAll, runOnce } from "./docker.js";
import { label, size, words } from "./label.js";
import { FLOOR, search } from "./search.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const appsFolder = fileURLToPath(new URL("../apps/", import.meta.url));

const help = `RAM Diet finds how little memory a Docker app needs, by giving it less until it breaks.

  ram-diet [options] -- <what you would write after "docker run">

  ram-diet --from 1g --test "npm run test:api" -- -p 3000:3000 my-app
  ram-diet --from 512m -- my-app npm test        (no --test: the container runs to its end)
  ram-diet --app redis                           (one of the apps we measured)

Options
  --test <command>    tests the running app. Exit code 0 means it works.
                      $CONTAINER holds the container's name.
  --ready <command>   succeeds once the app is ready to be tested.
                      Left out: the image's own health check, or else 3 seconds.
  --from <size>       the limit you use today, such as 512m or 2g (default 1g)
  --margin <percent>  added on top of the lowest limit that works (default 25)
  --slow <times>      this many times slower than normal counts as broken (default 2)
  --repeat <times>    passes in a row needed for the answer (default 3)
  --timeout <seconds> longest time one normal test may take (default 600)
  --json <file>       save every try to a file
  --app <name>        measure a ready-made app: APPS
  --help, --version

It only touches containers it creates itself, and removes them afterwards.
Point it at a test copy: volumes and databases you connect are really used.`;

/** @param {string} text @param {string} option */
export function megabytes(text, option) {
  const [, number, unit] = /^(\d+(?:\.\d+)?)(m|g)(?:i?b)?$/i.exec(text.trim()) ?? [];
  const mb = Number(number) * (unit?.toLowerCase() === "g" ? 1024 : 1);
  if (!unit || !Number.isInteger(mb) || mb < FLOOR) throw new Problem(`${option} ${text}: write a size such as 512m or 2g. Docker's minimum is ${FLOOR}m.`);
  return mb;
}

/** @param {string} text @param {string} option @param {number} least */
function numberOf(text, option, least) {
  const number = Number(text);
  if (text.trim() === "" || !Number.isFinite(number) || number < least) throw new Problem(`${option} ${text}: write a number, ${least} or more.`);
  return number;
}

/** These would fight with what RAM Diet does itself. @param {string[]} args */
function checkDockerArgs(args) {
  if (args.length === 0) throw new Problem('Which app? Put what you would write after "docker run" at the end, after --\nFor example: ram-diet --test "curl -f localhost:8080" -- -p 8080:80 nginx');
  // shortcut: this looks at every word, so an app whose own command uses one of these must set it another way. Parse docker's flags properly if anyone hits that.
  const taken = args.find((arg) => /^(--name|--memory|--memory-swap|--memory-reservation|--detach|--rm|--restart|--interactive|--tty|-m|-d|-it|-ti|-i|-t)(=|$)/.test(arg));
  if (taken) throw new Problem(`Leave out ${taken}. RAM Diet sets the container's name, memory and clean-up itself.`);
}

const appNames = () =>
  readdirSync(appsFolder)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -5));

/** @param {string} name @returns {{ title: string, from: string, args: string[], ready?: string, test: string }} */
function readyMade(name) {
  if (!appNames().includes(name)) throw new Problem(`There is no ready-made app called ${name}. Choose one of: ${appNames().join(", ")}`);
  return JSON.parse(readFileSync(`${appsFolder}${name}.json`, "utf8"));
}

async function main() {
  const { values, positionals } = parse();
  if (values.help) return console.log(help.replace("APPS", appNames().join(", ").replace(/(.{40,50}), /g, `$1,\n${" ".repeat(22)}`)));
  if (values.version) return console.log(JSON.parse(readFileSync(`${root}package.json`, "utf8")).version);

  const made = values.app ? readyMade(values.app) : null;
  if (made && (positionals.length || values.test || values.ready)) throw new Problem("--app brings its own container and test, so leave out --test, --ready and everything after --");
  const args = made?.args ?? positionals;
  checkDockerArgs(args);
  const from = megabytes(values.from ?? made?.from ?? "1g", "--from");
  const margin = numberOf(values.margin, "--margin", 0);
  const slow = numberOf(values.slow, "--slow", 1.1);
  const repeat = Math.round(numberOf(values.repeat, "--repeat", 1));
  const timeout = numberOf(values.timeout, "--timeout", 1);
  const app = { args, test: made?.test ?? values.test ?? null, ready: made?.ready ?? values.ready ?? null, cwd: process.cwd(), env: { RAM_DIET: root } };

  const computer = machine();
  if (from > computer.memory) throw new Problem(`--from ${size(from)} is more than this machine has for Docker (${size(computer.memory)}).`);
  if (!computer.swapLimit) console.error("Note: Docker here can't switch off swap, so the app may seem to need less memory than it does.");

  const { image, digest, health } = prepare(app, from);
  if (app.test && !app.ready && !health) console.error("Note: no --ready command and no health check in the image, so the test starts after 3 seconds.");
  console.log(`\nRAM Diet: ${image}\n\nFirst, ${size(from)}, to see what normal looks like.`);

  /** @param {import("./search.js").Try} t */
  const show = (t) => console.log(`${size(t.limit).padStart(9)}  ${t.outcome === "ok" ? "✓" : "✗"} ${words[t.outcome].padEnd(21)}${t.seconds === null ? "" : `${t.seconds.toFixed(1)} s`}`);

  const baseline = [];
  let peak = 0;
  for (let n = 0; n < 3; n++) {
    const normal = await runOnce(app, from, { start: 180, test: timeout, slowAfter: Number.POSITIVE_INFINITY }, health);
    show(normal);
    if (normal.outcome !== "ok") throw new Problem(`The app has to pass its test with ${size(from)} before memory can be taken away.\n${normal.detail}`);
    peak = Math.max(peak, normal.peak);
    baseline.push(normal);
  }
  const usual = Math.max(...baseline.map((t) => t.seconds ?? 0));
  const usualStart = Math.max(...baseline.map((t) => t.startSeconds ?? 0));
  // Half a second extra, because very short tests jump around by themselves.
  const slowAfter = usual * slow + 0.5;
  const patience = { start: usualStart * slow + 10, test: slowAfter * 2 + 5, slowAfter };

  console.log("\nNow less and less.");
  const strip = (/** @type {Awaited<ReturnType<typeof runOnce>>} */ { peak: _, ...rest }) => rest;
  const found = await search({ from, repeat, margin }, async (limit) => {
    const result = strip(await runOnce(app, limit, patience, health));
    show(result);
    return result;
  });
  const facts = { image, from, peak, baseline: usual ? baseline.map((t) => t.seconds ?? 0) : [], repeat, margin, ...found };
  console.log(`\n${label(facts)}`);
  if (found.breaks) console.log(`\nAt ${size(found.breaks.limit)}: ${found.breaks.detail}`);
  if (found.check && found.check.outcome !== "ok") console.log(`\nCareful: the last check at ${size(found.suggested)} did not pass (${words[found.check.outcome]}). Use a bigger --margin.`);
  console.log("\nThis is only as good as your test. If real use is heavier than the test, the app needs more.");

  if (values.json) {
    const record = {
      ...(made ? { app: values.app, title: made.title } : {}),
      image,
      digest,
      date: new Date().toISOString(),
      machine: { ...computer, cpu: cpus()[0]?.model ?? "unknown" },
      options: { from, margin, slow, repeat },
      baseline: baseline.map(strip),
      peak,
      slowAfter: Number(slowAfter.toFixed(3)),
      ...found,
    };
    writeFileSync(values.json, `${JSON.stringify(record, (key, value) => (/econds$/.test(key) && typeof value === "number" ? Number(value.toFixed(3)) : value), 2)}\n`);
  }
  if (found.check && found.check.outcome !== "ok") process.exitCode = 1;
}

function parse() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        test: { type: "string" },
        ready: { type: "string" },
        from: { type: "string" },
        margin: { type: "string", default: "25" },
        slow: { type: "string", default: "2" },
        repeat: { type: "string", default: "3" },
        timeout: { type: "string", default: "600" },
        json: { type: "string" },
        app: { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new Problem(`${/** @type {Error} */ (error).message}\nRun ram-diet --help to see the options.`);
  }
}

for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) {
  process.on(signal, () => {
    console.error("\nStopping, and removing the test container.");
    removeAll();
    process.exit(130);
  });
}

try {
  await main();
} catch (error) {
  removeAll();
  if (!(error instanceof Problem)) throw error;
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}
