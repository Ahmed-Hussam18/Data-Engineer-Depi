/**
 * AI Assistant page (presentation only).
 *
 * The conversation interface is fully interactive; answers come from the
 * application-layer assistant service:
 * - Demo Mode: predefined, clearly labeled demonstration scenarios
 *   (caveat rendered on every demo answer).
 * - Live Mode: the backend has no AI endpoint yet — every reply says so
 *   instead of pretending operational AI exists.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEMO_SCENARIO_PROMPTS,
  caveatLabel,
  getDemoAssistantReply,
  getLiveAssistantReply,
} from "../../application/assistantService";
import { useDataMode } from "../../application/DataModeContext";
import type { ChatMessage } from "../../domain/models";
import { SendIcon, SparkleIcon } from "../components/Icons";

let messageId = 0;
function nextId(): string {
  messageId += 1;
  return `msg-${messageId}`;
}

const WELCOME_LIVE: ChatMessage = {
  id: nextId(),
  role: "assistant",
  text: "Welcome! Ask a question about the Egyptian economy. Note: the AI backend endpoint is not implemented yet, so in Live Mode I can only show the connection status instead of answers.",
  caveat: "endpoint_unavailable",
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
  const logRef = useRef<HTMLDivElement>(null);

  // reset the conversation when the mode changes so demo and live
  // conversations never mix
  useEffect(() => {
    setMessages(mode === "demo" ? [WELCOME_DEMO] : [WELCOME_LIVE]);
    setInput("");
  }, [mode]);

  const send = (event?: FormEvent, questionOverride?: string) => {
    event?.preventDefault();
    const question = (questionOverride ?? input).trim();
    if (!question) return;
    const reply =
      mode === "demo"
        ? getDemoAssistantReply(question)
        : getLiveAssistantReply(question);
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "user", text: question },
      { id: nextId(), role: "assistant", text: reply.answer, caveat: reply.caveat },
    ]);
    setInput("");
    requestAnimationFrame(() => {
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
    });
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>AI Assistant</h1>
          <p>Ask about basket trends, FX, gold and inflation.</p>
        </div>
        <span className={`badge ${mode === "demo" ? "badge--demo" : "badge--live"}`}>
          {mode === "demo" ? "Demo scenarios" : "Live — endpoint pending"}
        </span>
      </div>

      {mode === "demo" ? (
        <div className="mode-banner">
          <strong>Demo Mode.</strong> Replies are predefined demonstration
          scenarios for the presentation — they are not AI-generated.
        </div>
      ) : (
        <div className="mode-banner mode-banner--live">
          <strong>Live Mode.</strong> The backend does not expose an AI
          assistant endpoint yet. Switch to Demo Mode to preview the
          conversation experience with labeled sample answers.
        </div>
      )}

      <div className="assistant-layout">
        <div className="chat-log card" ref={logRef} aria-live="polite">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`chat-bubble chat-bubble--${message.role === "user" ? "user" : "assistant"}`}
            >
              {message.text}
              {message.role === "assistant" && message.caveat && message.caveat !== "none" && (
                <span className="chat-caveat">{caveatLabel(message.caveat)}</span>
              )}
            </div>
          ))}
        </div>

        {mode === "demo" && (
          <div className="chip-row" aria-label="Suggested demo prompts">
            {DEMO_SCENARIO_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="chip"
                onClick={() => {
                  setInput(prompt);
                  send(undefined, prompt);
                }}
              >
                <SparkleIcon size={14} /> {prompt}
              </button>
            ))}
          </div>
        )}

        <form className="chat-input-row" onSubmit={send}>
          <input
            type="text"
            placeholder={mode === "demo" ? "Ask a demo question…" : "Ask a question…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Message"
          />
          <button type="submit" className="chat-send" disabled={!input.trim()}>
            <SendIcon size={16} />
            <span className="sr-only">Send</span>
          </button>
        </form>
      </div>
    </>
  );
}
