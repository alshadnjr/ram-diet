import type { Outcome, Try } from "../../src/search.js";

/** One recorded measurement, exactly as `ram-diet --json` wrote it. */
export type Record_ = {
  app: string;
  title: string;
  image: string;
  date: string;
  machine: { cpus: number; docker: string; system: string };
  options: { from: number; margin: number; slow: number; repeat: number };
  baseline: Try[];
  peak: number;
  tries: Try[];
  lowest: number;
  breaks: Try | null;
  suggested: number;
  check: Try | null;
};
export type Stop = { limit: number; outcome: Outcome; seconds: number | null; detail: string; runs: number };
export type App = Record_ & { what: string; colour: string; stops: Stop[] };

const COLOUR: Record<string, string> = {
  redis: "#1d4e89",
  postgres: "#2f6b47",
  nginx: "#6d3b73",
  mongo: "#8a5a1c",
  mariadb: "#1b7278",
  memcached: "#7c5a2b",
  rabbitmq: "#3f4a99",
  prometheus: "#7a3550",
  grafana: "#2c6e63",
  gitea: "#4d6b1f",
  n8n: "#5b3f8f",
  elasticsearch: "#1f5f8b",
};
const ORDER = Object.keys(COLOUR);

const records = import.meta.glob<Record_>("../../results/*.json", { eager: true, import: "default" });
const recipes = import.meta.glob<{ what: string }>("../../apps/*.json", { eager: true, import: "default" });

/** Every limit that was tried, from most to least memory. A limit tried more than once shows its worst run. */
function stopsOf(record: Record_): Stop[] {
  const stops = new Map<number, Stop>();
  for (const { limit, outcome, seconds, detail } of [...record.baseline, ...record.tries]) {
    const old = stops.get(limit);
    if (old?.outcome !== undefined && (outcome === "ok" || old.outcome !== "ok")) old.runs++;
    else stops.set(limit, { limit, outcome, seconds, detail, runs: (old?.runs ?? 0) + 1 });
  }
  return [...stops.values()].sort((a, b) => b.limit - a.limit);
}

export const apps: App[] = Object.values(records)
  .map((record) => ({ ...record, what: recipes[`../../apps/${record.app}.json`]?.what ?? "", colour: COLOUR[record.app] ?? "#1d4e89", stops: stopsOf(record) }))
  .sort((a, b) => ORDER.indexOf(a.app) - ORDER.indexOf(b.app));

/** Where a limit sits between the most memory (0) and Docker's minimum of 6 MB (1). Every halving is the same step. */
export const depth = (app: App, limit: number) => Math.log(app.options.from / limit) / Math.log(app.options.from / 6);

/** Docker's words for the person. The app's own error output stays out of the headline. */
export const plain = (stop: Stop): string =>
  ({
    ok: "",
    killed: stop.detail,
    crashed: "the app stopped by itself",
    failed: "the app gave wrong answers, or none",
    slow: "it took more than twice as long as normal",
    unready: "the app didn't start in time",
  })[stop.outcome];
