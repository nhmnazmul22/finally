'use client';

import {
  formatCurrency,
  formatPercent,
  formatQuantity,
  formatSignedCurrency,
} from '@/lib/formatters';
import type { PositionItem } from '@/lib/types';

export interface PositionsTableProps {
  positions: PositionItem[];
  selectedTicker?: string;
  onSelectTicker?: (ticker: string) => void;
}

export function PositionsTable({
  positions,
  selectedTicker,
  onSelectTicker,
}: PositionsTableProps) {
  const activePositions = positions.filter((pos) => pos.quantity > 1e-8);

  return (
    <section
      data-testid="positions-table-panel"
      className="flex min-h-[160px] flex-col border-b border-terminal-border bg-terminal-surface"
    >
      <div className="flex items-center justify-between border-b border-terminal-border px-3 py-2">
        <h2 className="text-xs font-semibold tracking-wide text-terminal-text">
          Positions
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-terminal-muted">
          {activePositions.length} open
        </span>
      </div>

      {activePositions.length === 0 ? (
        <div
          data-testid="positions-empty"
          className="px-4 py-6 text-center text-xs text-terminal-muted"
        >
          No open positions. Use the trade bar or AI copilot to place a market order.
        </div>
      ) : (
        <div className="terminal-scroll overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-terminal-border bg-terminal-bg/60 text-[11px] font-medium text-terminal-muted">
                <th className="px-3 py-1.5">Ticker</th>
                <th className="px-3 py-1.5 text-right">Qty</th>
                <th className="px-3 py-1.5 text-right">Avg Cost</th>
                <th className="px-3 py-1.5 text-right">Price</th>
                <th className="px-3 py-1.5 text-right">Unrealized P&amp;L</th>
                <th className="px-3 py-1.5 text-right">% Change</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {activePositions.map((pos) => {
                const isSelected = pos.ticker === selectedTicker;
                const pnlColor =
                  pos.unrealized_pnl > 0
                    ? 'text-gain'
                    : pos.unrealized_pnl < 0
                      ? 'text-loss'
                      : 'text-terminal-text';

                return (
                  <tr
                    key={pos.ticker}
                    data-testid={`position-row-${pos.ticker}`}
                    onClick={() => onSelectTicker?.(pos.ticker)}
                    className={`cursor-pointer border-b border-terminal-border/60 transition-colors ${
                      isSelected
                        ? 'bg-terminal-elevated'
                        : 'hover:bg-terminal-elevated/50'
                    }`}
                  >
                    <td className="px-3 py-1.5 font-semibold text-accent-yellow">
                      {pos.ticker}
                    </td>
                    <td
                      data-testid={`position-qty-${pos.ticker}`}
                      className="px-3 py-1.5 text-right text-terminal-text"
                    >
                      {formatQuantity(pos.quantity)}
                    </td>
                    <td
                      data-testid={`position-avg-${pos.ticker}`}
                      className="px-3 py-1.5 text-right text-terminal-muted"
                    >
                      {formatCurrency(pos.avg_cost)}
                    </td>
                    <td
                      data-testid={`position-price-${pos.ticker}`}
                      className="px-3 py-1.5 text-right text-terminal-text"
                    >
                      {formatCurrency(pos.current_price)}
                    </td>
                    <td
                      data-testid={`position-pnl-${pos.ticker}`}
                      className={`px-3 py-1.5 text-right font-medium ${pnlColor}`}
                    >
                      {formatSignedCurrency(pos.unrealized_pnl)}
                    </td>
                    <td
                      data-testid={`position-pct-${pos.ticker}`}
                      className={`px-3 py-1.5 text-right font-medium ${pnlColor}`}
                    >
                      {formatPercent(pos.unrealized_pnl_percent)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
