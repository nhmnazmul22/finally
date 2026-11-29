# FinAlly — AI Trading Workstation

## Project Specification

## 1. Vision

FinAlly (Finance Ally) is a visually stunning AI-powered trading workstation that streams live market data, lets users trade a simulated portfolio, and integrates an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It looks and feels like a modern Bloomberg terminal with an AI copilot.

This is the capstone project for an agentic AI coding course. It is built entirely by Coding Agents demonstrating how orchestrated AI agents can produce a production-quality full-stack application. Agents interact through files in `planning/`.

## 2. User Experience

### First Launch

The user runs a single Docker command (or a provided start script). A browser opens to `http://localhost:8000`. No login, no signup. They immediately see:

- A watchlist of 10 default tickers with live-updating prices in a grid
- $10,000 in virtual cash
- A dark, data-rich trading terminal aesthetic
- An AI chat panel ready to assist

### What the User Can Do

- **Watch prices stream** — prices flash green (uptick) or red (downtick) with subtle CSS animations that fade
- **View sparkline mini-charts** — price action beside each ticker in the watchlist; initialized with recent history from the watchlist endpoint and dynamically updated via the SSE stream
- **Click a ticker** to see a larger detailed chart in the main chart area; immediately loaded with recent price action from the price history endpoint and updated live with incoming ticks
- **Buy and sell shares** — market orders only, instant fill at current price, no fees, no confirmation dialog
- **Monitor their portfolio** — a heatmap (treemap) showing positions sized by weight and colored by P&L, plus a P&L chart tracking total portfolio value over time
- **View a positions table** — ticker, quantity, average cost, current price, unrealized P&L, % change (zero-share holdings automatically clean up on liquidation)
- **Chat with the AI assistant** — ask about their portfolio, get analysis, and have the AI execute trades and manage the watchlist through natural language; execution statuses and any trade errors appear inline as status badges
- **Manage the watchlist** — add/remove tickers manually or via the AI chat (supported across a defined 20-ticker universe in simulation mode or live symbols via Massive API)

### Visual Design

- **Dark theme**: backgrounds around `#0d1117` or `#1a1a2e`, muted gray borders, no pure black
- **Price flash animations**: brief green/red background highlight on price change, fading over ~500ms via CSS transitions
- **Connection status indicator**: a small colored dot (green = connected, yellow = reconnecting, red = disconnected) visible in the header
- **Professional, data-dense layout**: inspired by Bloomberg/trading terminals — every pixel earns its place
- **Responsive but desktop-first**: optimized for wide screens, functional on tablet

### Color Scheme

- Accent Yellow: `#ecad0a`
- Blue Primary: `#209dd7`
- Purple Secondary: `#753991` (submit buttons)

## 3. Architecture Overview

### Single Container, Single Port

```
┌─────────────────────────────────────────────────┐
│  Docker Container (port 8000)                   │
│                                                 │
│  Express (Node.js)                              │
│  ├── /api/*          REST endpoints             │
│  ├── /api/stream/*   SSE streaming              │
│  └── /*              Static file serving        │
│                      (Next.js export)           │
│                                                 │
│  SQLite database (volume-mounted)               │
│  Background task: market data polling/sim       │
└─────────────────────────────────────────────────┘
```

- **Frontend**: Next.js with TypeScript, built as a static export (`output: 'export'`), served by Express as static files
- **Backend**: Express (Node.js with TypeScript), managed as an `npm` project
- **Database**: SQLite, single file at `/app/db/finally.db`, persisted via Docker volume `finally-data` (using `better-sqlite3`)
- **Real-time data**: Server-Sent Events (SSE) — simpler than WebSockets, one-way server→client push, works everywhere
- **AI integration**: Vercel AI SDK (`ai`, `@openrouter/ai-sdk-provider`, `zod`) → OpenRouter with structured outputs for trade execution
- **Market data**: Environment-variable driven — simulator by default, real data via Massive API if key provided

### Why These Choices

| Decision                | Rationale                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| SSE over WebSockets     | One-way push is all we need; simpler, no bidirectional complexity, universal browser support              |
| Static Next.js export   | Single origin, no CORS issues, one port, one container, simple deployment                                 |
| SQLite over Postgres    | No auth = no multi-user = no need for a database server; self-contained, zero config                      |
| Single Docker container | Students run one command; no docker-compose for production, no service orchestration                      |
| Node.js & Express       | Unified TypeScript/JavaScript stack across frontend and backend; lightweight and fast; rich npm ecosystem |
| Market orders only      | Eliminates order book, limit order logic, partial fills — dramatically simpler portfolio math             |

---

## 4. Directory Structure

