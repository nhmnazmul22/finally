import crypto from "node:crypto";
import {
  DEFAULT_CASH_BALANCE,
  DEFAULT_USER_ID,
  DEFAULT_WATCHLIST_TICKERS,
  ValidationError,
  getDb,
} from "./index.js";

export { ValidationError };

/** Row shape stored in the `positions` table. */
export interface PositionRow {
  id: string;
  user_id: string;
  ticker: string;
  quantity: number;
  avg_cost: number;
  updated_at: string;
}

/** Row shape stored in the `trades` table. */
export interface TradeRow {
  id: string;
  user_id: string;
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  realized_pnl: number | null;
  executed_at: string;
}

/** Parameters accepted by `executeTradeInDb`. */
export interface ExecuteTradeParams {
  userId?: string;
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  currentPrices: Record<string, number>;
}

/** Result returned after executing a market order trade in SQLite. */
export interface ExecuteTradeResult {
  trade: TradeRow;
  cash_balance: number;
  position: { ticker: string; quantity: number; avg_cost: number } | null;
}

const ZERO_QTY_EPSILON = 1e-8;
const FLOAT_COMPARE_EPSILON = 1e-12;

/**
 * Retrieve raw cash balance and active (non-liquidated) positions for a user.
 */
export function getPortfolioRaw(userId = DEFAULT_USER_ID): {
  cash_balance: number;
  positions: PositionRow[];
} {
  const db = getDb();
  const user = db
    .prepare("SELECT cash_balance FROM users_profile WHERE id = ?")
    .get(userId) as { cash_balance: number } | undefined;

  if (!user) {
    throw new ValidationError(`User '${userId}' not found`, 404);
  }

  const positions = db
    .prepare(
      `SELECT id, user_id, ticker, quantity, avg_cost, updated_at
       FROM positions
       WHERE user_id = ? AND quantity > ?
       ORDER BY ticker ASC`,
    )
    .all(userId, ZERO_QTY_EPSILON) as PositionRow[];

  return {
    cash_balance: user.cash_balance,
    positions,
  };
}

/**
 * Execute a market order trade transactionally with weighted average cost
 * accounting, zero-quantity position cleanup, trade logging, and immediate
 * portfolio snapshot recording.
 */
