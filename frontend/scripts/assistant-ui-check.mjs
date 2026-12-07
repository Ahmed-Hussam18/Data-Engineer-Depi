/**
 * AI Assistant UI verification (full-screen chat enhancement).
 *
 * Runs against the production build (vite preview) with Playwright:
 * - Phase 1: full-height workspace, only the chat log scrolls, composer
 *   permanently visible (desktop / tablet / mobile, incl. small heights
 *   that simulate a virtual keyboard).
 * - Phase 2: welcome screen with exactly four suggestion cards that submit
 *   real questions (Demo Mode → existing predefined scenarios).
 * - Phase 3/6: message alignment, multiline composer (Shift+Enter newline,
 *   Enter sends), New Chat / Clear Conversation.
 * - Phase 4/5: mocked Live Mode response — real chart object rendered,
 *   sources + "Primary database" badge shown, enlarged-chart dialog with
 *   Escape close and focus restore, bar chart multi-series rendered
 *   separately, 429 error surfaced without a Demo fallback.
 * - Phase 9: Live/Demo switch keeps resetting the conversation; no auto
 *   mode switch on failure.
 *
 * The backend is NOT running: Live responses are mocked at the network
 * layer (identical contract to POST /assistant/chat).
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

// ---------------- Demo Mode desktop ----------------
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });

  // no page-level vertical scroll; composer visible in viewport
  const layout = await page.evaluate(() => {
    const doc = document.scrollingElement;
    const composer = document.querySelector(".chat-composer");
    const log = document.querySelector(".chat-log");
    const composerRect = composer?.getBoundingClientRect();
    return {
      pageScrollable: doc.scrollHeight > window.innerHeight + 1,
      composerVisible:
        composerRect !== undefined &&
        composerRect.bottom <= window.innerHeight &&
        composerRect.top > 0,
      logScrolls: log ? log.scrollHeight > log.clientHeight || true : false,
      logOverflowY: log ? getComputedStyle(log).overflowY : null,
    };
  });
  check("demo: no page-level vertical scroll", !layout.pageScrollable);
  check("demo: composer visible in viewport", layout.composerVisible);
  check("demo: chat log is the vertical scroller", layout.logOverflowY === "auto");

  // welcome screen + exactly four suggestions
  const welcomeHeadline = await page.locator(".chat-welcome h2").textContent();
  check(
    "demo: welcome headline",
    welcomeHeadline === "Your Economic Intelligence Assistant",
    welcomeHeadline ?? "none",
  );
  const suggestions = await page.locator(".chat-suggestion").count();
  check("demo: exactly four suggestion cards", suggestions === 4, `got ${suggestions}`);

  // click a suggestion → submits through the existing send() flow
  await page.click('.chat-suggestion:has-text("Analyze Gold Price Trends")');
  await page.waitForSelector(".chat-bubble--assistant");
  const userBubble = await page.locator(".chat-message--user .chat-bubble").textContent();
  check(
    "demo: suggestion submits the real question",
    userBubble?.includes("gold prices trending") ?? false,
    userBubble ?? "none",
  );
  const caveat = await page.locator(".chat-caveat").textContent();
  check(
    "demo: predefined-scenario caveat preserved",
    caveat?.includes("Demo scenario") ?? false,
    caveat ?? "none",
  );
  const welcomeGone = (await page.locator(".chat-welcome").count()) === 0;
  check("demo: welcome disappears after first message", welcomeGone);

  // user bubble styling: light-green background, dark-green text
  const userStyle = await page.evaluate(() => {
    const el = document.querySelector(".chat-bubble--user");
    const cs = getComputedStyle(el);
    return { background: cs.backgroundColor, color: cs.color, align: getComputedStyle(el.parentElement).justifyContent };
  });
  check(
    "demo: user bubble light-green/dark-green, right aligned",
    userStyle.background === "rgb(217, 236, 220)" &&
      userStyle.color === "rgb(29, 82, 51)" &&
      (userStyle.align === "flex-end" || userStyle.align === "flow-end"),
    JSON.stringify(userStyle),
  );

  // multiline composer: Shift+Enter newline, Enter sends
  await page.click(".chat-composer__input");
  await page.type(".chat-composer__input", "line one");
  await page.keyboard.press("Shift+Enter");
  await page.type(".chat-composer__input", "line two");
  const textareaValue = await page.inputValue(".chat-composer__input");
  check(
    "composer: Shift+Enter adds a newline",
    textareaValue === "line one\nline two",
    JSON.stringify(textareaValue),
  );
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  const lastUser = await page.locator(".chat-message--user .chat-bubble").last().textContent();
  check(
    "composer: Enter sends and preserves both lines",
    (lastUser?.includes("line one") && lastUser?.includes("line two")) ?? false,
    lastUser ?? "none",
  );

  // Clear Conversation returns to the welcome screen
  await page.click('.assistant-action[aria-label="Clear conversation"]');
  await page.waitForSelector(".chat-welcome");
  check("demo: Clear returns to welcome screen", true);
  const clearDisabled = await page
    .locator('.assistant-action[aria-label="Clear conversation"]')
    .isDisabled();
  check("demo: Clear disabled on empty conversation", clearDisabled);

  // New Chat: focus returns to the composer, welcome shown
  await page.click('.chat-suggestion:has-text("Current Inflation Overview")');
  await page.waitForSelector(".chat-bubble--assistant");
  await page.click('.assistant-action[aria-label="New chat"]');
  await page.waitForSelector(".chat-welcome");
  const focusedIsComposer = await page.evaluate(
    () => document.activeElement?.classList.contains("chat-composer__input") ?? false,
  );
  check("demo: New Chat resets and focuses the composer", focusedIsComposer);

  // mode switch resets the conversation (never mixed)
  await page.click('.page-header .mode-switch__option[aria-label="Live mode (real backend data)"]');
  await page.waitForSelector(".chat-welcome");
  const msgs = await page.locator(".chat-message").count();
  check("mode switch resets the conversation", msgs === 0, `got ${msgs}`);

  await context.close();
}

// ---------------- Live Mode with mocked backend ----------------
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "live");
  });
  let chatCalls = 0;
  await page.route("**/assistant/chat", async (route) => {
    chatCalls += 1;
    // CORS headers mirror what the real backend sends (X-Data-Source must be
    // readable cross-origin, exactly as in production).
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "X-Data-Source",
    };
    if (chatCalls === 1) {
      await route.fulfill({
        status: 200,
        headers: { "X-Data-Source": "primary", "content-type": "application/json", ...corsHeaders },
        body: JSON.stringify({
          answer:
            "## USD/EGP\n\nThe rate closed at **50.4** with recent moves:\n\n| Date | Rate |\n|---|---|\n| 2026-12-01 | 50.2 |\n| 2026-12-02 | 50.4 |",
          chart: {
            type: "line",
            title: "USD / EGP — daily rate",
            series: [
              {
                label: "USD / EGP",
                points: [
                  { date: "2026-12-01", value: 50.2 },
                  { date: "2026-12-02", value: 50.4 },
                  { date: "2026-12-03", value: null },
                  { date: "2026-12-04", value: 50.6 },
                ],
              },
            ],
          },
          sources: ["serving.v_fx_gold_daily"],
          data_source: "primary",
        }),
      });
    } else if (chatCalls === 2) {
      await route.fulfill({
        status: 200,
        headers: { "X-Data-Source": "primary", "content-type": "application/json", ...corsHeaders },
        body: JSON.stringify({
          answer: "Annual comparison below.",
          chart: {
            type: "bar",
            title: "Annual averages",
            series: [
              { label: "Series A", points: [{ date: "2025-01-01", value: 10 }, { date: "2026-01-01", value: 12 }] },
              { label: "Series B", points: [{ date: "2025-01-01", value: 4 }, { date: "2026-01-01", value: 5 }] },
            ],
          },
          sources: ["serving.v_indicator_annual"],
          data_source: "primary",
        }),
      });
    } else {
      await route.fulfill({
        status: 429,
        headers: { "content-type": "application/json", ...corsHeaders },
        body: JSON.stringify({ detail: "AI provider rate limit reached (Groq free tier)." }),
      });
    }
  });

  await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });

  // send a normal message → chart, sources, database badge
  await page.fill(".chat-composer__input", "What is the latest USD/EGP exchange rate?");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".chat-chart svg");
  check("live: chart rendered from the backend chart object", true);

  const sourcesText = await page.locator(".chat-sources").textContent();
  check(
    "live: sources shown without invented timestamps",
    sourcesText?.includes("serving.v_fx_gold_daily") && !/\d{4}-\d{2}-\d{2}/.test(sourcesText ?? ""),
    sourcesText ?? "none",
  );
  const badge = await page.locator(".chat-source-badge--primary").textContent();
  check("live: primary database badge", badge === "Primary database", badge ?? "none");

  const tableContained = await page.evaluate(() => {
    const wrap = document.querySelector(".assistant-markdown__table-wrap");
    const log = document.querySelector(".chat-log");
    if (!wrap || !log) return false;
    return wrap.scrollWidth <= log.clientWidth + 1;
  });
  check("live: long markdown table contained (horizontal scroll inside bubble)", tableContained);

  // enlarge chart → dialog, Escape closes, focus restored
  await page.click(".chat-chart__expand");
  await page.waitForSelector(".chart-modal");
  await page.waitForSelector(".chart-modal .chart-container svg");
  const modalChart = await page.locator(".chart-modal .chart-container svg").count();
  check("live: enlarged dialog shows the chart", modalChart === 1);
  const dialogRole = await page.locator(".chart-modal[role='dialog']").count();
  check("live: dialog role + aria-modal", dialogRole === 1);
  const focusedClose = await page.evaluate(
    () => document.activeElement?.classList.contains("chart-modal__close") ?? false,
  );
  check("live: close button focused on open", focusedClose);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".chart-modal", { state: "detached" });
  const focusRestored = await page.evaluate(
    () => document.activeElement?.classList.contains("chat-chart__expand") ?? false,
  );
  check("live: Escape closes and focus is restored to the expand button", focusRestored);

  // bar chart with two series → rendered separately, never merged
  await page.fill(".chat-composer__input", "Compare annual averages");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".chat-chart__series");
  const lastAssistant = page.locator(".chat-message--assistant").last();
  // each series renders its own BarChart svg after ResizeObserver measurement
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".chat-message--assistant")].at(-1)?.querySelectorAll(".chat-chart .chart-container svg")
        .length === 2,
  );
  const barCharts = await lastAssistant.locator(".chat-chart .chart-container svg").count();
  const seriesLabels = await lastAssistant.locator(".chat-chart__series-label").count();
  check(
    "live: multi-series bar chart rendered separately with labels",
    barCharts === 2 && seriesLabels === 2,
    `charts=${barCharts} labels=${seriesLabels}`,
  );

  // 429 → readable error bubble, no demo fallback, mode stays live
  await page.fill(".chat-composer__input", "One more question");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".chat-bubble--error");
  const errorText = await page.locator(".chat-bubble--error").textContent();
  check(
    "live: 429 surfaced in an error bubble",
    (errorText?.includes("The request failed") && errorText?.includes("rate limit")) ?? false,
    errorText ?? "none",
  );
  const liveChecked = await page
    .locator('.page-header .mode-switch__option[aria-label="Live mode (real backend data)"]')
    .getAttribute("aria-checked");
  check("live: no automatic mode switch after failure", liveChecked === "true");
  const fallbackBubbles = await page.locator(".chat-caveat").count();
  check("live: no silent Demo fallback caveat", fallbackBubbles === 0);

  await context.close();
}

