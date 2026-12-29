import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The 3D tin only draws when something changes with reduced motion, which keeps these tests quick.
// The tests named "moving" run with every animation on.
test.beforeEach(({ page }, info) => page.emulateMedia({ reducedMotion: info.title.startsWith("moving") ? "no-preference" : "reduce" }));

const problems = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  problems.set(page, list);
  page.on("pageerror", (e) => list.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/WebGL|GL Driver/.test(m.text()) && list.push(m.text()));
  page.on("request", (r) => {
    if (!/^(http:\/\/localhost:4173\/|data:|blob:)/.test(r.url())) list.push(`outside request: ${r.url()}`);
  });
});
test.afterEach(({ page }) => expect(problems.get(page)).toEqual([]));

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();
const slider = (page: Page) => page.getByRole("slider", { name: "Take memory away" });
const open = async (page: Page) => {
  await page.goto("./");
  await expect(page.locator("#now-size")).not.toBeEmpty();
};

test("moving: find the limit, and end on the suggested one", async ({ page }) => {
  await open(page);
  await expect(page.locator("#now-size")).toHaveText("4 GB");
  await press(page, "Find its limit").click();
  await expect(page.locator("html")).toHaveAttribute("data-state", "broken");
  await expect(page.locator("#verdict-why")).toContainText("Linux killed");
  await expect(press(page, "Find its limit")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator("#now-size")).toHaveText((await page.locator("#fact-suggested").textContent()) ?? "");
  await expect(page.locator("#verdict-word")).toHaveText("Works");
});

test("the slider, by keyboard: from plenty to broken and back", async ({ page }) => {
  await open(page);
  await slider(page).focus();
  await page.keyboard.press("End");
  await expect(page.locator("#now-size")).toHaveText("6 MB");
  await expect(page.locator("#verdict-word")).toHaveText("Breaks");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "6 MB, killed");
  await page.keyboard.press("Home");
  await expect(page.locator("#verdict-word")).toHaveText("Works");
  await expect(page.locator("html")).toHaveAttribute("data-state", "ok");
});

test("moving the slider stops the running search", async ({ page }) => {
  await open(page);
  await press(page, "Find its limit").click();
  await expect(press(page, "Squeezing…")).toBeVisible();
  await slider(page).fill("2");
  await expect(press(page, "Find its limit")).toBeVisible();
  const now = await page.locator("#now-size").textContent();
  await page.waitForTimeout(1300);
  await expect(page.locator("#now-size")).toHaveText(now ?? "");
});

test("every app: each stop shows a size and a verdict, and the facts agree", async ({ page }) => {
  await open(page);
  const names = await page.locator("#apps button").allTextContents();
  expect(names).toHaveLength(12);
  for (const name of names) {
    await page.locator("#apps").getByRole("button", { name, exact: true }).click();
    await expect(page.locator("#chart-app")).toHaveText(name);
    const max = Number(await slider(page).getAttribute("max"));
    for (const at of [0, max >> 1, max]) {
      await slider(page).fill(String(at));
      await expect(page.locator("#now-size")).toHaveText(/^[\d.]+ [MG]B$/);
      await expect(page.locator("#verdict-word")).toHaveText(/^(Works|Breaks)$/);
    }
    await expect(page.locator("#fact-suggested")).toHaveText(/^[\d.]+ [MG]B$/);
    // Nothing sticks out of the label.
    expect(await page.locator("#label").evaluate((el) => [...el.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > el.getBoundingClientRect().right).length)).toBe(0);
  }
});

test("the scoreboard: twelve rows, three orders, and a row squeezes that app", async ({ page }) => {
  await open(page);
  const names = page.locator("#rows th");
  await expect(names).toHaveCount(12);
  await press(page, "A to Z").click();
  await expect(press(page, "A to Z")).toHaveAttribute("aria-pressed", "true");
  const sorted = await names.allTextContents();
  expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b)));
  await press(page, "Largest first").click();
  const first = await names.first().textContent();
  await press(page, "Smallest first").click();
  await expect(names.last()).toHaveText(first ?? "");
  await page.locator("#rows").getByRole("button", { name: "PostgreSQL" }).click();
  await expect(page.locator("#label-app")).toContainText("postgres");
  await expect(page.locator("#can")).toBeInViewport();
});