export function executeTradeInDb(params: ExecuteTradeParams): ExecuteTradeResult {
  const userId = params.userId ?? DEFAULT_USER_ID;
  const ticker =
    typeof params.ticker === "string" ? params.ticker.trim().toUpperCase() : "";

  if (!ticker) {
    throw new ValidationError("Ticker symbol is required");
  }
  if (params.side !== "buy" && params.side !== "sell") {
    throw new ValidationError("Trade side must be 'buy' or 'sell'");
  }
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new ValidationError("Trade quantity must be a positive number");
  }
  if (!Number.isFinite(params.price) || params.price <= 0) {
    throw new ValidationError("Trade price must be a positive number");
  }

  const db = getDb();

  const runTrade = db.transaction((): ExecuteTradeResult => {
    const user = db
      .prepare("SELECT id, cash_balance FROM users_profile WHERE id = ?")
      .get(userId) as { id: string; cash_balance: number } | undefined;

    if (!user) {
      throw new ValidationError(`User '${userId}' not found`, 404);
    }

    const existing = db
      .prepare(
        `SELECT id, user_id, ticker, quantity, avg_cost, updated_at
         FROM positions
         WHERE user_id = ? AND ticker = ?`,
      )
      .get(userId, ticker) as PositionRow | undefined;

    const now = new Date().toISOString();
    let newCash: number;
    let realizedPnl: number | null;
    let recordedQuantity: number;
    let returnedPosition: {
      ticker: string;
      quantity: number;
      avg_cost: number;
    } | null;

    if (params.side === "buy") {
      const cost = params.quantity * params.price;
      if (cost > user.cash_balance + ZERO_QTY_EPSILON) {
        throw new ValidationError(
          "Insufficient cash balance to execute buy order",
        );
      }

      newCash = Math.max(0, user.cash_balance - cost);
      recordedQuantity = params.quantity;
      realizedPnl = null;

      if (existing) {
        const newQty = existing.quantity + params.quantity;
        const newAvgCost =
          (existing.quantity * existing.avg_cost +
            params.quantity * params.price) /
          newQty;

        db.prepare(
          `UPDATE positions
           SET quantity = ?, avg_cost = ?, updated_at = ?
           WHERE id = ?`,
        ).run(newQty, newAvgCost, now, existing.id);

        returnedPosition = {
          ticker,
          quantity: newQty,
          avg_cost: newAvgCost,
        };
      } else {
        const positionId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(positionId, userId, ticker, params.quantity, params.price, now);

        returnedPosition = {
          ticker,
          quantity: params.quantity,
          avg_cost: params.price,
        };
      }
    } else {
      if (
        !existing ||
        params.quantity > existing.quantity + FLOAT_COMPARE_EPSILON
      ) {
        throw new ValidationError(
          `Insufficient shares of ${ticker} to execute sell order`,
        );
      }

      const effectiveQty = Math.min(params.quantity, existing.quantity);
      recordedQuantity = effectiveQty;
      newCash = user.cash_balance + effectiveQty * params.price;
      realizedPnl = (params.price - existing.avg_cost) * effectiveQty;

      const remaining = existing.quantity - effectiveQty;
      if (remaining <= ZERO_QTY_EPSILON) {
        db.prepare("DELETE FROM positions WHERE id = ?").run(existing.id);
        returnedPosition = null;
      } else {
        db.prepare(
          "UPDATE positions SET quantity = ?, updated_at = ? WHERE id = ?",
        ).run(remaining, now, existing.id);

        returnedPosition = {
          ticker,
          quantity: remaining,
          avg_cost: existing.avg_cost,
        };
      }
    }

    db.prepare("UPDATE users_profile SET cash_balance = ? WHERE id = ?").run(
      newCash,
      userId,
    );

    const trade: TradeRow = {
      id: crypto.randomUUID(),
      user_id: userId,
      ticker,
      side: params.side,
      quantity: recordedQuantity,
      price: params.price,
      realized_pnl: realizedPnl,
      executed_at: now,
    };

    db.prepare(
      `INSERT INTO trades (id, user_id, ticker, side, quantity, price, realized_pnl, executed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      trade.id,
      trade.user_id,
      trade.ticker,
      trade.side,
      trade.quantity,
      trade.price,
      trade.realized_pnl,
      trade.executed_at,
    );

    const remainingPositions = db
      .prepare(
        "SELECT ticker, quantity, avg_cost FROM positions WHERE user_id = ? AND quantity > ?",
      )
      .all(userId, ZERO_QTY_EPSILON) as Array<{
      ticker: string;
      quantity: number;
      avg_cost: number;
    }>;

    let holdingsValue = 0;
    for (const pos of remainingPositions) {
      const markPrice =
        params.currentPrices[pos.ticker] ??
        (pos.ticker === ticker ? params.price : pos.avg_cost);
      holdingsValue += pos.quantity * markPrice;
    }

    const totalValue = newCash + holdingsValue;
    db.prepare(
      `INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at)
       VALUES (?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), userId, totalValue, now);

    return {
      trade,
      cash_balance: newCash,
      position: returnedPosition,
    };
  });

  return runTrade();
}

/**
 * Reset a user's portfolio back to $10,000 cash, wipe positions/trades/snapshots,
 * restore the 10 default watchlist tickers, and record a fresh $10,000 snapshot.
 */
export function resetPortfolioInDb(userId = DEFAULT_USER_ID): {
  cash_balance: number;
  positions: [];
} {
  const db = getDb();

  const runReset = db.transaction(() => {
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO users_profile (id, cash_balance, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET cash_balance = excluded.cash_balance`,
    ).run(userId, DEFAULT_CASH_BALANCE, now);

    db.prepare("DELETE FROM positions WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM trades WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM portfolio_snapshots WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM watchlist WHERE user_id = ?").run(userId);

    const insertWatchlist = db.prepare(
      "INSERT INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
    );
    for (const ticker of DEFAULT_WATCHLIST_TICKERS) {
      insertWatchlist.run(crypto.randomUUID(), userId, ticker, now);
    }

    db.prepare(
      `INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at)
       VALUES (?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), userId, DEFAULT_CASH_BALANCE, now);

    return {
      cash_balance: DEFAULT_CASH_BALANCE,
      positions: [] as [],
    };
  });

  return runReset();
}
