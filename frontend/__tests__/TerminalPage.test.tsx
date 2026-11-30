import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TerminalPage from '@/app/page';
import * as api from '@/lib/api';

vi.mock('lightweight-charts', () => {
  const series = {
    setData: vi.fn(),
    update: vi.fn(),
    applyOptions: vi.fn(),
    createPriceLine: vi.fn(),
  };
  const chart = {
    addSeries: vi.fn(() => series),
    timeScale: vi.fn(() => ({ fitContent: vi.fn() })),
    resize: vi.fn(),
    remove: vi.fn(),
  };
  return {
    createChart: vi.fn(() => chart),
    AreaSeries: 'AreaSeries',
    LineSeries: 'LineSeries',
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Hidden: 0, Normal: 1 },
    LineStyle: { Dashed: 2 },
  };
});

class IntegrationEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static latest: IntegrationEventSource | null = null;

  readyState = IntegrationEventSource.OPEN;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  close = vi.fn();
  private listeners = new Map<string, Set<(ev: Event) => void>>();

  constructor() {
    IntegrationEventSource.latest = this;
  }

  addEventListener(type: string, cb: (ev: Event) => void) {
    const set = this.listeners.get(type) ?? new Set<(ev: Event) => void>();
    set.add(cb);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, cb: (ev: Event) => void) {
    this.listeners.get(type)?.delete(cb);
  }

  emit(type: string, data: unknown) {
    const ev = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

describe('TerminalPage SSE live recalculation & 500ms price flash', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    IntegrationEventSource.latest = null;
    vi.stubGlobal('EventSource', IntegrationEventSource);

    vi.spyOn(api, 'fetchWatchlist').mockResolvedValue([
      {
        ticker: 'AAPL',
        price: 190.0,
        previous_price: 190.0,
        change: 0,
        change_percent: 0,
        sparkline: [189.5, 190.0],
      },
      {
        ticker: 'MSFT',
        price: 420.0,
        previous_price: 420.0,
        change: 0,
        change_percent: 0,
        sparkline: [421.0, 420.0],
      },
    ]);

    vi.spyOn(api, 'fetchPortfolio').mockResolvedValue({
      cash_balance: 8100.0,
      total_value: 10000.0,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
      positions: [
        {
          id: 'p1',
          ticker: 'AAPL',
          quantity: 10,
          avg_cost: 190.0,
          current_price: 190.0,
          market_value: 1900.0,
          unrealized_pnl: 0,
          unrealized_pnl_percent: 0,
        },
      ],
    });

    vi.spyOn(api, 'fetchPortfolioHistory').mockResolvedValue([
      { id: 's1', total_value: 10000.0, recorded_at: '2026-11-29T10:00:00.000Z' },
    ]);

    vi.spyOn(api, 'fetchChatHistory').mockResolvedValue([]);
    vi.spyOn(api, 'fetchPriceHistory').mockResolvedValue([
      { ticker: 'AAPL', price: 190.0, timestamp: '2026-11-29T10:00:00.000Z' },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('updates header, positions, and 500ms flash classes on SSE price_update batch', async () => {
    render(<TerminalPage />);

    // Flush initial Promise.all and child fetch microtasks
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$10,000.00');
    expect(screen.getByTestId('watchlist-price-AAPL')).toHaveTextContent('$190.00');

    const es = IntegrationEventSource.latest;
    expect(es).not.toBeNull();

    act(() => {
      es!.emit('price_update', [
        {
          ticker: 'AAPL',
          price: 195.0,
          previous_price: 190.0,
          change: 5.0,
          change_percent: 2.63,
          timestamp: '2026-11-29T10:00:01.000Z',
        },
        {
          ticker: 'MSFT',
          price: 418.0,
          previous_price: 420.0,
          change: -2.0,
          change_percent: -0.48,
          timestamp: '2026-11-29T10:00:01.000Z',
        },
      ]);
    });

    expect(screen.getByTestId('connection-status-dot')).toHaveAttribute(
      'data-status',
      'connected',
    );
    expect(screen.getByTestId('watchlist-price-AAPL')).toHaveClass('flash-green');
    expect(screen.getByTestId('watchlist-price-MSFT')).toHaveClass('flash-red');

    // Header and PositionsTable recalculate live from SSE tick (10 * 195 + 8100 = 10050)
    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$10,050.00');
    expect(screen.getByTestId('position-pnl-AAPL')).toHaveTextContent('+$50.00');

    // Flash clears after 500ms
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('watchlist-price-AAPL')).not.toHaveClass('flash-green');
    expect(screen.getByTestId('watchlist-price-MSFT')).not.toHaveClass('flash-red');
  });

  it('uses refreshed pos.current_price rather than stale SSE price when a held position is removed from watchlist', async () => {
    vi.spyOn(api, 'fetchWatchlist')
      .mockResolvedValueOnce([
        {
          ticker: 'AAPL',
          price: 190.0,
          previous_price: 190.0,
          change: 0,
          change_percent: 0,
          sparkline: [189.5, 190.0],
        },
        {
          ticker: 'MSFT',
          price: 420.0,
          previous_price: 420.0,
          change: 0,
          change_percent: 0,
          sparkline: [421.0, 420.0],
        },
      ])
      .mockResolvedValueOnce([
        {
          ticker: 'MSFT',
          price: 420.0,
          previous_price: 420.0,
          change: 0,
          change_percent: 0,
          sparkline: [421.0, 420.0],
        },
      ]);

    vi.spyOn(api, 'fetchPortfolio')
      .mockResolvedValueOnce({
        cash_balance: 8100.0,
        total_value: 10000.0,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
        positions: [
          {
            id: 'p1',
            ticker: 'AAPL',
            quantity: 10,
            avg_cost: 190.0,
            current_price: 190.0,
            market_value: 1900.0,
            unrealized_pnl: 0,
            unrealized_pnl_percent: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        cash_balance: 7680.0,
        total_value: 10100.0,
        unrealized_pnl: 100.0,
        unrealized_pnl_percent: 4.31,
        positions: [
          {
            id: 'p1',
            ticker: 'AAPL',
            quantity: 10,
            avg_cost: 190.0,
            current_price: 200.0,
            market_value: 2000.0,
            unrealized_pnl: 100.0,
            unrealized_pnl_percent: 5.26,
          },
          {
            id: 'p2',
            ticker: 'MSFT',
            quantity: 1,
            avg_cost: 420.0,
            current_price: 420.0,
            market_value: 420.0,
            unrealized_pnl: 0,
            unrealized_pnl_percent: 0,
          },
        ],
      });

    const removeSpy = vi
      .spyOn(api, 'removeWatchlistTicker')
      .mockResolvedValueOnce({ ticker: 'AAPL' });
    const tradeSpy = vi.spyOn(api, 'executeTrade').mockResolvedValueOnce({
      trade: {
        id: 't1',
        ticker: 'MSFT',
        side: 'buy',
        quantity: 1,
        price: 420.0,
        executed_at: '2026-11-29T10:01:00.000Z',
      },
      cash_balance: 7680.0,
      position: { ticker: 'MSFT', quantity: 1, avg_cost: 420.0 },
    });

    render(<TerminalPage />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
    });

    const es = IntegrationEventSource.latest;
    expect(es).not.toBeNull();

    // SSE updates AAPL to 195.0 while watched
    act(() => {
      es!.emit('price_update', [
        {
          ticker: 'AAPL',
          price: 195.0,
          previous_price: 190.0,
          change: 5.0,
          change_percent: 2.63,
          timestamp: '2026-11-29T10:00:01.000Z',
        },
      ]);
    });
    expect(screen.getByTestId('position-pnl-AAPL')).toHaveTextContent('+$50.00');
    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$10,050.00');

    // Remove AAPL from watchlist; stale 195.0 SSE price must be pruned and not shadow portfolio prices
    fireEvent.click(screen.getByTestId('watchlist-remove-AAPL'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(removeSpy).toHaveBeenCalledWith('AAPL');
    expect(screen.queryByTestId('watchlist-row-AAPL')).not.toBeInTheDocument();
    expect(screen.getByTestId('position-pnl-AAPL')).toHaveTextContent('$0.00');
    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$10,000.00');

    // Refresh portfolio via trade; AAPL uses fresh pos.current_price (200.0 -> +$100.00)
    fireEvent.change(screen.getByTestId('trade-quantity-input'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByTestId('trade-buy-button'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(tradeSpy).toHaveBeenCalledWith({
      ticker: 'MSFT',
      quantity: 1,
      side: 'buy',
    });
    expect(screen.getByTestId('position-pnl-AAPL')).toHaveTextContent('+$100.00');
    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$10,100.00');
  });
});
