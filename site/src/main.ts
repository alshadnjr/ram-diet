import { size, words } from "../../src/label.js";
import { Can } from "./can.ts";
import { type App, apps, depth, plain, type Stop } from "./data.ts";
import { $, copy, make } from "./dom.ts";
import { type Command, menu } from "./menu.ts";
import { calm, goTo, motion } from "./motion.ts";

const root = document.documentElement;
const slider = $<HTMLInputElement>("memory");
const OK = "M2.5 8.5 6.3 12.2 13.5 4.2";
const BAD = "M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5";
let app = apps[0]!;
let playing: AbortController | null = null;

function startCan() {
  try {
    return new Can($<HTMLCanvasElement>("can"), $("tin-stage"), calm);
  } catch {
    // No WebGL: a drawn tin takes its place.
    $("tin-stage").classList.add("drawn");
    return null;
  }
}
const can = startCan();

/** Shows one recorded limit everywhere: tin, slider and label. */
function show(stop: Stop) {
  const ok = stop.outcome === "ok";
  slider.value = String(app.stops.indexOf(stop));
  slider.setAttribute("aria-valuetext", `${size(stop.limit)}, ${words[stop.outcome]}`);
  slider.style.setProperty("--at", String(app.stops.indexOf(stop) / (app.stops.length - 1)));
  $("now-size").textContent = size(stop.limit);
  $("verdict").dataset.ok = String(ok);
  $("verdict-mark").setAttribute("d", ok ? OK : BAD);
  $("verdict-word").textContent = ok ? "Works" : "Breaks";
  $("verdict-why").textContent = ok ? "" : plain(stop);
  $("short-answer").textContent = `${size(stop.limit)}: ${words[stop.outcome]}`;
  $("fact-time").textContent = ok && stop.seconds !== null ? `${stop.seconds.toFixed(1)} s` : "Didn't finish";
  if (stop.outcome === "slow" && stop.seconds !== null) $("fact-time").textContent = `${stop.seconds.toFixed(1)} s`;
  root.dataset.state = ok ? "ok" : "broken";
  can?.label(app.title, size(stop.limit), app.colour);
  can?.set(depth(app, stop.limit), !ok);
  $("tin-stage").style.setProperty("--squeeze", String(depth(app, stop.limit)));
  $("tin-stage").dataset.name = app.title;
}

function choose(next: App) {
  playing?.abort();
  app = next;
  root.style.setProperty("--tin", app.colour);
  for (const button of $("apps").children) button.setAttribute("aria-pressed", String(button.textContent === app.title));
  slider.max = String(app.stops.length - 1);
  $("end-most").textContent = size(app.options.from);
  $("end-least").textContent = size(app.stops.at(-1)!.limit);
  $("label-app").textContent = app.image.split("@")[0]!;
  $("label-test").textContent = `Test: ${app.what}`;
  $("fact-peak").textContent = size(app.peak);
  $("fact-breaks").textContent = app.breaks ? size(app.breaks.limit) : "Never, in this test";
  $("fact-lowest").textContent = size(app.lowest);
  $("fact-suggested").textContent = size(app.suggested);
  show(app.stops[0]!);
  chart();
}

/** Plays the recorded search again, in the order the tool did it. */
async function play() {
  playing?.abort();
  const mine = new AbortController();
  playing = mine;
  $("find").querySelector("span")!.textContent = "Squeezing…";
  const pause = (ms: number) =>
    new Promise<void>((done) => {
      setTimeout(done, ms);
      mine.signal.addEventListener("abort", () => done(), { once: true });
    });
  const limits = [app.options.from, ...app.tries.map((t) => t.limit).filter((limit, i, all) => limit !== all[i - 1])];
  for (const limit of limits) {
    show(app.stops.find((stop) => stop.limit === limit)!);
    await pause(950);
    if (mine.signal.aborted) break;
  }
  if (playing !== mine) return;
  playing = null;
  $("find").querySelector("span")!.textContent = "Find its limit";
}

