import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CASH_BALANCE,
  DEFAULT_USER_ID,
  DEFAULT_WATCHLIST_TICKERS,
  ValidationError,
  addWatchlistTicker,
  closeDatabase,
  executeTradeInDb,
  getChatHistory,
  getDb,
  getPortfolioHistory,
  getPortfolioRaw,
  getWatchlistTickers,
  initDatabase,
  pruneAndDownsampleSnapshots,
  recordSnapshot,
  removeWatchlistTicker,
  resetPortfolioInDb,
  resolveDbPath,
  saveChatMessage,
} from "../db/index.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finally-db-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  closeDatabase();
  delete process.env.DB_PATH;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Database initialization, pragmas, path resolution, and seeding", () => {
  it("throws when getDb() is called before initDatabase() or after closeDatabase()", () => {
    expect(() => getDb()).toThrow(/not initialized/i);
    initDatabase(":memory:");
    expect(getDb()).toBeDefined();
    closeDatabase();
    expect(() => getDb()).toThrow(/not initialized/i);
  });

  it("creates all 6 tables and 5 indexes and applies WAL/FK/busy_timeout pragmas on file DB", () => {
    const tempDir = createTempDir();
    const fileDbPath = path.join(tempDir, "nested", "dir", "test.db");

    const db = initDatabase(fileDbPath);

    expect(fs.existsSync(fileDbPath)).toBe(true);
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(db.pragma("busy_timeout", { simple: true })).toBe(5000);

    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
      )
      .all() as Array<{ name: string }>;

    expect(tables.map((t) => t.name)).toEqual([
      "chat_messages",
      "portfolio_snapshots",
      "positions",
      "trades",
      "users_profile",
      "watchlist",
    ]);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name ASC",
      )
      .all() as Array<{ name: string }>;

    expect(indexes.map((i) => i.name)).toEqual([
      "idx_chat_user_created",
      "idx_positions_user",
      "idx_snapshots_user_recorded",
      "idx_trades_user_executed",
      "idx_watchlist_user_added",
    ]);
  });

  it("respects DB_PATH env var and falls back to repo-root db/finally.db", () => {
    const tempDir = createTempDir();
    const overridePath = path.join(tempDir, "custom.db");
    process.env.DB_PATH = overridePath;

    expect(resolveDbPath()).toBe(overridePath);
    expect(resolveDbPath(":memory:")).toBe(":memory:");

    delete process.env.DB_PATH;
    const fallback = resolveDbPath();
    if (fs.existsSync("/app/db")) {
      expect(fallback).toBe("/app/db/finally.db");
    } else {
      expect(fallback.endsWith(path.join("db", "finally.db"))).toBe(true);
      expect(fallback.includes(path.join("backend", "db", "finally.db"))).toBe(
        false,
      );
    }
  });

  it("seeds default user, 10 default watchlist tickers, and initial $10,000 snapshot idempotently", () => {
    const tempDir = createTempDir();
    const dbPath = path.join(tempDir, "seed.db");

    initDatabase(dbPath);
    const portfolio = getPortfolioRaw();
    expect(portfolio.cash_balance).toBe(DEFAULT_CASH_BALANCE);
    expect(portfolio.positions).toEqual([]);
    expect(getWatchlistTickers()).toEqual([...DEFAULT_WATCHLIST_TICKERS]);

    const initialSnapshots = getPortfolioHistory({ range: "all" });
    expect(initialSnapshots).toHaveLength(1);
    expect(initialSnapshots[0].total_value).toBe(DEFAULT_CASH_BALANCE);

    // Simulate user editing watchlist and executing a trade, then restarting
    expect(removeWatchlistTicker("NFLX")).toBe(true);
    closeDatabase();

    initDatabase(dbPath);
    const afterRestartTickers = getWatchlistTickers();
    expect(afterRestartTickers).not.toContain("NFLX");
    expect(afterRestartTickers).toHaveLength(9);
    expect(getPortfolioHistory({ range: "all" })).toHaveLength(1);
  });
});

describe("Watchlist CRUD and validation", () => {
  it("supports adding, listing, duplicate detection, invalid input, and removal", () => {
    initDatabase(":memory:");

    const added = addWatchlistTicker(" amd ");
    expect(added.ticker).toBe("AMD");
    expect(added.id).toBeTruthy();
    expect(Number.isFinite(Date.parse(added.added_at))).toBe(true);
    expect(getWatchlistTickers()).toContain("AMD");

    expect(() => addWatchlistTicker("AAPL")).toThrow(ValidationError);
    expect(() => addWatchlistTicker("aapl")).toThrow(ValidationError);
    expect(() => addWatchlistTicker("   ")).toThrow(ValidationError);

    expect(removeWatchlistTicker(" amd ")).toBe(true);
    expect(removeWatchlistTicker("AMD")).toBe(false);
    expect(removeWatchlistTicker("")).toBe(false);
  });
});