```
finally/
├── frontend/                 # Next.js TypeScript project (static export)
├── backend/                  # Express TypeScript project (Node.js)
│   └── db/                   # Schema definitions, seed data, migration logic
├── planning/                 # Project-wide documentation for agents
│   ├── PLAN.md               # This document
│   └── ...                   # Additional agent reference docs
├── scripts/
│   ├── start_linux.sh          # Launch Docker container (macOS/Linux)
│   ├── stop_linux.sh           # Stop Docker container (macOS/Linux)
│   ├── start_windows.ps1     # Launch Docker container (Windows PowerShell)
│   └── stop_windows.ps1      # Stop Docker container (Windows PowerShell)
├── test/                     # Playwright E2E tests + docker-compose.test.yml
├── db/                       # Local development fallback / scaffolding (finally.db gitignored)
│   └── .gitkeep              # Directory exists in repo
├── Dockerfile                # Multi-stage build (Node build → Node runtime)
├── docker-compose.yml        # Optional convenience wrapper
├── .env                      # Environment variables (gitignored, .env.example committed)
└── .gitignore
```

### Key Boundaries

- **`frontend/`** is a self-contained Next.js project. It talks to the backend via `/api/*` endpoints and `/api/stream/*` SSE endpoints. Internal structure is up to the Frontend Engineer agent.
- **`backend/`** is a self-contained Node.js project with its own `package.json`. It owns all server logic including database initialization, schema, seed data, API routes, SSE streaming, market data, and LLM integration. Internal structure is up to the Backend/Market Data agents.
- **`backend/db/`** contains schema SQL definitions and seed logic. The backend synchronously/awaitedly initializes the database during server startup (before starting HTTP listeners and background tasks) — creating tables and seeding default data if the SQLite database does not exist or is empty. This prevents race conditions with background schedulers.
- **Data Persistence**: Production container persistence uses the named Docker volume `finally-data` mounted to `/app/db`. The SQLite database (`/app/db/finally.db`) persists across container rebuilds and restarts. The top-level `db/` directory in the repository provides a local development fallback.
- **`planning/`** contains project-wide documentation, including this plan. All agents reference files here as the shared contract.
- **`test/`** contains Playwright E2E tests and supporting infrastructure (e.g., `docker-compose.test.yml`). Unit tests live within `frontend/` and `backend/` respectively, following each framework's conventions.
- **`scripts/`** contains start/stop scripts that wrap Docker commands.

---

## 5. Environment Variables

```bash
# Required: OpenRouter API key for LLM chat functionality
OPENROUTER_API_KEY=your-openrouter-api-key-here

# Optional: Model identifier for OpenRouter (defaults to gpt-oss-120b)
AI_MODEL=gpt-oss-120b

# Optional: Port number for the Express server (defaults to 8000)
PORT=8000

# Optional: Massive (Polygon.io) API key for real market data
# If not set, the built-in market simulator is used (recommended for most users)
MASSIVE_API_KEY=

# Optional: Set to "true" for deterministic mock LLM responses (testing)
LLM_MOCK=false
```

### Behavior

- If `MASSIVE_API_KEY` is set and non-empty → backend uses Massive REST API for market data
- If `MASSIVE_API_KEY` is absent or empty → backend uses the built-in market simulator
- If `LLM_MOCK=true` or if `OPENROUTER_API_KEY` is empty/absent → backend returns deterministic mock LLM responses (enabling zero-config local development and fast E2E tests)
- The backend reads `.env` from the project root (mounted into the container or read via docker `--env-file`)

---

## 6. Market Data

### Two Implementations, One Interface

Both the simulator and the Massive client implement the same abstract interface (`MarketDataProvider`). The backend selects which to use based on the environment variable. All downstream code (SSE streaming, price cache, frontend) is agnostic to the source.

### Simulator (Default)

- Generates prices using geometric Brownian motion (GBM) with configurable drift and volatility per ticker
- **Fixed Ticker Universe**: Supports a predefined universe of 20 high-liquidity stocks:
  `AAPL`, `GOOGL`, `MSFT`, `AMZN`, `TSLA`, `NVDA`, `META`, `JPM`, `V`, `NFLX`, `AMD`, `INTC`, `DIS`, `PYPL`, `BA`, `CSCO`, `PEP`, `KO`, `XOM`, `WMT`
- Each stock starts from realistic seed prices (e.g., AAPL ~$190, GOOGL ~$175, etc.) with calibrated drift and volatility parameters
- Requests to add tickers outside this 20-stock universe in simulator mode are rejected with a clear validation error
- Updates at ~500ms intervals
- Correlated moves across tickers (e.g., tech stocks move together)
- Occasional random "events" — sudden 2-5% moves on a ticker for market drama
- Runs as an in-process background task — zero external dependencies

