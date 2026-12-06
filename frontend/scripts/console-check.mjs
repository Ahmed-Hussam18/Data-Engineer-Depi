/**
 * Console / page-error acceptance check (Phase 6B supplement).
 *
 * Loads all six routes in Demo and Live Mode. With an API base, rebuilds
 * the frontend for that address and requires a successful API response.
 * Without an argument, uses an existing build for the backend-offline check.
 * Fails on:
 * - uncaught page errors (pageerror events)
 * - console "error" messages (warnings are allowed; failed CORS/network
 *   requests in intentionally-backendless Live Mode are expected and
 *   filtered by their message shape)
 *
 * Run: node scripts/console-check.mjs [apiBase]
 * (starts `vite preview` itself, like the other checks)
 * For the live check, allow http://localhost:4173 in the API's CORS config.
 */
import { startPreviewServer, stopPreviewServer, BASE } from "./preview-server.mjs";
import { chromium } from "playwright";
import { build } from "vite";

const apiBase = process.argv[2]?.trim().replace(/\/+$/, "") ?? "";
const ROUTES = ["/", "/prices", "/indicators", "/compare", "/assistant", "/about"];

if (apiBase) {
  // vite preview serves a compiled bundle; the API address is set at build time.
  process.env.VITE_API_BASE_URL = apiBase;
  await build();
}

const server = await startPreviewServer();
const browser = await chromium.launch();
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

for (const mode of ["demo", "live"]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript((m) => window.localStorage.setItem("eeip.data-mode", m), mode);
  const pageErrors = [];
  const consoleErrors = [];
  let pricesRequestSucceeded = false;
  if (mode === "live" && apiBase) {
    const pricesUrl = new URL(`${apiBase}/prices/latest`).href;
    page.on("response", (response) => {
      if (response.url() === pricesUrl && response.ok() &&
          response.request().method() === "GET") {
        pricesRequestSucceeded = true;
      }
    });
  }
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (mode === "live" && !apiBase &&
        /Failed to load resource|ERR_|Failed to fetch|Backend unreachable|blocked by CORS policy/i.test(text)) {
      return;
    }
    consoleErrors.push(text.slice(0, 160));
  });
  for (const route of ROUTES) {
    pageErrors.length = 0;
    consoleErrors.length = 0;
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    check(`${mode} ${route} no uncaught page errors`, pageErrors.length === 0,
      pageErrors[0] ?? "");
    check(`${mode} ${route} no unexpected console errors`, consoleErrors.length === 0,
      consoleErrors[0] ?? "");
  }
  if (mode === "live" && apiBase) {
    check("Live Mode received a successful prices response from the supplied API",
      pricesRequestSucceeded, `${apiBase}/prices/latest`);
  }
  await context.close();
}

await browser.close();
stopPreviewServer(server);
console.log(failures === 0 ? "\nCONSOLE/PAGE-ERROR CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
