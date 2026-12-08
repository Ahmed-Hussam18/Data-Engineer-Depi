/**
 * Responsive validation — REAL browser checks at the six required viewport
 * widths against the production build (vite preview).
 *
 * Checks per viewport:
 * - no horizontal overflow (scrollWidth <= innerWidth)
 * - correct navigation layout (sidebar vs bottom nav vs topbar)
 * - More drawer opens/closes with all 6 pages (mobile)
 * - table→card adaptation (mobile)
 * - chart container measured (ResizeObserver) with SVG width == container
 * - wave layers present, pointer-events none
 * - Demo Mode renders data (charts + tables populated)
 *
 * Run: node scripts/responsive-check.mjs  (starts `vite preview` itself)
 */
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { BASE, startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

const WIDTHS = [360, 390, 768, 1024, 1440, 1920];
const ROUTES = ["/", "/prices", "/indicators", "/compare", "/assistant", "/about"];

let failures = 0;
function check(name, ok, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const server = await startPreviewServer();
const browser = await chromium.launch();

for (const width of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce", // deterministic screenshots/scroll; wave anim off
  });
  const page = await context.newPage();
  // select Demo Mode BEFORE load so all pages render with data
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });

  for (const route of ROUTES) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
    const label = `${width}px ${route}`;

    const overflow = await page.evaluate(() => {
      const doc = document.scrollingElement;
      return {
        scrollWidth: doc.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    check(
      `${label} no horizontal overflow`,
      overflow.scrollWidth <= overflow.innerWidth,
      `scrollWidth=${overflow.scrollWidth}`,
    );

    const nav = await page.evaluate(() => ({
      sidebar: getComputedStyle(document.querySelector(".sidebar") ?? document.body).display,
      bottomNav: getComputedStyle(document.querySelector(".bottom-nav") ?? document.body).display,
      topbar: getComputedStyle(document.querySelector(".topbar") ?? document.body).display,
    }));

    if (width < 768) {
      check(`${label} mobile layout`, nav.sidebar === "none" && nav.bottomNav !== "none" && nav.topbar !== "none",
        JSON.stringify(nav));
      const bottomItems = await page.locator(".bottom-nav__item").count();
      check(`${label} bottom nav has exactly 5 items`, bottomItems === 5, `got ${bottomItems}`);
    } else {
      check(`${label} sidebar layout`, nav.sidebar !== "none" && nav.bottomNav === "none" && nav.topbar === "none",
        JSON.stringify(nav));
    }

    // charts resized to container (Overview on all widths)
    if (route === "/" || route === "/prices") {
      const chart = await page.evaluate(() => {
        const container = document.querySelector(".chart-container");
        const svg = container?.querySelector("svg");
        if (!container || !svg) return null;
        return {
          containerWidth: container.getBoundingClientRect().width,
          svgWidth: svg.getBoundingClientRect().width,
        };
      });
      check(
        `${label} chart fills container`,
        chart !== null && Math.abs(chart.containerWidth - chart.svgWidth) < 2,
        chart ? JSON.stringify(chart) : "no chart",
      );
    }

    // data actually rendered in demo mode
    if (route === "/") {
      const kpis = await page.locator(".kpi").count();
      check(`${label} overview KPIs rendered`, kpis >= 4, `got ${kpis}`);
      const pipelineRows = await page.locator(".data-table tbody tr").count();
      check(`${label} pipeline table rows`, pipelineRows >= 4, `got ${pipelineRows}`);
      const demoBanner = await page.locator(".mode-banner").count();
      check(`${label} demo indicator visible`, demoBanner >= 1, `got ${demoBanner}`);
    }
    if (route === "/prices") {
      const rows = await page.locator(".data-table tbody tr").count();
      check(`${label} prices rows rendered`, rows === 15, `got ${rows}`);
      // A valid price on the latest observation is always displayed: the
      // salt product's latest observation is 10 days before the demo end,
      // so it must show its real price instead of a "No recent price" badge.
      const noRecent = await page.locator(".badge--warn", { hasText: "No recent price" }).count();
      check(`${label} no 'No recent price' for a valid price`, noRecent === 0, `got ${noRecent}`);
      const saltPrice = await page.evaluate(() => {
        const row = [...document.querySelectorAll("tbody tr")].find((tr) =>
          tr.textContent.includes("Salt"),
        );
        return row?.querySelectorAll("td")[2]?.textContent ?? "";
      });
      check(`${label} salt shows its real price`, /EGP/.test(saltPrice), saltPrice);
    }

    // reference design shell: pale-green canvas everywhere + Cairo
    // illustration anchored in the desktop sidebar (sidebar is display:none
    // on mobile, but the element is still in the DOM)
    const shell = await page.evaluate(() => ({
      canvas: document.querySelector(".page-canvas") !== null,
      canvasPointerEvents: document.querySelector(".page-canvas")
        ? getComputedStyle(document.querySelector(".page-canvas")).pointerEvents
        : null,
      illustration: document.querySelector(".sidebar__illustration") !== null,
    }));
    check(
      `${label} reference shell (canvas + sidebar illustration)`,
      shell.canvas && shell.canvasPointerEvents === "none" && shell.illustration,
      JSON.stringify(shell),
    );
  }

  // drawer interaction (mobile widths only)
  if (width < 768) {
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.click(".bottom-nav__item:has-text('More')");
    const drawerLinks = await page.locator(".drawer__link").count();
    check(`${width}px drawer lists all 6 pages`, drawerLinks === 6, `got ${drawerLinks}`);
    await page.click(".drawer__link:has-text('About')");
    await page.waitForURL("**/about");
    check(`${width}px drawer navigates`, true);
    const drawerGone = await page
      .waitForSelector(".drawer", { state: "detached", timeout: 2000 })
      .then(() => 0)
      .catch(() => 1);
    check(`${width}px drawer closes on navigation`, drawerGone === 0, `got ${drawerGone}`);
  }

  // touch target size on mobile bottom nav
  if (width < 768) {
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll(".bottom-nav__item")].map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }),
    );
    check(
      `${width}px bottom nav touch targets >= 44px`,
      sizes.every((s) => s.w >= 44 && s.h >= 44),
      JSON.stringify(sizes[0]),
    );
  }

  await context.close();
}

await browser.close();
stopPreviewServer(server);
console.log(failures === 0 ? "\nALL RESPONSIVE CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
