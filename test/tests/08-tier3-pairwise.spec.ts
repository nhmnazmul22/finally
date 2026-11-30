import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  addTickerViaUi,
  attachErrorGuards,
  chatExecutionBadges,
  executeTradeViaUi,
  expectCanvasRendered,
  gotoTerminal,
  headerCash,
  headerTotalValue,
  heatmapTile,
  mainChart,
  mainChartTitle,
  parseCurrency,
  pnlChart,
  positionRow,
  readSseEvents,
  removeTickerViaUi,
  resetAppState,
  sendChatViaUi,
  tradeError,
  triggerResetViaUi,
  waitForConnectionState,
  watchlistError,
  watchlistRow,
  type ApiEnvelope,
  type PortfolioDto,
  type PriceTick,
  type WatchlistItem,
} from './helpers.js';

test.describe('Tier 3: Cross-Feature Pairwise Combinations (15 Tests)', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T3-01: Watchlist Add <-> Main Chart: add AMD and click AMD to load 100-tick chart + SSE', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);

    const historyPromise = page.waitForResponse(
      (res) => res.url().includes('/api/prices/history/AMD') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'AMD').click();
    const res = await historyPromise;
    expect(res.status()).toBe(200);
    expect(((await res.json()) as ApiEnvelope<unknown[]>).data.length).toBe(100);

    await expect(mainChartTitle(page)).toContainText('AMD');
    await page.waitForTimeout(1_200);
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T3-02: Watchlist Remove <-> SSE Stream: remove MSFT & NFLX, add PYPL, verify exact SSE set', async ({
    page,
    baseURL,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await removeTickerViaUi(page, 'MSFT')).status).toBe(200);
    expect((await removeTickerViaUi(page, 'NFLX')).status).toBe(200);
    expect((await addTickerViaUi(page, 'PYPL')).status).toBeLessThan(300);

    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_000,
      stopWhen: (events) => events.filter((e) => e.event === 'price_update').length >= 2,
    });
    const updates = sse.events.filter((e) => e.event === 'price_update');
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const tickers = (updates[updates.length - 1]!.data as PriceTick[]).map((t) => t.ticker);
    expect(tickers).not.toContain('MSFT');
    expect(tickers).not.toContain('NFLX');
    expect(tickers).toContain('PYPL');
    expect(tickers.length).toBe(9);
    guard.assertNoRuntimeErrors();
  });

  test('T3-03: Trade Bar <-> Positions Table <-> Heatmap: dual buy weights and single liquidation', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 10, side: 'buy' })).status,
    ).toBe(200);
    expect(
      (await executeTradeViaUi(page, { ticker: 'NVDA', quantity: 1, side: 'buy' })).status,
    ).toBe(200);

    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(positionRow(page, 'NVDA')).toBeVisible();
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();
    await expect(heatmapTile(page, 'NVDA')).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 10, side: 'sell' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(heatmapTile(page, 'AAPL')).toHaveCount(0);
    await expect(positionRow(page, 'NVDA')).toBeVisible();
    await expect(heatmapTile(page, 'NVDA')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T3-04: Trade Bar <-> P&L Chart <-> Header: buy then sell syncs cash, positions, and snapshots', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    expect(parseCurrency(await headerCash(page).innerText())).toBeLessThan(10000);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'sell' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);

    const histRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const histBody = (await histRes.json()) as ApiEnvelope<unknown[]>;
    expect(histBody.data.length).toBeGreaterThanOrEqual(3);
    await expectCanvasRendered(pnlChart(page), 80, 40);
    guard.assertNoRuntimeErrors();
  });

  test('T3-05: AI Chat (Exec) <-> Trade Bar: AI buy + manual buy weighted avg + manual full sell', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const aiBuy = await sendChatViaUi(page, 'Buy 5 shares of AAPL');
    expect(aiBuy.status).toBe(200);
    expect(aiBuy.body.data.execution_results[0]?.status).toBe('filled');
    const p1 = aiBuy.body.data.execution_results[0]!.price!;

    const manualBuy = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(manualBuy.status).toBe(200);
    const p2 = (manualBuy.body.data as { trade: { price: number } }).trade.price;

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const pos = portBody.data.positions.find((p) => p.ticker === 'AAPL')!;
    expect(pos.quantity).toBeCloseTo(10, 6);
    expect(pos.avg_cost).toBeCloseTo((5 * p1 + 5 * p2) / 10, 4);

    const manualSell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 10,
      side: 'sell',
    });
    expect(manualSell.status).toBe(200);
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T3-06: Trade Bar <-> AI Chat (Rejection): manual cash drain causes AI buy rejection', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const watchRes = await request.get('/api/watchlist');
    const aaplPrice = ((await watchRes.json()) as ApiEnvelope<WatchlistItem[]>).data.find(
      (w) => w.ticker === 'AAPL',
    )!.price;
    const drainQty = Math.floor((9800 / aaplPrice) * 100) / 100;

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: drainQty, side: 'buy' })).status,
    ).toBe(200);

    const aiRes = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.data.execution_results[0]?.status).toBe('rejected');
    expect(aiRes.body.data.execution_results[0]?.reason).toMatch(/insufficient cash/i);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);
    guard.assertNoRuntimeErrors();
  });

  test('T3-07: AI Chat <-> Watchlist Panel: AI adds AMD, user clicks AMD chart then removes AMD manually', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const aiRes = await sendChatViaUi(page, 'Add AMD to my watchlist');
    expect(aiRes.status).toBe(200);
    await expect(watchlistRow(page, 'AMD')).toBeVisible();

    await watchlistRow(page, 'AMD').click();
    await expect(mainChartTitle(page)).toContainText('AMD');

    expect((await removeTickerViaUi(page, 'AMD')).status).toBe(200);
    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T3-08: SSE Stream <-> Positions Table & Header: live ticks update position price & total value', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'TSLA', quantity: 10, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'TSLA')).toBeVisible();

    const rowBefore = await positionRow(page, 'TSLA').innerText();
    const totalBefore = await headerTotalValue(page).innerText();

    await expect
      .poll(
        async () => {
          const rowNow = await positionRow(page, 'TSLA').innerText();
          const totalNow = await headerTotalValue(page).innerText();
          return rowNow !== rowBefore || totalNow !== totalBefore;
        },
        { timeout: 6_000 },
      )
      .toBe(true);
    guard.assertNoRuntimeErrors();
  });

  test('T3-09: SSE Disconnect <-> Manual Trade Execution: trade executes during SSE abort and recovers', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    guard.allowNetworkAbortErrors(true);
    await page.route('**/api/stream/prices', (route) => route.abort('internetdisconnected'));

    await gotoTerminal(page);
    await waitForConnectionState(page, ['reconnecting', 'disconnected'], 10_000);

    const trade = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 2,
      side: 'buy',
    });
    expect(trade.status).toBe(200);
    await expect(positionRow(page, 'AAPL')).toBeVisible();

    await page.unroute('**/api/stream/prices');
    await waitForConnectionState(page, ['connected'], 20_000);
    guard.allowNetworkAbortErrors(false);
    guard.assertNoRuntimeErrors();
  });

  test('T3-10: Watchlist Selection <-> Trade Bar: select GOOGL and buy GOOGL', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await watchlistRow(page, 'GOOGL').click();
    await expect(mainChartTitle(page)).toContainText('GOOGL');

    expect(
      (await executeTradeViaUi(page, { ticker: 'GOOGL', quantity: 2, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'GOOGL')).toBeVisible();
    await expect(heatmapTile(page, 'GOOGL')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T3-11: AI Chat Rejection <-> Reload Persistence: rejected turn persists and new AI buy succeeds', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);

    const buyRes = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(buyRes.status).toBe(200);
    expect(buyRes.body.data.execution_results[0]?.status).toBe('filled');
    await expect(chatExecutionBadges(page).last()).toContainText(/filled/i);
    await expect(positionRow(page, 'AAPL')).toContainText('10');
    guard.assertNoRuntimeErrors();
  });

  test('T3-12: Fractional Trade <-> Heatmap <-> Liquidation: buy 0.5 AAPL + 1 MSFT, sell 0.5 AAPL', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 0.5, side: 'buy' })).status,
    ).toBe(200);
    expect(
      (await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 1, side: 'buy' })).status,
    ).toBe(200);
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();
    await expect(heatmapTile(page, 'MSFT')).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 0.5, side: 'sell' })).status,
    ).toBe(200);
    await expect(heatmapTile(page, 'AAPL')).toHaveCount(0);
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(heatmapTile(page, 'MSFT')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T3-13: Reset <-> Active SSE Stream: reset restores 10 default tickers without breaking SSE', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    await triggerResetViaUi(page);

    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    for (const ticker of DEFAULT_WATCHLIST) {
      await expect(watchlistRow(page, ticker)).toBeVisible();
    }
    await waitForConnectionState(page, ['connected'], 15_000);

    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);
    guard.assertNoRuntimeErrors();
  });

  test('T3-14: Reset <-> Main Chart: viewing added AMD then resetting keeps Main Chart healthy', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    await watchlistRow(page, 'AMD').click();
    await expect(mainChartTitle(page)).toContainText('AMD');

    await triggerResetViaUi(page);
    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T3-15: Validation Errors <-> Healthy Recovery: 400 errors in Watchlist & Trade Bar do not block valid actions', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'XYZ')).status).toBe(400);
    await expect(watchlistError(page)).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 1, side: 'sell' })).status,
    ).toBe(400);
    await expect(tradeError(page)).toBeVisible();

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    await expect(watchlistRow(page, 'AMD')).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 2, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toContainText('2');
    guard.assertNoRuntimeErrors();
  });
});