function squeeze(next: App) {
  choose(next);
  goTo("try");
  void play();
}

/** Dots on a scale where every halving of memory is the same step. */
function chart() {
  $("chart-app").textContent = app.title;
  const all = [...app.baseline, ...app.tries];
  const plot = $("plot");
  const y = (limit: number) => `${depth(app, limit) * 100}%`;
  const lines = [app.options.from, Math.round(Math.sqrt(app.options.from * 6)), 6].map((limit) => {
    const line = make("div", "", { class: "grid" });
    line.append(make("span", size(limit)));
    line.style.top = y(limit);
    return line;
  });
  const limitLine = make("div", "", { class: "limit" });
  $("chart-limit").textContent = `suggested: ${size(app.suggested)}`;
  limitLine.style.top = y(app.suggested);
  plot.replaceChildren(
    ...lines,
    limitLine,
    ...all.map((t, i) => {
      const ok = t.outcome === "ok";
      const dot = make("div", ok ? "✓" : "✕", {
        class: `dot ${ok ? "ok" : "bad"}`,
        "data-tip": `Try ${i + 1}: ${size(t.limit)}, ${words[t.outcome]}${t.seconds === null ? "" : `, ${t.seconds.toFixed(1)} s`}`,
      });
      dot.style.left = `${((i + 0.5) / all.length) * 100}%`;
      dot.style.top = y(t.limit);
      if (i >= all.length / 2) dot.classList.add("late");
      return dot;
    }),
  );
  $("tries")
    .querySelector("tbody")!
    .replaceChildren(
      ...all.map((t, i) => {
        const row = make("tr");
        row.append(make("td", String(i + 1)), make("td", size(t.limit)), make("td", words[t.outcome]), make("td", t.seconds === null ? "" : `${t.seconds.toFixed(1)} s`));
        return row;
      }),
    );
  story(progress);
}

/** The scroll puts the tries on the chart one by one. */
let progress = calm ? 1 : 0;
function story(p: number) {
  progress = p;
  const dots = $("plot").querySelectorAll<HTMLElement>(".dot");
  const base = app.baseline.length;
  // First third: the normal runs. Middle: the search. Last: the three passes and the margin.
  const proof = dots.length - app.options.repeat;
  const upTo = p < 0.3 ? (p / 0.22) * base : p < 0.68 ? base + ((p - 0.3) / 0.36) * (proof - base) : proof + ((p - 0.68) / 0.2) * (dots.length - proof);
  dots.forEach((dot, i) => {
    dot.classList.toggle("in", calm || i < Math.max(1, upTo));
  });
  $("plot").classList.toggle("done", calm || p > 0.88);
}

const orders: [string, (a: App, b: App) => number][] = [
  ["Smallest first", (a, b) => a.suggested - b.suggested || a.lowest - b.lowest],
  ["Largest first", (a, b) => b.suggested - a.suggested || b.lowest - a.lowest],
  ["A to Z", (a, b) => a.title.localeCompare(b.title)],
];
function board(order: number) {
  [...$("sort").children].forEach((chip, i) => {
    chip.setAttribute("aria-pressed", String(i === order));
  });
  const most = Math.max(...apps.map((a) => a.suggested));
  const draw = () =>
    $("rows").replaceChildren(
      ...[...apps].sort(orders[order]![1]).map((a) => {
        const row = make("tr");
        const name = make("th", "", { scope: "row" });
        const button = make("button", a.title, { type: "button" });
        button.addEventListener("click", () => {
          squeeze(a);
        });
        name.append(button);
        const last = make("td", "", { "data-head": "Suggested", class: "sum" });
        const bar = make("i", "", { "aria-hidden": "true" });
        bar.style.setProperty("--size", String(a.suggested / most));
        last.append(make("b", size(a.suggested)), bar);
        row.append(
          name,
          make("td", a.what, { "data-head": "The test" }),
          make("td", size(a.peak), { "data-head": "Seen using" }),
          make("td", a.breaks ? size(a.breaks.limit) : "Never", { "data-head": "Breaks at" }),
          make("td", a.breaks ? words[a.breaks.outcome] : "passes at the minimum", { "data-head": "How" }),
          last,
        );
        // The browser moves each row to its new place by itself, where it can.
        row.style.setProperty("view-transition-name", `row-${a.app}`);
        return row;
      }),
    );
  if (!calm && document.startViewTransition && $("rows").childElementCount) document.startViewTransition(draw);
  else draw();
}

