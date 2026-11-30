import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

/** Default single-user identifier used across all tables. */
export const DEFAULT_USER_ID = "default";

/** Initial virtual cash balance assigned to new or reset portfolios. */
export const DEFAULT_CASH_BALANCE = 10000.0;

/** Default watchlist symbols seeded on first startup and portfolio reset. */
export const DEFAULT_WATCHLIST_TICKERS = [
  "AAPL",
  "GOOGL",
  "MSFT",
  "AMZN",
  "TSLA",
  "NVDA",
  "META",
  "JPM",
  "V",
  "NFLX",
] as const;

/** Typed validation error thrown for domain rule violations and bad input. */
export class ValidationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

let dbInstance: Database.Database | null = null;

/**
 * Locate the repository root by walking up from this module until
 * `backend/package.json` is found so source (`backend/db/`) and compiled
 * (`backend/dist/db/`) execution resolve the same `<repo_root>/db/finally.db`.
 */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (true) {
    if (fs.existsSync(path.join(dir, "package.json"))) {
      return path.basename(dir) === "backend" ? path.dirname(dir) : dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return process.cwd();
}

/**
 * Resolve the SQLite database path using the precedence:
 * explicit `dbPath` -> `process.env.DB_PATH` -> `/app/db/finally.db` (if `/app/db` exists)
 * -> `<repo_root>/db/finally.db`.
 */
export function resolveDbPath(dbPath?: string): string {
  if (typeof dbPath === "string" && dbPath.trim().length > 0) {
    const trimmed = dbPath.trim();
    return trimmed === ":memory:" ? ":memory:" : path.resolve(trimmed);
  }

  const envPath = process.env.DB_PATH;
  if (typeof envPath === "string" && envPath.trim().length > 0) {
    const trimmed = envPath.trim();
    return trimmed === ":memory:" ? ":memory:" : path.resolve(trimmed);
  }

  if (fs.existsSync("/app/db")) {
    return "/app/db/finally.db";
  }

  return path.join(findRepoRoot(), "db", "finally.db");
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users_profile (
  id TEXT PRIMARY KEY DEFAULT 'default',
  cash_balance REAL NOT NULL DEFAULT 10000.0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watchlist (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  ticker TEXT NOT NULL,
  added_at TEXT NOT NULL,
  UNIQUE(user_id, ticker)
);

CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  ticker TEXT NOT NULL,
  quantity REAL NOT NULL,
  avg_cost REAL NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, ticker)
);

CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  ticker TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('buy', 'sell')),
  quantity REAL NOT NULL,
  price REAL NOT NULL,
  realized_pnl REAL,
  executed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portfolio_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  total_value REAL NOT NULL,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  actions TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_watchlist_user_added ON watchlist(user_id, added_at);
CREATE INDEX IF NOT EXISTS idx_positions_user ON positions(user_id);
CREATE INDEX IF NOT EXISTS idx_trades_user_executed ON trades(user_id, executed_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_user_recorded ON portfolio_snapshots(user_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_chat_user_created ON chat_messages(user_id, created_at);
`;

/**
 * Synchronously open the SQLite database, configure pragmas, ensure schema
 * exists, and run idempotent default seed data.
 */
export function initDatabase(dbPath?: string): Database.Database {
  if (dbInstance !== null) {
    dbInstance.close();
    dbInstance = null;
  }

  const resolvedPath = resolveDbPath(dbPath);
  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  db.exec(SCHEMA_SQL);

  const seedTransaction = db.transaction(() => {
    const now = new Date().toISOString();
    const existingUser = db
      .prepare("SELECT id FROM users_profile WHERE id = ?")
      .get(DEFAULT_USER_ID) as { id: string } | undefined;

    if (!existingUser) {
      db.prepare(
        "INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?)",
      ).run(DEFAULT_USER_ID, DEFAULT_CASH_BALANCE, now);

      const insertWatchlist = db.prepare(
        "INSERT OR IGNORE INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
      );
      for (const ticker of DEFAULT_WATCHLIST_TICKERS) {
        insertWatchlist.run(crypto.randomUUID(), DEFAULT_USER_ID, ticker, now);
      }
    }

    const snapshotCount = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM portfolio_snapshots WHERE user_id = ?",
      )
      .get(DEFAULT_USER_ID) as { cnt: number };

    if (snapshotCount.cnt === 0) {
      db.prepare(
        "INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at) VALUES (?, ?, ?, ?)",
      ).run(crypto.randomUUID(), DEFAULT_USER_ID, DEFAULT_CASH_BALANCE, now);
    }
  });

  seedTransaction();
  dbInstance = db;
  return db;
}

/** Return the active SQLite database instance or throw if uninitialized. */
export function getDb(): Database.Database {
  if (dbInstance === null) {
    throw new Error("Database not initialized. Call initDatabase() first.");
  }
  return dbInstance;
}

/** Close the active SQLite database connection cleanly. */
export function closeDatabase(): void {
  if (dbInstance !== null) {
    dbInstance.close();
    dbInstance = null;
  }
}

export * from "./portfolio.js";
export * from "./watchlist.js";
export * from "./snapshots.js";
export * from "./chat.js";
