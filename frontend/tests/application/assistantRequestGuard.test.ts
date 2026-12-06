import { describe, expect, it } from "vitest";
import { AssistantRequestGuard } from "../../src/application/assistantRequestGuard";

describe("AssistantRequestGuard", () => {
  it("aborts and invalidates a pending request when the mode changes", () => {
    const guard = new AssistantRequestGuard();
    const request = guard.start();

    guard.cancel();

    expect(request.signal.aborted).toBe(true);
    expect(guard.isCurrent(request.id)).toBe(false);
  });

  it("invalidates the previous request when a newer request starts", () => {
    const guard = new AssistantRequestGuard();
    const first = guard.start();
    const second = guard.start();

    expect(first.signal.aborted).toBe(true);
    expect(guard.isCurrent(first.id)).toBe(false);
    expect(guard.isCurrent(second.id)).toBe(true);
  });

  it("does not let finishing an old request clear the current generation", () => {
    const guard = new AssistantRequestGuard();
    const first = guard.start();
    const second = guard.start();

    guard.finish(first.id);

    expect(guard.isCurrent(second.id)).toBe(true);
  });
});
