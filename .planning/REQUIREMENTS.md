# Requirements: FinAlly — AI Trading Workstation

**Defined:** 2026-11-30
**Core Value:** A user can open the app, see live prices stream, and immediately ask the AI to analyze their portfolio and execute trades — all without login, configuration, or setup.

## v1 Requirements

Requirements for the initial build. Each maps to exactly one roadmap phase.

### Market Data (MKTD)

- [ ] **MKTD-01**: User sees live price updates streaming for all watched tickers at ~500ms intervals via SSE
- [ ] **MKTD-02**: User sees prices flash green (uptick) or red (downtick) with ~500ms CSS fade animation
- [ ] **MKTD-03**: User can connect to live data via Massive/Polygon REST API when `MASSIVE_API_KEY` is set
- [ ] **MKTD-04**: System falls back to built-in GBM simulator (20-ticker universe) when no API key is set
- [ ] **MKTD-05**: Backend maintains an in-memory 100-tick history buffer per ticker for instant chart seeding
- [ ] **MKTD-06**: SSE stream emits named events: `price_update` (batch array every ~500ms) and `ping` (heartbeat every 15s)
- [ ] **MKTD-07**: Price history endpoint `GET /api/prices/history/{ticker}?limit=100` returns recent ticks for main chart seeding

### Portfolio (PORT)

- [ ] **PORT-01**: User starts with $10,000 virtual cash balance with no login required
- [ ] **PORT-02**: User can buy shares at current market price (market order, instant fill, no fees)
- [ ] **PORT-03**: User can sell shares at current market price (market order, instant fill)
- [ ] **PORT-04**: System rejects buy if insufficient cash, sell if more shares than held
- [ ] **PORT-05**: System uses weighted average cost accounting on subsequent buys
- [ ] **PORT-06**: System deletes position row when position is fully liquidated (quantity = 0)
- [ ] **PORT-07**: System records portfolio value snapshots every 30 seconds to `portfolio_snapshots`
- [ ] **PORT-08**: System snapshots portfolio immediately after each trade execution
- [ ] **PORT-09**: System applies retention/downsampling: full 30s fidelity for 24h, 1h intervals for 1-30 days, pruned beyond 30 days
- [ ] **PORT-10**: User can reset portfolio to $10,000 cash, wiping positions, trades, and watchlist

### Watchlist (WTCH)

- [ ] **WTCH-01**: User sees 10 default tickers on first launch: AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX
- [ ] **WTCH-02**: User can add a ticker to the watchlist from the 20-ticker simulator universe
- [ ] **WTCH-03**: User can remove a ticker from the watchlist
- [ ] **WTCH-04**: System rejects add requests for tickers outside the 20-ticker simulator universe with a clear validation error
- [ ] **WTCH-05**: User can add/remove watchlist tickers via AI chat

### Visualization (VIZ)

- [ ] **VIZ-01**: User sees sparkline mini-charts beside each ticker in the watchlist, seeded from watchlist API and updated live via SSE
- [ ] **VIZ-02**: User can click a ticker to view a larger time-series chart in the main chart area
- [ ] **VIZ-03**: Main chart seeds instantly from `GET /api/prices/history/{ticker}` on selection, then appends SSE ticks live
- [ ] **VIZ-04**: User sees a portfolio heatmap (treemap) where rectangles are positions, sized by portfolio weight, colored by P&L
- [ ] **VIZ-05**: User sees a P&L chart showing total portfolio value over time from `portfolio_snapshots`
- [ ] **VIZ-06**: User sees connection status indicator: green (connected), yellow (reconnecting), red (disconnected)

### Positions (POS)

- [ ] **POS-01**: User sees a positions table with: ticker, quantity, avg cost, current price, unrealized P&L, % change
- [ ] **POS-02**: Positions with zero quantity are excluded from the positions table automatically
- [ ] **POS-03**: User sees live current price in positions table updated from SSE stream

### Trade Bar (TBAR)