### Massive API (Optional)

- REST API polling (not WebSocket) — simpler, works across all tiers
- Validates ticker existence against reference ticker endpoints; rejects invalid symbols
- Polls for the union of all watched tickers on a configurable interval:
  - Free tier (5 calls/min): polls every 15 seconds, respecting API limits
  - Paid tiers: polls every 2-15 seconds depending on tier
- Parses REST response into the same format as the simulator

### Shared Price Cache & History Buffer

- A single background task (simulator or Massive poller) writes to an in-memory price cache
- The cache holds the latest price, previous price, change, percent change, and timestamp for each ticker
- **In-Memory History Buffer**: Retains a rolling buffer of the most recent 100 ticks per ticker. This powers the initial main chart render (`GET /api/prices/history/{ticker}`) and sparkline arrays so the frontend renders immediately without empty charts
- SSE streams read from this cache and push batch updates to connected clients

### SSE Streaming Contract

- Endpoint: `GET /api/stream/prices`
- Long-lived SSE connection; client uses native `EventSource` API
- Uses **named SSE events** with batch payloads to minimize overhead and frontend re-renders:
  - **`event: price_update`**: Pushes a batch JSON array of price objects for all actively watched tickers at ~500ms intervals:
    ```
    event: price_update
    data: [{"ticker":"AAPL","price":190.50,"previous_price":190.10,"change":0.40,"change_percent":0.21,"timestamp":"2026-11-29T10:00:00.000Z"}, ...]
    ```
  - **`event: ping`**: Emitted every 15 seconds with empty payload `{}` to maintain connection liveness across proxies and load balancers:
    ```
    event: ping
    data: {}
    ```
- Client handles automatic reconnection natively with `EventSource` retry handling

---

## 7. Database

### SQLite with Startup Initialization

The backend initializes the SQLite database during server startup (before `app.listen()` and before background schedulers start). If the database file doesn't exist or tables are missing, it executes schema creation and seeds default data. This guarantees:

- No separate migration step
- No manual database setup
- Clean, race-condition-free startup for background market simulator and snapshot jobs
- Fresh Docker volumes start with seeded data automatically

### Schema

All tables include a `user_id` column defaulting to `"default"`. This is hardcoded for now (single-user) but enables future multi-user support without schema migration.

**users_profile** — User state (cash balance)

- `id` TEXT PRIMARY KEY (default: `"default"`)
- `cash_balance` REAL (default: `10000.0`)
- `created_at` TEXT (ISO timestamp)

**watchlist** — Tickers the user is watching

- `id` TEXT PRIMARY KEY (UUID)
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `added_at` TEXT (ISO timestamp)
- UNIQUE constraint on `(user_id, ticker)`

**positions** — Current holdings (one row per ticker per user)

- `id` TEXT PRIMARY KEY (UUID)
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `quantity` REAL (fractional shares supported)
- `avg_cost` REAL
- `updated_at` TEXT (ISO timestamp)
- UNIQUE constraint on `(user_id, ticker)`
- **Accounting & Lifecycle Rules**:
  - **Weighted Average Cost**: On subsequent buys: `new_avg_cost = ((old_qty * old_avg_cost) + (buy_qty * buy_price)) / (old_qty + buy_qty)`.
  - **Cost Preservation on Sell**: On partial sells, `avg_cost` remains unchanged; `realized_pnl = (sell_price - avg_cost) * sell_qty`.
  - **Zero-Quantity Clean Up**: When a position is fully liquidated (`quantity = 0`), its row is removed from `positions`. Closed trade history is preserved in `trades`.
  - **Validation**: Selling more shares than held is strictly rejected.

**trades** — Trade history (append-only log)

- `id` TEXT PRIMARY KEY (UUID)
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `side` TEXT (`"buy"` or `"sell"`)
- `quantity` REAL (fractional shares supported)
- `price` REAL
- `realized_pnl` REAL (NULL for buy orders, realized profit/loss dollar amount for sell orders)
- `executed_at` TEXT (ISO timestamp)

**portfolio_snapshots** — Portfolio value over time (for P&L chart). Recorded every 30 seconds by a background task, and immediately after each trade execution.

- `id` TEXT PRIMARY KEY (UUID)
- `user_id` TEXT (default: `"default"`)
- `total_value` REAL
- `recorded_at` TEXT (ISO timestamp)
- **Retention & Downsampling Policy**: A background pruning job runs periodically:
  - Snapshots within the last 24 hours are retained at full 30-second fidelity.
  - Snapshots between 24 hours and 30 days are downsampled to 1-hour interval snapshots.
  - Snapshots older than 30 days are pruned.