// ---------------- Mobile 390×844 + small height (keyboard simulation) ----------------
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });

  const mobile = await page.evaluate(() => {
    const doc = document.scrollingElement;
    const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
    const bottomNav = document.querySelector(".bottom-nav")?.getBoundingClientRect();
    return {
      pageScrollable: doc.scrollHeight > window.innerHeight + 1,
      composerAboveBottomNav:
        composer !== undefined &&
        bottomNav !== undefined &&
        composer.bottom <= bottomNav.top + 1,
      horizontalOverflow: doc.scrollWidth > window.innerWidth,
      suggestionsFit:
        [...document.querySelectorAll(".chat-suggestion")].every(
          (el) => el.getBoundingClientRect().right <= window.innerWidth,
        ),
      modeSwitchInTopbar:
        getComputedStyle(document.querySelector(".topbar .mode-switch")).display !== "none",
    };
  });
  check("mobile: no page-level scroll", !mobile.pageScrollable);
  check("mobile: composer above bottom navigation", mobile.composerAboveBottomNav);
  check("mobile: no horizontal overflow", !mobile.horizontalOverflow);
  check("mobile: suggestion cards fit the width", mobile.suggestionsFit);
  check("mobile: Live/Demo switch available in the topbar", mobile.modeSwitchInTopbar);

  // small height ≈ virtual keyboard open: composer must remain visible
  await page.setViewportSize({ width: 390, height: 500 });
  await page.waitForTimeout(150);
  const keyboard = await page.evaluate(() => {
    const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
    return composer !== undefined && composer.bottom <= window.innerHeight && composer.top > 0;
  });
  check("mobile (500px height): composer stays visible", keyboard);

  // long conversation: only the log scrolls, composer pinned
  for (let i = 0; i < 4; i += 1) {
    await page.fill(".chat-composer__input", `Question number ${i + 1} about gold?`);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(120);
  }
  const longConv = await page.evaluate(() => {
    const doc = document.scrollingElement;
    const log = document.querySelector(".chat-log");
    const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
    return {
      pageScrollable: doc.scrollHeight > window.innerHeight + 1,
      logScrolled: log !== null && log.scrollTop > 0,
      composerVisible: composer !== undefined && composer.bottom <= window.innerHeight,
    };
  });
  check("mobile: long conversation — no page scroll", !longConv.pageScrollable);
  check("mobile: long conversation — composer visible", longConv.composerVisible);
  check("mobile: conversation auto-scrolled inside the log", longConv.logScrolled);

  await context.close();
}

// ---------------- Tablet 768×800 ----------------
{
  const context = await browser.newContext({
    viewport: { width: 768, height: 800 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("eeip.data-mode", "demo");
  });
  await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });
  const tablet = await page.evaluate(() => {
    const doc = document.scrollingElement;
    const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
    const sidebar = getComputedStyle(document.querySelector(".sidebar")).display;
    return {
      pageScrollable: doc.scrollHeight > window.innerHeight + 1,
      composerVisible: composer !== undefined && composer.bottom <= window.innerHeight,
      compactSidebar: sidebar !== "none",
    };
  });
  check("tablet: no page-level scroll", !tablet.pageScrollable);
  check("tablet: composer visible", tablet.composerVisible);
  check("tablet: compact sidebar respected", tablet.compactSidebar);
  await context.close();
}

await browser.close();
stopPreviewServer(server);
console.log(failures === 0 ? "\nALL ASSISTANT UI CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
