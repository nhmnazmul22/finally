'use client';

import { useMemo } from 'react';
import { formatCurrency, formatPercent } from '@/lib/formatters';
import { computeTreemapLayout } from '@/lib/treemap';
import type { PositionItem } from '@/lib/types';

export interface PortfolioHeatmapProps {
  positions: PositionItem[];
  onSelectTicker?: (ticker: string) => void;
}

function getTileBackground(unrealizedPnl: number, unrealizedPnlPercent: number): string {
  if (Math.abs(unrealizedPnl) < 1e-6) {
    return 'rgba(26, 26, 46, 0.9)';
  }
  const intensity = Math.min(Math.abs(unrealizedPnlPercent) / 10, 1);
  const alpha = (0.28 + 0.52 * intensity).toFixed(2);
  if (unrealizedPnl > 0) {
    return `rgba(22, 163, 74, ${alpha})`;
  }
  return `rgba(220, 38, 38, ${alpha})`;
}

export function PortfolioHeatmap({
  positions,
  onSelectTicker,
}: PortfolioHeatmapProps) {
  const tiles = useMemo(() => computeTreemapLayout(positions), [positions]);

  return (
    <section
      data-testid="portfolio-heatmap"
      className="flex h-full min-h-[210px] flex-col border-b border-terminal-border bg-terminal-surface md:border-b-0 md:border-r"
    >
      <div className="flex items-center justify-between border-b border-terminal-border px-3 py-2">
        <h2 className="text-xs font-semibold tracking-wide text-terminal-text">
          Portfolio Heatmap
        </h2>
        <span className="text-[11px] text-terminal-muted">Weight &amp; P&amp;L</span>
      </div>

      <div className="relative flex-1 p-2">
        {tiles.length === 0 ? (
          <div
            data-testid="heatmap-empty"
            className="flex h-full min-h-[160px] items-center justify-center rounded border border-dashed border-terminal-border bg-terminal-bg/50 px-4 text-center text-xs text-terminal-muted"
          >
            No open positions yet. Buy shares to view portfolio allocation.
          </div>
        ) : (
          <div className="relative h-full min-h-[160px] w-full overflow-hidden rounded border border-terminal-border bg-terminal-bg">
            {tiles.map((tile) => {
              const { position } = tile;
              const bg = getTileBackground(
                position.unrealized_pnl,
                position.unrealized_pnl_percent,
              );
              const isCompact = tile.width < 18 || tile.height < 26;

              return (
                <button
                  key={tile.ticker}
                  type="button"
                  data-testid={`heatmap-tile-${tile.ticker}`}
                  aria-label={`${tile.ticker} position tile`}
                  onClick={() => onSelectTicker?.(tile.ticker)}
                  style={{
                    left: `${tile.left}%`,
                    top: `${tile.top}%`,
                    width: `${tile.width}%`,
                    height: `${tile.height}%`,
                    backgroundColor: bg,
                  }}
                  title={`${tile.ticker}: ${formatCurrency(position.market_value)} (${formatPercent(position.unrealized_pnl_percent)})`}
                  className="absolute flex flex-col items-start justify-between overflow-hidden border border-terminal-bg/90 p-2 text-left transition-opacity hover:opacity-90 focus:outline-none focus:ring-1 focus:ring-accent-yellow"
                >
                  <div className="flex w-full items-baseline justify-between gap-1">
                    <span className="truncate font-mono text-xs font-bold text-white">
                      {tile.ticker}
                    </span>
                    {!isCompact ? (
                      <span className="font-mono text-[10px] tabular-nums text-white/80">
                        {tile.weightPercent.toFixed(1)}%
                      </span>
                    ) : null}
                  </div>

                  {!isCompact ? (
                    <div className="w-full truncate font-mono text-[11px] font-medium tabular-nums text-white">
                      {formatPercent(position.unrealized_pnl_percent)}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
