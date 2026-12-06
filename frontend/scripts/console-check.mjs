/**
 * Console / page-error acceptance check (Phase 6B supplement).
 *
 * Loads all six routes in Demo Mode (backend-independent) and Live Mode
 * against a reachable API base (VITE_API_BASE_URL override) and fails on:
 * - uncaught page errors (pageerror events)
 * - console "error" messages (warnings are allowed; failed CORS/network
 *   requests in intentionally-backendless Live Mode are expected and
 *   filtered by their message shape)
 *
 * Run: node scripts/console-check.mjs [apiBase]
 * (starts `vite preview` itself, like the other checks)
 */
import { startPreviewServer, stopPreviewServer, BASE } from "./preview-server.mjs";
import { chromium } from "playwright";

const apiBase = process.argv[2] ?? ""; // "" = default localhost:8000
const ROUTES = ["/", "/prices", "/indicators", "/compare", "/assistant", "/about"];

const server = await startPreviewServer();
const browser = await chromium.launch();
let failures = 0;
let corsBlocked = 0;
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
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // expected in Live Mode with an unreachable/blocked backend:
    if (mode === "live" && /Failed to load resource|ERR_|Failed to fetch|Backend unreachable/i.test(text)) {
      return;
    }
    // environmental CORS-blocked fetches when the preview origin is not in
    // the backend's CORS_ALLOWED_ORIGINS (documented limitation): the app
    // handles them with honest error states, so they are reported as a
    // distinct category rather than an app defect.
    if (/has been blocked by CORS policy/i.test(text)) {
      corsBlocked += 1;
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
  await context.close();
}

await browser.close();
stopPreviewServer(server);
console.log(`environmental CORS-blocked requests (documented limitation): ${corsBlocked}`);
console.log(failures === 0 ? "\nCONSOLE/PAGE-ERROR CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