/** Wraps text so a shell takes it as it is. */
const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
function command() {
  const value = (id: string) => $<HTMLInputElement>(id).value.trim();
  const good = /^\d+(\.\d+)?[mg]b?$/i.test(value("from"));
  $("from-wrong").textContent = good ? "" : "Write a size such as 512m or 2g.";
  $("from").setAttribute("aria-invalid", String(!good));
  const test = value("test");
  $("command").textContent = `npx github:alshadnjr/ram-diet --from ${good ? value("from") : "1g"}${test ? ` --test ${quoted(test)}` : ""} -- ${value("run") || "my-app"}`;
}

function setTheme(theme: string) {
  root.dataset.theme = theme;
  $("theme-name").textContent = theme === "dark" ? "Light" : "Dark";
  try {
    localStorage.setItem("theme", theme);
  } catch {} // Private windows can refuse. The theme still changes for now.
}
const otherTheme = () => setTheme(root.dataset.theme === "dark" ? "light" : "dark");

for (const a of apps) {
  const chip = make("button", a.title, { type: "button" });
  chip.addEventListener("click", () => choose(a));
  $("apps").append(chip);
}
orders.forEach(([name], i) => {
  const chip = make("button", name, { type: "button" });
  chip.addEventListener("click", () => board(i));
  $("sort").append(chip);
});
slider.addEventListener("input", () => {
  playing?.abort();
  show(app.stops[Number(slider.value)]!);
});
$("find").addEventListener("click", play);
$("build").addEventListener("input", command);
$("build").addEventListener("submit", (event) => event.preventDefault());
$("copy").addEventListener("click", () => copy($("command").textContent ?? ""));
$("theme").addEventListener("click", otherTheme);
$("theme-name").textContent = root.dataset.theme === "dark" ? "Light" : "Dark";

$("board-count").textContent = apps.length === 12 ? "Twelve" : String(apps.length);
const { machine, date } = apps[0]!;
$("board-note").textContent =
  `Measured on ${new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}, with ${machine.cpus} processors, ${machine.system} and Docker ${machine.docker}. These numbers fit our tests, not your app. Copy the method, not the number.`;

const heavy = apps.find((a) => a.app === "elasticsearch")!;
$("es-seen").textContent = size(heavy.peak);
$("es-needs").textContent = size(heavy.lowest);

choose(app);
board(0);
command();
if (can) {
  // The tin is printed with the page's own typeface, which may arrive a moment later.
  void document.fonts.load("900 40px 'Libre Franklin Variable'").then(() => show(app.stops[Number(slider.value)]!));
  new IntersectionObserver(([entry]) => {
    can.visible = entry!.isIntersecting;
    if (can.visible) can.wake();
  }).observe($("tin-stage"));
}

const commands = (): Command[] => [
  ["Find the limit", () => squeeze(app)],
  ...apps.map((a): Command => [`Squeeze ${a.title}`, () => squeeze(a)]),
  ["How it works", () => goTo("how")],
  ["Scoreboard", () => goTo("board")],
  ["Use it on your app", () => goTo("yours")],
  ["Copy the command", () => void copy($("command").textContent ?? "")],
  ["Switch between light and dark", otherTheme],
  ["Open the code on GitHub", () => location.assign("https://github.com/alshadnjr/ram-diet")],
];
menu(commands);
void motion(story);
