# STATE.md — FinAlly AI Trading Workstation

## Project Reference

- **Name**: FinAlly — AI Trading Workstation
- **Core Value**: A user can open the app, see live prices stream, and immediately ask the AI to analyze their portfolio and execute trades — all without login, configuration, or setup
- **Stack**: Next.js (TypeScript, static export) + Express (Node.js/TypeScript) + SQLite (better-sqlite3) + SSE + Vercel AI SDK + OpenRouter
- **Deployment**: Single Docker container on port 8000; SQLite via named volume `finally-data`
- **ROADMAP**: `.planning/ROADMAP.md`
- **REQUIREMENTS**: `.planning/REQUIREMENTS.md`
- **PLAN**: `planning/PLAN.md`

## Current Position

- **Milestone**: v1.0 MVP
- **Current Phase**: 0 (not started)
- **Active Plan**: None
- **Last Action**: Roadmap created

## Phase Status

| Phase | Name | Status | Plans |
|-------|------|--------|-------|
| 1 | Foundation | Pending | TBD |
| 2 | Live Market Data & Watchlist | Pending | TBD |
| 3 | Portfolio Trading | Pending | TBD |
| 4 | AI Chat | Pending | TBD |
| 5 | Main Chart, Massive API & Testing | Pending | TBD |

## Performance Metrics

- Phases planned: 5
- Phases completed: 0
- Requirements mapped: 50/50
- Plans created: 0
- Plans completed: 0

## Accumulated Context

### Key Decisions

| Decision | Rationale |
|----------|-----------|
| SSE over WebSockets | One-way push is sufficient; simpler, universal browser support |
| Static Next.js export served by Express | Single origin, no CORS, one port, one container |
| SQLite over Postgres | No multi-user = no need for a DB server; zero config |
| Single Docker container | One `docker run` command for students; no service orchestration |
| Market orders only | Eliminates order book logic; dramatically simpler portfolio math |
| GBM simulator as default | No external dependency; correlated moves across 20-ticker universe |
| Named Docker volume `finally-data` | Cross-platform consistency (avoids WSL path issues) |
| Generic API envelope `{status, message, data}` | Consistent error/success shape across all endpoints |
| Named SSE events + batch payloads | Minimize overhead and frontend re-renders |
| TradingView Lightweight Charts | Canvas-based, top-tier streaming performance, dark theme |
| Vercel AI SDK + OpenRouter | Structured outputs with Zod; model-agnostic via `AI_MODEL` env var |
| Decoupled trade execution | LLM returns intent; backend executes + generates `execution_results` |
| `LLM_MOCK=true` mode | Zero-config dev + fast E2E tests without an API key |

### Architecture Notes

- Ticker universe (simulator): 20 stocks — AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX, AMD, INTC, DIS, PYPL, BA, CSCO, PEP, KO, XOM, WMT
- Default watchlist: 10 tickers (AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX)
- Starting cash: $10,000 (hardcoded, `user_id = "default"`)
- DB path in container: `/app/db/finally.db`
- SSE endpoint: `GET /api/stream/prices` — emits `price_update` (batch, ~500ms) and `ping` (heartbeat, 15s)
- AI model default: `gpt-oss-120b` via `AI_MODEL` env var

### Todos

- [ ] Plan Phase 1 (run `/gsd-plan-phase 1`)

### Blockers

None

## Session Continuity

**Next action**: Run `/gsd-plan-phase 1` to plan the Foundation phase.

**Context for next session**: Project is freshly initialized. No code exists yet. Start with Phase 1 to scaffold the Docker + Express + SQLite skeleton before any features are built.

---
*STATE.md initialized: 2026-11-30*
*Last updated: 2026-11-30 — roadmap created, 5 phases defined, 50/50 requirements mapped*
