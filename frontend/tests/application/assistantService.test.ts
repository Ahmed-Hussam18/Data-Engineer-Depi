/**
 * AI Assistant contract tests.
 *
 * Demo scenarios (PR #79 review, issue 2) must agree with the actual demo
 * dataset (src/infrastructure/mock/basketIndex.ts):
 * - they cite the latest COMPLETE observation (never a NULL-tail day);
 * - they cite the real base date;
 * - they cite no date later than the latest valid observation;
 * - they stay internally consistent with the computed change.
 * Live Mode (Phase: real AI assistant) POSTs to /assistant/chat through the
 * live repository and NEVER falls back to Demo data on failure.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDemoAssistantReply,
  LIVE_ASSISTANT_TIMEOUT_MS,
  sendLiveAssistantChat,
} from "../../src/application/assistantService";
import type { ChatMessage } from "../../src/domain/models";
import { buildBasketIndex } from "../../src/infrastructure/mock/basketIndex";
import { DEMO_END_DATE } from "../../src/infrastructure/mock/generators";

const DATE_RE = /\d{4}-\d{2}-\d{2}/g;

function latestValidObservation() {
  const valid = buildBasketIndex().filter((p) => p.index_value !== null);
  return valid[valid.length - 1];
}

describe("assistant demo basket scenario", () => {
  const reply = getDemoAssistantReply("How did the basket index change?");

  it("is labeled as a predefined demo scenario", () => {
    expect(reply.caveat).toBe("demo_scenarios");
  });

  it("cites the real base date of the demo dataset", () => {
    const base = buildBasketIndex()[0];
    expect(reply.answer).toContain(base.index_date);
  });

  it("cites the latest complete observation date and value", () => {
    const last = latestValidObservation();
    expect(reply.answer).toContain(last.index_date);
    expect(reply.answer).toContain(String(last.index_value));
  });

  it("never cites a date beyond the demo dataset as an observation", () => {
    const cited = reply.answer.match(DATE_RE) ?? [];
    for (const date of cited) {
      expect(date <= DEMO_END_DATE).toBe(true);
    }
    // the previously fabricated base date (after the dataset end) is gone
    expect(cited).not.toContain("2026-12-05");
  });

  it("never presents a NULL-tail day as a real observation", () => {
    const nullTail = buildBasketIndex()
      .filter((p) => p.index_value === null)
      .map((p) => p.index_date);
    expect(nullTail.length).toBeGreaterThan(0);

    // Strip the explicit limitation sentence (it legitimately mentions the
    // demo period end date) — the remaining answer must cite no NULL-tail
    // day at all, and must contain the "null" limitation word.
    const withoutLimitation = reply.answer.replace(
      /The demo period ends on .*?instead of being invented\.?/g,
      "",
    );
    for (const day of nullTail) {
      expect(withoutLimitation).not.toContain(day);
    }
    expect(withoutLimitation).not.toContain("116.5"); // old fabricated value
  });

  it("mentions the NULL tail as an explicit limitation", () => {
    expect(reply.answer).toContain("null");
  });

  it("does not exceed the demo dataset end date in any scenario", () => {
    for (const prompt of [
      "How did the basket index change?",
      "What is the dollar doing against the EGP?",
      "How are gold prices trending?",
      "What is happening to inflation?",
      "Which basket products rose the most?",
    ]) {
      const answer = getDemoAssistantReply(prompt).answer;
      const cited = answer.match(DATE_RE) ?? [];
      for (const date of cited) {
        expect(date <= DEMO_END_DATE).toBe(true);
      }
    }
  });
});

describe("assistant Live Mode — real backend endpoint", () => {
  const welcome: ChatMessage = {
    id: "w",
    role: "assistant",
    text: "welcome",
  };
  const question: ChatMessage = {
    id: "q",
    role: "user",
    text: "How is the dollar doing?",
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("POSTs the bounded conversation to /assistant/chat and maps the reply", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "USD/EGP is around 53.9 today.",
          chart: {
            type: "line",
            title: "USD / EGP - daily rate",
            series: [
              {
                label: "USD / EGP",
                points: [
                  { date: "2026-12-01", value: 53.9 },
                  { date: "2026-12-02", value: 54.1 },
                ],
              },
            ],
          },
          sources: ["serving.v_fx_gold_daily"],
          data_source: "primary",
        }),
        { headers: { "X-Data-Source": "primary" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const reply = await sendLiveAssistantChat([welcome, question]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/assistant\/chat$/);
    expect(init.method).toBe("POST");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse(init.body as string);
    // bounded recent history: only role/content are sent
    expect(sent.messages).toEqual([
      { role: "assistant", content: "welcome" },
      { role: "user", content: "How is the dollar doing?" },
    ]);
    // the reply maps through with the real chart + provenance
    expect(reply.answer).toContain("53.9");
    expect(reply.chart).not.toBeNull();
    expect(reply.chart?.series[0].points[0].value).toBe(53.9);
    expect(reply.sources).toEqual(["serving.v_fx_gold_daily"]);
    expect(reply.dataSource).toBe("primary");
  });

  it("uses a chat timeout long enough for three sequential backend provider calls", async () => {
    expect(LIVE_ASSISTANT_TIMEOUT_MS).toBeGreaterThan(90_000);
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal = init?.signal as AbortSignal | undefined;
          requestSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const pending = sendLiveAssistantChat([question]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // attach the rejection expectation BEFORE the abort fires
    const rejection = expect(pending).rejects.toThrow(/aborted or timed out/i);
    await vi.advanceTimersByTimeAsync(15_001);
    expect(requestSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(LIVE_ASSISTANT_TIMEOUT_MS - 15_001);
    expect(requestSignal?.aborted).toBe(true);
    await rejection;
  });

  it("propagates an explicit abort signal to the in-flight HTTP request", async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal = init?.signal as AbortSignal | undefined;
          requestSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const pending = sendLiveAssistantChat([question], {
      signal: controller.signal,
    });
    controller.abort();

    expect(requestSignal?.aborted).toBe(true);
    await expect(pending).rejects.toThrow(/aborted or timed out/i);
  });

  it("treats provider rate limits as errors — never a Demo fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: "AI provider rate limit reached (Groq free tier).",
          }),
          { status: 429 },
        ),
      ),
    );

    await expect(sendLiveAssistantChat([question])).rejects.toThrow(/429/);
  });

  it("treats network failures as errors — never a Demo fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    await expect(sendLiveAssistantChat([question])).rejects.toThrow(
      /Backend unreachable/,
    );
  });

  it("rejects malformed assistant responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ answer: "" }), {
          headers: { "X-Data-Source": "primary" },
        }),
      ),
    );

    await expect(sendLiveAssistantChat([question])).rejects.toThrow(
      /invalid response/,
    );
  });
});

describe("assistant demo/live-unavailable contract", () => {
  it("returns the fallback answer for unknown demo questions", () => {
    const reply = getDemoAssistantReply("what is the meaning of life?");
    expect(reply.caveat).toBe("demo_scenarios");
    expect(reply.answer).toContain("predefined demonstration questions");
  });
});
