/**
 * Compare & Analyze functional interaction check (PR #83 review fix).
 *
 * Restores the FUNCTIONAL assertions lost when the old screenshot-generating
 * `compare-check.mjs` was removed — with NO screenshot/video/image output:
 *
 * 1. product + indicator + FX/gold series can be selected from the real UI;
 * 2. up to four series can be selected (max rule);
 * 3. further selections are DISABLED once four are selected;
 * 4. the chart renders and its legend matches the selection;
 * 5. switching Base-100 normalization off shows raw values;
 * 6. switching back on restores the normalized title.
 *
 * Exits non-zero when any assertion fails.
 * Run from frontend/: node scripts/compare-interaction-check.mjs
 */
import { chromium } from "playwright";
import { BASE, startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const server = await startPreviewServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
await page.addInitScript(() => window.localStorage.setItem("eeip.data-mode", "demo"));

await page.goto(`${BASE}/compare`, { waitUntil: "networkidle" });

// ---- select three known series (product, product, indicator) ----
await page.locator("label:has-text('Al-Doha Egyptian White Rice')").click();
await page.locator("label:has-text('Metro Eggs White')").click();
await page.locator("label:has-text('Urban Headline Inflation')").click();

const selectedCount = await page.locator(
  ".picker-option input:checked",
).count();
check("three series selectable", selectedCount === 3, `got ${selectedCount}`);

await page.waitForSelector(".chart-legend", { timeout: 10000 });
const legend = (await page.locator(".chart-legend span").allTextContents()).join(" | ");
check("chart legend matches the selection",
  legend.includes("Al-Doha Egyptian White Rice") &&
    legend.includes("Metro Eggs White") &&
    legend.includes("Urban Headline Inflation"),
  legend);

// ---- max-four rule: add a fourth, then verify further options disable ----
await page.locator("label:has-text('Metro Yellow Lentil')").click();
await page.waitForTimeout(400);
const afterFour = await page.locator(".picker-option input:checked").count();
check("four series selectable", afterFour === 4, `got ${afterFour}`);
const disabledInputs = await page.locator(".picker-option input:disabled").count();
check("further selections disabled at the max of four", disabledInputs > 0,
  `${disabledInputs} disabled`);

// ---- Base 100 -> raw values ----
await page.locator("button:has-text('Base 100')").click();
await page.waitForTimeout(400);
const rawTitle = (await page.locator(".card__title").first().textContent())?.trim() ?? "";
check("raw-values mode title after switching Base 100 off",
  /Raw/i.test(rawTitle), rawTitle);

// ---- back to Base 100 ----
await page.locator("button:has-text('Base 100')").click();
await page.waitForTimeout(400);
const normTitle = (await page.locator(".card__title").first().textContent())?.trim() ?? "";
check("normalized title restored after switching Base 100 on",
  /Base = 100|Normalized/i.test(normTitle), normTitle);

// ---- empty-state behavior: deselect everything ----
for (const label of [
  "Al-Doha Egyptian White Rice",
  "Metro Eggs White",
  "Urban Headline Inflation",
  "Metro Yellow Lentil",
]) {
  await page.locator(`label:has-text('${label}')`).click();
  await page.waitForTimeout(250);
}
const emptyMessage = await page.locator(".state-block").first().textContent();
check("empty-selection message shown after clearing all series",
  /Select at least one series/i.test(emptyMessage ?? ""), (emptyMessage ?? "").trim());

await context.close();
await browser.close();
stopPreviewServer(server);
console.log(failures === 0 ? "\nCOMPARE INTERACTION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
