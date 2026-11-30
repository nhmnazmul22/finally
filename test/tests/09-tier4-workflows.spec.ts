import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  addTickerViaUi,
  attachErrorGuards,
  chatExecutionBadges,
  chatSidebar,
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
  removeTickerViaUi,
  resetAppState,
  sendChatViaUi,
  triggerResetViaUi,
  waitForConnectionState,
  watchlistError,
  watchlistRow,
  type ApiEnvelope,
  type PortfolioDto,
  type WatchlistItem,
} from './helpers.js';

test.describe('Tier 4: Real-World Application Scenarios (6 Multi-Feature Workflows)', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T4-01: Full Onboarding & First-Time Trader Session (PLAN §12.1–12.5)', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    // 1. Verify fresh start defaults & live SSE
    await expect(headerCash(page)).toContainText('$10,000.00');
    await waitForConnectionState(page, ['connected'], 15_000);
    for (const ticker of DEFAULT_WATCHLIST) {
      await expect(watchlistRow(page, ticker)).toBeVisible();
    }
    await expectCanvasRendered(mainChart(page), 120, 80);

    // 2. Watchlist curation: add AMD, reject XYZ, remove NFLX
    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    await expect(watchlistRow(page, 'AMD')).toBeVisible();
    expect((await addTickerViaUi(page, 'XYZ')).status).toBe(400);
    await expect(watchlistError(page)).toBeVisible();
    expect((await removeTickerViaUi(page, 'NFLX')).status).toBe(200);
    await expect(watchlistRow(page, 'NFLX')).toHaveCount(0);

    // 3. Switch Main Chart to AMD
    await watchlistRow(page, 'AMD').click();
    await expect(mainChartTitle(page)).toContainText('AMD');
    await expectCanvasRendered(mainChart(page), 120, 80);

    // 4. Buy 5 AMD and 10 AAPL via Trade Bar
    const buyAmd = await executeTradeViaUi(page, { ticker: 'AMD', quantity: 5, side: 'buy' });
    expect(buyAmd.status).toBe(200);
    const pAmd = (buyAmd.body.data as { trade: { price: number } }).trade.price;

    const buyAapl = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 10,
      side: 'buy',
    });
    expect(buyAapl.status).toBe(200);
    const pAapl = (buyAapl.body.data as { trade: { price: number } }).trade.price;

    // 5. Verify Positions, Heatmap, P&L chart & exact cash reconciliation
    const expectedCash = 10000 - (5 * pAmd + 10 * pAapl);
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.cash_balance).toBeCloseTo(expectedCash, 2);

    await expect(positionRow(page, 'AMD')).toContainText('5');
    await expect(positionRow(page, 'AAPL')).toContainText('10');
    await expect(heatmapTile(page, 'AMD')).toBeVisible();
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();
    await expectCanvasRendered(pnlChart(page), 80, 40);
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(expectedCash, 1);
    guard.assertNoRuntimeErrors();
  });

  test('T4-02: AI Copilot Trading & Rejection Recovery (PLAN §12.6–12.7)', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    // 1. Analyze portfolio
    const analysis = await sendChatViaUi(page, 'Analyze my portfolio');
    expect(analysis.status).toBe(200);
    expect(analysis.body.data.trades).toEqual([]);

    // 2. Filled AI trade
    const fillBuy = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(fillBuy.status).toBe(200);
    expect(fillBuy.body.data.execution_results[0]?.status).toBe('filled');
    await expect(chatExecutionBadges(page).last()).toContainText(/filled/i);
    await expect(positionRow(page, 'AAPL')).toContainText('10');
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();

    const cashAfterBuy = parseCurrency(await headerCash(page).innerText());
    expect(cashAfterBuy).toBeLessThan(10000);

    // 3. Rejected excessive AI trade
    const rejectBuy = await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    expect(rejectBuy.status).toBe(200);
    expect(rejectBuy.body.data.execution_results[0]?.status).toBe('rejected');
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);
    await expect(chatSidebar(page)).toContainText(/Insufficient cash/i);

    // 4. Reload browser and verify durability
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(positionRow(page, 'AAPL')).toContainText('10');
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(cashAfterBuy, 1);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.length).toBe(1);
    expect(portBody.data.positions[0]!.ticker).toBe('AAPL');
    guard.assertNoRuntimeErrors();
  });

  test('T4-03: Position Scaling, Partial Profit-Taking & Full Liquidation (PLAN §12.3–12.4)', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    // 1. Two-tranche MSFT buy
    const b1 = await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 4, side: 'buy' });
    expect(b1.status).toBe(200);
    const p1 = (b1.body.data as { trade: { price: number } }).trade.price;

    await page.waitForTimeout(1_100);
    const b2 = await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 6, side: 'buy' });
    expect(b2.status).toBe(200);
    const p2 = (b2.body.data as { trade: { price: number } }).trade.price;
    const expectedAvg = (4 * p1 + 6 * p2) / 10;

    // 2. Partial sell 4 MSFT -> qty 6 & avg_cost preserved
    const partialSell = await executeTradeViaUi(page, {
      ticker: 'MSFT',
      quantity: 4,
      side: 'sell',
    });
    expect(partialSell.status).toBe(200);

    let portRes = await request.get('/api/portfolio');
    let portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const msftPos = portBody.data.positions.find((p) => p.ticker === 'MSFT')!;
    expect(msftPos.quantity).toBeCloseTo(6, 6);
    expect(msftPos.avg_cost).toBeCloseTo(expectedAvg, 4);

    // 3. Buy 5 NVDA -> both in Heatmap
    expect(
      (await executeTradeViaUi(page, { ticker: 'NVDA', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    await expect(heatmapTile(page, 'MSFT')).toBeVisible();
    await expect(heatmapTile(page, 'NVDA')).toBeVisible();

    // 4. Full sell remaining 6 MSFT -> MSFT removed everywhere, NVDA remains
    expect(
      (await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 6, side: 'sell' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'MSFT')).toHaveCount(0);
    await expect(heatmapTile(page, 'MSFT')).toHaveCount(0);
    await expect(positionRow(page, 'NVDA')).toBeVisible();
    await expect(heatmapTile(page, 'NVDA')).toBeVisible();

    portRes = await request.get('/api/portfolio');
    portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.map((p) => p.ticker)).toEqual(['NVDA']);
    guard.assertNoRuntimeErrors();
  });

  test('T4-04: Network Outage Resilience & Multi-Panel Continuity (PLAN §12.8)', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    // 1. Hold 5 AAPL and view AAPL on Main Chart
    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    await watchlistRow(page, 'AAPL').click();
    await expect(mainChartTitle(page)).toContainText('AAPL');

    // 2. Simulate SSE drop
    guard.allowNetworkAbortErrors(true);
    await page.route('**/api/stream/prices', (route) => route.abort('internetdisconnected'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForConnectionState(page, ['reconnecting', 'disconnected'], 10_000);

    // 3. Positions & Chat remain stable while offline
    await expect(positionRow(page, 'AAPL')).toContainText('5');
    await expect(chatSidebar(page)).toBeVisible();

    // 4. Restore SSE and verify auto-recovery + resumed ticks
    await page.unroute('**/api/stream/prices');
    await waitForConnectionState(page, ['connected'], 20_000);
    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);

    guard.allowNetworkAbortErrors(false);
    guard.assertNoRuntimeErrors();
  });

  test('T4-05: Hybrid Manual + AI Portfolio Rebalance & Reset Lifecycle', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    // 1. Manual watchlist + buy PYPL
    expect((await addTickerViaUi(page, 'PYPL')).status).toBeLessThan(300);
    expect(
      (await executeTradeViaUi(page, { ticker: 'PYPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);

    // 2. AI Chat buy AAPL
    const aiBuy = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(aiBuy.status).toBe(200);
    expect(aiBuy.body.data.execution_results[0]?.status).toBe('filled');

    // 3. Combined positions visible
    await expect(positionRow(page, 'PYPL')).toBeVisible();
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(heatmapTile(page, 'PYPL')).toBeVisible();
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();

    // 4. Reset via UI & reload
    await triggerResetViaUi(page);
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect(headerCash(page)).toContainText('$10,000.00');
    await expect(headerTotalValue(page)).toContainText('$10,000.00');
    await expect(positionRow(page, 'PYPL')).toHaveCount(0);
    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(watchlistRow(page, 'PYPL')).toHaveCount(0);

    const watchRes = await request.get('/api/watchlist');
    const watchBody = (await watchRes.json()) as ApiEnvelope<WatchlistItem[]>;
    expect(watchBody.data.map((w) => w.ticker)).toEqual([...DEFAULT_WATCHLIST]);
    guard.assertNoRuntimeErrors();
  });

  test('T4-06: Fractional Investing & Watchlist Curation Workflow', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    // 1. Remove JPM & V, add KO & PEP
    expect((await removeTickerViaUi(page, 'JPM')).status).toBe(200);
    expect((await removeTickerViaUi(page, 'V')).status).toBe(200);
    expect((await addTickerViaUi(page, 'KO')).status).toBeLessThan(300);
    expect((await addTickerViaUi(page, 'PEP')).status).toBeLessThan(300);

    // 2. Click KO on Main Chart
    await watchlistRow(page, 'KO').click();
    await expect(mainChartTitle(page)).toContainText('KO');

    // 3. Buy 2.5 KO and 1.25 PEP
    expect(
      (await executeTradeViaUi(page, { ticker: 'KO', quantity: 2.5, side: 'buy' })).status,
    ).toBe(200);
    expect(
      (await executeTradeViaUi(page, { ticker: 'PEP', quantity: 1.25, side: 'buy' })).status,
    ).toBe(200);

    // 4. Liquidate 1.25 PEP and partially sell 1.0 KO
    expect(
      (await executeTradeViaUi(page, { ticker: 'PEP', quantity: 1.25, side: 'sell' })).status,
    ).toBe(200);
    expect(
      (await executeTradeViaUi(page, { ticker: 'KO', quantity: 1.0, side: 'sell' })).status,
    ).toBe(200);

    // 5. Reload and verify persistence
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(watchlistRow(page, 'JPM')).toHaveCount(0);
    await expect(watchlistRow(page, 'V')).toHaveCount(0);
    await expect(watchlistRow(page, 'KO')).toBeVisible();
    await expect(watchlistRow(page, 'PEP')).toBeVisible();
    await expect(positionRow(page, 'PEP')).toHaveCount(0);
    await expect(positionRow(page, 'KO')).toContainText('1.5');

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.length).toBe(1);
    expect(portBody.data.positions[0]!.ticker).toBe('KO');
    expect(portBody.data.positions[0]!.quantity).toBeCloseTo(1.5, 6);
    guard.assertNoRuntimeErrors();
  });
});
