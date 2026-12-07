# Egypt Economic Intelligence — Frontend

React 19 + Vite + TypeScript SPA following Clean Architecture, with two
explicit operating modes: **Live Mode** (FastAPI backend) and **Demo Mode**
(deterministic mock data for the graduation presentation).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 (whitelisted in the API CORS config)
```

Point the app at the backend through `.env` (copy `.env.example`):

```
VITE_API_BASE_URL=http://localhost:8000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server (port 5173) |
| `npm run build` | Type-check + production build (`dist/`) |
| `npm run preview` | Serve the production build (port 4173) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config) |
| `npm run test` | Vitest unit tests (domain, mock consistency, repositories) |
| `npm run icons` | Regenerate favicon.ico / apple-touch-icon / PWA icons from the logo SVG |
| `node scripts/responsive-check.mjs` | Playwright checks at 360/390/768/1024/1440/1920 px |
| `node scripts/live-mode-check.mjs` | Live-error / Demo-fallback behavior checks (no screenshots) |

The full catalog of project scripts (root `scripts/` and `frontend/scripts/`,
with purposes, prerequisites and side effects) lives in
[`docs/scripts.md`](../docs/scripts.md).

## Architecture

```
src/
├── domain/           pure models + calculations shared by BOTH modes
│   ├── models.ts     the single data contract (mirrors api/main.py schemas)
│   ├── calculations.ts  base-100 normalization, recency rules, N/A rules
│   └── format.ts     presentation formatting ("N/A", never 0 for missing)
├── infrastructure/
│   ├── api/          centralized API config + HTTP client (X-Data-Source header)
│   ├── repositories/ contract + liveRepositories + demoRepositories
│   └── mock/         deterministic demo datasets (isolated; never imported by UI)
├── application/      DataModeContext (centralized Live/Demo switch),
│   data hooks, compare + assistant services
└── presentation/     pages, layout (sidebar / top bar / bottom nav / drawer),
    components (charts, badges, states), design-token CSS
```

Rules enforced by tests (`tests/repositories/contractParity.test.ts`):

- presentation code never imports mock data or calls `fetch()` directly;
- the live repository never imports the mock layer — a failed Live request
  is surfaced as an error, never silently replaced;
- Demo and Live repositories implement the same `PlatformRepository`
  contract.

## Modes

- Switch via the **Live / Demo** segmented control (desktop sidebar, mobile
  "More" drawer). Persisted in `localStorage`, never switched automatically.
- Live Mode reads the real backend and labels data with the `X-Data-Source`
  response header (`primary` / `demo_fallback`).
- Demo Mode serves deterministic sample datasets that mirror the backend
  schemas, clearly labeled "Demo data" everywhere.

## Known backend dependencies

- `serving.v_fx_gold_daily` (sql/65) is exposed through `GET /fx-gold/history`
  and is used in Live Mode; Demo Mode serves labeled demo data for the same
  contract. `v_fx_gold_vs_index` remains unexposed by `api/main.py`.
- The AI Assistant works in **Live Mode** through the real backend endpoint
  `POST /assistant/chat` (Groq-backed, answering from the platform's serving
  views via allowlisted read-only tools, with optional charts built from
  actual rows). **Demo Mode** serves clearly labeled predefined scenarios.
  The Groq API key stays on the backend (`.env`) and never reaches the
  frontend. Without `GROQ_API_KEY` the chat endpoint answers HTTP 503
  "not configured" while every other route keeps working.
