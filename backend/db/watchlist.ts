import crypto from "node:crypto";
import { DEFAULT_USER_ID, ValidationError, getDb } from "./index.js";

export { ValidationError };

/** Row shape returned when adding a watchlist ticker. */
export interface WatchlistRow {
  id: string;
  ticker: string;
  added_at: string;
}

/** Return the ordered list of ticker symbols on a user's watchlist. */
export function getWatchlistTickers(userId = DEFAULT_USER_ID): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ticker
       FROM watchlist
       WHERE user_id = ?
       ORDER BY added_at ASC, rowid ASC`,
    )
    .all(userId) as Array<{ ticker: string }>;

  return rows.map((row) => row.ticker);
}

/**
 * Add a ticker symbol to a user's watchlist, throwing `ValidationError` if
 * empty or already watched.
 */
export function addWatchlistTicker(
  ticker: string,
  userId = DEFAULT_USER_ID,
): WatchlistRow {
  const normalized =
    typeof ticker === "string" ? ticker.trim().toUpperCase() : "";

  if (!normalized) {
    throw new ValidationError("Ticker symbol is required");
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM watchlist WHERE user_id = ? AND ticker = ?")
    .get(userId, normalized) as { id: string } | undefined;

  if (existing) {
    throw new ValidationError(`Ticker ${normalized} is already in watchlist`);
  }

  const row: WatchlistRow = {
    id: crypto.randomUUID(),
    ticker: normalized,
    added_at: new Date().toISOString(),
  };

  try {
    db.prepare(
      `INSERT INTO watchlist (id, user_id, ticker, added_at)
       VALUES (?, ?, ?, ?)`,
    ).run(row.id, userId, row.ticker, row.added_at);
  } catch (err: unknown) {
    const sqliteErr = err as { code?: string };
    if (sqliteErr?.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new ValidationError(
        `Ticker ${normalized} is already in watchlist`,
      );
    }
    throw err;
  }

  return row;
}

/**
 * Remove a ticker symbol from a user's watchlist. Returns `false` if not found.
 */
export function removeWatchlistTicker(
  ticker: string,
  userId = DEFAULT_USER_ID,
): boolean {
  const normalized =
    typeof ticker === "string" ? ticker.trim().toUpperCase() : "";
  if (!normalized) {
    return false;
  }

  const db = getDb();
  const result = db
    .prepare("DELETE FROM watchlist WHERE user_id = ? AND ticker = ?")
    .run(userId, normalized);

  return result.changes > 0;
}
