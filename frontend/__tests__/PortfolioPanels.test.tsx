import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Header } from '@/components/Header';
import { PortfolioHeatmap } from '@/components/PortfolioHeatmap';
import { PositionsTable } from '@/components/PositionsTable';
import { TradeBar } from '@/components/TradeBar';
import * as api from '@/lib/api';
import type { PositionItem } from '@/lib/types';

const SAMPLE_POSITIONS: PositionItem[] = [
  {
    id: 'pos-1',
    ticker: 'AAPL',
    quantity: 10,
    avg_cost: 185.5,
    current_price: 190.2,
    market_value: 1902.0,
    unrealized_pnl: 47.0,
    unrealized_pnl_percent: 2.5337,
  },
  {
    id: 'pos-2',
    ticker: 'TSLA',
    quantity: 4,
    avg_cost: 260.0,
    current_price: 250.0,
    market_value: 1000.0,
    unrealized_pnl: -40.0,
    unrealized_pnl_percent: -3.846,
  },
  {
    id: 'pos-3',
    ticker: 'MSFT',
    quantity: 0,
    avg_cost: 420.0,
    current_price: 420.0,
    market_value: 0,
    unrealized_pnl: 0,
    unrealized_pnl_percent: 0,
  },
];

describe('Portfolio components', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Header renders live metrics, connection status dot states, and triggers reset', () => {
    const onReset = vi.fn();
    const { rerender } = render(
      <Header
        totalValue={11902}
        cashBalance={10000}
        unrealizedPnl={47}
        unrealizedPnlPercent={2.53}
        connectionStatus="connected"
        onResetPortfolio={onReset}
        isChatOpen={true}
        onToggleChat={vi.fn()}
      />,
    );

    expect(screen.getByTestId('header-total-value')).toHaveTextContent('$11,902.00');
    expect(screen.getByTestId('header-cash-balance')).toHaveTextContent('$10,000.00');
    expect(screen.getByTestId('connection-status-dot')).toHaveAttribute(
      'data-status',
      'connected',
    );

    rerender(
      <Header
        totalValue={11902}
        cashBalance={10000}
        unrealizedPnl={47}
        unrealizedPnlPercent={2.53}
        connectionStatus="reconnecting"
        onResetPortfolio={onReset}
        isChatOpen={true}
        onToggleChat={vi.fn()}
      />,
    );
    expect(screen.getByTestId('connection-status-dot')).toHaveAttribute(
      'data-status',
      'reconnecting',
    );

    rerender(
      <Header
        totalValue={11902}
        cashBalance={10000}
        unrealizedPnl={47}
        unrealizedPnlPercent={2.53}
        connectionStatus="disconnected"
        onResetPortfolio={onReset}
        isChatOpen={true}
        onToggleChat={vi.fn()}
      />,
    );
    expect(screen.getByTestId('connection-status-dot')).toHaveAttribute(
      'data-status',
      'disconnected',
    );

    fireEvent.click(screen.getByTestId('header-reset-button'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('PortfolioHeatmap renders empty state and weighted green/red position tiles', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <PortfolioHeatmap positions={[]} onSelectTicker={onSelect} />,
    );
    expect(screen.getByTestId('heatmap-empty')).toBeInTheDocument();

    rerender(
      <PortfolioHeatmap positions={SAMPLE_POSITIONS} onSelectTicker={onSelect} />,
    );

    const aaplTile = screen.getByTestId('heatmap-tile-AAPL');
    const tslaTile = screen.getByTestId('heatmap-tile-TSLA');
    expect(aaplTile.style.backgroundColor).toContain('22, 163, 74');
    expect(tslaTile.style.backgroundColor).toContain('220, 38, 38');
    expect(screen.queryByTestId('heatmap-tile-MSFT')).not.toBeInTheDocument();

    fireEvent.click(aaplTile);
    expect(onSelect).toHaveBeenCalledWith('AAPL');
  });

  it('PositionsTable displays active positions and excludes liquidated zero-quantity rows', () => {
    render(<PositionsTable positions={SAMPLE_POSITIONS} selectedTicker="AAPL" />);

    expect(screen.getByTestId('position-row-AAPL')).toBeInTheDocument();
    expect(screen.getByTestId('position-qty-AAPL')).toHaveTextContent('10');
    expect(screen.getByTestId('position-pnl-AAPL')).toHaveTextContent('+$47.00');
    expect(screen.getByTestId('position-pct-AAPL')).toHaveTextContent('+2.53%');
    expect(screen.getByTestId('position-row-TSLA')).toBeInTheDocument();
    expect(screen.queryByTestId('position-row-MSFT')).not.toBeInTheDocument();
  });

  it('TradeBar executes instant market orders without confirmation and surfaces API errors inline', async () => {
    const tradeSpy = vi
      .spyOn(api, 'executeTrade')
      .mockResolvedValueOnce({
        trade: {
          id: 't1',
          ticker: 'AAPL',
          side: 'buy',
          quantity: 10,
          price: 190.2,
          executed_at: '2026-11-29T10:00:00.000Z',
        },
        cash_balance: 8098,
        position: { ticker: 'AAPL', quantity: 10, avg_cost: 190.2 },
      })
      .mockRejectedValueOnce(new api.ApiError('Insufficient shares held', 400));

    const onTradeSuccess = vi.fn();
    render(<TradeBar selectedTicker="AAPL" onTradeSuccess={onTradeSuccess} />);

    fireEvent.change(screen.getByTestId('trade-quantity-input'), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByTestId('trade-buy-button'));

    await waitFor(() =>
      expect(tradeSpy).toHaveBeenCalledWith({
        ticker: 'AAPL',
        quantity: 10,
        side: 'buy',
      }),
    );
    await waitFor(() => expect(onTradeSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('trade-feedback')).toHaveAttribute(
        'data-status',
        'success',
      ),
    );

    fireEvent.change(screen.getByTestId('trade-quantity-input'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByTestId('trade-sell-button'));

    const feedback = await screen.findByTestId('trade-feedback');
    expect(feedback).toHaveAttribute('data-status', 'error');
    expect(feedback).toHaveTextContent('Insufficient shares held');
  });
});
