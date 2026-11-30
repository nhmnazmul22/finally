import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WatchlistPanel } from '@/components/WatchlistPanel';
import * as api from '@/lib/api';
import type { WatchlistItem } from '@/lib/types';

vi.mock('lightweight-charts', () => {
  const series = {
    setData: vi.fn(),
    update: vi.fn(),
    applyOptions: vi.fn(),
  };
  const chart = {
    addSeries: vi.fn(() => series),
    timeScale: vi.fn(() => ({ fitContent: vi.fn() })),
    resize: vi.fn(),
    remove: vi.fn(),
  };
  return {
    createChart: vi.fn(() => chart),
    LineSeries: 'LineSeries',
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Hidden: 0, Normal: 1 },
  };
});

const SAMPLE_ITEMS: WatchlistItem[] = [
  {
    ticker: 'AAPL',
    price: 190.2,
    previous_price: 189.8,
    change: 0.4,
    change_percent: 0.21,
    sparkline: [189.5, 189.8, 190.2],
  },
  {
    ticker: 'TSLA',
    price: 248.1,
    previous_price: 250.0,
    change: -1.9,
    change_percent: -0.76,
    sparkline: [250.5, 249.2, 248.1],
  },
];

describe('WatchlistPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders rows, flash classes, and handles row selection', () => {
    const onSelect = vi.fn();
    render(
      <WatchlistPanel
        items={SAMPLE_ITEMS}
        selectedTicker="AAPL"
        flashByTicker={{ AAPL: 'up', TSLA: 'down' }}
        pricesByTicker={{}}
        onSelectTicker={onSelect}
        onWatchlistChanged={vi.fn()}
      />,
    );

    expect(screen.getByTestId('watchlist-row-AAPL')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('watchlist-price-AAPL')).toHaveClass('flash-green');
    expect(screen.getByTestId('watchlist-price-TSLA')).toHaveClass('flash-red');

    fireEvent.click(screen.getByTestId('watchlist-row-TSLA'));
    expect(onSelect).toHaveBeenCalledWith('TSLA');
  });

  it('adds valid ticker, displays inline 400 error on unsupported ticker, and removes ticker', async () => {
    const addSpy = vi
      .spyOn(api, 'addWatchlistTicker')
      .mockResolvedValueOnce({ ticker: 'AMD', price: 165.2 })
      .mockRejectedValueOnce(
        new api.ApiError('Ticker XYZ is not supported in the simulation universe', 400),
      );
    const removeSpy = vi
      .spyOn(api, 'removeWatchlistTicker')
      .mockResolvedValue({ ticker: 'TSLA' });
    const onChanged = vi.fn();

    render(
      <WatchlistPanel
        items={SAMPLE_ITEMS}
        selectedTicker="AAPL"
        flashByTicker={{}}
        pricesByTicker={{}}
        onSelectTicker={vi.fn()}
        onWatchlistChanged={onChanged}
      />,
    );

    const input = screen.getByTestId('watchlist-add-input');
    const form = screen.getByTestId('watchlist-add-form');

    fireEvent.change(input, { target: { value: 'amd' } });
    fireEvent.submit(form);

    await waitFor(() => expect(addSpy).toHaveBeenCalledWith('AMD'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: 'XYZ' } });
    fireEvent.submit(form);

    const errorAlert = await screen.findByTestId('watchlist-error');
    expect(errorAlert).toHaveTextContent(
      'Ticker XYZ is not supported in the simulation universe',
    );

    fireEvent.click(screen.getByTestId('watchlist-remove-TSLA'));
    await waitFor(() => expect(removeSpy).toHaveBeenCalledWith('TSLA'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  });
});
