import { expect, test } from '@playwright/test';
import {
  addTickerViaUi,
  attachErrorGuards,
  executeTradeViaUi,
  expectCanvasRendered,
  gotoTerminal,
  mainChart,
  mainChartPrice,
  mainChartTitle,
  pnlChart,
  removeTickerViaUi,
  resetAppState,
  watchlistRow,
  type ApiEnvelope,
  type PriceHistoryPoint,
} from './helpers.js';

test.describe('FA5: Main Chart Switching & Portfolio P&L Chart', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T1-FA5-01: clicking TSLA in watchlist switches Main Detail Chart to TSLA', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const historyPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/TSLA') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'TSLA').click();
    const res = await historyPromise;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<PriceHistoryPoint[]>;
    expect(body.status).toBe(true);
    expect(body.data.length).toBe(100);

    await expect(mainChartTitle(page)).toContainText('TSLA');
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA5-02: switching across multiple tickers NVDA then META updates title and canvas', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const nvdaPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/NVDA') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'NVDA').click();
    expect((await nvdaPromise).status()).toBe(200);
    await expect(mainChartTitle(page)).toContainText('NVDA');

    const metaPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/META') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'META').click();
    expect((await metaPromise).status()).toBe(200);
    await expect(mainChartTitle(page)).toContainText('META');
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA5-03: live SSE ticks update Main Detail Chart after switching without runtime errors', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const msftPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/MSFT') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'MSFT').click();
    expect((await msftPromise).status()).toBe(200);
    await expect(mainChartTitle(page)).toContainText('MSFT');
    await expect(mainChartPrice(page)).not.toHaveText('--');

    // Verify live SSE price_update ticks for MSFT arrive and update chart header price cleanly
    const initialPriceText = await mainChartPrice(page).innerText();
    await expect
      .poll(async () => (await mainChartPrice(page).innerText()) !== initialPriceText, {
        timeout: 6_000,
        message: 'Main chart MSFT live price should update via SSE ticks',
      })
      .toBe(true);

    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA5-04: P&L chart loads initial portfolio snapshot history and renders canvas', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const historyPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/portfolio/history') && res.request().method() === 'GET',
    );
    await gotoTerminal(page);

    const res = await historyPromise;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<
      Array<{ id: string; total_value: number; recorded_at: string }>
    >;
    expect(body.status).toBe(true);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    expect(body.data[0]!.total_value).toBeCloseTo(10000, 2);

    await expectCanvasRendered(pnlChart(page), 80, 40);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA5-05: P&L chart updates when executed trades record new snapshots', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const initialRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const initialLen = ((await initialRes.json()) as ApiEnvelope<unknown[]>).data.length;

    const tradeRes = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(tradeRes.status).toBe(200);

    const afterRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const afterLen = ((await afterRes.json()) as ApiEnvelope<unknown[]>).data.length;
    expect(afterLen).toBeGreaterThan(initialLen);

    await expectCanvasRendered(pnlChart(page), 80, 40);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA5-01: rapid ticker switching settles on final clicked ticker NVDA', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await watchlistRow(page, 'AAPL').click();
    await watchlistRow(page, 'GOOGL').click();
    await watchlistRow(page, 'NVDA').click();

    await expect(mainChartTitle(page)).toContainText('NVDA');
    await page.waitForTimeout(500);
    await expect(mainChartTitle(page)).toContainText('NVDA');
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA5-02: switching Main Chart to newly added ticker AMD loads 100 ticks', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const add = await addTickerViaUi(page, 'AMD');
    expect([200, 201]).toContain(add.status);

    const historyPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/AMD') && res.request().method() === 'GET',
    );
    await watchlistRow(page, 'AMD').click();
    const res = await historyPromise;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<PriceHistoryPoint[]>;
    expect(body.data.length).toBe(100);

    await expect(mainChartTitle(page)).toContainText('AMD');
    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA5-03: removing currently selected Main Chart ticker MSFT preserves stable UI', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await watchlistRow(page, 'MSFT').click();
    await expect(mainChartTitle(page)).toContainText('MSFT');

    const { status } = await removeTickerViaUi(page, 'MSFT');
    expect(status).toBe(200);
    await expect(watchlistRow(page, 'MSFT')).toHaveCount(0);

    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA5-04: portfolio history honors limit query parameter in chronological ASC order', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    for (const ticker of ['AAPL', 'MSFT', 'GOOGL']) {
      expect(
        (await executeTradeViaUi(page, { ticker, quantity: 1, side: 'buy' })).status,
      ).toBe(200);
    }

    const res = await request.get('/api/portfolio/history?range=1d&limit=2');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<
      Array<{ id: string; total_value: number; recorded_at: string }>
    >;
    expect(body.status).toBe(true);
    expect(body.data.length).toBeLessThanOrEqual(2);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    if (body.data.length === 2) {
      expect(Date.parse(body.data[1]!.recorded_at)).toBeGreaterThanOrEqual(
        Date.parse(body.data[0]!.recorded_at),
      );
    }
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA5-05: Main Chart and P&L Chart render cleanly on tablet viewport (768x1024)', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoTerminal(page);

    await watchlistRow(page, 'TSLA').click();
    await expect(mainChartTitle(page)).toContainText('TSLA');
    await expectCanvasRendered(mainChart(page), 100, 60);
    await expectCanvasRendered(pnlChart(page), 80, 40);
    guard.assertNoRuntimeErrors();
  });
});
