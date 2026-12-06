/**
 * AI Assistant service (application layer).
 *
 * - Demo Mode: a small set of clearly labeled predefined demonstration
 *   scenarios. Every demo answer carries caveat "demo_scenarios" so the UI
 *   renders it as "Demo scenario — predefined answer, not AI-generated".
 *   Answers are computed from the actual demo datasets where relevant, so
 *   numbers quoted in scenarios stay consistent with the charts.
 * - Live Mode: the REAL backend endpoint (POST /assistant/chat, Groq
 *   tool-calling grounded in the platform's serving views). Errors surface
 *   as thrown errors — never as a silent Demo fallback.
 */
import type {
  AssistantCaveat,
  AssistantReply,
  ChatMessage,
  LiveAssistantReply,
} from "../domain/models";
import { LiveApiRepository } from "../infrastructure/repositories/liveRepositories";
import { buildBasketIndex } from "../infrastructure/mock/basketIndex";
import { DEMO_END_DATE } from "../infrastructure/mock/generators";

interface Scenario {
  keywords: string[];
  build: () => string;
}

/**
 * Basket scenario: computed from the demo basket index dataset itself, so
 * the cited date is the latest COMPLETE observation and every number matches
 * the chart. The demo dataset intentionally has a NULL tail (a basket
 * product stops being reported near the end, and the 3-day fill-forward
 * window expires) — those days are reported as unavailable, never as values.
 */
function basketScenarioAnswer(): string {
  const points = buildBasketIndex();
  const valid = points.filter((p) => p.index_value !== null);
  if (valid.length === 0) {
    return (
      "The demo basket index has no complete observation yet — the demo " +
      "period ends on " + DEMO_END_DATE + " and no day has all 15 products " +
      "priced. Missing observations stay null instead of being invented."
    );
  }
  const base = valid[0];
  const last = valid[valid.length - 1];
  const changePct =
    Math.round((((last.index_value as number) / (base.index_value as number)) - 1) * 1000) / 10;
  const missingDays = points.length - valid.length;
  return (
    "The food basket index stood at " + last.index_value + " on " +
    last.index_date + " — the latest complete observation in the demo " +
    "dataset (base = 100 on " + base.index_date + ", a rise of about " +
    changePct + "% since then). The demo period ends on " + DEMO_END_DATE +
    ", but the last " + missingDays + " days have no complete basket " +
    "observation (a product stopped being reported), so they stay null " +
    "instead of being invented."
  );
}

/**
 * Scenario answers quote values from the actual demo datasets so they agree
 * with the pages' charts and KPIs (see basketScenarioAnswer — the basket
 * answer is computed, not hardcoded, so its dates and values can never drift
 * from the dataset).
 */
const SCENARIOS: Scenario[] = [
  {
    keywords: ["basket", "index"],
    build: basketScenarioAnswer,
  },
  {
    keywords: ["usd", "dollar", "egp", "exchange"],
    build: () =>
      "In the demo dataset the US dollar moves from about EGP 48.4 to " +
      "EGP 50.4 over the year — a rise of roughly 4%. The step-like path " +
      "mimics small successive devaluations rather than one large jump.",
  },
  {
    keywords: ["gold"],
    build: () =>
      "Gold closes the demo period at about EGP 7,100 per gram for 24k " +
      "(≈ EGP 6,210 for 21k and EGP 5,330 for 18k), up close to 10% over " +
      "the year — outpacing the dollar's ~4% rise in the same window.",
  },
  {
    keywords: ["inflation", "cpi"],
    build: () =>
      "The demo CBE urban headline inflation series falls steadily from " +
      "its 2023 peak (above 30%) to roughly 12.5% YoY by October 2026. " +
      "The World Bank annual series shows the same disinflation on a " +
      "yearly cadence. Note the documented 2007-2008 and 2009-2010 source " +
      "gaps, shown as N/A rather than zero.",
  },
  {
    keywords: ["price", "prices", "cheapest", "most expensive"],
    build: () =>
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
    answer: scenario ? scenario.build() : FALLBACK_DEMO_ANSWER,
    caveat: "demo_scenarios",
  };
}

const liveRepo = new LiveApiRepository();

/** Bounded recent conversation history sent to the backend. */
const LIVE_HISTORY_MESSAGES = 8;
// Three sequential 30s Groq calls plus bounded DB reads can exceed the
// generic 15s API timeout. Keep the larger timeout scoped to chat only.
export const LIVE_ASSISTANT_TIMEOUT_MS = 120_000;

/**
 * Send the recent conversation to the real backend endpoint
 * (POST /assistant/chat). Throws on missing configuration, connection
 * failures, provider rate limits and server errors — the caller decides how
 * to display them; there is NEVER a silent Demo fallback.
 */
export async function sendLiveAssistantChat(
  messages: ChatMessage[],
  options: { signal?: AbortSignal } = {},
): Promise<LiveAssistantReply> {
  const recent = messages.slice(-LIVE_HISTORY_MESSAGES);
  const payload = recent.map((message) => ({
    role: message.role,
    content: message.text,
  }));
  const result = await liveRepo.assistantChat(payload, {
    signal: options.signal,
    timeoutMs: LIVE_ASSISTANT_TIMEOUT_MS,
  });
  const data = result.data;
  if (typeof data.answer !== "string" || !data.answer.trim()) {
    throw new Error("The assistant returned an invalid response.");
  }
  return {
    answer: data.answer,
    chart: data.chart ?? null,
    sources: Array.isArray(data.sources) ? data.sources : [],
    dataSource: result.source,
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
