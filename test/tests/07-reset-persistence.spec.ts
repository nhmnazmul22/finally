import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  addTickerViaUi,
  attachErrorGuards,
  chatExecutionBadges,
  chatSidebar,
  executeTradeViaUi,
  gotoTerminal,
  headerCash,
  headerTotalValue,
  heatmapTile,
  parseCurrency,
  positionRow,
  removeTickerViaUi,
  resetAppState,
  sendChatViaUi,
  triggerResetViaUi,
  watchlistRow,
  type ApiEnvelope,
  type PortfolioDto,
  type WatchlistItem,
} from './helpers.js';

test.describe('FA9: Portfolio Reset & Persistence', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T1-FA9-01: Portfolio Reset restores $10,000 cash and clears positions & heatmap', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();

    await triggerResetViaUi(page);

    await expect(headerCash(page)).toContainText('$10,000.00');
    await expect(headerTotalValue(page)).toContainText('$10,000.00');
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(heatmapTile(page, 'AAPL')).toHaveCount(0);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA9-02: Portfolio Reset restores exact 10 default watchlist tickers', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    expect((await removeTickerViaUi(page, 'NFLX')).status).toBe(200);

    await triggerResetViaUi(page);

    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    await expect(watchlistRow(page, 'NFLX')).toBeVisible();

    const watchRes = await request.get('/api/watchlist');
    const watchBody = (await watchRes.json()) as ApiEnvelope<WatchlistItem[]>;
    expect(watchBody.data.map((w) => w.ticker)).toEqual([...DEFAULT_WATCHLIST]);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA9-03: portfolio trades and cash persist across full page reload', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const trade = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(trade.status).toBe(200);
    const cashBefore = parseCurrency(await headerCash(page).innerText());

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(positionRow(page, 'AAPL')).toContainText('5');
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(cashBefore, 1);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA9-04: watchlist modifications persist across full page reload', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    expect((await removeTickerViaUi(page, 'NFLX')).status).toBe(200);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(watchlistRow(page, 'AMD')).toBeVisible();
    await expect(watchlistRow(page, 'NFLX')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA9-05: chat conversation and execution badges persist across reload', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const chatRes = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.data.execution_results[0]?.status).toBe('filled');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(chatSidebar(page)).toContainText('Buy 10 shares of AAPL');
    await expect(chatExecutionBadges(page).last()).toContainText(/filled/i);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA9-01: double / idempotent Portfolio Reset succeeds cleanly', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await triggerResetViaUi(page);
    await triggerResetViaUi(page);

    await expect(headerCash(page)).toContainText('$10,000.00');
    const watchRes = await request.get('/api/watchlist');
    const watchBody = (await watchRes.json()) as ApiEnvelope<WatchlistItem[]>;
    expect(watchBody.data.map((w) => w.ticker)).toEqual([...DEFAULT_WATCHLIST]);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA9-02: Reset immediately after AI Chat trade and watchlist edit clears both', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    await sendChatViaUi(page, 'Add AMD to my watchlist');
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(watchlistRow(page, 'AMD')).toBeVisible();

    await triggerResetViaUi(page);

    await expect(headerCash(page)).toContainText('$10,000.00');
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA9-03: Reset clears prior snapshots and seeds fresh $10,000 snapshot', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' });
    await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 5, side: 'buy' });
    await triggerResetViaUi(page);

    const histRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const histBody = (await histRes.json()) as ApiEnvelope<
      Array<{ id: string; total_value: number; recorded_at: string }>
    >;
    expect(histBody.data.length).toBeGreaterThanOrEqual(1);
    expect(histBody.data.length).toBeLessThanOrEqual(2);
    expect(histBody.data[0]!.total_value).toBeCloseTo(10000, 2);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA9-04: Portfolio Reset persists across full page reload', async ({ page }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' });
    await addTickerViaUi(page, 'AMD');
    await triggerResetViaUi(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(headerCash(page)).toContainText('$10,000.00');
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(watchlistRow(page, 'AMD')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA9-05: live portfolio valuation total_value reconciles with cash + position market value', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 10, side: 'buy' })).status,
    ).toBe(200);
    await page.waitForTimeout(1_200);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const pos = portBody.data.positions.find((p) => p.ticker === 'AAPL')!;
    expect(portBody.data.total_value).toBeCloseTo(
      portBody.data.cash_balance + pos.quantity * pos.current_price,
      2,
    );

    const uiTotal = parseCurrency(await headerTotalValue(page).innerText());
    expect(Math.abs(uiTotal - portBody.data.total_value)).toBeLessThan(25);
    guard.assertNoRuntimeErrors();
  });
});