- [ ] **TBAR-01**: User can enter a ticker symbol and quantity and click Buy or Sell to execute a market order
- [ ] **TBAR-02**: User sees cash balance and total portfolio value in the header, updating live

### AI Chat (CHAT)

- [ ] **CHAT-01**: User can send a natural language message to the AI assistant in a docked chat panel
- [ ] **CHAT-02**: System injects current portfolio context (cash, positions with P&L, watchlist with live prices, total value) into every LLM prompt
- [ ] **CHAT-03**: System injects recent conversation history into every LLM prompt
- [ ] **CHAT-04**: LLM returns structured JSON: `{message, trades[], watchlist_changes[]}`
- [ ] **CHAT-05**: System auto-executes trades specified by LLM without confirmation dialog
- [ ] **CHAT-06**: System generates `execution_results` for each AI-requested trade: `{ticker, side, quantity, status: "filled"|"rejected", price, reason}`
- [ ] **CHAT-07**: User sees inline status badges in chat: green check for filled orders, red badge for rejected trades
- [ ] **CHAT-08**: User sees conversation history loaded from database on page refresh
- [ ] **CHAT-09**: System returns deterministic mock LLM responses when `LLM_MOCK=true` or `OPENROUTER_API_KEY` is absent
- [ ] **CHAT-10**: AI can add/remove tickers from watchlist via `watchlist_changes` in structured output

### Infrastructure (INFRA)

- [ ] **INFRA-01**: SQLite database initializes schema and seeds default data on first server startup, before `app.listen()`
- [ ] **INFRA-02**: Application runs as a single Docker container on port 8000 (Express serves both API and static Next.js export)
- [ ] **INFRA-03**: SQLite database persists via named Docker volume `finally-data` mounted to `/app/db`
- [ ] **INFRA-04**: `scripts/start_linux.sh` builds and runs the Docker container with correct volume and env-file flags
- [ ] **INFRA-05**: `scripts/stop_linux.sh` stops and removes the container while preserving the data volume
- [ ] **INFRA-06**: `scripts/start_windows.ps1` and `scripts/stop_windows.ps1` provide PowerShell equivalents
- [ ] **INFRA-07**: E2E Playwright tests in `test/` cover: fresh start, watchlist CRUD, buy/sell, chart switching, AI chat (mocked), AI trade rejection, SSE resilience
- [ ] **INFRA-08**: Backend unit tests (Vitest) cover: market data, portfolio accounting, API routes, LLM parsing, SSE events
- [ ] **INFRA-09**: Frontend unit tests (React Testing Library + Vitest) cover: price flash, chart mounting, positions display, chat badges, SSE event handling
- [ ] **INFRA-10**: `GET /api/health` returns server status, uptime, mode (simulator/live), and timestamp

## v2 Requirements

Deferred — not in current roadmap.

### Authentication & Multi-User

- **AUTH-01**: User can create an account and log in
- **AUTH-02**: Session persists across browser refresh (beyond single-user default)
- **AUTH-03**: Multiple users can have separate portfolios

### Advanced Trading

- **TRADE-01**: User can place limit orders
- **TRADE-02**: User can view open orders
- **TRADE-03**: Partial fills supported

### Deployment & Ops

- **OPS-01**: Terraform configuration for AWS App Runner deployment
- **OPS-02**: LLM response streaming (token-by-token)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Multi-user authentication | Hardcoded single user; schema is multi-user-ready but auth adds scope |
| Limit orders / order book | Market orders only by design; eliminates partial fill complexity |
| WebSockets | SSE is sufficient for one-way push; simpler, universal support |
| Streaming LLM responses | Non-streaming; fast inference on OpenRouter delivers within 1-2s |
| Mobile-first design | Desktop-first; tablet functional |
| Cloud deployment config | Stretch goal (Terraform/App Runner); not part of core build |
| OAuth / social login | No auth layer at all in v1 |

## Traceability

Updated after roadmap creation (2026-11-30).