describe("Portfolio accounting, trade execution, and reset", () => {
  it("computes weighted average cost on multiple buys and marks post-trade snapshot", () => {
    initDatabase(":memory:");

    const buy1 = executeTradeInDb({
      ticker: "aapl",
      side: "buy",
      quantity: 10,
      price: 100,
      currentPrices: { AAPL: 100 },
    });

    expect(buy1.trade.ticker).toBe("AAPL");
    expect(buy1.trade.side).toBe("buy");
    expect(buy1.trade.realized_pnl).toBeNull();
    expect(buy1.cash_balance).toBe(9000);
    expect(buy1.position).toEqual({
      ticker: "AAPL",
      quantity: 10,
      avg_cost: 100,
    });

    const buy2 = executeTradeInDb({
      ticker: "AAPL",
      side: "buy",
      quantity: 10,
      price: 200,
      currentPrices: { AAPL: 200 },
    });

    expect(buy2.cash_balance).toBe(7000);
    expect(buy2.position).toEqual({
      ticker: "AAPL",
      quantity: 20,
      avg_cost: 150,
    });

    const snapshots = getPortfolioHistory({ range: "all" });
    // Initial $10,000 + buy1 ($9,000 + 10*100 = $10,000) + buy2 ($7,000 + 20*200 = $11,000)
    expect(snapshots).toHaveLength(3);
    expect(snapshots[2].total_value).toBeCloseTo(11000, 6);
  });

  it("supports fractional shares, preserves avg_cost on partial sell, and deletes row on full liquidation", () => {
    initDatabase(":memory:");

    executeTradeInDb({
      ticker: "NVDA",
      side: "buy",
      quantity: 0.3,
      price: 500,
      currentPrices: { NVDA: 500 },
    });

    const partialSell = executeTradeInDb({
      ticker: "NVDA",
      side: "sell",
      quantity: 0.1,
      price: 600,
      currentPrices: { NVDA: 600 },
    });

    expect(partialSell.trade.realized_pnl).toBeCloseTo(10, 8);
    expect(partialSell.cash_balance).toBeCloseTo(9910, 8);
    expect(partialSell.position).not.toBeNull();
    expect(partialSell.position!.quantity).toBeCloseTo(0.2, 8);
    expect(partialSell.position!.avg_cost).toBeCloseTo(500, 8);

    // Liquidate remaining 0.2 shares (checks IEEE-754 0.3 - 0.1 - 0.2 cleanup)
    const fullSell = executeTradeInDb({
      ticker: "NVDA",
      side: "sell",
      quantity: 0.2,
      price: 550,
      currentPrices: { NVDA: 550 },
    });

    expect(fullSell.position).toBeNull();
    expect(fullSell.trade.realized_pnl).toBeCloseTo(10, 8);
    expect(fullSell.cash_balance).toBeCloseTo(10020, 8);

    const portfolio = getPortfolioRaw();
    expect(portfolio.positions).toEqual([]);

    const tradesCount = getDb()
      .prepare("SELECT COUNT(*) AS cnt FROM trades WHERE user_id = ?")
      .get(DEFAULT_USER_ID) as { cnt: number };
    expect(tradesCount.cnt).toBe(3);
  });

  it("deletes positions when remaining quantity falls within 1e-8 epsilon", () => {
    initDatabase(":memory:");

    executeTradeInDb({
      ticker: "MSFT",
      side: "buy",
      quantity: 1.000000005,
      price: 400,
      currentPrices: { MSFT: 400 },
    });

    const sellResult = executeTradeInDb({
      ticker: "MSFT",
      side: "sell",
      quantity: 1.0,
      price: 410,
      currentPrices: { MSFT: 410 },
    });

    expect(sellResult.position).toBeNull();
    expect(getPortfolioRaw().positions).toEqual([]);
  });

  it("rejects invalid inputs, insufficient cash, and oversells with ValidationError and atomic rollback", () => {
    initDatabase(":memory:");

    executeTradeInDb({
      ticker: "TSLA",
      side: "buy",
      quantity: 2,
      price: 200,
      currentPrices: { TSLA: 200 },
    });

    const beforePortfolio = getPortfolioRaw();
    const beforeTrades = (
      getDb().prepare("SELECT COUNT(*) AS cnt FROM trades").get() as {
        cnt: number;
      }
    ).cnt;
    const beforeSnapshots = getPortfolioHistory({ range: "all" }).length;

    expect(() =>
      executeTradeInDb({
        ticker: "TSLA",
        side: "buy",
        quantity: 100,
        price: 200,
        currentPrices: { TSLA: 200 },
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "TSLA",
        side: "sell",
        quantity: 5,
        price: 200,
        currentPrices: { TSLA: 200 },
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "AAPL",
        side: "sell",
        quantity: 1,
        price: 190,
        currentPrices: { AAPL: 190 },
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "",
        side: "buy",
        quantity: 1,
        price: 100,
        currentPrices: {},
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "AAPL",
        side: "buy",
        quantity: 0,
        price: 100,
        currentPrices: {},
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "AAPL",
        side: "buy",
        quantity: 1,
        price: -5,
        currentPrices: {},
      }),
    ).toThrow(ValidationError);

    expect(() =>
      executeTradeInDb({
        ticker: "AAPL",
        side: "buy",
        quantity: Number.NaN,
        price: 100,
        currentPrices: {},
      }),
    ).toThrow(ValidationError);

    // State unchanged after failed trades
    expect(getPortfolioRaw()).toEqual(beforePortfolio);
    expect(
      (
        getDb().prepare("SELECT COUNT(*) AS cnt FROM trades").get() as {
          cnt: number;
        }
      ).cnt,
    ).toBe(beforeTrades);
    expect(getPortfolioHistory({ range: "all" }).length).toBe(beforeSnapshots);
  });

  it("resets portfolio, trades, snapshots, and watchlist while preserving chat history", () => {
    initDatabase(":memory:");

    executeTradeInDb({
      ticker: "AAPL",
      side: "buy",
      quantity: 5,
      price: 190,
      currentPrices: { AAPL: 190 },
    });
    removeWatchlistTicker("NFLX");
    addWatchlistTicker("AMD");
    saveChatMessage({ role: "user", content: "Keep this message" });

    const resetResult = resetPortfolioInDb();
    expect(resetResult).toEqual({
      cash_balance: DEFAULT_CASH_BALANCE,
      positions: [],
    });

    const portfolio = getPortfolioRaw();
    expect(portfolio.cash_balance).toBe(DEFAULT_CASH_BALANCE);
    expect(portfolio.positions).toEqual([]);
    expect(getWatchlistTickers()).toEqual([...DEFAULT_WATCHLIST_TICKERS]);

    const tradesCount = (
      getDb().prepare("SELECT COUNT(*) AS cnt FROM trades").get() as {
        cnt: number;
      }
    ).cnt;
    expect(tradesCount).toBe(0);

    const snapshots = getPortfolioHistory({ range: "all" });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].total_value).toBe(DEFAULT_CASH_BALANCE);

    const chat = getChatHistory();
    expect(chat).toHaveLength(1);
    expect(chat[0].content).toBe("Keep this message");
  });
});