**chat_messages** — Conversation history with LLM

- `id` TEXT PRIMARY KEY (UUID)
- `user_id` TEXT (default: `"default"`)
- `role` TEXT (`"user"` or `"assistant"`)
- `content` TEXT
- `actions` TEXT (JSON — trades attempted, execution status with reasons, watchlist changes; null for user messages)
- `created_at` TEXT (ISO timestamp)

### Default Seed Data

- One user profile: `id="default"`, `cash_balance=10000.0`
- Ten initial watchlist entries: AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX
- The market simulator pre-calibrates the full 20-stock universe so any supported ticker can be added immediately

---

## 8. API Endpoints

### Standard Response Envelope

All REST endpoints return a unified generic JSON envelope:

```json
{
  "status": true,
  "message": "Human-readable status or error description",
  "data": {} // object, array, or null on error
}
```

- `status` (boolean): `true` for successful operations (HTTP 200/201), `false` for client/server errors (HTTP 4xx/5xx).
- `message` (string): Concise summary of the outcome or validation error.
- `data` (object | array | null): Payload data on success, or `null` on error.

### Market Data Endpoints

| Method | Path                           | Description                                                                              |
| ------ | ------------------------------ | ---------------------------------------------------------------------------------------- |
| GET    | `/api/stream/prices`           | SSE stream using named events: `price_update` (batch array) and `ping` (heartbeat)       |
| GET    | `/api/prices/history/{ticker}` | Returns recent price history ticks (`?limit=100`) to seed the main chart on first load |

**`GET /api/prices/history/{ticker}?limit=100`** Response Data:
```json
{
  "status": true,
  "message": "Price history retrieved",
  "data": [
    { "ticker": "AAPL", "price": 189.50, "timestamp": "2026-11-29T09:59:00.000Z" },
    { "ticker": "AAPL", "price": 190.20, "timestamp": "2026-11-29T10:00:00.000Z" }
  ]
}
```

### Portfolio Endpoints

| Method | Path                     | Description                                                                  |
| ------ | ------------------------ | ---------------------------------------------------------------------------- |
| GET    | `/api/portfolio`         | Current positions, cash balance, total value, unrealized P&L                 |
| POST   | `/api/portfolio/trade`   | Execute a market order trade                                                 |
| GET    | `/api/portfolio/history` | Portfolio value snapshots over time (for P&L chart)                          |
| POST   | `/api/portfolio/reset`   | Reset portfolio to $10,000 cash, wipe test positions/trades, reset watchlist |

**`GET /api/portfolio`** Response Data:
```json
{
  "status": true,
  "message": "Portfolio retrieved",
  "data": {
    "cash_balance": 10000.0,
    "total_value": 11902.0,
    "unrealized_pnl": 47.0,
    "unrealized_pnl_percent": 0.40,
    "positions": [
      {
        "id": "uuid",
        "ticker": "AAPL",
        "quantity": 10,
        "avg_cost": 185.50,
        "current_price": 190.20,
        "market_value": 1902.00,
        "unrealized_pnl": 47.00,
        "unrealized_pnl_percent": 2.53
      }
    ]
  }
}
```

**`POST /api/portfolio/trade`**:
- Request Body: `{ "ticker": "AAPL", "quantity": 10, "side": "buy" }`
- Success Response (HTTP 200):
  ```json
  {
    "status": true,
    "message": "Market order executed successfully",
    "data": {
      "trade": { "id": "uuid", "ticker": "AAPL", "side": "buy", "quantity": 10, "price": 190.20, "executed_at": "2026-11-29T10:00:00.000Z" },
      "cash_balance": 8098.00,
      "position": { "ticker": "AAPL", "quantity": 10, "avg_cost": 190.20 }
    }
  }
  ```
- Validation Failure (HTTP 400):
  ```json
  {
    "status": false,
    "message": "Insufficient cash balance to execute buy order",
    "data": null
  }
  ```

**`GET /api/portfolio/history?range=1d&limit=100`** Response Data:
```json
{
  "status": true,
  "message": "Portfolio history retrieved",
  "data": [
    { "id": "uuid", "total_value": 10000.0, "recorded_at": "2026-11-29T09:30:00.000Z" },
    { "id": "uuid", "total_value": 10047.0, "recorded_at": "2026-11-29T10:00:00.000Z" }
  ]
}
```