| Requirement | Phase | Status |
|-------------|-------|--------|
| INFRA-01 | Phase 1: Foundation | Pending |
| INFRA-02 | Phase 1: Foundation | Pending |
| INFRA-03 | Phase 1: Foundation | Pending |
| INFRA-04 | Phase 1: Foundation | Pending |
| INFRA-05 | Phase 1: Foundation | Pending |
| INFRA-06 | Phase 1: Foundation | Pending |
| INFRA-10 | Phase 1: Foundation | Pending |
| MKTD-01 | Phase 2: Live Market Data & Watchlist | Pending |
| MKTD-02 | Phase 2: Live Market Data & Watchlist | Pending |
| MKTD-04 | Phase 2: Live Market Data & Watchlist | Pending |
| MKTD-05 | Phase 2: Live Market Data & Watchlist | Pending |
| MKTD-06 | Phase 2: Live Market Data & Watchlist | Pending |
| WTCH-01 | Phase 2: Live Market Data & Watchlist | Pending |
| WTCH-02 | Phase 2: Live Market Data & Watchlist | Pending |
| WTCH-03 | Phase 2: Live Market Data & Watchlist | Pending |
| WTCH-04 | Phase 2: Live Market Data & Watchlist | Pending |
| VIZ-01 | Phase 2: Live Market Data & Watchlist | Pending |
| VIZ-06 | Phase 2: Live Market Data & Watchlist | Pending |
| PORT-01 | Phase 3: Portfolio Trading | Pending |
| PORT-02 | Phase 3: Portfolio Trading | Pending |
| PORT-03 | Phase 3: Portfolio Trading | Pending |
| PORT-04 | Phase 3: Portfolio Trading | Pending |
| PORT-05 | Phase 3: Portfolio Trading | Pending |
| PORT-06 | Phase 3: Portfolio Trading | Pending |
| PORT-07 | Phase 3: Portfolio Trading | Pending |
| PORT-08 | Phase 3: Portfolio Trading | Pending |
| PORT-09 | Phase 3: Portfolio Trading | Pending |
| PORT-10 | Phase 3: Portfolio Trading | Pending |
| POS-01 | Phase 3: Portfolio Trading | Pending |
| POS-02 | Phase 3: Portfolio Trading | Pending |
| POS-03 | Phase 3: Portfolio Trading | Pending |
| TBAR-01 | Phase 3: Portfolio Trading | Pending |
| TBAR-02 | Phase 3: Portfolio Trading | Pending |
| VIZ-04 | Phase 3: Portfolio Trading | Pending |
| VIZ-05 | Phase 3: Portfolio Trading | Pending |
| CHAT-01 | Phase 4: AI Chat | Pending |
| CHAT-02 | Phase 4: AI Chat | Pending |
| CHAT-03 | Phase 4: AI Chat | Pending |
| CHAT-04 | Phase 4: AI Chat | Pending |
| CHAT-05 | Phase 4: AI Chat | Pending |
| CHAT-06 | Phase 4: AI Chat | Pending |
| CHAT-07 | Phase 4: AI Chat | Pending |
| CHAT-08 | Phase 4: AI Chat | Pending |
| CHAT-09 | Phase 4: AI Chat | Pending |
| CHAT-10 | Phase 4: AI Chat | Pending |
| WTCH-05 | Phase 4: AI Chat | Pending |
| MKTD-03 | Phase 5: Main Chart, Massive API & Testing | Pending |
| MKTD-07 | Phase 5: Main Chart, Massive API & Testing | Pending |
| VIZ-02 | Phase 5: Main Chart, Massive API & Testing | Pending |
| VIZ-03 | Phase 5: Main Chart, Massive API & Testing | Pending |
| INFRA-07 | Phase 5: Main Chart, Massive API & Testing | Pending |
| INFRA-08 | Phase 5: Main Chart, Massive API & Testing | Pending |
| INFRA-09 | Phase 5: Main Chart, Massive API & Testing | Pending |

**Coverage:**
- v1 requirements: 50 total
- Mapped to phases: 50 ✓
- Unmapped: 0 ✓

---
*Requirements defined: 2026-11-30*
*Last updated: 2026-11-30 after initialization from planning/PLAN.md*
