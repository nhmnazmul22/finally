'use client';

import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { ApiError, addWatchlistTicker, removeWatchlistTicker } from '@/lib/api';
import { formatCurrency, formatPercent } from '@/lib/formatters';
import type { PriceTick, WatchlistItem } from '@/lib/types';
import { WatchlistSparkline } from './WatchlistSparkline';

export interface WatchlistPanelProps {
  items: WatchlistItem[];
  selectedTicker: string;
  flashByTicker: Record<string, 'up' | 'down'>;
  pricesByTicker: Record<string, PriceTick>;
  onSelectTicker: (ticker: string) => void;
  onWatchlistChanged: () => Promise<void> | void;
}

export function WatchlistPanel({
  items,
  selectedTicker,
  flashByTicker,
  pricesByTicker,
  onSelectTicker,
  onWatchlistChanged,
}: WatchlistPanelProps) {
  const [tickerInput, setTickerInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [removingTicker, setRemovingTicker] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAddSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const symbol = tickerInput.trim().toUpperCase();
    if (!symbol) {
      setError('Enter a ticker symbol');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await addWatchlistTicker(symbol);
      setTickerInput('');
      await onWatchlistChanged();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to add ticker';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemove = async (ticker: string) => {
    setRemovingTicker(ticker);
    setError(null);
    try {
      await removeWatchlistTicker(ticker);
      await onWatchlistChanged();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to remove ticker';
      setError(message);
    } finally {
      setRemovingTicker(null);
    }
  };

  return (
    <aside
      data-testid="watchlist-panel"
      className="flex h-full min-h-0 flex-col border-b border-terminal-border bg-terminal-surface lg:border-b-0 lg:border-r"
    >
      <div className="border-b border-terminal-border px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-terminal-text">
            Watchlist
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-terminal-muted">
            {items.length} symbols
          </span>
        </div>

        <form
          data-testid="watchlist-add-form"
          onSubmit={handleAddSubmit}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            data-testid="watchlist-add-input"
            aria-label="Add ticker symbol"
            value={tickerInput}
            onChange={(e) => {
              setTickerInput(e.target.value.toUpperCase());
              if (error) setError(null);
            }}
            placeholder="Add ticker (e.g. AMD)"
            disabled={isSubmitting}
            className="min-w-0 flex-1 rounded border border-terminal-border bg-terminal-bg px-2 py-1 font-mono text-xs text-terminal-text placeholder:text-terminal-muted focus:border-brand-blue focus:outline-none"
          />
          <button
            type="submit"
            data-testid="watchlist-add-button"
            aria-label="Add ticker"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1 rounded bg-brand-purple px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        {error ? (
          <p
            data-testid="watchlist-error"
            role="alert"
            className="mt-1.5 rounded border border-loss/40 bg-loss/10 px-2 py-1 text-[11px] text-loss"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="terminal-scroll flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-terminal-muted">
            Watchlist is empty. Add a ticker above.
          </div>
        ) : (
          <div className="flex flex-col">
            {items.map((item) => {
              const isSelected = item.ticker === selectedTicker;
              const flashState = flashByTicker[item.ticker];
              const flashClass =
                flashState === 'up'
                  ? 'flash-green'
                  : flashState === 'down'
                    ? 'flash-red'
                    : '';
              const changeColorClass =
                item.change_percent > 0
                  ? 'text-gain'
                  : item.change_percent < 0
                    ? 'text-loss'
                    : 'text-terminal-muted';

              return (
                <div
                  key={item.ticker}
                  data-testid={`watchlist-row-${item.ticker}`}
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => onSelectTicker(item.ticker)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectTicker(item.ticker);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`group flex cursor-pointer items-center justify-between gap-2 border-b border-terminal-border/60 border-l-2 px-3 py-2 transition-colors ${
                    isSelected
                      ? 'border-l-accent-yellow bg-terminal-elevated'
                      : 'border-l-transparent hover:bg-terminal-elevated/50'
                  }`}
                >
                  <div className="min-w-[54px]">
                    <div className="font-mono text-xs font-semibold text-terminal-text">
                      {item.ticker}
                    </div>
                    <div
                      data-testid={`watchlist-change-${item.ticker}`}
                      className={`font-mono text-[11px] tabular-nums ${changeColorClass}`}
                    >
                      {formatPercent(item.change_percent)}
                    </div>
                  </div>

                  <WatchlistSparkline
                    ticker={item.ticker}
                    values={item.sparkline}
                    latestTick={pricesByTicker[item.ticker]}
                    isPositive={item.change_percent >= 0}
                  />

                  <div className="flex items-center gap-1.5">
                    <span
                      data-testid={`watchlist-price-${item.ticker}`}
                      className={`rounded px-1.5 py-0.5 text-right font-mono text-xs font-medium tabular-nums text-terminal-text ${flashClass}`}
                    >
                      {formatCurrency(item.price)}
                    </span>

                    <button
                      type="button"
                      data-testid={`watchlist-remove-${item.ticker}`}
                      aria-label={`Remove ${item.ticker}`}
                      disabled={removingTicker === item.ticker}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemove(item.ticker);
                      }}
                      className="rounded p-1 text-terminal-muted transition-colors hover:bg-terminal-bg hover:text-loss disabled:opacity-40"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
