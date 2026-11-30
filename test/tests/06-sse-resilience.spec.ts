import { expect, test } from '@playwright/test';
import {
  addTickerViaUi,
  attachErrorGuards,
  DEFAULT_WATCHLIST,
  expectCanvasRendered,
  gotoTerminal,
  headerCash,
  mainChart,
  readSseEvents,
  removeTickerViaUi,
  resetAppState,
  tradeBuyButton,
  waitForConnectionState,
  watchlistRow,
  type PriceTick,
} from './helpers.js';

test.describe('FA8: SSE Streaming & Reconnection Resilience', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  test('T1-FA8-01: SSE stream delivers named price_update events with watched tickers', async ({
    baseURL,
  }) => {
    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_500,
      stopWhen: (events) => events.filter((e) => e.event === 'price_update').length >= 2,
    });
    expect(sse.status).toBe(200);
    expect(sse.contentType).toContain('text/event-stream');
    const updates = sse.events.filter((e) => e.event === 'price_update');
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const batch = updates[0]!.data as PriceTick[];
    expect(batch.map((t) => t.ticker).sort()).toEqual([...DEFAULT_WATCHLIST].sort());
  });

  test('T1-FA8-02: header connection indicator turns green when SSE stream is active', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const state = await waitForConnectionState(page, ['connected'], 15_000);
    expect(state).toBe('connected');
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA8-03: live offline transition drops EventSource to reconnecting/disconnected and recovers', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    guard.allowNetworkAbortErrors(true);
    try {
      await page.context().setOffline(true);
      const transitioned = await waitForConnectionState(
        page,
        ['reconnecting', 'disconnected'],
        15_000,
      );
      expect(['reconnecting', 'disconnected']).toContain(transitioned);
    } finally {
      await page.context().setOffline(false);
    }

    const recovered = await waitForConnectionState(page, ['connected'], 20_000);
    expect(recovered).toBe('connected');
    guard.allowNetworkAbortErrors(false);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA8-04: restoring connectivity after live SSE drop auto-reconnects indicator to green', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    guard.allowNetworkAbortErrors(true);
    try {
      await page.context().setOffline(true);
      await waitForConnectionState(page, ['reconnecting', 'disconnected'], 15_000);
    } finally {
      await page.context().setOffline(false);
    }

    const recovered = await waitForConnectionState(page, ['connected'], 20_000);
    expect(recovered).toBe('connected');

    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);

    guard.allowNetworkAbortErrors(false);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA8-05: live watchlist price updates resume automatically after SSE recovery', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    guard.allowNetworkAbortErrors(true);
    try {
      await page.context().setOffline(true);
      await waitForConnectionState(page, ['reconnecting', 'disconnected'], 15_000);
    } finally {
      await page.context().setOffline(false);
    }

    await waitForConnectionState(page, ['connected'], 20_000);
    guard.allowNetworkAbortErrors(false);

    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);

    guard.assertNoRuntimeErrors();
  });

  test('T2-FA8-01: multiple consecutive SSE disconnect/reconnect cycles recover reliably', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    guard.allowNetworkAbortErrors(true);
    try {
      for (let cycle = 0; cycle < 2; cycle += 1) {
        await page.context().setOffline(true);
        await waitForConnectionState(page, ['reconnecting', 'disconnected'], 15_000);

        await page.context().setOffline(false);
        await waitForConnectionState(page, ['connected'], 20_000);
      }
    } finally {
      await page.context().setOffline(false);
    }

    const before = await watchlistRow(page, 'AAPL').innerText();
    await expect
      .poll(async () => (await watchlistRow(page, 'AAPL').innerText()) !== before, {
        timeout: 6_000,
      })
      .toBe(true);

    guard.allowNetworkAbortErrors(false);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA8-02: initial SSE failure on page load still renders REST data and recovers on unroute', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    guard.allowNetworkAbortErrors(true);
    await page.route('**/api/stream/prices', (route) => route.abort('internetdisconnected'));

    await gotoTerminal(page);
    await expect(headerCash(page)).toContainText('$10,000.00');
    for (const ticker of DEFAULT_WATCHLIST) {
      await expect(watchlistRow(page, ticker)).toBeVisible();
    }
    await expectCanvasRendered(mainChart(page), 120, 80);
    await waitForConnectionState(page, ['reconnecting', 'disconnected'], 10_000);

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

  test('T2-FA8-03: SSE stream stops emitting removed ticker NFLX and starts emitting added AMD', async ({
    page,
    baseURL,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect((await addTickerViaUi(page, 'AMD')).status).toBeLessThan(300);
    expect((await removeTickerViaUi(page, 'NFLX')).status).toBe(200);

    const sse = await readSseEvents(baseURL!, {
      durationMs: 3_000,
      stopWhen: (events) => events.filter((e) => e.event === 'price_update').length >= 2,
    });
    const updates = sse.events.filter((e) => e.event === 'price_update');
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const latestTickers = (updates[updates.length - 1]!.data as PriceTick[]).map(
      (t) => t.ticker,
    );
    expect(latestTickers).toContain('AMD');
    expect(latestTickers).not.toContain('NFLX');
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA8-04: sustained 6s burst of SSE price_update ticks leaves UI controls responsive', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);
    await waitForConnectionState(page, ['connected'], 15_000);

    await page.waitForTimeout(6_000);
    await expect(tradeBuyButton(page)).toBeEnabled();
    await expect(watchlistRow(page, 'AAPL')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA8-05: SSE stream emits named ping heartbeat event ({}) within 17 seconds', async ({
    baseURL,
  }) => {
    test.setTimeout(30_000);
    const sse = await readSseEvents(baseURL!, {
      durationMs: 17_500,
      stopWhen: (events) => events.some((e) => e.event === 'ping'),
    });
    expect(sse.status).toBe(200);
    const ping = sse.events.find((e) => e.event === 'ping');
    expect(ping).toBeDefined();
    expect(ping!.data).toEqual({});
  });
});
