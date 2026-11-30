'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Send,
} from 'lucide-react';
import { ApiError, fetchChatHistory, sendChatMessage } from '@/lib/api';
import { formatCurrency, formatQuantity } from '@/lib/formatters';
import type { ChatMessageRow, ChatProcessResponse } from '@/lib/types';

export interface ChatSidebarProps {
  isOpen: boolean;
  onToggle: () => void;
  messages?: ChatMessageRow[];
  onMessagesChange?: (
    updater: (prev: ChatMessageRow[]) => ChatMessageRow[],
  ) => void;
  onActionsExecuted?: (response: ChatProcessResponse) => Promise<void> | void;
}

export function ChatSidebar({
  isOpen,
  onToggle,
  messages: controlledMessages,
  onMessagesChange,
  onActionsExecuted,
}: ChatSidebarProps) {
  const isControlled = controlledMessages !== undefined;
  const [internalMessages, setInternalMessages] = useState<ChatMessageRow[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const messages = isControlled ? controlledMessages : internalMessages;

  const updateMessages = (
    updater: (prev: ChatMessageRow[]) => ChatMessageRow[],
  ) => {
    if (isControlled) {
      onMessagesChange?.(updater);
    } else {
      setInternalMessages(updater);
    }
  };

  useEffect(() => {
    if (isControlled) return;
    let cancelled = false;
    fetchChatHistory(50)
      .then((history) => {
        if (!cancelled) {
          setInternalMessages(history);
        }
      })
      .catch(() => {
        // Initial empty state if chat history fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [isControlled]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending) return;

    const nowIso = new Date().toISOString();
    const optimisticUser: ChatMessageRow = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      content: trimmed,
      actions: null,
      created_at: nowIso,
    };

    updateMessages((prev) => [...prev, optimisticUser]);
    setInput('');
    setIsSending(true);
    setError(null);

    try {
      const response = await sendChatMessage(trimmed);
      const assistantMessage: ChatMessageRow = {
        id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        content: response.message,
        actions: {
          trades: response.trades ?? [],
          execution_results: response.execution_results ?? [],
          watchlist_changes: response.watchlist_changes ?? [],
        },
        created_at: new Date().toISOString(),
      };

      updateMessages((prev) => [...prev, assistantMessage]);
      await onActionsExecuted?.(response);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to reach AI copilot';
      setError(message);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <aside
      data-testid="chat-sidebar"
      data-open={isOpen ? 'true' : 'false'}
      className={`flex h-full min-h-0 flex-col border-t border-terminal-border bg-terminal-surface lg:border-l lg:border-t-0 ${
        isOpen ? 'w-full lg:w-[360px] xl:w-[380px]' : 'w-full lg:w-11'
      } shrink-0 transition-all`}
    >
      <div className="flex items-center justify-between border-b border-terminal-border px-3 py-2.5">
        {isOpen ? (
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-brand-purple" />
            <h2 className="text-xs font-semibold tracking-wide text-terminal-text">
              FinAlly Copilot
            </h2>
          </div>
        ) : null}

        <button
          type="button"
          data-testid="chat-toggle-button"
          aria-label="Toggle AI chat"
          onClick={onToggle}
          className="ml-auto rounded border border-terminal-border bg-terminal-bg p-1 text-terminal-muted transition-colors hover:text-terminal-text"
        >
          {isOpen ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {isOpen ? (
        <>
          <div
            data-testid="chat-messages"
            className="terminal-scroll flex flex-1 flex-col gap-3 overflow-y-auto p-3"
          >
            {messages.length === 0 ? (
              <div className="rounded border border-dashed border-terminal-border bg-terminal-bg/60 p-3 text-xs text-terminal-muted">
                Ask FinAlly to analyze your portfolio, manage your watchlist, or execute market trades.
              </div>
            ) : null}

            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const executionResults = msg.actions?.execution_results ?? [];
              const watchlistChanges = msg.actions?.watchlist_changes ?? [];

              return (
                <div
                  key={msg.id}
                  data-testid={`chat-message-${msg.role}`}
                  className={`flex flex-col gap-1.5 ${
                    isUser ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded border px-3 py-2 text-xs leading-relaxed ${
                      isUser
                        ? 'border-brand-blue/40 bg-brand-blue/15 text-terminal-text'
                        : 'border-terminal-border bg-terminal-bg text-terminal-text'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>

                    {!isUser && executionResults.length > 0 ? (
                      <div className="mt-2 flex flex-col gap-1">
                        {executionResults.map((res, idx) => {
                          const isFilled = res.status === 'filled';
                          return (
                            <div
                              key={`${res.ticker}-${res.side}-${idx}`}
                              data-testid={`chat-execution-pill-${res.ticker}-${res.status}`}
                              data-status={res.status}
                              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] ${
                                isFilled
                                  ? 'border-gain/40 bg-gain/15 text-gain'
                                  : 'border-loss/40 bg-loss/15 text-loss'
                              }`}
                            >
                              {isFilled ? (
                                <Check className="h-3 w-3 shrink-0" />
                              ) : (
                                <AlertCircle className="h-3 w-3 shrink-0" />
                              )}
                              <span>
                                {isFilled
                                  ? `FILLED ${res.side.toUpperCase()} ${formatQuantity(res.quantity)} ${res.ticker}${
                                      res.price !== null
                                        ? ` @ ${formatCurrency(res.price)}`
                                        : ''
                                    }`
                                  : `REJECTED ${res.side.toUpperCase()} ${formatQuantity(res.quantity)} ${res.ticker}${
                                      res.reason ? ` - ${res.reason}` : ''
                                    }`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}

                    {!isUser && watchlistChanges.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {watchlistChanges.map((change, idx) => {
                          const isRejected = change.status === 'rejected';
                          const prefix = change.action === 'add' ? '+' : '-';
                          return (
                            <span
                              key={`${change.ticker}-${change.action}-${idx}`}
                              data-testid={`chat-watchlist-pill-${change.ticker}`}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                                isRejected
                                  ? 'border-loss/40 bg-loss/15 text-loss'
                                  : 'border-brand-blue/40 bg-brand-blue/15 text-brand-blue'
                              }`}
                            >
                              {isRejected ? (
                                <AlertCircle className="h-3 w-3 shrink-0" />
                              ) : null}
                              <span>
                                {isRejected
                                  ? `REJECTED ${prefix} ${change.ticker}${change.reason ? ` - ${change.reason}` : ''}`
                                  : `${prefix} ${change.ticker}`}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {isSending ? (
              <div
                data-testid="chat-loading"
                aria-label="AI thinking"
                className="inline-flex items-center gap-2 rounded border border-terminal-border bg-terminal-bg px-3 py-2 text-xs text-terminal-muted"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-purple" />
                <span>Thinking...</span>
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="rounded border border-loss/40 bg-loss/10 px-2.5 py-1.5 text-xs text-loss"
              >
                {error}
              </div>
            ) : null}

            <div ref={bottomRef} />
          </div>

          <form
            data-testid="chat-form"
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 border-t border-terminal-border p-3"
          >
            <input
              type="text"
              data-testid="chat-input"
              aria-label="Chat message"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AI or trade (e.g. Buy 5 AAPL)..."
              disabled={isSending}
              className="min-w-0 flex-1 rounded border border-terminal-border bg-terminal-bg px-2.5 py-1.5 text-xs text-terminal-text placeholder:text-terminal-muted focus:border-brand-blue focus:outline-none"
            />
            <button
              type="submit"
              data-testid="chat-submit-button"
              aria-label="Send message"
              disabled={isSending || input.trim().length === 0}
              className="inline-flex items-center justify-center rounded bg-brand-purple px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </>
      ) : null}
    </aside>
  );
}