**`POST /api/portfolio/reset`** Response:
```json
{
  "status": true,
  "message": "Portfolio reset to default state ($10,000 cash, default 10-ticker watchlist)",
  "data": {
    "cash_balance": 10000.0,
    "total_value": 10000.0,
    "positions": []
  }
}
```

### Watchlist Endpoints

| Method | Path                      | Description                                                |
| ------ | ------------------------- | ---------------------------------------------------------- |
| GET    | `/api/watchlist`          | Current watchlist tickers with latest prices & sparklines  |
| POST   | `/api/watchlist`          | Add a ticker to the watchlist                              |
| DELETE | `/api/watchlist/{ticker}` | Remove a ticker from the watchlist                         |

**`GET /api/watchlist`** Response Data:
```json
{
  "status": true,
  "message": "Watchlist retrieved",
  "data": [
    {
      "ticker": "AAPL",
      "price": 190.20,
      "previous_price": 189.80,
      "change": 0.40,
      "change_percent": 0.21,
      "sparkline": [189.50, 189.70, 189.80, 190.20]
    }
  ]
}
```

**`POST /api/watchlist`**:
- Request Body: `{ "ticker": "AMD" }`
- Success Response (HTTP 200):
  ```json
  {
    "status": true,
    "message": "Ticker AMD added to watchlist",
    "data": { "ticker": "AMD", "price": 165.20 }
  }
  ```
- Validation Failure (HTTP 400):
  ```json
  {
    "status": false,
    "message": "Ticker XYZ is not supported in the simulation universe",
    "data": null
  }
  ```

**`DELETE /api/watchlist/{ticker}`** Response:
```json
{
  "status": true,
  "message": "Ticker AMD removed from watchlist",
  "data": { "ticker": "AMD" }
}
```

### Chat Endpoints

| Method | Path        | Description                                                                     |
| ------ | ----------- | ------------------------------------------------------------------------------- |
| GET    | `/api/chat` | Retrieve recent conversation history (`?limit=50`) on initial page load         |
| POST   | `/api/chat` | Send user message, returns assistant text and inline trade/watchlist executions |

**`GET /api/chat?limit=50`** Response Data:
```json
{
  "status": true,
  "message": "Chat history retrieved",
  "data": [
    {
      "id": "uuid",
      "role": "user",
      "content": "Buy 10 shares of AAPL",
      "actions": null,
      "created_at": "2026-11-29T10:00:00.000Z"
    },
    {
      "id": "uuid",
      "role": "assistant",
      "content": "I have executed a market buy order for 10 shares of AAPL.",
      "actions": {
        "trades": [{ "ticker": "AAPL", "side": "buy", "quantity": 10 }],
        "execution_results": [{ "ticker": "AAPL", "side": "buy", "quantity": 10, "status": "filled", "price": 190.20, "reason": null }],
        "watchlist_changes": []
      },
      "created_at": "2026-11-29T10:00:01.000Z"
    }
  ]
}
```

**`POST /api/chat`**:
- Request Body: `{ "message": "Buy 10 shares of AAPL" }`
- Response Data (HTTP 200):
  ```json
  {
    "status": true,
    "message": "Chat response processed",
    "data": {
      "message": "I have executed a market buy order for 10 shares of AAPL.",
      "trades": [
        { "ticker": "AAPL", "side": "buy", "quantity": 10 }
      ],
      "execution_results": [
        { "ticker": "AAPL", "side": "buy", "quantity": 10, "status": "filled", "price": 190.20, "reason": null }
      ],
      "watchlist_changes": []
    }
  }
  ```
- If a trade specified by the LLM fails validation (e.g., insufficient funds), the backend marks it in `execution_results`:
  ```json
  {
    "status": true,
    "message": "Chat response processed with trade execution notice",
    "data": {
      "message": "I attempted to buy 500 shares of TSLA for your portfolio.",
      "trades": [
        { "ticker": "TSLA", "side": "buy", "quantity": 500 }
      ],
      "execution_results": [
        { "ticker": "TSLA", "side": "buy", "quantity": 500, "status": "rejected", "price": null, "reason": "Insufficient cash" }
      ],
      "watchlist_changes": []
    }
  }
  ```

### System Endpoints

| Method | Path          | Description                          |
| ------ | ------------- | ------------------------------------ |
| GET    | `/api/health` | Health check for Docker / deployment |

**`GET /api/health`** Response:
```json
{
  "status": true,
  "message": "FinAlly server is healthy",
  "data": {
    "uptime": 360.5,
    "mode": "simulator",
    "timestamp": "2026-11-29T10:00:00.000Z"
  }
}
```

---

## 9. LLM Integration

