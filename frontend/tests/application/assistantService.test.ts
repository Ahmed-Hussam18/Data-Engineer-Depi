/**
 * AI Assistant demo-scenario contract tests (PR #79 review, issue 2).
 *
 * The demo basket scenario must agree with the actual demo dataset
 * (src/infrastructure/mock/basketIndex.ts):
 * - it cites the latest COMPLETE observation (never a NULL-tail day);
 * - it cites the real base date;
 * - it cites no date later than the latest valid observation;
 * - it stays internally consistent with the computed change.
 * Live Mode must keep the explicit "endpoint unavailable" caveat.
 */
import { describe, expect, it } from "vitest";
import {
  getDemoAssistantReply,
  getLiveAssistantReply,
} from "../../src/application/assistantService";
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

describe("assistant live/live-unavailable contract", () => {
  it("keeps the explicit endpoint-unavailable caveat in Live Mode", () => {
    const reply = getLiveAssistantReply("anything");
    expect(reply.caveat).toBe("endpoint_unavailable");
    expect(reply.answer).toContain("not implemented");
  });

  it("returns the fallback answer for unknown demo questions", () => {
    const reply = getDemoAssistantReply("what is the meaning of life?");
    expect(reply.caveat).toBe("demo_scenarios");
    expect(reply.answer).toContain("predefined demonstration questions");
  });
});
