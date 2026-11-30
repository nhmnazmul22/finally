import crypto from "node:crypto";
import { DEFAULT_USER_ID, ValidationError, getDb } from "./index.js";

/** Trade request item recorded inside an assistant chat message's actions payload. */
export interface ChatTradeItem {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
}

/** Execution status for an automated LLM trade recorded in chat history. */
export interface ChatTradeExecutionResult {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  status: "filled" | "rejected";
  price: number | null;
  reason: string | null;
}

/** Watchlist modification item recorded inside an assistant chat message's actions payload. */
export interface ChatWatchlistChangeItem {
  ticker: string;
  action: "add" | "remove";
  status?: "applied" | "rejected";
  reason?: string | null;
}

/** Structured actions payload stored as JSON in `chat_messages.actions`. */
export interface ChatActionsPayload {
  trades: ChatTradeItem[];
  execution_results: ChatTradeExecutionResult[];
  watchlist_changes: ChatWatchlistChangeItem[];
}

/** Persisted chat message row with deserialized `actions` payload. */
export interface ChatMessageRow {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  actions: ChatActionsPayload | null;
  created_at: string;
}

interface RawChatMessageDbRow {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  actions: string | null;
  created_at: string;
}

/**
 * Persist a chat message (`user` or `assistant`) and optional structured actions.
 */
export function saveChatMessage(params: {
  userId?: string;
  role: "user" | "assistant";
  content: string;
  actions?: ChatActionsPayload | null;
  createdAt?: string;
}): ChatMessageRow {
  const userId = params.userId ?? DEFAULT_USER_ID;

  if (params.role !== "user" && params.role !== "assistant") {
    throw new ValidationError("Chat role must be 'user' or 'assistant'");
  }
  if (typeof params.content !== "string" || params.content.trim().length === 0) {
    throw new ValidationError("Chat message content cannot be empty");
  }

  let normalizedCreatedAt: string;
  if (params.createdAt !== undefined) {
    const parsed = Date.parse(params.createdAt);
    if (!Number.isFinite(parsed)) {
      throw new ValidationError("Invalid createdAt timestamp");
    }
    normalizedCreatedAt = new Date(parsed).toISOString();
  } else {
    normalizedCreatedAt = new Date().toISOString();
  }

  const actionsValue = params.actions ?? null;
  const serializedActions =
    actionsValue !== null ? JSON.stringify(actionsValue) : null;

  const row: ChatMessageRow = {
    id: crypto.randomUUID(),
    user_id: userId,
    role: params.role,
    content: params.content,
    actions: actionsValue,
    created_at: normalizedCreatedAt,
  };

  const db = getDb();
  db.prepare(
    `INSERT INTO chat_messages (id, user_id, role, content, actions, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.user_id,
    row.role,
    row.content,
    serializedActions,
    row.created_at,
  );

  return row;
}

/**
 * Retrieve the most recent chat messages for a user in chronological ASC order.
 */
export function getChatHistory(
  params: { userId?: string; limit?: number } = {},
): ChatMessageRow[] {
  const userId = params.userId ?? DEFAULT_USER_ID;
  const limit =
    params.limit !== undefined && Number.isFinite(params.limit)
      ? Math.max(1, Math.floor(params.limit))
      : 50;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, user_id, role, content, actions, created_at
       FROM (
         SELECT id, user_id, role, content, actions, created_at, rowid AS _rid
         FROM chat_messages
         WHERE user_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?
       )
       ORDER BY created_at ASC, _rid ASC`,
    )
    .all(userId, limit) as RawChatMessageDbRow[];

  return rows.map((row) => ({
    id: row.id,
    user_id: row.user_id,
    role: row.role,
    content: row.content,
    actions:
      row.actions !== null
        ? (JSON.parse(row.actions) as ChatActionsPayload)
        : null,
    created_at: row.created_at,
  }));
}
