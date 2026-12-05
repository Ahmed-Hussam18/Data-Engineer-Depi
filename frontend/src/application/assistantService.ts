/**
 * AI Assistant service (application layer).
 *
 * IMPORTANT (project spec, section 7.F): the backend has NO AI endpoint
 * (api/main.py exposes no chat/assistant route). The assistant boundary is
 * kept here, separate from the UI, so a real endpoint can be plugged in
 * later without touching presentation code.
 *
 * - Demo Mode: a small set of clearly labeled predefined demonstration
 *   scenarios. Every demo answer carries caveat "demo_scenarios" so the UI
 *   renders it as "Demo scenario — predefined answer, not AI-generated".
 *   Answers are computed from the actual demo datasets where relevant, so
 *   numbers quoted in scenarios stay consistent with the charts.
 * - Live Mode: no endpoint exists yet → the reply carries caveat
 *   "endpoint_unavailable". We never pretend operational AI exists.
 */
import type { AssistantCaveat, AssistantReply } from "../domain/models";

interface Scenario {
  keywords: string[];
  answer: string;
}

/**
 * Scenario answers quote values from the demo datasets' final day
 * (2026-12-04) so they agree with the pages' charts and KPIs.
 */
const SCENARIOS: Scenario[] = [
  {
    keywords: ["basket", "index"],
    answer:
      "The food basket index closes the demo period at about 116.5 " +
      "(base = 100 on 2026-12-05, the first complete basket day). That is a " +
      "rise of roughly 16.5% across the demo year, driven mainly by eggs, " +
      "chicken and cheese, which carry the largest annual drift in the " +
      "sample basket.",
  },
  {
    keywords: ["usd", "dollar", "egp", "exchange"],
    answer:
      "In the demo dataset the US dollar moves from about EGP 48.4 to " +
      "EGP 50.4 over the year — a rise of roughly 4%. The step-like path " +
      "mimics small successive devaluations rather than one large jump.",
  },
  {
    keywords: ["gold"],
    answer:
      "Gold closes the demo period at about EGP 7,100 per gram for 24k " +
      "(≈ EGP 6,210 for 21k and EGP 5,330 for 18k), up close to 10% over " +
      "the year — outpacing the dollar's ~4% rise in the same window.",
  },
  {
    keywords: ["inflation", "cpi"],
    answer:
      "The demo CBE urban headline inflation series falls steadily from " +
      "its 2023 peak (above 30%) to roughly 12.5% YoY by October 2026. " +
      "The World Bank annual series shows the same disinflation on a " +
      "yearly cadence. Note the documented 2007-2008 and 2009-2010 source " +
      "gaps, shown as N/A rather than zero.",
  },
  {
    keywords: ["price", "prices", "cheapest", "most expensive"],
    answer:
      "Across the 15 demo basket products, chicken and feta cheese show " +
      "the strongest increases (about 25% and 20% over the year), while " +
      "salt — deliberately kept stale in the demo dataset — displays the " +
      "'No recent price' state after 2026-11-24.",
  },
];

const FALLBACK_DEMO_ANSWER =
  "I can only answer predefined demonstration questions in Demo Mode. " +
  "Try one of the suggested prompts about the basket index, the dollar, " +
  "gold, inflation or product prices.";

export function getDemoAssistantReply(question: string): AssistantReply {
  const normalized = question.toLowerCase();
  const scenario = SCENARIOS.find((s) =>
    s.keywords.some((k) => normalized.includes(k)),
  );
  return {
    answer: scenario ? scenario.answer : FALLBACK_DEMO_ANSWER,
    caveat: "demo_scenarios",
  };
}

const LIVE_UNAVAILABLE_ANSWER =
  "The AI Assistant backend endpoint is not implemented yet " +
  "(api/main.py currently has no assistant/chat route). In Live Mode this " +
  "interface shows the real connection state instead of simulated answers. " +
  "Switch to Demo Mode to preview the conversation experience with clearly " +
  "labeled demonstration scenarios.";

export function getLiveAssistantReply(_question: string): AssistantReply {
  return {
    answer: LIVE_UNAVAILABLE_ANSWER,
    caveat: "endpoint_unavailable",
  };
}

export const DEMO_SCENARIO_PROMPTS: string[] = [
  "How did the basket index change this year?",
  "What is the dollar doing against the EGP?",
  "How are gold prices trending?",
  "What is happening to inflation?",
  "Which basket products rose the most?",
];

export function caveatLabel(caveat: AssistantCaveat): string {
  switch (caveat) {
    case "demo_scenarios":
      return "Demo scenario — predefined answer, not AI-generated";
    case "endpoint_unavailable":
      return "AI endpoint not available in the backend yet";
    default:
      return "";
  }
}
