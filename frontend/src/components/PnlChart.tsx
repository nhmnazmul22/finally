'use client';

import { useEffect, useRef } from 'react';
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
} from 'lightweight-charts';
import { sanitizeTimeSeries } from '@/lib/charts';
import { formatCurrency } from '@/lib/formatters';
import type { PortfolioSnapshot } from '@/lib/types';

export interface PnlChartProps {
  snapshots: PortfolioSnapshot[];
}

export function PnlChart({ snapshots }: PnlChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 600,
      height: container.clientHeight || 220,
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
        secondsVisible: false,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: '#ecad0a',
      topColor: 'rgba(236, 173, 10, 0.28)',
      bottomColor: 'rgba(236, 173, 10, 0.02)',
      lineWidth: 2,
    });

    series.createPriceLine({
      price: 10000,
      color: '#4b5563',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '$10k',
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
      observer?.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!seriesRef.current) return;
    const points = sanitizeTimeSeries(
      snapshots.map((snap) => ({
        timestamp: snap.recorded_at,
        value: snap.total_value,
      })),
    );
    seriesRef.current.setData(points);
    if (points.length > 0) {
      chartRef.current?.timeScale().fitContent();
    }
  }, [snapshots]);

  const latestValue =
    snapshots.length > 0 ? snapshots[snapshots.length - 1].total_value : null;

  return (
    <section
      data-testid="pnl-chart-panel"
      className="flex h-full min-h-[210px] flex-col bg-terminal-surface"
    >
      <div className="flex items-center justify-between border-b border-terminal-border px-3 py-2">
        <h2 className="text-xs font-semibold tracking-wide text-terminal-text">
          Portfolio Equity Curve
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-accent-yellow">
          {latestValue !== null ? formatCurrency(latestValue) : 'Baseline $10,000.00'}
        </span>
      </div>

      <div className="relative flex-1 min-h-[160px] p-1">
        <div
          ref={containerRef}
          data-testid="pnl-chart-container"
          aria-label="Portfolio P&L chart"
          className="h-full w-full min-h-[160px]"
        />
      </div>
    </section>
  );
}
