import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  NON_DEFAULT_SIMULATOR_TICKERS,
  attachErrorGuards,
  expectCanvasRendered,
  gotoTerminal,
  headerCash,
  headerTotalValue,
  mainChart,
  parseCurrency,
  readSseEvents,
  resetAppState,
  watchlistPanel,
  watchlistRow,
  type ApiEnvelope,
  type PriceHistoryPoint,
  type PriceTick,
  type WatchlistItem,
} from './helpers.js';

test.describe('FA1: App Health, Initial Seed & Fresh Start', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T1-FA1-01: health endpoint returns simulator mode and valid metadata', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<{
      uptime: number;
      mode: string;
      timestamp: string;
    }>;
    expect(body.status).toBe(true);
    expect(typeof body.message).toBe('string');
    expect(body.data.uptime).toBeGreaterThanOrEqual(0);
    expect(body.data.mode).toBe('simulator');
    expect(Date.parse(body.data.timestamp)).not.toBeNaN();
  });

  test('T1-FA1-02: fresh launch renders dark terminal shell and $10,000 cash without login', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await expect(headerCash(page)).toContainText('$10,000.00');
    await expect(headerTotalValue(page)).toContainText('$10,000.00');

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).not.toBe('rgb(255, 255, 255)');
    expect(bgColor).not.toBe('rgb(0, 0, 0)');

    guard.assertNoRuntimeErrors();
  });

  test('T1-FA1-03: fresh launch shows exact 10 default watchlist tickers with sparklines', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const watchlistResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/watchlist') && res.request().method() === 'GET',
    );

    await gotoTerminal(page);
    const watchlistRes = await watchlistResPromise;
    expect(watchlistRes.status()).toBe(200);
    const payload = (await watchlistRes.json()) as ApiEnvelope<WatchlistItem[]>;
    expect(payload.status).toBe(true);
    expect(payload.data.map((item) => item.ticker)).toEqual([...DEFAULT_WATCHLIST]);
    for (const item of payload.data) {
      expect(item.price).toBeGreaterThan(0);
      expect(Array.isArray(item.sparkline)).toBe(true);
      expect(item.sparkline.length).toBeGreaterThan(0);
    }

    await expect(watchlistPanel(page)).toBeVisible();
    for (const ticker of DEFAULT_WATCHLIST) {
      const row = watchlistRow(page, ticker);
      await expect(row).toBeVisible();
      await expectCanvasRendered(row.locator('canvas').first(), 20, 8);
    }

    guard.assertNoRuntimeErrors();
  });

  test('T1-FA1-04: main chart renders initial 100-tick history immediately on load', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const historyPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/prices/history/') && res.request().method() === 'GET',
    );

    await gotoTerminal(page);
    const historyRes = await historyPromise;
    expect(historyRes.status()).toBe(200);
    const historyBody = (await historyRes.json()) as ApiEnvelope<PriceHistoryPoint[]>;
    expect(historyBody.status).toBe(true);
    expect(historyBody.data.length).toBe(100);

    await expectCanvasRendered(mainChart(page), 120, 80);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA1-05: live SSE stream delivers price_update events and watchlist prices animate', async ({
    page,
    baseURL,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_500,
      stopWhen: (events) => events.filter((e) => e.event === 'price_update').length >= 2,
    });
    expect(sse.status).toBe(200);
    expect(sse.contentType).toContain('text/event-stream');

    const updates = sse.events.filter((e) => e.event === 'price_update');
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const firstTickBatch = updates[0]!.data as PriceTick[];
    expect(Array.isArray(firstTickBatch)).toBe(true);
    expect(firstTickBatch.map((t) => t.ticker).sort()).toEqual([...DEFAULT_WATCHLIST].sort());

    const initialTexts = await Promise.all(
      DEFAULT_WATCHLIST.slice(0, 5).map((t) => watchlistRow(page, t).innerText()),
    );
    await expect
      .poll(
        async () => {
          const currentTexts = await Promise.all(
            DEFAULT_WATCHLIST.slice(0, 5).map((t) => watchlistRow(page, t).innerText()),
          );
          return currentTexts.some((txt, idx) => txt !== initialTexts[idx]);
        },
        { timeout: 6_000, message: 'At least one watchlist price should update via SSE' },
      )
      .toBe(true);

    // Ensure cash remains $10,000 on fresh start
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(10000, 2);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA1-01: unknown /api/* route returns JSON 404 instead of SPA HTML', async ({
    request,
  }) => {
    const res = await request.get('/api/does-not-exist');
    expect(res.status()).toBe(404);
    expect(res.headers()['content-type']).toContain('application/json');
    const body = (await res.json()) as ApiEnvelope<null>;
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();
  });

  test('T2-FA1-02: non-API unknown route serves SPA HTML fallback without 500', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const res = await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    expect(res).not.toBeNull();
    expect(res!.status()).toBeLessThan(500);
    await expect(headerCash(page)).toBeVisible({ timeout: 15_000 });
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA1-03: price history query honors limit=1 and limit=100 in chronological order', async ({
    request,
  }) => {
    const oneRes = await request.get('/api/prices/history/AAPL?limit=1');
    expect(oneRes.status()).toBe(200);
    const oneBody = (await oneRes.json()) as ApiEnvelope<PriceHistoryPoint[]>;
    expect(oneBody.status).toBe(true);
    expect(oneBody.data.length).toBe(1);

    const hundredRes = await request.get('/api/prices/history/AAPL?limit=100');
    expect(hundredRes.status()).toBe(200);
    const hundredBody = (await hundredRes.json()) as ApiEnvelope<PriceHistoryPoint[]>;
    expect(hundredBody.status).toBe(true);
    expect(hundredBody.data.length).toBe(100);

    for (let i = 1; i < hundredBody.data.length; i += 1) {
      const prev = Date.parse(hundredBody.data[i - 1]!.timestamp);
      const curr = Date.parse(hundredBody.data[i]!.timestamp);
      expect(curr).toBeGreaterThanOrEqual(prev);
    }
  });

  test('T2-FA1-04: unsupported ticker price history returns 400 or 404 with status=false', async ({
    request,
  }) => {
    const res = await request.get('/api/prices/history/XYZ?limit=100');
    expect([400, 404]).toContain(res.status());
    const body = (await res.json()) as ApiEnvelope<null>;
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();
  });

  test('T2-FA1-05: all 10 non-default simulator tickers are pre-seeded with 100 history ticks', async ({
    request,
  }) => {
    for (const ticker of NON_DEFAULT_SIMULATOR_TICKERS) {
      const res = await request.get(`/api/prices/history/${ticker}?limit=100`);
      expect(res.status(), `history for ${ticker}`).toBe(200);
      const body = (await res.json()) as ApiEnvelope<PriceHistoryPoint[]>;
      expect(body.status).toBe(true);
      expect(body.data.length).toBe(100);
      expect(body.data[0]!.ticker).toBe(ticker);
    }
  });
});