test("the command for your own app is safe to paste", async ({ page, context, browserName }) => {
  await open(page);
  const command = page.locator("#command");
  await expect(command).toHaveText("npx github:alshadnjr/ram-diet --from 1g --test 'npm run test:api' -- -p 3000:3000 my-app");
  await page.getByLabel("How do you test it?").fill("curl -f 'http://localhost/<b>x</b>'");
  await expect(command).toContainText(String.raw`--test 'curl -f '\''http://localhost/<b>x</b>'\'''`);
  await expect(command.locator("b")).toHaveCount(0);
  await page.getByLabel("How do you test it?").fill("");
  await page.getByLabel("Memory it gets today").fill("lots");
  await expect(page.getByRole("alert")).toHaveText("Write a size such as 512m or 2g.");
  await page.getByLabel("Memory it gets today").fill("2g");
  await expect(page.getByRole("alert")).toBeEmpty();
  await expect(command).toHaveText("npx github:alshadnjr/ram-diet --from 2g -- -p 3000:3000 my-app");
  await page.getByLabel("Memory it gets today").press("Enter");
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await press(page, "Copy").click();
  await expect(page.locator("#toast")).toHaveClass(/on/);
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await command.textContent());
});

test("the menu, by keyboard only", async ({ page, isMobile }) => {
  await open(page);
  const show = () => (isMobile ? page.locator("#open-commands").click() : page.keyboard.press("Control+k"));
  await show();
  const input = page.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("zzz");
  await expect(page.getByText("Nothing here has that name.")).toBeVisible();
  await input.fill("squeeze mongo");
  await page.keyboard.press("Enter");
  await expect(page.locator("#commands")).toBeHidden();
  await expect(page.locator("#label-app")).toContainText("mongo");
  await page.evaluate(() => scrollTo(0, 0));
  await show();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#command-1")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#commands")).toBeHidden();
});

test("the theme is remembered", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await open(page);
  await page.locator("#theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#theme-name")).toHaveText("Light");
});

for (const theme of ["light", "dark"] as const)
  test(`accessibility, ${theme}, whole and broken`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await open(page);
    for (const at of ["0", "99"]) {
      await slider(page).fill(at === "0" ? "0" : ((await slider(page).getAttribute("max")) ?? "0"));
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    }
    await page.locator("#open-commands").click();
    expect((await new AxeBuilder({ page }).include("#commands").analyze()).violations).toEqual([]);
  });

test("fits every screen, and the answer is where people look", async ({ page, isMobile }) => {
  test.skip(isMobile, "sizes are set here");
  for (const width of [320, 390, 768, 900, 1024, 1180, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} wide`).toBeLessThanOrEqual(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(press(page, "Find its limit")).toBeInViewport();
    // No words are cut off, and none lie on top of the title.
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll("h1,h2,h3,button,label,dt,dd,th,#apps button")]
        .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline")
        .map((e) => e.textContent),
    );
    expect(cut, `${width} wide`).toEqual([]);
  }
});

test("moving: the story fills the chart while you scroll", async ({ page }) => {
  await open(page);
  const shown = () => page.locator(".dot.in").count();
  const to = (part: number) =>
    page.evaluate((p) => {
      const how = document.querySelector<HTMLElement>(".how")!;
      scrollTo({ top: how.offsetTop + (how.offsetHeight - innerHeight) * p, behavior: "instant" });
    }, part);
  await to(0.1);
  await expect(page.locator(".steps li.on")).toContainText("First, plenty");
  const early = await shown();
  await to(0.55);
  await expect(page.locator(".steps li.on")).toContainText("Then halfway down");
  await expect.poll(shown).toBeGreaterThan(early);
  await to(0.95);
  await expect(page.locator(".steps li.on")).toContainText("Once is luck");
  await expect(page.locator("#plot")).toHaveClass(/done/);
  expect(await shown()).toBe(await page.locator(".dot").count());
});

test("with reduced motion the whole story is simply there", async ({ page }) => {
  await open(page);
  await expect(page.locator(".steps li").last()).toBeVisible();
  expect(await page.locator(".dot.in").count()).toBe(await page.locator(".dot").count());
});

test("without 3D, a drawn tin takes its place and everything works", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await open(page);
  await expect(page.locator("#tin-stage")).toHaveClass(/drawn/);
  await slider(page).focus();
  await page.keyboard.press("End");
  await expect(page.locator("#verdict-word")).toHaveText("Breaks");
});

test("links go where they say", async ({ page }) => {
  await open(page);
  for (const link of await page.locator("a[href^='#']").all()) expect(await page.locator((await link.getAttribute("href")) ?? "").count()).toBe(1);
  for (const link of await page.locator("a[href^='http']").all()) expect(await link.getAttribute("href")).toMatch(/^https:\/\/github\.com\/alshadnjr(\/ram-diet(\/issues)?)?$/);
});
