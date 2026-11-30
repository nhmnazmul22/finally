import { expect, test } from '@playwright/test';
import {
  DEFAULT_WATCHLIST,
  attachErrorGuards,
  chatAssistantMessages,
  chatExecutionBadges,
  chatWatchlistBadges,
  chatInput,
  chatLoading,
  chatSendButton,
  chatSidebar,
  chatToggleButton,
  executeTradeViaUi,
  gotoTerminal,
  headerCash,
  heatmapTile,
  parseCurrency,
  positionQty,
  positionRow,
  resetAppState,
  sendChatViaUi,
  watchlistRow,
  type ApiEnvelope,
  type ChatMessageRow,
  type PortfolioDto,
  type WatchlistItem,
} from './helpers.js';

test.describe('FA6 & FA7: AI Chat — Mocked Execution, Watchlist Actions & Rejections', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  /* ------------------------------------------------------------------------ */
  /* FA6: Mocked AI Execution & Watchlist Actions                             */
  /* ------------------------------------------------------------------------ */

  test('T1-FA6-01: AI Chat sidebar renders and loads chat history via GET /api/chat', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    const chatPromise = page.waitForResponse(
      (res) => res.url().includes('/api/chat') && res.request().method() === 'GET',
    );
    await gotoTerminal(page);

    const res = await chatPromise;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<ChatMessageRow[]>;
    expect(body.status).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);

    await expect(chatSidebar(page)).toBeVisible();
    await expect(chatInput(page)).toBeVisible();
    await expect(chatSendButton(page)).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA6-02: mocked AI buy "Buy 10 shares of AAPL" fills and renders inline filled badge', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeAssistant = await chatAssistantMessages(page).count();
    const beforeBadges = await chatExecutionBadges(page).count();

    await chatInput(page).fill('Buy 10 shares of AAPL');
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/chat') && res.request().method() === 'POST',
    );
    await chatSendButton(page).click();
    // Loading indicator may be brief in mock mode, so do not fail if it resolves quickly
    await chatLoading(page).isVisible().catch(() => false);

    const res = await responsePromise;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<{
      message: string;
      execution_results: Array<{ status: string; ticker: string; quantity: number }>;
    }>;
    expect(body.status).toBe(true);
    expect(body.data.execution_results.length).toBeGreaterThanOrEqual(1);
    expect(body.data.execution_results[0]).toMatchObject({
      ticker: 'AAPL',
      status: 'filled',
      quantity: 10,
    });

    await expect(chatAssistantMessages(page)).toHaveCount(beforeAssistant + 1);
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatAssistantMessages(page).last()).toBeVisible();
    await expect(chatExecutionBadges(page).last()).toContainText(/filled/i);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA6-03: cash, Positions Table & Heatmap auto-refresh after AI buy without reload', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(status).toBe(200);
    expect(body.data.execution_results[0]?.status).toBe('filled');

    await expect
      .poll(async () => parseCurrency(await headerCash(page).innerText()))
      .toBeLessThan(10000);
    await expect(positionRow(page, 'AAPL')).toBeVisible();
    await expect(positionQty(page, 'AAPL')).toHaveText('10');
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA6-04: mocked AI watchlist command adds AMD and auto-refreshes watchlist', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await sendChatViaUi(page, 'Add AMD to my watchlist');
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    expect(
      body.data.watchlist_changes.some((c) => c.ticker === 'AMD' && c.action === 'add'),
    ).toBe(true);

    await expect(watchlistRow(page, 'AMD')).toBeVisible({ timeout: 10_000 });
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA6-05: mocked AI portfolio analysis responds conversationally with zero trades', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await sendChatViaUi(page, 'Analyze my portfolio');
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    expect(body.data.message.length).toBeGreaterThan(0);
    expect(body.data.trades).toEqual([]);
    expect(body.data.execution_results).toEqual([]);

    await expect(chatAssistantMessages(page).last()).toContainText(
      body.data.message.slice(0, 20),
    );
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.cash_balance).toBeCloseTo(10000, 2);
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA6-01: empty and whitespace chat messages are blocked or rejected cleanly', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeRes = await request.get('/api/chat?limit=50');
    const beforeCount = ((await beforeRes.json()) as ApiEnvelope<ChatMessageRow[]>).data.length;

    await chatInput(page).fill('');
    if (await chatSendButton(page).isEnabled()) {
      await chatSendButton(page).click();
    }
    await chatInput(page).fill('   ');
    if (await chatSendButton(page).isEnabled()) {
      await chatSendButton(page).click();
    }
    await page.waitForTimeout(300);

    const afterRes = await request.get('/api/chat?limit=50');
    const afterCount = ((await afterRes.json()) as ApiEnvelope<ChatMessageRow[]>).data.length;
    expect(afterCount).toBe(beforeCount);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA6-02: sequential multi-action AI chat turns render chronologically', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const buyRes = await sendChatViaUi(page, 'Buy 5 shares of AAPL');
    expect(buyRes.status).toBe(200);
    expect(buyRes.body.data.execution_results[0]?.status).toBe('filled');

    const watchRes = await sendChatViaUi(page, 'Add AMD to my watchlist');
    expect(watchRes.status).toBe(200);

    await expect(positionQty(page, 'AAPL')).toHaveText('5');
    await expect(watchlistRow(page, 'AMD')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA6-03: GET /api/chat honors limit query parameter in chronological ASC order', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await sendChatViaUi(page, 'Analyze my portfolio');
    await sendChatViaUi(page, 'Buy 1 share of AAPL');

    const res = await request.get('/api/chat?limit=2');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as ApiEnvelope<ChatMessageRow[]>;
    expect(body.status).toBe(true);
    expect(body.data.length).toBeLessThanOrEqual(2);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    if (body.data.length === 2) {
      expect(Date.parse(body.data[1]!.created_at)).toBeGreaterThanOrEqual(
        Date.parse(body.data[0]!.created_at),
      );
    }
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA6-04: chat sidebar collapse/reopen toggle keeps input and messages usable', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await sendChatViaUi(page, 'Analyze my portfolio');
    const toggle = chatToggleButton(page);
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click();
      await page.waitForTimeout(200);
      if (!(await chatInput(page).isVisible().catch(() => false))) {
        await toggle.click();
      }
    }

    await expect(chatInput(page)).toBeVisible();
    const followUp = await sendChatViaUi(page, 'Buy 1 share of AAPL');
    expect(followUp.status).toBe(200);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA6-05: mocked AI sell of held position updates Positions Table to remaining shares', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 10, side: 'buy' })).status,
    ).toBe(200);

    const beforeBadges = await chatExecutionBadges(page).count();
    const { status, body } = await sendChatViaUi(page, 'Sell 5 shares of AAPL');
    expect(status).toBe(200);
    expect(body.data.execution_results[0]).toMatchObject({
      ticker: 'AAPL',
      side: 'sell',
      quantity: 5,
      status: 'filled',
    });

    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/filled/i);
    await expect(positionQty(page, 'AAPL')).toHaveText('5');
    guard.assertNoRuntimeErrors();
  });

  /* ------------------------------------------------------------------------ */
  /* FA7: Mocked AI Rejection & Validation                                    */
  /* ------------------------------------------------------------------------ */

  test('T1-FA7-01: mocked excessive buy "Buy 500 shares of TSLA" returns rejected with Insufficient cash', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    expect(body.data.execution_results.length).toBeGreaterThanOrEqual(1);
    expect(body.data.execution_results[0]!.status).toBe('rejected');
    expect(body.data.execution_results[0]!.reason).toMatch(/insufficient cash/i);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA7-02: inline rejected badge and Insufficient cash reason render visibly in Chat UI', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeBadges = await chatExecutionBadges(page).count();
    await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    const lastBadge = chatExecutionBadges(page).last();
    await expect(lastBadge).toBeVisible();
    await expect(lastBadge).toContainText(/rejected/i);
    await expect(chatSidebar(page)).toContainText(/Insufficient cash/i);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA7-03: portfolio cash and positions remain untouched after AI trade rejection', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    await sendChatViaUi(page, 'Buy 500 shares of TSLA');

    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(10000, 2);
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.cash_balance).toBeCloseTo(10000, 2);
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA7-04: mocked AI sell of unheld shares is rejected without altering cash', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeBadges = await chatExecutionBadges(page).count();
    const { status, body } = await sendChatViaUi(page, 'Sell 10 shares of AAPL');
    expect(status).toBe(200);
    expect(body.data.execution_results[0]?.status).toBe('rejected');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.cash_balance).toBeCloseTo(10000, 2);
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA7-05: rejected AI message and badge persist across hard page reload', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeBadges = await chatExecutionBadges(page).count();
    await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(chatSidebar(page)).toContainText('Buy 500 shares of TSLA');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);
    await expect(chatSidebar(page)).toContainText(/Insufficient cash/i);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA7-01: AI buy rejected when manual trades have nearly exhausted cash', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const watchRes = await request.get('/api/watchlist');
    const watchBody = (await watchRes.json()) as ApiEnvelope<WatchlistItem[]>;
    const aaplPrice = watchBody.data.find((w) => w.ticker === 'AAPL')!.price;
    const maxQty = Math.floor((9000 / aaplPrice) * 100) / 100;

    const drainRes = await request.post('/api/portfolio/trade', {
      data: { ticker: 'AAPL', quantity: maxQty, side: 'buy' },
    });
    expect(drainRes.status()).toBe(200);

    const beforeBadges = await chatExecutionBadges(page).count();
    const { status, body } = await sendChatViaUi(page, 'Buy 10 shares of AAPL');
    expect(status).toBe(200);
    expect(body.data.execution_results[0]?.status).toBe('rejected');
    expect(body.data.execution_results[0]?.reason).toMatch(/insufficient cash/i);
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA7-02: AI sell of more shares than held is rejected while holdings remain intact', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 2, side: 'buy' })).status,
    ).toBe(200);

    const beforeBadges = await chatExecutionBadges(page).count();
    const { status, body } = await sendChatViaUi(page, 'Sell 10 shares of AAPL');
    expect(status).toBe(200);
    expect(body.data.execution_results[0]?.status).toBe('rejected');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);
    await expect(chatExecutionBadges(page).last()).toContainText(/rejected/i);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.find((p) => p.ticker === 'AAPL')?.quantity).toBeCloseTo(2, 6);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA7-03: AI request to add unsupported ticker XYZ leaves watchlist clean without 500', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeWatchlistPills = await chatWatchlistBadges(page).count();
    const { status, body } = await sendChatViaUi(page, 'Add XYZ to watchlist');
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    expect(body.data.message.length).toBeGreaterThan(0);
    expect(body.data.trades).toEqual([]);
    expect(body.data.execution_results).toEqual([]);

    const xyzChanges = body.data.watchlist_changes.filter((c) => c.ticker === 'XYZ');
    for (const change of xyzChanges) {
      expect(change.status).toBe('rejected');
    }
    if (xyzChanges.length > 0) {
      await expect(chatWatchlistBadges(page)).toHaveCount(
        beforeWatchlistPills + body.data.watchlist_changes.length,
      );
      await expect(chatWatchlistBadges(page).last()).toContainText(/rejected/i);
    }

    const watchRes = await request.get('/api/watchlist');
    const watchBody = (await watchRes.json()) as ApiEnvelope<WatchlistItem[]>;
    expect(watchBody.data.some((w) => w.ticker === 'XYZ')).toBe(false);
    expect(watchBody.data.map((w) => w.ticker)).toEqual([...DEFAULT_WATCHLIST]);
    await expect(watchlistRow(page, 'XYZ')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA7-04: AI rejection followed by valid AI buy in next turn renders both badges accurately', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeBadges = await chatExecutionBadges(page).count();

    const rejectTurn = await sendChatViaUi(page, 'Buy 500 shares of TSLA');
    expect(rejectTurn.body.data.execution_results[0]?.status).toBe('rejected');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 1);

    const fillTurn = await sendChatViaUi(page, 'Buy 5 shares of AAPL');
    expect(fillTurn.body.data.execution_results[0]?.status).toBe('filled');
    await expect(chatExecutionBadges(page)).toHaveCount(beforeBadges + 2);

    const badges = chatExecutionBadges(page);
    await expect(badges.nth(beforeBadges)).toContainText(/rejected/i);
    await expect(badges.nth(beforeBadges + 1)).toContainText(/filled/i);
    await expect(positionQty(page, 'AAPL')).toHaveText('5');
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA7-05: POST /api/chat with missing message field returns HTTP 400', async ({
    request,
  }) => {
    const res = await request.post('/api/chat', { data: {} });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as ApiEnvelope<null>;
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();
  });
});
