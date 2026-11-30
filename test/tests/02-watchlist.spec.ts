import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  addTickerViaUi,
  attachErrorGuards,
  expectCanvasRendered,
  gotoTerminal,
  readSseEvents,
  removeTickerViaUi,
  resetAppState,
  watchlistAddButton,
  watchlistAddInput,
  watchlistError,
  watchlistPanel,
  watchlistRow,
  type ApiEnvelope,
  type PriceTick,
  type WatchlistItem,
} from './helpers.js';

test.describe('FA2: Watchlist Management & Validation', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T1-FA2-01: add valid 20-universe ticker AMD via UI', async ({ page }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await addTickerViaUi(page, 'AMD');
    expect([200, 201]).toContain(status);
    expect(body.status).toBe(true);
    expect(body.data).toMatchObject({ ticker: 'AMD' });

    const amdRow = watchlistRow(page, 'AMD');
    await expect(amdRow).toBeVisible();
    await expectCanvasRendered(amdRow.locator('canvas').first(), 20, 8);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA2-02: add second valid non-default ticker PYPL and verify SSE inclusion', async ({
    page,
    baseURL,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await addTickerViaUi(page, 'PYPL');
    expect([200, 201]).toContain(status);
    expect(body.status).toBe(true);
    await expect(watchlistRow(page, 'PYPL')).toBeVisible();

    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_000,
      stopWhen: (events) =>
        events.some(
          (e) =>
            e.event === 'price_update' &&
            Array.isArray(e.data) &&
            (e.data as PriceTick[]).some((t) => t.ticker === 'PYPL'),
        ),
    });
    const hasPypl = sse.events.some(
      (e) =>
        e.event === 'price_update' &&
        Array.isArray(e.data) &&
        (e.data as PriceTick[]).some((t) => t.ticker === 'PYPL'),
    );
    expect(hasPypl).toBe(true);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA2-03: reject unsupported ticker XYZ with HTTP 400 and inline error', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await addTickerViaUi(page, 'XYZ');
    expect(status).toBe(400);
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();

    await expect(watchlistError(page)).toBeVisible();
    await expect(watchlistRow(page, 'XYZ')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA2-04: remove existing watchlist ticker NFLX', async ({ page }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await expect(watchlistRow(page, 'NFLX')).toBeVisible();
    const { status, body } = await removeTickerViaUi(page, 'NFLX');
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    expect(body.data).toMatchObject({ ticker: 'NFLX' });

    await expect(watchlistRow(page, 'NFLX')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA2-05: watchlist rows display formatted % change and price direction updates', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    for (const ticker of DEFAULT_WATCHLIST) {
      await expect(watchlistRow(page, ticker)).toContainText('%');
    }

    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);

    guard.assertNoRuntimeErrors();
  });

  test('T2-FA2-01: duplicate add of already-watched ticker AAPL is rejected', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await addTickerViaUi(page, 'AAPL');
    expect(status).toBe(400);
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();

    await expect(watchlistError(page)).toBeVisible();
    await expect(watchlistPanel(page).getByText(/\bAAPL\b/)).toHaveCount(1);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA2-02: empty and whitespace-only watchlist submissions do not add rows', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const postStatuses: number[] = [];
    const onResponse = (res: import('@playwright/test').Response) => {
      if (res.url().includes('/api/watchlist') && res.request().method() === 'POST') {
        postStatuses.push(res.status());
      }
    };
    page.on('response', onResponse);

    try {
      const addBtn = watchlistAddButton(page);
      await watchlistAddInput(page).fill('');
      if (await addBtn.isEnabled()) {
        await addBtn.click();
      }
      await watchlistAddInput(page).fill('   ');
      if (await addBtn.isEnabled()) {
        await addBtn.click();
      }

      await page.waitForTimeout(300);
      for (const status of postStatuses) {
        expect(status).toBe(400);
      }

      const res = await request.get('/api/watchlist');
      const body = (await res.json()) as ApiEnvelope<WatchlistItem[]>;
      expect(body.data.map((i) => i.ticker)).toEqual([...DEFAULT_WATCHLIST]);
      guard.assertNoRuntimeErrors();
    } finally {
      page.off('response', onResponse);
    }
  });

  test('T2-FA2-03: lowercase or whitespace-padded valid ticker " amd " handled cleanly without 500', async ({
    request,
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const apiRes = await request.post('/api/watchlist', { data: { ticker: ' amd ' } });
    expect([200, 201, 400]).toContain(apiRes.status());
    const apiBody = (await apiRes.json()) as ApiEnvelope<{ ticker?: string } | null>;

    if (apiRes.status() === 400) {
      expect(apiBody.status).toBe(false);
    } else {
      expect(apiBody.status).toBe(true);
      expect(apiBody.data?.ticker).toBe('AMD');
      await gotoTerminal(page);
      await expect(watchlistRow(page, 'AMD')).toBeVisible();
    }
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA2-04: DELETE /api/watchlist/AMD returns 404 when not watched', async ({
    request,
  }) => {
    const res = await request.delete('/api/watchlist/AMD');
    expect(res.status()).toBe(404);
    const body = (await res.json()) as ApiEnvelope<null>;
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();
  });

  test('T2-FA2-05: removing all 10 watchlist tickers leaves stable empty state and re-adding AMD resumes SSE', async ({
    page,
    baseURL,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    for (const ticker of DEFAULT_WATCHLIST) {
      const { status } = await removeTickerViaUi(page, ticker);
      expect(status).toBe(200);
      await expect(watchlistRow(page, ticker)).toHaveCount(0);
    }

    const addRes = await addTickerViaUi(page, 'AMD');
    expect([200, 201]).toContain(addRes.status);
    await expect(watchlistRow(page, 'AMD')).toBeVisible();

    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_000,
      stopWhen: (events) =>
        events.some(
          (e) =>
            e.event === 'price_update' &&
            Array.isArray(e.data) &&
            (e.data as PriceTick[]).some((t) => t.ticker === 'AMD'),
        ),
    });
    const hasOnlyAmd = sse.events.some(
      (e) =>
        e.event === 'price_update' &&
        Array.isArray(e.data) &&
        (e.data as PriceTick[]).length === 1 &&
        (e.data as PriceTick[])[0]!.ticker === 'AMD',
    );
    expect(hasOnlyAmd).toBe(true);
    guard.assertNoRuntimeErrors();
  });
});
