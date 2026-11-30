import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  addWatchlistTicker,
  executeTrade,
  fetchWatchlist,
  removeWatchlistTicker,
} from '@/lib/api';

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('unwraps data from successful API envelope', async () => {
    const payload = [
      {
        ticker: 'AAPL',
        price: 190.2,
        previous_price: 189.8,
        change: 0.4,
        change_percent: 0.21,
        sparkline: [189.5, 190.2],
      },
    ];
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ status: true, message: 'Watchlist retrieved', data: payload }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchWatchlist();
    expect(data).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith('/api/watchlist', expect.any(Object));
  });

  it('throws ApiError with backend validation message on HTTP 400', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            status: false,
            message: 'Ticker XYZ is not supported in the simulation universe',
            data: null,
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(addWatchlistTicker('xyz')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 400,
      message: 'Ticker XYZ is not supported in the simulation universe',
    });
  });

  it('normalizes ticker symbols and handles non-JSON error responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: true, message: 'Removed', data: { ticker: 'AMD' } }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }));
    vi.stubGlobal('fetch', fetchMock);

    await removeWatchlistTicker(' amd ');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/watchlist/AMD',
      expect.objectContaining({ method: 'DELETE' }),
    );

    await expect(
      executeTrade({ ticker: 'AAPL', quantity: 10, side: 'buy' }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
