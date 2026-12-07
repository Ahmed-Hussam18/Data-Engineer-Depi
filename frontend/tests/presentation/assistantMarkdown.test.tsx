/**
 * Safe Markdown renderer tests (PR #84 follow-up / Phase 4 task 2).
 *
 * `AssistantMessageContent` renders model-generated (untrusted) text with
 * react-markdown + remark-gfm. Assertions run on the actual rendered React
 * output via `react-dom/server` (`renderToStaticMarkup`) — no DOM test
 * framework needed and no new test dependencies.
 *
 * Security posture verified here:
 * - raw HTML is dropped (never active), so <script>/handlers stay inert;
 * - javascript:/data: URLs never become links or images;
 * - images render as alt text only;
 * - http(s) links open in a new tab with rel="noopener noreferrer".
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantMessageContent } from "../../src/presentation/components/AssistantMessageContent";

function render(text: string): string {
  return renderToStaticMarkup(<AssistantMessageContent text={text} />);
}

describe("AssistantMessageContent — formatting", () => {
  it("renders bold as <strong>", () => {
    expect(render("**Basket index rose** today")).toContain("<strong>Basket index rose</strong>");
  });

  it("renders italics as <em>", () => {
    expect(render("*indicative only*")).toContain("<em>indicative only</em>");
  });

  it("renders strikethrough (GFM) as <del>", () => {
    expect(render("~~removed~~")).toContain("<del>removed</del>");
  });

  it("renders headings as semantic heading elements", () => {
    const html = render("## Latest prices");
    expect(html).toMatch(/<h2[^>]*>Latest prices<\/h2>/);
    expect(html).not.toContain("<h1");
  });

  it("renders unordered lists", () => {
    const html = render("- rice\n- milk\n- sugar");
    expect(html).toContain("<ul>");
    expect((html.match(/<li>/g) ?? []).length).toBe(3);
  });

  it("renders ordered lists", () => {
    const html = render("1. first\n2. second");
    expect(html).toContain("<ol>");
    expect(html).toContain("<li>first</li>");
    expect(html).toContain("<li>second</li>");
  });

  it("renders nested lists", () => {
    const html = render("- outer\n  - inner");
    expect(html).toContain("<ul>");
    expect((html.match(/<li>/g) ?? []).length).toBe(2);
    expect(html.indexOf("<li>outer")).toBeLessThan(html.indexOf("<li>inner"));
  });

  it("renders GFM task lists", () => {
    const html = render("- [x] done\n- [ ] pending");
    expect(html).toMatch(/type="checkbox"/);
    expect(html).toMatch(/checked/);
    expect(html).toContain("pending");
  });

  it("renders inline code as <code>", () => {
    expect(render("the `v_basket_index` view")).toContain(
      "<code>v_basket_index</code>",
    );
  });

  it("renders fenced code blocks preserving their content", () => {
    const html = render("```\nSELECT 1\n  FROM serving.v_basket_index\n```");
    expect(html).toContain("<pre>");
    expect(html).toContain("SELECT 1");
    expect(html).toContain("FROM serving.v_basket_index");
  });

  it("renders GFM tables as real table elements", () => {
    const html = render(
      "| Date | Basket Index | Change |\n|---|---:|---:|\n| 2026-12-04 | 100.00 | - |\n| 2026-12-05 | 101.25 | +1.25% |",
    );
    expect(html).toContain("<table>");
    expect(html).toContain("<th");
    expect((html.match(/<td[ >]/g) ?? []).length).toBe(6);
    expect(html).toContain("101.25");
    // tables sit inside the scrolling wrapper
    expect(html).toContain("assistant-markdown__table-wrap");
  });
});

describe("AssistantMessageContent — security", () => {
  it("never renders raw HTML, including <script>, as active elements", () => {
    const html = render("<script>window.__pwned = 1</script>\n\nHello");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("window.__pwned = 1</script>");
    expect(html).toContain("Hello"); // surrounding text still renders
  });

  it("does not use dangerouslySetInnerHTML", () => {
    const html = render("<b>bold via html</b>");
    expect(html).not.toContain("dangerouslySetInnerHTML");
  });

  it("keeps inline event handlers inert (no onerror/onclick attributes)", () => {
    const html = render('<img src="x" onerror="alert(1)">\n\n<a onclick="alert(1)">hi</a>');
    expect(html).not.toMatch(/onerror=/i);
    expect(html).not.toMatch(/onclick=/i);
    expect(html).not.toMatch(/<img\b/i); // images are never rendered
  });

  it("strips javascript: URLs — they never become active links", () => {
    const html = render("[click me](javascript:alert(1))");
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).not.toMatch(/href=""/i);
    expect(html).toContain("click me");
  });

  it("rejects data: URLs as links", () => {
    const html = render("[data link](data:text/html;base64,PHNjcmlwdD4=)");
    expect(html).not.toMatch(/href="data:/i);
    expect(html).toContain("data link");
  });

  it("renders Markdown images as alt text only — remote resources never load", () => {
    const html = render("![tracking pixel](https://evil.example/pixel.png)");
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toContain("evil.example/pixel.png");
    expect(html).toContain("tracking pixel");
  });

  it("keeps ordinary https links usable, new tab, with noopener noreferrer", () => {
    const html = render("[World Bank](https://www.worldbank.org)");
    expect(html).toMatch(/href="https:\/\/www\.worldbank\.org"/);
    expect(html).toContain('target="_blank"');
    expect(html).toMatch(/rel="noopener noreferrer"/);
  });

  it("keeps ordinary HTTP links usable, new tab, with noopener noreferrer", () => {
    const html = render("[Example](http://example.com/data)");
    expect(html).toContain('href="http://example.com/data"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("does not render raw inline HTML elements", () => {
    const html = render("Hello <em>injected</em> world");
    // skipHtml drops the HTML node: no active element is created, and the
    // surrounding text survives (nothing is executed or escaped into DOM)
    expect(html).not.toContain("<em>injected</em>");
    expect(html).toContain("Hello");
    expect(html).toContain("world");
  });
});