describe("Snapshots and 3-tier retention pruning", () => {
  it("records snapshots, filters by range, and returns latest N in chronological ASC order", () => {
    initDatabase(":memory:");
    getDb().prepare("DELETE FROM portfolio_snapshots").run();

    const now = Date.now();
    recordSnapshot(10000, DEFAULT_USER_ID, new Date(now - 48 * 3600_000).toISOString());
    recordSnapshot(10100, DEFAULT_USER_ID, new Date(now - 2 * 3600_000).toISOString());
    recordSnapshot(10200, DEFAULT_USER_ID, new Date(now - 20 * 60_000).toISOString());
    recordSnapshot(10300, DEFAULT_USER_ID, new Date(now - 10 * 60_000).toISOString());

    const oneHour = getPortfolioHistory({ range: "1h" });
    expect(oneHour.map((s) => s.total_value)).toEqual([10200, 10300]);

    const limitedAll = getPortfolioHistory({ range: "all", limit: 2 });
    expect(limitedAll.map((s) => s.total_value)).toEqual([10200, 10300]);

    expect(() => recordSnapshot(Number.POSITIVE_INFINITY)).toThrow(ValidationError);
    expect(() => recordSnapshot(100, DEFAULT_USER_ID, "not-a-date")).toThrow(
      ValidationError,
    );
    expect(() => getPortfolioHistory({ range: "99y" })).toThrow(ValidationError);
  });

  it("retains <24h at 30s fidelity, downsamples 24h..30d to 1h buckets, and deletes >30d", () => {
    initDatabase(":memory:");
    getDb().prepare("DELETE FROM portfolio_snapshots").run();

    const now = new Date("2026-11-30T12:00:00.000Z");

    // > 30 days (2 rows -> should be expiredDeleted)
    recordSnapshot(9000, DEFAULT_USER_ID, "2026-10-30T10:00:00.000Z");
    recordSnapshot(9050, DEFAULT_USER_ID, "2026-10-31T11:59:59.000Z");

    // 24h..30d: Hour A has 3 rows -> keep latest (9202); Hour B has 2 rows -> keep latest (9301)
    recordSnapshot(9200, DEFAULT_USER_ID, "2026-11-28T10:05:00.000Z");
    recordSnapshot(9201, DEFAULT_USER_ID, "2026-11-28T10:30:00.000Z");
    recordSnapshot(9202, DEFAULT_USER_ID, "2026-11-28T10:55:00.000Z");

    recordSnapshot(9300, DEFAULT_USER_ID, "2026-11-28T11:10:00.000Z");
    recordSnapshot(9301, DEFAULT_USER_ID, "2026-11-28T11:40:00.000Z");

    // Different user in Hour A should keep its own representative row
    recordSnapshot(5000, "other_user", "2026-11-28T10:15:00.000Z");
    recordSnapshot(5100, "other_user", "2026-11-28T10:45:00.000Z");

    // < 24h: multiple 30s ticks within the same hour -> all preserved
    recordSnapshot(10000, DEFAULT_USER_ID, "2026-11-30T11:58:00.000Z");
    recordSnapshot(10010, DEFAULT_USER_ID, "2026-11-30T11:58:30.000Z");
    recordSnapshot(10020, DEFAULT_USER_ID, "2026-11-30T11:59:00.000Z");

    const firstPass = pruneAndDownsampleSnapshots(now);
    expect(firstPass).toEqual({
      downsampledDeleted: 4, // 2 from Hour A default + 1 from Hour B default + 1 from Hour A other_user
      expiredDeleted: 2,
    });

    const defaultRemaining = getPortfolioHistory({ range: "all" });
    expect(defaultRemaining.map((r) => r.total_value)).toEqual([
      9202, 9301, 10000, 10010, 10020,
    ]);

    const otherRemaining = getPortfolioHistory({
      userId: "other_user",
      range: "all",
    });
    expect(otherRemaining.map((r) => r.total_value)).toEqual([5100]);

    // Second pass is idempotent
    const secondPass = pruneAndDownsampleSnapshots(now);
    expect(secondPass).toEqual({
      downsampledDeleted: 0,
      expiredDeleted: 0,
    });
  });
});

