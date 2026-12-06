/**
 * One-off design-asset extraction from the approved reference screenshot
 * (frontend/design-reference/overview-reference.png — actually WebP).
 *
 * Crops inspection regions at high device scale so exact pixel boundaries
 * can be measured before final asset extraction. Usage:
 *   node scripts/extract-reference-assets.mjs inspect
 *   node scripts/extract-reference-assets.mjs extract
 */
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REFERENCE = path.join(ROOT, "design-reference", "overview-reference.png");
const OUT = path.join(ROOT, "design-reference", "crops");
const URL = pathToFileURL(REFERENCE).href;

const mode = process.argv[2] ?? "inspect";

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 818, height: 701 },
  deviceScaleFactor: 4,
});
await page.goto(URL);
await page.evaluate(() => document.images[0]?.decode());

await mkdir(OUT, { recursive: true });

const crops =
  mode === "inspect"
    ? {
        // generous inspection crops, refined after visual measurement
        "inspect-logo": { x: 0, y: 0, width: 140, height: 60 },
        "inspect-illustration": { x: 0, y: 520, width: 140, height: 181 },
        "inspect-sidebar-full": { x: 0, y: 0, width: 140, height: 701 },
        "inspect-kpis": { x: 135, y: 60, width: 683, height: 130 },
        "inspect-trends-header": { x: 155, y: 185, width: 663, height: 60 },
        "inspect-bottom": { x: 155, y: 425, width: 663, height: 276 },
      }
    : {
        // final assets — measured from the 4x inspection crops
        "logo-mark": { x: 14, y: 13, width: 25, height: 25 },
        "cairo-illustration": { x: 0, y: 556, width: 134, height: 145 },
      };

for (const [name, clip] of Object.entries(crops)) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), clip });
  console.log(`saved ${name}.png`);
}

// keep the original reference untouched; nothing else is written
await copyFile(REFERENCE, path.join(OUT, "reference-copy.png"));
await browser.close();