When writing code to make calls to LLMs, use the `vercel-openrouter-ai-dev` skill to call OpenRouter using Vercel AI SDK (`ai` and `@openrouter/ai-sdk-provider`) with the model configured via `AI_MODEL` (defaults to `gpt-oss-120b`), initialized via `openrouter(process.env.AI_MODEL || 'gpt-oss-120b')`. Structured Outputs with Zod schema validation (`zod`) should be used to interpret the results.

There is an `OPENROUTER_API_KEY` in the `.env` file in the project root.

### How It Works

When the user sends a chat message, the backend:

1. Loads the user's current portfolio context (cash, positions with P&L, watchlist with live prices, total portfolio value)
2. Loads recent conversation history from the `chat_messages` table
3. Constructs a prompt with a system message, portfolio context, conversation history, and the user's new message
4. Calls the LLM via Vercel AI SDK (`generateText`) with the OpenRouter provider, requesting structured output using Zod schema, following the `vercel-openrouter-ai-dev` skill
5. Parses the complete structured JSON response (`message`, `trades`, `watchlist_changes`)
6. Executes any requested trades and watchlist changes:
   - Trades are validated against current cash (for buys) and current share holdings (for sells).
   - Market orders are filled instantly at the latest price from the in-memory cache.
7. Generates an `execution_results` array capturing each action's outcome:
   - Success: `{ ticker, side, quantity, status: "filled", price: 190.20, reason: null }`
   - Rejection: `{ ticker, side, quantity, status: "rejected", price: null, reason: "Insufficient cash" }`
8. Stores the message, requested actions, and execution results in `chat_messages`
9. Returns the complete envelope to the frontend:
   `{ status: true, message: "...", data: { message, trades, execution_results, watchlist_changes } }`
   (no token-by-token streaming — Cerebras/fast inference on OpenRouter delivers prompt responses within 1-2 seconds with a loading spinner)

### Structured Output Schema

The LLM is instructed to respond with JSON matching this schema:

```json
{
  "message": "Your conversational response to the user",
  "trades": [{ "ticker": "AAPL", "side": "buy", "quantity": 10 }],
  "watchlist_changes": [{ "ticker": "PYPL", "action": "add" }]
}
```

- `message` (required): The conversational text shown to the user
- `trades` (optional): Array of trades to auto-execute. Each trade goes through standard validation
- `watchlist_changes` (optional): Array of watchlist modifications (`add` or `remove`)

### Auto-Execution & Inline UI Status

Trades specified by the LLM execute automatically — no confirmation dialog:

- It is a simulated environment with virtual money, making the demo fluid and instant
- Demonstrates agentic AI capabilities — the core theme of the course
- Decoupled execution status: If a trade fails validation (e.g., insufficient cash), the backend returns `status: "rejected"` and `reason: "Insufficient cash"` in `execution_results`. The frontend renders distinct visual pills (e.g., green check for filled orders, red exclamation badge for rejected orders) inline within the chat stream. No multi-turn LLM recovery loop is required.

### System Prompt Guidance

The LLM should be prompted as "FinAlly, an AI trading assistant" with instructions to:

- Analyze portfolio composition, risk concentration, and P&L
- Suggest trades with reasoning
- Execute trades when the user asks or agrees
- Manage the watchlist proactively
- Be concise and data-driven in responses
- Always respond with valid structured JSON

### LLM Mock Mode

When `LLM_MOCK=true`, the backend returns deterministic mock responses instead of calling OpenRouter. This enables:

- Fast, free, reproducible E2E tests
- Development without an API key
- CI/CD pipelines

---

## 10. Frontend Design

### Layout

The frontend is a single-page application with a dense, terminal-inspired layout. The specific component architecture and layout system is up to the Frontend Engineer, but the UI should include these elements:

- **Watchlist panel** — grid/table of watched tickers with: ticker symbol, current price (flashing green/red on change), daily change %, and a sparkline mini-chart (seeded from the initial watchlist response and updated live via SSE)
- **Main chart area** — larger time-series chart for the currently selected ticker. On initial load or selection, it immediately fetches historical ticks from `/api/prices/history/{ticker}` so the chart renders instantly with price context, then smoothly appends incoming SSE ticks.
- **Portfolio heatmap** — treemap visualization where each rectangle is a position, sized by portfolio weight, colored by P&L (green = profit, red = loss)
- **P&L chart** — line chart showing total portfolio value over time, using data from `portfolio_snapshots`
- **Positions table** — tabular view of all positions: ticker, quantity, avg cost, current price, unrealized P&L, % change. Liquidated positions (`quantity = 0`) are excluded automatically.
- **Trade bar** — simple input area: ticker field, quantity field, buy button, sell button. Market orders, instant fill.
- **AI chat panel** — docked/collapsible sidebar. Message input, scrolling conversation history, loading indicator while waiting for LLM response. Trade executions and watchlist changes are rendered inline with status pills (green check for filled orders, red badge for rejected trades).
- **Header** — portfolio total value (updating live), connection status indicator (green = connected, yellow = reconnecting, red = disconnected), cash balance

