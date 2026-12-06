/**
 * Owns the currently active assistant request.
 *
 * Starting a newer request aborts the previous one. Cancelling also advances
 * the generation so any late response is ignored even if the transport cannot
 * stop immediately.
 */
export interface AssistantRequestHandle {
  id: number;
  signal: AbortSignal;
}

export class AssistantRequestGuard {
  private generation = 0;
  private activeController: AbortController | null = null;

  start(): AssistantRequestHandle {
    this.activeController?.abort();
    const controller = new AbortController();
    const id = ++this.generation;
    this.activeController = controller;
    return { id, signal: controller.signal };
  }

  cancel(): void {
    this.generation += 1;
    this.activeController?.abort();
    this.activeController = null;
  }

  isCurrent(id: number): boolean {
    return id === this.generation;
  }

  finish(id: number): void {
    if (this.isCurrent(id)) {
      this.activeController = null;
    }
  }
}
