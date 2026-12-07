/**
 * Safe Markdown renderer for AI Assistant responses.
 *
 * Assistant output is UNTRUSTED content (model-generated). This component
 * renders it with `react-markdown` + `remark-gfm`, which map Markdown to
 * typed React elements without ever injecting raw HTML:
 *
 * - Raw HTML in the Markdown is never rendered (no `rehype-raw` is used,
 *   and `react-markdown` drops HTML nodes by default), so `<script>` and
 *   inline event handlers cannot become active DOM.
 * - Link/img URLs pass through react-markdown's default URL transform,
 *   which only allows safe protocols (`http`, `https`, `mailto`,
 *   `irc`, `ircs`, `xmpp`) — `javascript:` and `data:` URLs are stripped.
 * - Images are additionally replaced by their alt text: the assistant has
 *   no reason to load remote resources.
 * - Links open in a new tab with `rel="noopener noreferrer"`.
 *
 * User messages are NOT rendered here — the page keeps rendering them as
 * plain text so user input is never interpreted as Markdown or HTML.
 */
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Only http(s)/mailto links become clickable; anything else stays text. */
function isSafeHttpUrl(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const components: Components = {
  // links: http(s) only, new tab, no opener
  a: ({ node: _node, children, href, ...rest }) => {
    if (typeof href !== "string" || !isSafeHttpUrl(href)) {
      return <span>{children}</span>;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        {...rest}
      >
        {children}
      </a>
    );
  },
  // images: never load remote resources — render the alt text instead
  img: ({ node: _node, alt }) => <span>{alt}</span>,
  // tables: horizontal scrolling wrapper so wide tables never overflow
  // the chat bubble or the page
  table: ({ node: _node, children, ...rest }) => (
    <div className="assistant-markdown__table-wrap">
      <table {...rest}>{children}</table>
    </div>
  ),
};

export function AssistantMessageContent({ text }: { text: string }) {
  return (
    <div className="assistant-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={components}
        // raw HTML is never parsed into elements (default behavior; the
        // explicit prop documents the security posture)
        skipHtml
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