describe("Chat message persistence", () => {
  it("saves messages with optional JSON actions and returns latest N in chronological ASC order", () => {
    initDatabase(":memory:");

    const baseTime = Date.parse("2026-11-30T10:00:00.000Z");
    saveChatMessage({
      role: "user",
      content: "Message 1",
      createdAt: new Date(baseTime + 1000).toISOString(),
    });
    saveChatMessage({
      role: "assistant",
      content: "Message 2",
      actions: {
        trades: [{ ticker: "AAPL", side: "buy", quantity: 2 }],
        execution_results: [
          {
            ticker: "AAPL",
            side: "buy",
            quantity: 2,
            status: "filled",
            price: 190.5,
            reason: null,
          },
        ],
        watchlist_changes: [{ ticker: "AMD", action: "add", status: "applied", reason: null }],
      },
      createdAt: new Date(baseTime + 2000).toISOString(),
    });
    saveChatMessage({
      role: "user",
      content: "Message 3",
      createdAt: new Date(baseTime + 3000).toISOString(),
    });
    saveChatMessage({
      role: "assistant",
      content: "Message 4",
      createdAt: new Date(baseTime + 4000).toISOString(),
    });
    saveChatMessage({
      role: "user",
      content: "Message 5",
      createdAt: new Date(baseTime + 5000).toISOString(),
    });

    const fullHistory = getChatHistory();
    expect(fullHistory).toHaveLength(5);
    expect(fullHistory[0].actions).toBeNull();
    expect(fullHistory[1].actions).toEqual({
      trades: [{ ticker: "AAPL", side: "buy", quantity: 2 }],
      execution_results: [
        {
          ticker: "AAPL",
          side: "buy",
          quantity: 2,
          status: "filled",
          price: 190.5,
          reason: null,
        },
      ],
      watchlist_changes: [{ ticker: "AMD", action: "add", status: "applied", reason: null }],
    });

    const recentTwo = getChatHistory({ limit: 2 });
    expect(recentTwo.map((m) => m.content)).toEqual(["Message 4", "Message 5"]);

    expect(() => saveChatMessage({ role: "user", content: "   " })).toThrow(
      ValidationError,
    );
    expect(() =>
      saveChatMessage({
        role: "system" as "user",
        content: "Invalid role",
      }),
    ).toThrow(ValidationError);
  });
});
