'use client';

import { useEffect, useRef } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { seedSparklinePoints } from '@/lib/charts';
import type { PriceTick } from '@/lib/types';

export interface WatchlistSparklineProps {
  ticker: string;
  values: number[];
  latestTick?: PriceTick | null;
  isPositive: boolean;
}

export function WatchlistSparkline({
  ticker,
  values,
  latestTick,
  isPositive,
}: WatchlistSparklineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const lastTimeRef = useRef<UTCTimestamp | null>(null);
  const lastTickTsRef = useRef<string | null>(null);
  const initialColorRef = useRef<string>(isPositive ? '#22c55e' : '#ef4444');
  initialColorRef.current = isPositive ? '#22c55e' : '#ef4444';

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: 68,
      height: 26,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: 'transparent',
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { visible: false },
      },
      rightPriceScale: { visible: false },
      leftPriceScale: { visible: false },
      timeScale: { visible: false },
      crosshair: { mode: CrosshairMode.Hidden },
      handleScroll: false,
      handleScale: false,
    });

    const series = chart.addSeries(LineSeries, {
      color: initialColorRef.current,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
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
      lastTimeRef.current = null;
      lastTickTsRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!seriesRef.current) return;
    seriesRef.current.applyOptions({
      color: isPositive ? '#22c55e' : '#ef4444',
    });
  }, [isPositive]);

  useEffect(() => {
    if (!seriesRef.current) return;
    const points = seedSparklinePoints(values);
    if (points.length === 0) return;
    seriesRef.current.setData(points);
    lastTimeRef.current = points[points.length - 1].time;
    chartRef.current?.timeScale().fitContent();
  }, [values]);

  useEffect(() => {
    if (!latestTick || !seriesRef.current) return;
    if (latestTick.ticker !== ticker) return;
    if (lastTickTsRef.current === latestTick.timestamp) return;
    if (!Number.isFinite(latestTick.price)) return;

    lastTickTsRef.current = latestTick.timestamp;
    const baseSec =
      lastTimeRef.current !== null
        ? lastTimeRef.current + 1
        : Math.floor(Date.now() / 1000);
    const nextTime = baseSec as UTCTimestamp;
    lastTimeRef.current = nextTime;
    seriesRef.current.update({
      time: nextTime,
      value: latestTick.price,
    });
  }, [latestTick, ticker]);

  return (
    <div
      ref={containerRef}
      data-testid={`watchlist-sparkline-${ticker}`}
      aria-label={`${ticker} sparkline`}
      className="h-[26px] w-[68px] shrink-0 overflow-hidden"
    />
  );
}
