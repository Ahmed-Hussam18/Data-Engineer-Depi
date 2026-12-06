/**
 * Centralized API configuration.
 *
 * The ONLY place the API base URL is defined. Components and pages never
 * hardcode URLs. Default: http://localhost:8000 (the local FastAPI stack),
 * overridable through VITE_API_BASE_URL (see .env.example).
 */
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export const endpoints = {
  health: "/health",
  latestPrices: "/prices/latest",
  productHistory: (productId: string): string =>
    `/products/${encodeURIComponent(productId)}/history`,
  basketIndex: "/index",
  pipelineStatus: "/pipeline/status",
  pipelineSources: "/pipeline/sources",
  indicators: "/indicators",
  fxGoldHistory: "/fx-gold/history",
  assistantChat: "/assistant/chat",
} as const;
