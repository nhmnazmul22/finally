import crypto from "node:crypto";
import { DEFAULT_USER_ID, ValidationError, getDb } from "./index.js";

/** Row shape stored in the `portfolio_snapshots` table. */
export interface SnapshotRow {
  id: string;
  user_id: string;
  total_value: number;
  recorded_at: string;
}

const RANGE_TO_MS: Record<string, number> = {
  "1h": 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

/**
 * Record a point-in-time total portfolio value snapshot.
 */
export function recordSnapshot(
  totalValue: number,
  userId = DEFAULT_USER_ID,
  recordedAt?: string,
): SnapshotRow {
  if (!Number.isFinite(totalValue)) {
    throw new ValidationError("Snapshot total_value must be a finite number");
  }

  let normalizedRecordedAt: string;
  if (recordedAt !== undefined) {
    const parsed = Date.parse(recordedAt);
    if (!Number.isFinite(parsed)) {
      throw new ValidationError("Invalid recordedAt timestamp");
    }
    normalizedRecordedAt = new Date(parsed).toISOString();
  } else {
    normalizedRecordedAt = new Date().toISOString();
  }

  const db = getDb();
  const row: SnapshotRow = {
    id: crypto.randomUUID(),
    user_id: userId,
    total_value: totalValue,
    recorded_at: normalizedRecordedAt,
  };

  db.prepare(
    `INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at)
     VALUES (?, ?, ?, ?)`,
  ).run(row.id, row.user_id, row.total_value, row.recorded_at);

  return row;
}

/**
 * Query portfolio value snapshots within a time window in chronological ASC order.
 */
export function getPortfolioHistory(
  params: { userId?: string; range?: string; limit?: number } = {},
): SnapshotRow[] {
  const userId = params.userId ?? DEFAULT_USER_ID;
  const rawRange = (params.range ?? "1d").trim().toLowerCase();
  const limit =
    params.limit !== undefined && Number.isFinite(params.limit)
      ? Math.max(1, Math.floor(params.limit))
      : 100;

  let cutoffIso: string | null = null;
  if (rawRange !== "all") {
    const windowMs = RANGE_TO_MS[rawRange];
    if (!windowMs) {
      throw new ValidationError(
        `Invalid history range '${params.range}'. Expected one of: 1h, 1d, 24h, 7d, 30d, all`,
      );
    }
    cutoffIso = new Date(Date.now() - windowMs).toISOString();
  }

  const db = getDb();
  if (cutoffIso !== null) {
    return db
      .prepare(
        `SELECT id, user_id, total_value, recorded_at
         FROM (
           SELECT id, user_id, total_value, recorded_at, rowid AS _rid
           FROM portfolio_snapshots
           WHERE user_id = ? AND recorded_at >= ?
           ORDER BY recorded_at DESC, rowid DESC
           LIMIT ?
         )
         ORDER BY recorded_at ASC, _rid ASC`,
      )
      .all(userId, cutoffIso, limit) as SnapshotRow[];
  }

  return db
    .prepare(
      `SELECT id, user_id, total_value, recorded_at
       FROM (
         SELECT id, user_id, total_value, recorded_at, rowid AS _rid
         FROM portfolio_snapshots
         WHERE user_id = ?
         ORDER BY recorded_at DESC, rowid DESC
         LIMIT ?
       )
       ORDER BY recorded_at ASC, _rid ASC`,
    )
    .all(userId, limit) as SnapshotRow[];
}

/**
 * Apply the 3-tier snapshot retention policy:
 * - < 24h: retain full 30-second fidelity
 * - 24h .. 30d: downsample to 1 snapshot per UTC hour per user
 * - > 30d: delete expired snapshots
 */
export function pruneAndDownsampleSnapshots(now: Date = new Date()): {
  downsampledDeleted: number;
  expiredDeleted: number;
} {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new ValidationError("Invalid reference date for snapshot pruning");
  }

  const cutoff24h = new Date(
    now.getTime() - 24 * 60 * 60 * 1000,
  ).toISOString();
  const cutoff30d = new Date(
    now.getTime() - 30 * 24 * 60 * 60 * 1000,
  ).toISOString();

  const db = getDb();

  const runPrune = db.transaction(() => {
    const expiredResult = db
      .prepare("DELETE FROM portfolio_snapshots WHERE recorded_at < ?")
      .run(cutoff30d);

    const downsampleResult = db
      .prepare(
        `WITH ranked AS (
           SELECT
             id,
             ROW_NUMBER() OVER (
               PARTITION BY user_id, substr(recorded_at, 1, 13)
               ORDER BY recorded_at DESC, rowid DESC
             ) AS rn
           FROM portfolio_snapshots
           WHERE recorded_at >= ? AND recorded_at < ?
         )
         DELETE FROM portfolio_snapshots
         WHERE id IN (SELECT id FROM ranked WHERE rn > 1)`,
      )
      .run(cutoff30d, cutoff24h);

    return {
      downsampledDeleted: downsampleResult.changes,
      expiredDeleted: expiredResult.changes,
    };
  });

  return runPrune();
}
