/**
 * Minimal HTTP client for the FastAPI backend.
 *
 * - JSON parsing + timeout + abort support.
 * - Captures the X-Data-Source response header ("primary" | "demo_fallback")
 *   exactly as documented in api/main.py. The data source is NEVER inferred
 *   from the response body.
 * - Errors surface as typed errors; the caller decides how to display them.
 *   This client NEVER falls back to mock data — silent fallbacks are
 *   explicitly forbidden (project spec, section 7.A).
 */
import { API_BASE_URL } from "./apiConfig";
import type { ApiDataSource } from "../../domain/models";

const DEFAULT_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface FetchJsonResult<T> {
  data: T;
  dataSource: ApiDataSource | null;
}

function parseDataSourceHeader(header: string | null): ApiDataSource | null {
  if (header === "primary" || header === "demo_fallback") return header;
  return null;
}

export async function fetchJson<T>(
  path: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<FetchJsonResult<T>> {
  return requestJson<T>("GET", path, undefined, options);
}

/**
 * POST variant with the exact same contract as fetchJson: JSON body, JSON
 * parsing, timeout/abort support, X-Data-Source captured from the response
 * header only, and errors surfaced as typed errors (never fallbacks).
 */
export async function postJson<T>(
  path: string,
  body: unknown,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<FetchJsonResult<T>> {
  return requestJson<T>("POST", path, JSON.stringify(body), options);
}

async function requestJson<T>(
  method: "GET" | "POST",
  path: string,
  jsonBody: string | undefined,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<FetchJsonResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  // Propagate an external abort (e.g. a mode switch or component unmount).
  // Also handle signals that were aborted before this request started.
  const externalSignal = options.signal;
  const propagateAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener("abort", propagateAbort, { once: true });
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(jsonBody !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body: jsonBody,
    });
    if (!response.ok) {
      let detail = response.statusText;
      try {
        const errorBody = (await response.json()) as { detail?: string };
        if (errorBody?.detail) detail = errorBody.detail;
      } catch {
        // body was not JSON; keep the status text
      }
      throw new ApiError(`API ${response.status}: ${detail}`, response.status);
    }
    return {
      data: (await response.json()) as T,
      dataSource: parseDataSourceHeader(response.headers.get("X-Data-Source")),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("Request aborted or timed out", 0);
    }
    // fetch() network failures (server down, DNS, CORS) land here.
    throw new ApiError(
      `Backend unreachable at ${API_BASE_URL}${path}`,
      0,
    );
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", propagateAbort);
  }
}
