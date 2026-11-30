'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { fetchPriceHistory } from '@/lib/api';
import { sanitizeTimeSeries, toNextLiveTime } from '@/lib/charts';
import { formatCurrency, formatPercent, formatSignedCurrency } from '@/lib/formatters';
import type { PriceTick, WatchlistItem } from '@/lib/types';

export interface MainChartProps {
  ticker: string;
  latestTick?: PriceTick | null;
  watchlistItem?: WatchlistItem | null;
}

export function MainChart({
  ticker,
  latestTick,
  watchlistItem,
}: MainChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const lastTimeRef = useRef<UTCTimestamp | null>(null);
  const readyTickerRef = useRef<string | null>(null);
  const lastAppliedTimestampRef = useRef<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 600,
      height: container.clientHeight || 300,
      layout: {
        background: { type: ColorType.Solid, color: '#0d1117' },
        textColor: '#8b949e',
      },
      grid: {
        vertLines: { color: '#1b2230' },
        horzLines: { color: '#1b2230' },
      },
      rightPriceScale: {
        borderColor: '#262c3a',
      },
      timeScale: {
        borderColor: '#262c3a',
        timeVisible: true,
        secondsVisible: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: '#209dd7',
      topColor: 'rgba(32, 157, 215, 0.32)',
      bottomColor: 'rgba(32, 157, 215, 0.02)',
      lineWidth: 2,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0 && typeof chart.resize === 'function') {
          chart.resize(Math.floor(width), Math.floor(height));
        }
      });
      observer.observe(container);
    }

    return () => {
      readyTickerRef.current = null;
      observer?.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      lastTimeRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ticker) return;

    const controller = new AbortController();
    readyTickerRef.current = null;
    lastAppliedTimestampRef.current = null;
    setIsLoading(true);
    setError(null);

    fetchPriceHistory(ticker, 100, controller.signal)
      .then((history) => {
        if (controller.signal.aborted || !seriesRef.current) return;
        const points = sanitizeTimeSeries(
          history.map((point) => ({
            timestamp: point.timestamp,
            value: point.price,
          })),
        );
        seriesRef.current.setData(points);
        lastTimeRef.current = points.length > 0 ? points[points.length - 1].time : null;
        readyTickerRef.current = ticker;
        chartRef.current?.timeScale().fitContent();
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message =
          err instanceof Error ? err.message : 'Failed to load price history';
        setError(message);
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [ticker]);

  useEffect(() => {
    if (!latestTick || !seriesRef.current) return;
    if (latestTick.ticker !== ticker) return;
    if (readyTickerRef.current !== ticker) return;
    if (lastAppliedTimestampRef.current === latestTick.timestamp) return;
    if (!Number.isFinite(latestTick.price)) return;

    lastAppliedTimestampRef.current = latestTick.timestamp;
    const nextTime = toNextLiveTime(latestTick.timestamp, lastTimeRef.current);
    lastTimeRef.current = nextTime;

    seriesRef.current.update({
      time: nextTime,
      value: latestTick.price,
    });
  }, [latestTick, ticker]);

  const activePrice = latestTick?.price ?? watchlistItem?.price ?? null;
  const activeChange = latestTick?.change ?? watchlistItem?.change ?? 0;
  const activeChangePercent =
    latestTick?.change_percent ?? watchlistItem?.change_percent ?? 0;
  const changeClass =
    activeChange > 0
      ? 'text-gain'
      : activeChange < 0
        ? 'text-loss'
        : 'text-terminal-muted';

  return (
    <section
      data-testid="main-chart-panel"
      className="flex min-h-[260px] flex-col border-b border-terminal-border bg-terminal-bg"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-terminal-border bg-terminal-surface px-4 py-2">
        <div className="flex items-baseline gap-3">
          <h2
            data-testid="main-chart-ticker"
            className="font-mono text-base font-bold text-accent-yellow"
          >
            {ticker}
          </h2>
          <span
            data-testid="main-chart-price"
            className="font-mono text-base font-semibold tabular-nums text-terminal-text"
          >
            {activePrice !== null ? formatCurrency(activePrice) : '--'}
          </span>
          {activePrice !== null ? (
            <span className={`font-mono text-xs tabular-nums ${changeClass}`}>
              {formatSignedCurrency(activeChange)} ({formatPercent(activeChangePercent)})
            </span>
          ) : null}
        </div>
        <span className="text-xs text-terminal-muted">Live Price Action</span>
      </div>

      <div className="relative flex-1 min-h-[220px]">
        <div
          ref={containerRef}
          data-testid="main-chart-container"
          aria-label={`${ticker} price chart`}
          className="h-full w-full min-h-[220px]"
        />

        {isLoading ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-terminal-bg/60 text-xs text-terminal-muted">
            Loading {ticker} history...
          </div>
        ) : null}

        {error ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-terminal-bg/80 px-4 text-xs text-loss">
            {error}
          </div>
        ) : null}
      </div>
    </section>
  );
}