### Technical Notes

- **Charting Library**: Standardize on **TradingView Lightweight Charts** (`lightweight-charts`) for both the main chart and sparklines. Its canvas-based engine provides top-tier performance for financial streaming data, minimal bundle size, and seamless dark theme integration.
- **SSE Connection & Event Handling**:
  - Connects to `/api/stream/prices` using native `EventSource`.
  - Subscribes to named events:
    - `price_update`: parses the batch JSON array of ticker prices and applies updates in a single state pass to avoid re-render thrashing.
    - `ping`: heartbeat listener confirming connection health (sets status dot to green).
    - `onerror`: updates connection dot to yellow/reconnecting.
- **Price flash effect**: on receiving a new price tick, briefly apply a CSS class (`flash-green` or `flash-red`) with background color transition, fading out over ~500ms.
- **All API calls go to the same origin (`/api/*`)** — no CORS configuration needed.
- **Static Export Configuration**: In `next.config.js` (or `.ts`), set `output: 'export'` and `images: { unoptimized: true }` so the build exports cleanly to `out/` without server-side image dependencies.
- **Tailwind CSS** for styling with a custom dark theme (`#0d1117`, `#1a1a2e`, `#209dd7`, `#ecad0a`, `#753991`).

---

## 11. Docker & Deployment

### Multi-Stage Dockerfile

```dockerfile
# Stage 1: Build Frontend (Next.js Static Export)
FROM node:20-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build # outputs static HTML/CSS/JS to out/

# Stage 2: Build Backend & Production Runtime
FROM node:20-slim AS runner
WORKDIR /app

# Install native compilation dependencies required by better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
  && rm -rf /var/lib/apt/lists/*

COPY backend/package*.json ./backend/
WORKDIR /app/backend
RUN npm install

COPY backend/ ./
RUN npm run build # compile TypeScript to dist/

# Copy static frontend export into Express static serving directory
COPY --from=frontend-builder /app/frontend/out /app/backend/public

# Setup SQLite database directory
RUN mkdir -p /app/db
ENV PORT=8000
EXPOSE 8000

CMD ["node", "dist/index.js"]
```

Express serves the static frontend files from `/app/backend/public` (with SPA fallback) and all API routes on port 8000.

### Docker Volume

The SQLite database persists via a named Docker volume (`finally-data`):

```bash
docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally
```

Using the named volume `finally-data` mounted to `/app/db` guarantees cross-platform consistency across Windows, macOS, and Linux without host file permissions or WSL path translation issues. The backend stores the active database at `/app/db/finally.db`.

### Start/Stop Scripts

**`scripts/start_linux.sh`** (macOS/Linux):

- Checks for Docker daemon
- Builds the Docker image if missing or if `--build` flag is passed (`docker build -t finally .`)
- Runs the container using the named volume `finally-data:/app/db`, port mapping `-p 8000:8000`, and `--env-file .env`
- Prints the URL (`http://localhost:8000`)
- Optionally opens the default browser

**`scripts/stop_linux.sh`** (macOS/Linux):

- Stops and removes the `finally` container (`docker stop finally && docker rm finally`)
- Preserves the named volume `finally-data` so all portfolio, trade, and chat data persists

**`scripts/start_windows.ps1`** / **`scripts/stop_windows.ps1`**: PowerShell equivalents for Windows utilizing the same named volume `finally-data`.

All scripts are idempotent — safe to run multiple times without data loss.

### Optional Cloud Deployment

The container is designed to deploy to AWS App Runner, Render, or any container platform. A Terraform configuration for App Runner may be provided in a `deploy/` directory as a stretch goal, but is not part of the core build.

---

## 12. Testing Strategy

### Unit Tests (within `frontend/` and `backend/`)

**Backend (Vitest)**:

- **Market data**: simulator generates valid prices within the 20-ticker universe, GBM math is correct, history buffer maintains 100 ticks, Massive API response parsing works, both implementations conform to `MarketDataProvider` contract
- **Portfolio & Accounting**: trade execution logic, weighted average cost calculations, zero-quantity position deletion on liquidation, edge cases (selling more than owned, buying with insufficient cash)
- **API routes**: generic response envelope `{ status, message, data }` validation, correct HTTP status codes, price history query parameters, error formatting
- **LLM**: structured output parsing, decoupled trade execution and `execution_results` generation, graceful handling of malformed responses
- **SSE Stream**: named events (`price_update`, `ping`), batch payload formatting, client connection management

