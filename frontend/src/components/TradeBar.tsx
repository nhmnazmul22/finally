'use client';

import { useEffect, useState } from 'react';
import { ApiError, executeTrade } from '@/lib/api';
import { formatCurrency, formatQuantity } from '@/lib/formatters';
import type { TradeExecutionData } from '@/lib/types';

export interface TradeBarProps {
  selectedTicker: string;
  selectionNonce?: number;
  onTradeSuccess: (result: TradeExecutionData) => Promise<void> | void;
}

export function TradeBar({
  selectedTicker,
  selectionNonce = 0,
  onTradeSuccess,
}: TradeBarProps) {
  const [ticker, setTicker] = useState(selectedTicker || 'AAPL');
  const [quantity, setQuantity] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    status: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (selectedTicker) {
      setTicker(selectedTicker);
    }
  }, [selectedTicker, selectionNonce]);

  const submitOrder = async (side: 'buy' | 'sell') => {
    const cleanTicker = ticker.trim().toUpperCase();
    const numericQty = Number(quantity);

    if (!cleanTicker) {
      setFeedback({ status: 'error', message: 'Enter a ticker symbol' });
      return;
    }

    if (!Number.isFinite(numericQty) || numericQty <= 0) {
      setFeedback({ status: 'error', message: 'Enter a positive quantity' });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const result = await executeTrade({
        ticker: cleanTicker,
        quantity: numericQty,
        side,
      });

      setFeedback({
        status: 'success',
        message: `${side.toUpperCase()} ${formatQuantity(numericQty)} ${cleanTicker} filled @ ${formatCurrency(result.trade.price)}`,
      });
      setQuantity('');
      await onTradeSuccess(result);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Trade execution failed';
      setFeedback({ status: 'error', message });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="border-t border-terminal-border bg-terminal-surface px-4 py-2.5">
      <form
        data-testid="trade-bar-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submitOrder('buy');
        }}
        className="flex flex-wrap items-center gap-2.5"
      >
        <span className="text-xs font-semibold text-terminal-muted">
          Market Order
        </span>

        <label className="flex items-center gap-1.5 text-xs text-terminal-muted">
          <span>Ticker</span>
          <input
            type="text"
            data-testid="trade-ticker-input"
            aria-label="Trade ticker"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            placeholder="AAPL"
            disabled={isSubmitting}
            className="w-24 rounded border border-terminal-border bg-terminal-bg px-2.5 py-1.5 font-mono text-xs font-semibold text-terminal-text placeholder:text-terminal-muted focus:border-brand-blue focus:outline-none"
          />
        </label>

        <label className="flex items-center gap-1.5 text-xs text-terminal-muted">
          <span>Qty</span>
          <input
            type="number"
            step="any"
            min="0"
            data-testid="trade-quantity-input"
            aria-label="Trade quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="10"
            disabled={isSubmitting}
            className="w-24 rounded border border-terminal-border bg-terminal-bg px-2.5 py-1.5 font-mono text-xs tabular-nums text-terminal-text placeholder:text-terminal-muted focus:border-brand-blue focus:outline-none"
          />
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="trade-buy-button"
            aria-label="Buy"
            disabled={isSubmitting}
            onClick={() => void submitOrder('buy')}
            className="rounded bg-gain px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Buy
          </button>

          <button
            type="button"
            data-testid="trade-sell-button"
            aria-label="Sell"
            disabled={isSubmitting}
            onClick={() => void submitOrder('sell')}
            className="rounded bg-loss px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Sell
          </button>
        </div>

        {feedback ? (
          <div
            data-testid="trade-feedback"
            role="status"
            data-status={feedback.status}
            className={`ml-auto rounded border px-2.5 py-1 text-xs font-medium ${
              feedback.status === 'success'
                ? 'border-gain/40 bg-gain/10 text-gain'
                : 'border-loss/40 bg-loss/10 text-loss'
            }`}
          >
            {feedback.message}
          </div>
        ) : null}
      </form>
    </section>
  );
}
