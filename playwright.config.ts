import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const own = "/opt/pw-browsers/chromium";
const launchOptions = { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], ...(existsSync(own) && { executablePath: own }) };

export default defineConfig({
  testDir: "test/browser",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? "github" : "line",
  use: { baseURL: "http://localhost:4173/" },
  webServer: { command: "npx vite preview site", url: "http://localhost:4173/", reuseExistingServer: !process.env.CI },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions } },
    { name: "phone", use: { ...devices["Pixel 7"], launchOptions } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
