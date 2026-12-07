/**
 * Phase 2 — Suggested question cards.
 *
 * The four welcome-screen suggestions must submit REAL questions through the
 * existing send() flow (no separate handlers, no fabricated answers). In
 * Demo Mode each question must resolve to one of the EXISTING predefined
 * scenarios in assistantService.ts (never the fallback text), and every
 * demo reply keeps the "demo_scenarios" caveat.
 */
import { describe, expect, it } from "vitest";
import {
  getDemoAssistantReply,
} from "../../src/application/assistantService";
import {
  SUGGESTED_QUESTIONS,
} from "../../src/presentation/pages/AssistantPage";
import { DEMO_END_DATE } from "../../src/infrastructure/mock/generators";

const FALLBACK_SENTINEL = "predefined demonstration questions";

describe("assistant suggested questions", () => {
  it("offers exactly four suggestions with the required labels", () => {
    expect(SUGGESTED_QUESTIONS).toHaveLength(4);
    expect(SUGGESTED_QUESTIONS.map((s) => s.label)).toEqual([
      "Latest USD/EGP Exchange Rate",
      "Analyze Gold Price Trends",
      "Current Inflation Overview",
      "Food Basket Price Analysis",
    ]);
  });

  it("every suggestion carries a non-empty question text", () => {
    for (const suggestion of SUGGESTED_QUESTIONS) {
      expect(suggestion.question.trim().length).toBeGreaterThan(0);
    }
  });

  it("each suggestion resolves to an EXISTING demo scenario (no fallback)", () => {
    for (const suggestion of SUGGESTED_QUESTIONS) {
      const reply = getDemoAssistantReply(suggestion.question);
      expect(reply.caveat).toBe("demo_scenarios");
      expect(reply.answer).not.toContain(FALLBACK_SENTINEL);
    }
  });

  it("suggested demo answers never cite a date beyond the demo dataset", () => {
    for (const suggestion of SUGGESTED_QUESTIONS) {
      const answer = getDemoAssistantReply(suggestion.question).answer;
      const cited = answer.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
      for (const date of cited) {
        expect(date <= DEMO_END_DATE).toBe(true);
      }
    }
  });
});
