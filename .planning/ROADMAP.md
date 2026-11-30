# Roadmap: FinAlly

## Milestones

🚧 **v1.0 MVP** — AI-powered trading workstation: live prices, portfolio trading, AI chat

## Phases

- [ ] **Phase 1: Foundation** - Runnable Docker skeleton with SQLite, health endpoint, and Express serving static Next.js
- [ ] **Phase 2: Live Market Data & Watchlist** - GBM simulator streaming live prices via SSE; watchlist panel with sparklines and price flash
- [ ] **Phase 3: Portfolio Trading** - Buy/sell market orders, positions table, portfolio heatmap, P&L chart, and trade bar
- [ ] **Phase 4: AI Chat** - LLM integration with structured output, auto-trade execution, inline status badges, and mock mode
- [ ] **Phase 5: Main Chart, Massive API & Testing** - Detailed ticker chart, Massive/Polygon API adapter, and full unit + E2E test suite

## Phase Details

### Phase 1: Foundation
**Goal:** A developer can `docker run` the app and reach a working endpoint with seeded data and a rendered frontend shell.
**Mode:** mvp
**Depends on:** Nothing (first phase)
**Requirements:** INFRA-01, INFRA-02, INFRA-03, INFRA-04, INFRA-05, INFRA-06, INFRA-10
**Success Criteria** (what must be TRUE):
  1. Running `scripts/start_linux.sh` (or `start_windows.ps1`) builds the Docker image and starts the container on port 8000 without errors
  2. `GET /api/health` returns JSON with `status: true`, uptime, mode (simulator), and timestamp
  3. Opening `http://localhost:8000` in a browser renders the app shell (dark terminal layout, no blank page or 404)
  4. SQLite database file exists in the named volume on first run with default user ($10k cash) and 10 watchlist tickers seeded
  5. `scripts/stop_linux.sh` stops and removes the container while preserving the data volume
**Plans:** TBD
**UI hint**: yes

---

### Phase 2: Live Market Data & Watchlist
**Goal:** A user opens the app and immediately sees live prices streaming for their watchlist with mini sparkline charts and color-coded price flashes.
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** MKTD-01, MKTD-02, MKTD-04, MKTD-05, MKTD-06, WTCH-01, WTCH-02, WTCH-03, WTCH-04, VIZ-01, VIZ-06
**Success Criteria** (what must be TRUE):
  1. The watchlist panel displays 10 default tickers (AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX) with live-updating prices at ~500ms intervals
  2. Each price update flashes the ticker row green (uptick) or red (downtick) with a ~500ms CSS fade animation
  3. Each watchlist ticker shows a sparkline mini-chart seeded from recent history and updating live from the SSE stream
  4. User can add a ticker from the 20-stock simulator universe; adding an unsupported ticker shows a clear validation error
  5. User can remove a ticker from the watchlist; a green/yellow/red connection status dot is visible in the header
**Plans:** TBD
**UI hint**: yes

---

### Phase 3: Portfolio Trading
**Goal:** A user can buy and sell shares with market orders, monitor their positions in a live table, and visualize portfolio composition and P&L over time.
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** PORT-01, PORT-02, PORT-03, PORT-04, PORT-05, PORT-06, PORT-07, PORT-08, PORT-09, PORT-10, POS-01, POS-02, POS-03, TBAR-01, TBAR-02, VIZ-04, VIZ-05
**Success Criteria** (what must be TRUE):
  1. User starts with $10,000 cash; buying shares reduces cash and adds a row to the positions table with correct ticker, quantity, avg cost, current price, and unrealized P&L
  2. Selling all shares of a position removes that row from the positions table automatically; selling more shares than held is rejected with an error
  3. The portfolio heatmap (treemap) shows each position as a rectangle sized by weight and colored by P&L (green = profit, red = loss)
  4. The P&L chart displays total portfolio value over time drawn from portfolio snapshots (recorded every 30s and immediately after each trade)
  5. Cash balance and total portfolio value in the header update live; resetting the portfolio (`POST /api/portfolio/reset`) returns to $10,000 cash with no positions
**Plans:** TBD
**UI hint**: yes

---

### Phase 4: AI Chat
**Goal:** A user can send natural language messages to the AI assistant, which analyzes their portfolio and executes trades and watchlist changes on their behalf — with execution status shown inline.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, CHAT-06, CHAT-07, CHAT-08, CHAT-09, CHAT-10, WTCH-05
**Success Criteria** (what must be TRUE):
  1. User can type a message in the chat panel (e.g., "Buy 5 shares of AAPL") and receive an AI response within ~2 seconds that reflects the current portfolio context
  2. Trades requested by the AI execute automatically; the chat message shows a green badge for filled orders and a red badge with reason for rejected orders
  3. The AI can add or remove tickers from the watchlist via `watchlist_changes` in its structured response
  4. Conversation history persists across page refresh (loaded from the database on page load)
  5. When `LLM_MOCK=true` or no API key is set, the backend returns deterministic mock responses enabling zero-config development and testing
**Plans:** TBD
**UI hint**: yes

---

### Phase 5: Main Chart, Massive API & Testing
**Goal:** A user can click any ticker to view a detailed chart seeded from history and streaming live; the system optionally pulls real market data; and the full test suite passes.
**Mode:** mvp
**Depends on:** Phase 4
**Requirements:** MKTD-03, MKTD-07, VIZ-02, VIZ-03, INFRA-07, INFRA-08, INFRA-09
**Success Criteria** (what must be TRUE):
  1. Clicking a ticker in the watchlist loads the main chart instantly with historical price ticks from `GET /api/prices/history/{ticker}`, then appends new ticks live from the SSE stream
  2. When `MASSIVE_API_KEY` is set, the backend switches to polling the Massive/Polygon REST API for market data; unsupported tickers are rejected with a validation error
  3. Backend Vitest unit tests pass covering: market data, portfolio accounting, API routes, LLM parsing, and SSE events
  4. Frontend React Testing Library + Vitest tests pass covering: price flash, chart mounting, positions display, chat badges, and SSE event handling
  5. E2E Playwright tests pass for all core flows: fresh start, watchlist CRUD, buy/sell, chart switching, AI chat (mocked), AI trade rejection, and SSE reconnect resilience
**Plans:** TBD
**UI hint**: yes

---

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation | 0/? | Not started | - |
| 2. Live Market Data & Watchlist | 0/? | Not started | - |
| 3. Portfolio Trading | 0/? | Not started | - |
| 4. AI Chat | 0/? | Not started | - |
| 5. Main Chart, Massive API & Testing | 0/? | Not started | - |

---
*Roadmap created: 2026-11-30*
*Last updated: 2026-11-30 after initialization from planning/PLAN.md*