**Frontend (React Testing Library and Vitest)**:

- Component rendering with mock data
- Price flash animation triggers correctly on price changes
- Watchlist CRUD operations and 20-stock universe validation messages
- TradingView Lightweight Charts mounting, initial historical seed rendering, and live tick updates
- Portfolio display calculations (heatmap, treemap sizing, P&L colors)
- Chat message rendering, loading state, and inline `execution_results` status badges (filled vs. rejected)
- SSE event listener handling (`price_update` batch processing and `ping` status dot updates)

### E2E Tests (in `test/`)

**Infrastructure**: A separate `docker-compose.test.yml` in `test/` that spins up the app container plus a Playwright container. This keeps browser dependencies out of the production image.

**Environment**: Tests run with `LLM_MOCK=true` by default for speed and determinism.

**Key Scenarios**:

- **Fresh start**: default watchlist appears with initial prices and sparklines, $10k balance shown, main chart renders initial history immediately, prices stream via SSE
- **Watchlist management**: add a valid ticker from the 20-ticker universe, attempt to add an unsupported ticker (verifying error message), remove a ticker
- **Buy shares**: cash decreases, position appears in positions table and heatmap, portfolio snapshots update
- **Sell shares**: partial sale preserves avg cost; complete liquidation removes the position from the table and heatmap
- **Main chart**: click a ticker in the watchlist; verify chart switches and displays historical price points plus live updates
- **AI chat (mocked)**: send a buy message, receive response, verify inline trade execution badge (`filled`), cash and position update automatically
- **AI trade rejection (mocked)**: send an excessive buy message, verify inline trade badge displays `rejected` with `Insufficient cash` reason, balance remains unchanged
- **SSE resilience**: disconnect network/stream and verify automatic reconnect and status dot transition (green -> yellow -> green)

---

## 13. Documentation Review & Status of Resolved Decisions

All architectural questions, clarifications, feedback, and simplifications identified during review have been formally incorporated throughout the specification:

| Area / Decision | Resolution | Location in Plan |
| :--- | :--- | :--- |
| **Main Chart Data Source** | Added `GET /api/prices/history/{ticker}?limit=100`. Backend maintains an in-memory 100-tick buffer. Main chart seeds instantly on selection and appends SSE ticks live. | Section 2, 6, 8, 10 |
| **Decoupled Trade Execution** | Backend executes trades after LLM returns and appends an `execution_results` array (`filled` / `rejected`). UI renders inline status badges. | Section 8, 9, 10 |
| **Ticker Universe for Simulator** | Defined a 20-stock universe of top equities with calibrated seed prices. Unlisted additions are rejected with a 400 error. Massive API validates against reference symbols. | Section 6, 8 |
| **Named Docker Volume** | Standardized persistence to named Docker volume `finally-data:/app/db` across Dockerfile, run commands, and launch scripts. | Section 4, 11 |
| **Generic API Envelope** | Standardized all REST endpoints to `{ status: boolean, message: string, data: object \| array \| null }` with explicit JSON schemas. | Section 8 |
| **Named SSE Events & Batching** | Standardized `/api/stream/prices` to emit named events `price_update` (batch array of all watched tickers every ~500ms) and `ping` (heartbeat every 15s). | Section 6, 8, 10 |
| **Position Lifecycle & Accounting** | Weighted average cost accounting implemented on buys; cost basis preserved on sells. Positions with `quantity = 0` are deleted. | Section 7, 8 |
| **OpenRouter Model Identifier** | Standardized environment variable to `AI_MODEL=gpt-oss-120b` and initialized via `openrouter(process.env.AI_MODEL \|\| 'gpt-oss-120b')`. | Section 5, 9 |
| **Database Boot Lifecycle** | Synchronous/awaited initialization during server boot before background schedulers and `app.listen()` start, preventing race conditions. | Section 4, 7 |
| **SQLite Build Dependencies** | Added `python3`, `make`, and `g++` build dependencies to Stage 2 of Dockerfile for `better-sqlite3` native compilation. | Section 11 |
| **Snapshot Table Growth** | Implemented rolling retention: 24h at 30s frequency, downsampled to 1h for 1-30 days, pruned beyond 30 days. | Section 7 |
| **Primary Chart Library** | Standardized on **TradingView Lightweight Charts** (`lightweight-charts`) for main time-series chart and sparklines. | Section 10 |
| **Typo Fixes** | Corrected "nad" to "and" in testing section. | Section 12 |
