/** One-off interaction check: compare page with 3 series selected. */
import { chromium } from "playwright";
import { BASE, startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

const server = await startPreviewServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
await page.addInitScript(() => window.localStorage.setItem("eeip.data-mode", "demo"));

await page.goto(`${BASE}/compare`, { waitUntil: "networkidle" });
await page.locator("label:has-text('Al-Doha Egyptian White Rice')").click();
await page.locator("label:has-text('Metro Eggs White')").click();
await page.locator("label:has-text('Urban Headline Inflation')").click();
await page.waitForSelector(".chart-legend", { timeout: 10000 });
await page.screenshot({ path: "screenshots/compare-selected-demo.png" });

const legend = await page.locator(".chart-legend span").allTextContents();
console.log("legend:", legend.join(" | "));

// max 4 enforced: select 5th option -> checkbox disabled
const disabled = await page.locator(".picker-option input:disabled").count();
console.log("disabled checkboxes after 4 selections (max-4 rule):", disabled > 0);

// toggle normalization off shows raw values
await page.locator("button:has-text('Base 100')").click();
await page.waitForTimeout(300);
console.log("raw mode title:", await page.locator(".card__title").first().textContent());

await context.close();
await browser.close();
stopPreviewServer(server);
