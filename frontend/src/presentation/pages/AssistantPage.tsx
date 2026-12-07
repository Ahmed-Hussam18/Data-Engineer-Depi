/**
 * AI Assistant page (presentation only).
 *
 * The conversation interface is fully interactive; answers come from the
 * application-layer assistant service:
 * - Demo Mode: predefined, clearly labeled demonstration scenarios
 *   (caveat rendered on every demo answer).
 * - Live Mode: the REAL backend endpoint (POST /assistant/chat, Groq
 *   tool-calling grounded in the platform's serving views). Errors surface
 *   in the conversation — there is never a silent Demo fallback — and the
 *   optional server-built chart renders inside the answer bubble.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEMO_SCENARIO_PROMPTS,
  caveatLabel,
  getDemoAssistantReply,
  sendLiveAssistantChat,
} from "../../application/assistantService";
import { AssistantRequestGuard } from "../../application/assistantRequestGuard";
import { COMPARE_COLORS } from "../../application/compareService";
import { useDataMode } from "../../application/DataModeContext";
import type { AssistantChart, ChatMessage } from "../../domain/models";
import { AssistantMessageContent } from "../components/AssistantMessageContent";
import { SendIcon, SparkleIcon } from "../components/Icons";
import { LineChart } from "../components/LineChart";
import { ModeSwitch } from "../components/ModeSwitch";

let messageId = 0;
function nextId(): string {
  messageId += 1;
  return `msg-${messageId}`;
}

const WELCOME_LIVE: ChatMessage = {
  id: nextId(),
  role: "assistant",
  text: "Welcome! Ask about basket prices, the food basket index, USD/EGP, gold or inflation. In Live Mode I answer from the platform's real serving data — and I can draw charts from it too.",
  caveat: "none",
};

const WELCOME_DEMO: ChatMessage = {
  id: nextId(),
  role: "assistant",
  text: "Welcome! Try one of the demonstration prompts below. All answers are predefined demo scenarios — not AI-generated.",
  caveat: "demo_scenarios",
};

export function AssistantPage() {
  const { mode } = useDataMode();
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    mode === "demo" ? [WELCOME_DEMO] : [WELCOME_LIVE],
  );
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const requestGuardRef = useRef(new AssistantRequestGuard());
  const modeRef = useRef(mode);
  // Update during render so a response resolving immediately after a mode
  // change is stale even before the passive effect runs.
  modeRef.current = mode;

  // Abort and invalidate Live requests before resetting the conversation.
  useEffect(() => {
    requestGuardRef.current.cancel();
    setMessages(mode === "demo" ? [WELCOME_DEMO] : [WELCOME_LIVE]);
    setInput("");
    setPending(false);
  }, [mode]);

  // Do not leave an API request running when the assistant page unmounts.
  useEffect(() => () => requestGuardRef.current.cancel(), []);

  const scrollToLog = () => {
    requestAnimationFrame(() => {
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
    });
  };

  const send = async (event?: FormEvent, questionOverride?: string) => {
    event?.preventDefault();
    const question = (questionOverride ?? input).trim();
    if (!question || pending) return;

    const withUser: ChatMessage[] = [
      ...messages,
      { id: nextId(), role: "user", text: question },
    ];
    setMessages(withUser);
    setInput("");
    scrollToLog();

    if (mode === "demo") {
      const reply = getDemoAssistantReply(question);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "assistant",
          text: reply.answer,
          caveat: reply.caveat,
        },
      ]);
      scrollToLog();
      return;
    }

    // Live Mode request is tied to the selected mode. Switching modes or
    // unmounting aborts and invalidates it so stale replies cannot be shown.
    const requestMode = mode;
    const request = requestGuardRef.current.start();
    setPending(true);
    try {
      const reply = await sendLiveAssistantChat(withUser, {
        signal: request.signal,
      });
      if (
        !requestGuardRef.current.isCurrent(request.id) ||
        modeRef.current !== requestMode
      ) {
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "assistant",
          text: reply.answer,
          caveat: "none",
          chart: reply.chart ?? undefined,
          sources: reply.sources,
        },
      ]);
    } catch (error) {
      // Abort/stale failures are expected during a mode switch or unmount.
      if (
        request.signal.aborted ||
        !requestGuardRef.current.isCurrent(request.id) ||
        modeRef.current !== requestMode
      ) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "assistant",
          text: `The request failed: ${message}`,
          caveat: "none",
        },
      ]);
    } finally {
      if (requestGuardRef.current.isCurrent(request.id)) {
        requestGuardRef.current.finish(request.id);
        setPending(false);
        scrollToLog();
      }
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>AI Assistant</h1>
          <p>Ask about basket trends, FX, gold and inflation.</p>
        </div>
        <ModeSwitch />
      </div>

      {mode === "demo" ? (
        <div className="mode-banner">
          <strong>Demo Mode.</strong> Replies are predefined demonstration
          scenarios for the presentation — they are not AI-generated.
        </div>
      ) : (
        <div className="mode-banner mode-banner--live">
          <strong>Live Mode.</strong> Answers are AI-generated by the backend
          from the platform's real serving data (Groq tool-calling). Numbers
          come from the database — charts are drawn from the same rows.
        </div>
      )}

      <div className="assistant-layout">
        <div className="chat-log card" ref={logRef} aria-live="polite">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`chat-bubble chat-bubble--${message.role === "user" ? "user" : "assistant"}`}
            >
              {/* user messages stay PLAIN TEXT (never parsed as Markdown or
                  HTML); only assistant output goes through the safe renderer */}
              {message.role === "user" ? (
                message.text
              ) : (
                <AssistantMessageContent text={message.text} />
              )}
              {message.role === "assistant" && message.caveat && message.caveat !== "none" && (
                <span className="chat-caveat">{caveatLabel(message.caveat)}</span>
              )}
              {message.role === "assistant" && message.chart && (
                <AssistantBubbleChart chart={message.chart} />
              )}
              {message.role === "assistant" && message.sources && message.sources.length > 0 && (
                <small style={{ display: "block", color: "var(--ink-400)", marginTop: "0.4rem" }}>
                  Data: {message.sources.join(", ")}
                </small>
              )}
            </div>
          ))}
          {pending && (
            <div className="chat-bubble chat-bubble--assistant" aria-label="Assistant is thinking">
              Analyzing platform data…
            </div>
          )}
        </div>

        {mode === "demo" && (
          <div className="chip-row" aria-label="Suggested demo prompts">
            {DEMO_SCENARIO_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="chip"
                disabled={pending}
                onClick={() => {
                  setInput(prompt);
                  void send(undefined, prompt);
                }}
              >
                <SparkleIcon size={14} /> {prompt}
              </button>
            ))}
          </div>
        )}

        <form className="chat-input-row" onSubmit={(e) => void send(e)}>
          <input
            type="text"
            placeholder={mode === "demo" ? "Ask a demo question…" : "Ask a question…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Message"
            disabled={pending}
          />
          <button
            type="submit"
            className="chat-send"
            disabled={pending || !input.trim()}
            aria-label={pending ? "Assistant is thinking" : "Send message"}
          >
            <SendIcon size={16} />
            <span className="sr-only">Send</span>
          </button>
        </form>
      </div>
    </>
  );
}

/** Chart inside an answer bubble — existing LineChart, real tool rows. */
function AssistantBubbleChart({ chart }: { chart: AssistantChart }) {
  return (
    <div style={{ marginTop: "0.5rem" }}>
      <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-500)", marginBottom: "0.25rem" }}>
        {chart.title}
      </div>
      <LineChart
        height={200}
        series={chart.series.map((series, index) => ({
          label: series.label,
          color: COMPARE_COLORS[index % COMPARE_COLORS.length],
          points: series.points.map((point) => ({
            date: point.date,
            value: point.value,
          })),
        }))}
        formatY={(value) => value.toLocaleString("en-US")}
      />
    </div>
  );
}
