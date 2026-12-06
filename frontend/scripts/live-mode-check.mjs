/**
 * Live Mode behavior checks + visual screenshots.
 * The backend is NOT running during this test (it needs the full Postgres
 * stack); this verifies exactly the required failure behavior:
 * - Live Mode shows a clear error state (no silent Demo fallback)
 * - the user's selected mode stays "live"
 * - Demo Mode still works fully with the backend stopped
 * Also captures screenshots of key pages in both modes.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { BASE, startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

mkdirSync(new URL("../screenshots", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""), { recursive: true });

const server = await startPreviewServer();

const browser = await chromium.launch();
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

// ---------- Live Mode with backend DOWN ----------
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "live");
  });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });

  const errorShown = await page.locator(".state-block--error").count();
  check("live mode (backend down): error state shown", errorShown >= 1, `got ${errorShown}`);

  // the compact switch lives in the page header (desktop); the hidden mobile
  // topbar also carries one, so scope to the visible header instance
  const modeSwitch = await page.locator('.page-header .mode-switch__option:has-text("Live")');
  const liveStillSelected = await modeSwitch.getAttribute("aria-checked");
  check("live mode preserved (no auto-switch to demo)", liveStillSelected === "true");

  const demoBanner = await page.locator(".mode-banner:has-text('Demo Mode')").count();
  check("no demo banner in live mode", demoBanner === 0);

  // switch to Demo via the centralized switch works and persists
  await page.click('.page-header .mode-switch__option:has-text("Demo")');
  await page.waitForSelector(".kpi");
  const kpis = await page.locator(".kpi").count();
  check("switching to Demo via mode switch renders data", kpis >= 4, `got ${kpis}`);
  const persisted = await page.evaluate(() => localStorage.getItem("eeip.data-mode"));
  check("mode persisted to localStorage", persisted === "demo");

  await page.screenshot({ path: "screenshots/overview-demo-desktop.png", fullPage: false });
  await context.close();
}

// ---------- Demo Mode screenshots (backend stopped) ----------
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  for (const [route, file] of [
    ["/", "overview-demo-desktop.png"],
    ["/prices", "prices-demo-desktop.png"],
    ["/indicators", "indicators-demo-desktop.png"],
    ["/compare", "compare-demo-desktop.png"],
    ["/assistant", "assistant-demo-desktop.png"],
    ["/about", "about-demo-desktop.png"],
  ]) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `screenshots/${file}` });
  }
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  const mpage = await mobile.newPage();
  await mpage.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  await mpage.goto(`${BASE}/prices`, { waitUntil: "networkidle" });
  await mpage.screenshot({ path: "screenshots/prices-demo-mobile-390.png", fullPage: true });
  await mpage.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await mpage.click(".bottom-nav__item:has-text('More')");
  await mpage.screenshot({ path: "screenshots/drawer-demo-mobile-390.png" });
  await mobile.close();
}

await browser.close();
stopPreviewServer(server);
console.log(failures === 0 ? "\nLIVE/DEMO BEHAVIOR CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
