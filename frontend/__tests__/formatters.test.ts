import { describe, expect, it } from 'vitest';
import {
  sanitizeTimeSeries,
  seedSparklinePoints,
  toNextLiveTime,
} from '@/lib/charts';
import {
  formatCurrency,
  formatPercent,
  formatQuantity,
  formatSignedCurrency,
} from '@/lib/formatters';
import { computeTreemapLayout } from '@/lib/treemap';
import type { PositionItem } from '@/lib/types';

describe('formatters', () => {
  it('formats USD currency and signed currency values accurately', () => {
    expect(formatCurrency(10000)).toBe('$10,000.00');
    expect(formatCurrency(190.2)).toBe('$190.20');
    expect(formatSignedCurrency(47)).toBe('+$47.00');
    expect(formatSignedCurrency(-12.5)).toBe('-$12.50');
    expect(formatSignedCurrency(0)).toBe('$0.00');
  });

  it('formats percentages and fractional quantities without trailing noise', () => {
    expect(formatPercent(2.534)).toBe('+2.53%');
    expect(formatPercent(-1.2)).toBe('-1.20%');
    expect(formatPercent(0)).toBe('0.00%');
    expect(formatQuantity(10)).toBe('10');
    expect(formatQuantity(2.5)).toBe('2.5');
    expect(formatQuantity(0.30000000000000004)).toBe('0.3');
  });
});

describe('charts timestamp sanitization', () => {
  it('sorts points ascending and collapses duplicate integer seconds to latest tick', () => {
    const raw = [
      { timestamp: '2026-11-29T10:00:01.000Z', value: 191.0 },
      { timestamp: '2026-11-29T10:00:00.800Z', value: 190.5 },
      { timestamp: '2026-11-29T10:00:00.200Z', value: 190.1 },
      { timestamp: 'invalid-date', value: 999 },
      { timestamp: '2026-11-29T10:00:02.000Z', value: Number.NaN },
    ];

    const sanitized = sanitizeTimeSeries(raw);
    expect(sanitized).toHaveLength(2);
    expect(sanitized[0].time).toBeLessThan(sanitized[1].time);
    expect(sanitized[0].value).toBe(190.5);
    expect(sanitized[1].value).toBe(191.0);
  });

  it('clamps out-of-order live timestamps to lastTime to satisfy Lightweight Charts v5', () => {
    const last = 1795946405 as unknown as ReturnType<typeof toNextLiveTime>;
    const olderIso = new Date((1795946400) * 1000).toISOString();
    const newerIso = new Date((1795946410) * 1000).toISOString();

    expect(toNextLiveTime(olderIso, last)).toBe(last);
    expect(toNextLiveTime(newerIso, last)).toBe(1795946410);
  });

  it('seeds sparkline points with strictly ascending timestamps', () => {
    const pts = seedSparklinePoints([100, 101, 100.5], 1_795_946_410_000);
    expect(pts).toHaveLength(3);
    expect(pts[0].time).toBeLessThan(pts[1].time);
    expect(pts[1].time).toBeLessThan(pts[2].time);
    expect(pts.map((p) => p.value)).toEqual([100, 101, 100.5]);
  });
});

describe('computeTreemapLayout', () => {
  it('excludes zero-quantity positions and preserves total 100% area', () => {
    const positions: PositionItem[] = [
      {
        id: '1',
        ticker: 'AAPL',
        quantity: 10,
        avg_cost: 180,
        current_price: 200,
        market_value: 2000,
        unrealized_pnl: 200,
        unrealized_pnl_percent: 11.11,
      },
      {
        id: '2',
        ticker: 'MSFT',
        quantity: 5,
        avg_cost: 400,
        current_price: 400,
        market_value: 2000,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
      },
      {
        id: '3',
        ticker: 'TSLA',
        quantity: 0,
        avg_cost: 250,
        current_price: 250,
        market_value: 0,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
      },
    ];

    const tiles = computeTreemapLayout(positions);
    expect(tiles).toHaveLength(2);
    expect(tiles.map((t) => t.ticker)).not.toContain('TSLA');
    const totalArea = tiles.reduce((sum, t) => sum + t.width * t.height, 0);
    expect(totalArea).toBeCloseTo(10000, 5);
  });
});
