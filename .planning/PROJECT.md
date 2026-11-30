# FinAlly — AI Trading Workstation

## What This Is

FinAlly (Finance Ally) is an AI-powered trading workstation that streams live market data, lets users trade a simulated portfolio, and integrates an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It is built as a full-stack application in a single Docker container and looks and feels like a modern Bloomberg terminal with an AI copilot. This is the capstone project for an agentic AI coding course, built entirely by coding agents.

## Core Value

A user can open the app, see live prices stream, and immediately ask the AI to analyze their portfolio and execute trades — all without login, configuration, or setup.

## Context

- **Stack**: Next.js (TypeScript, static export) frontend served by Express (Node.js/TypeScript) backend; SQLite (better-sqlite3); Server-Sent Events for real-time streaming; Vercel AI SDK + OpenRouter for LLM integration
- **Data**: Geometric Brownian Motion simulator by default (20-ticker universe), optional Massive/Polygon.io REST API if `MASSIVE_API_KEY` is set
- **Deployment**: Single Docker container, single port 8000; SQLite persisted via named Docker volume `finally-data`
- **No auth**: Single-user, hardcoded `user_id = "default"` — schema is multi-user-ready but no authentication layer
- **Built by agents**: Agents interact via files in `planning/`; `planning/PLAN.md` is the master specification

## Constraints

- **Tech Stack**: Node.js/TypeScript full-stack, Next.js static export, Express, SQLite (better-sqlite3), SSE — no WebSockets, no Postgres, no authentication
- **Single Container**: One Docker container, one port (8000), no docker-compose for production
- **Market orders only**: No limit orders, no order book, no partial fills complexity — instant fill at current price
- **Ticker Universe (Simulator)**: Fixed 20-stock universe; requests for unlisted tickers rejected with 400
- **Charting**: TradingView Lightweight Charts (`lightweight-charts`) for all charts and sparklines
- **AI**: Vercel AI SDK + `@openrouter/ai-sdk-provider`, structured output with Zod; model configurable via `AI_MODEL` env var (default `gpt-oss-120b`)
- **LLM responses**: Non-streaming (no token-by-token); fast inference on OpenRouter delivers within 1-2s
- **Testing**: Backend (Vitest), Frontend (React Testing Library + Vitest), E2E (Playwright via docker-compose.test.yml)

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Live price streaming via SSE with named events (`price_update` batch, `ping` heartbeat)
- [ ] Simulated portfolio with $10,000 starting cash, market-order buy/sell, weighted avg cost accounting
- [ ] Watchlist management (10 default tickers; add/remove from 20-ticker universe or Massive API)
- [ ] Main chart seeded from price history endpoint, updated live from SSE ticks
- [ ] Sparkline mini-charts in watchlist seeded from watchlist endpoint, updated live
- [ ] Portfolio heatmap (treemap) sized by weight, colored by P&L
- [ ] P&L chart from portfolio_snapshots (30s snapshots, downsampled retention policy)
- [ ] Positions table with ticker, qty, avg cost, current price, unrealized P&L, % change
- [ ] AI chat panel: portfolio context injection, structured JSON output, auto trade execution, inline status badges
- [ ] LLM mock mode (`LLM_MOCK=true`) for fast E2E tests and dev without API key
- [ ] SQLite schema with startup initialization, seed data, zero-quantity position cleanup
- [ ] Single Docker container build, start/stop scripts for Linux and Windows
- [ ] E2E Playwright tests covering core user flows

### Out of Scope

- Multi-user authentication — hardcoded single user; schema is multi-user-ready
- Limit orders / order book — market orders only by design
- WebSockets — SSE is sufficient for one-way push
- Real-time streaming LLM responses — non-streaming response with spinner
- Mobile-first design — desktop-first, tablet functional
- Cloud deployment (Terraform/App Runner) — stretch goal only
- OAuth / social login — no auth layer at all

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| SSE over WebSockets | One-way push is all we need; simpler, universal browser support | — Pending |
| Static Next.js export served by Express | Single origin, no CORS, one port, one container | — Pending |
| SQLite over Postgres | No multi-user = no need for a DB server; zero config, self-contained | — Pending |
| Single Docker container | Students run one command; no service orchestration | — Pending |
| Market orders only | Eliminates order book logic; dramatically simpler portfolio math | — Pending |
| Geometric Brownian Motion simulator | No external dependency by default; correlated moves, 20-ticker universe | — Pending |
| Named Docker volume `finally-data` | Cross-platform consistency (Windows/macOS/Linux WSL path issues avoided) | — Pending |
| Generic API envelope `{status, message, data}` | Consistent error/success shape across all endpoints | — Pending |
| Named SSE events + batch payloads | Minimize overhead and frontend re-renders | — Pending |
| TradingView Lightweight Charts | Canvas-based, top-tier streaming performance, dark theme, minimal bundle | — Pending |
| Vercel AI SDK + OpenRouter | Structured outputs with Zod; model-agnostic via `AI_MODEL` env var | — Pending |
| Decoupled trade execution | LLM returns intent; backend executes + generates `execution_results`; no multi-turn recovery | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-11-30 after initialization from planning/PLAN.md*
