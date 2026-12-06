/** One-off: capture the rebuilt Overview at desktop + mobile widths. */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { BASE, startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

mkdirSync("screenshots", { recursive: true });
const server = await startPreviewServer();
const browser = await chromium.launch();

for (const [width, height, name] of [
  [1440, 900, "redesign-overview-1440.png"],
  [1024, 800, "redesign-overview-1024.png"],
  [768, 800, "redesign-overview-768.png"],
  [390, 844, "redesign-overview-390.png"],
  [360, 800, "redesign-overview-360.png"],
  [1920, 950, "redesign-overview-1920.png"],
]) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${name}`, fullPage: true });
  console.log(`saved ${name}`);
  await context.close();
}

await browser.close();
stopPreviewServer(server);
