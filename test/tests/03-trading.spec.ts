import { expect, test } from '@playwright/test';
import {
  attachErrorGuards,
  executeTradeViaUi,
  expectCanvasRendered,
  gotoTerminal,
  headerCash,
  headerTotalValue,
  heatmapTile,
  parseCurrency,
  pnlChart,
  portfolioHeatmap,
  positionQty,
  positionRow,
  positionsTable,
  resetAppState,
  setTradeTicker,
  tradeBuyButton,
  tradeError,
  tradeQuantityInput,
  tradeSellButton,
  type ApiEnvelope,
  type PortfolioDto,
} from './helpers.js';

interface TradeResponseData {
  trade: {
    id: string;
    ticker: string;
    side: 'buy' | 'sell';
    quantity: number;
    price: number;
    executed_at: string;
  };
  cash_balance: number;
  position: { ticker: string; quantity: number; avg_cost: number } | null;
}

test.describe('FA3 & FA4: Trade Execution — Buy, Weighted Avg Cost, Partial Sell & Liquidation', () => {
  test.beforeEach(async ({ request }) => {
    await resetAppState(request);
  });

  /* ------------------------------------------------------------------------ */
  /* FA3: Buy Shares & Accounting                                             */
  /* ------------------------------------------------------------------------ */

  test('T1-FA3-01: market buy 5 shares of AAPL decreases cash by 5 * fillPrice', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(status).toBe(200);
    expect(body.status).toBe(true);
    const data = body.data as TradeResponseData;
    expect(data.trade.ticker).toBe('AAPL');
    expect(data.trade.side).toBe('buy');
    expect(data.trade.quantity).toBe(5);
    expect(data.trade.price).toBeGreaterThan(0);

    const expectedCash = 10000 - 5 * data.trade.price;
    expect(data.cash_balance).toBeCloseTo(expectedCash, 2);

    await expect
      .poll(async () => parseCurrency(await headerCash(page).innerText()))
      .toBeCloseTo(expectedCash, 1);

    guard.assertNoRuntimeErrors();
  });

  test('T1-FA3-02: bought position appears in Positions Table with required columns and values', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(status).toBe(200);
    const data = body.data as TradeResponseData;

    const table = positionsTable(page);
    await expect(table).toBeVisible();
    await expect(table).toContainText(/Ticker/i);
    await expect(table).toContainText(/Qty|Quantity/i);
    await expect(table).toContainText(/Avg\s*Cost/i);
    await expect(table).toContainText(/P&L/i);

    const row = positionRow(page, 'AAPL');
    await expect(row).toBeVisible();
    await expect(row).toContainText('AAPL');
    await expect(positionQty(page, 'AAPL')).toHaveText('5');
    await expect(row).toContainText(data.trade.price.toFixed(2));
    await expect(row).toContainText('%');
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA3-03: bought positions appear in Portfolio Heatmap with proportional weights', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const buyAapl = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 10,
      side: 'buy',
    });
    expect(buyAapl.status).toBe(200);
    const buyKo = await executeTradeViaUi(page, {
      ticker: 'KO',
      quantity: 2,
      side: 'buy',
    });
    expect(buyKo.status).toBe(200);

    const heatmap = portfolioHeatmap(page);
    await expect(heatmap).toBeVisible();
    const aaplTile = heatmapTile(page, 'AAPL');
    const koTile = heatmapTile(page, 'KO');
    await expect(aaplTile).toBeVisible();
    await expect(koTile).toBeVisible();

    const aaplBox = await aaplTile.boundingBox();
    const koBox = await koTile.boundingBox();
    expect(aaplBox).not.toBeNull();
    expect(koBox).not.toBeNull();
    expect(aaplBox!.width * aaplBox!.height).toBeGreaterThan(koBox!.width * koBox!.height);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA3-04: subsequent buy computes weighted average cost accurately', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const first = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(first.status).toBe(200);
    const p1 = (first.body.data as TradeResponseData).trade.price;

    await page.waitForTimeout(700);

    const second = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(second.status).toBe(200);
    const p2 = (second.body.data as TradeResponseData).trade.price;

    const expectedAvg = (5 * p1 + 5 * p2) / 10;
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const pos = portBody.data.positions.find((p) => p.ticker === 'AAPL');
    expect(pos).toBeDefined();
    expect(pos!.quantity).toBeCloseTo(10, 6);
    expect(pos!.avg_cost).toBeCloseTo(expectedAvg, 4);

    const row = positionRow(page, 'AAPL');
    await expect(positionQty(page, 'AAPL')).toHaveText('10');
    await expect(row).toContainText(expectedAvg.toFixed(2));
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA3-05: buy records an immediate portfolio snapshot and keeps P&L chart rendered', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const beforeRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const beforeBody = (await beforeRes.json()) as ApiEnvelope<
      Array<{ id: string; total_value: number; recorded_at: string }>
    >;
    const initialCount = beforeBody.data.length;

    const buy = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 5,
      side: 'buy',
    });
    expect(buy.status).toBe(200);

    const afterRes = await request.get('/api/portfolio/history?range=1d&limit=100');
    const afterBody = (await afterRes.json()) as ApiEnvelope<
      Array<{ id: string; total_value: number; recorded_at: string }>
    >;
    expect(afterBody.data.length).toBeGreaterThan(initialCount);

    await expectCanvasRendered(pnlChart(page), 80, 40);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA3-01: buy exceeding $10,000 cash rejected with HTTP 400 and error feedback', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 1000,
      side: 'buy',
    });
    expect(status).toBe(400);
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();
    expect(body.message).toMatch(/insufficient/i);

    await expect(tradeError(page)).toBeVisible();
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(10000, 2);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA3-02: buy with zero, negative, or non-numeric quantity executes zero trades', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    for (const invalidQty of ['0', '-5', 'abc']) {
      await setTradeTicker(page, 'AAPL');
      await tradeQuantityInput(page).fill(invalidQty).catch(() => undefined);
      const buyBtn = tradeBuyButton(page);
      if (await buyBtn.isEnabled()) {
        await buyBtn.click();
        await page.waitForTimeout(200);
      }
    }

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.cash_balance).toBeCloseTo(10000, 2);
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA3-03: buy unsupported ticker XYZ returns 400 and leaves portfolio clean', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await executeTradeViaUi(page, {
      ticker: 'XYZ',
      quantity: 1,
      side: 'buy',
    });
    expect(status).toBe(400);
    expect(body.status).toBe(false);
    expect(body.data).toBeNull();

    await expect(tradeError(page)).toBeVisible();
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA3-04: fractional share buy (0.25 AAPL) updates position and cash accurately', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status, body } = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 0.25,
      side: 'buy',
    });
    expect(status).toBe(200);
    const data = body.data as TradeResponseData;
    expect(data.cash_balance).toBeCloseTo(10000 - 0.25 * data.trade.price, 2);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const pos = portBody.data.positions.find((p) => p.ticker === 'AAPL');
    expect(pos?.quantity).toBeCloseTo(0.25, 6);
    await expect(positionQty(page, 'AAPL')).toHaveText('0.25');
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA3-05: buy supported non-watchlist ticker AMD creates live-valued position', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const { status } = await executeTradeViaUi(page, {
      ticker: 'AMD',
      quantity: 2,
      side: 'buy',
    });
    expect(status).toBe(200);

    await expect(positionRow(page, 'AMD')).toBeVisible();
    await expect(heatmapTile(page, 'AMD')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  /* ------------------------------------------------------------------------ */
  /* FA4: Partial Sell & Full Liquidation                                     */
  /* ------------------------------------------------------------------------ */

  test('T1-FA4-01: partial sell reduces quantity, preserves avg_cost, and credits cash', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const buy = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 10,
      side: 'buy',
    });
    expect(buy.status).toBe(200);
    const buyData = buy.body.data as TradeResponseData;
    const origAvg = buyData.position!.avg_cost;

    const sell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 4,
      side: 'sell',
    });
    expect(sell.status).toBe(200);
    const sellData = sell.body.data as TradeResponseData;
    expect(sellData.position?.quantity).toBeCloseTo(6, 6);
    expect(sellData.position?.avg_cost).toBeCloseTo(origAvg, 4);
    expect(sellData.cash_balance).toBeCloseTo(
      buyData.cash_balance + 4 * sellData.trade.price,
      2,
    );

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions[0]!.avg_cost).toBeCloseTo(origAvg, 4);
    await expect(positionQty(page, 'AAPL')).toHaveText('6');
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA4-02: full liquidation removes position from Positions Table and API positions', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 6, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toBeVisible();

    const sell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 6,
      side: 'sell',
    });
    expect(sell.status).toBe(200);
    expect((sell.body.data as TradeResponseData).position).toBeNull();

    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA4-03: full liquidation removes ticker from Portfolio Heatmap while other positions remain', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    expect(
      (await executeTradeViaUi(page, { ticker: 'MSFT', quantity: 5, side: 'buy' })).status,
    ).toBe(200);
    await expect(heatmapTile(page, 'AAPL')).toBeVisible();
    await expect(heatmapTile(page, 'MSFT')).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'sell' })).status,
    ).toBe(200);

    await expect(heatmapTile(page, 'AAPL')).toHaveCount(0);
    await expect(heatmapTile(page, 'MSFT')).toBeVisible();
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA4-04: realized P&L and cash balance reconcile across buy -> sell cycle', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const buy = await executeTradeViaUi(page, {
      ticker: 'KO',
      quantity: 10,
      side: 'buy',
    });
    expect(buy.status).toBe(200);
    const buyPrice = (buy.body.data as TradeResponseData).trade.price;

    await page.waitForTimeout(700);

    const sell = await executeTradeViaUi(page, {
      ticker: 'KO',
      quantity: 10,
      side: 'sell',
    });
    expect(sell.status).toBe(200);
    const sellPrice = (sell.body.data as TradeResponseData).trade.price;
    const expectedEndingCash = 10000 + (sellPrice - buyPrice) * 10;

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    expect(portBody.data.cash_balance).toBeCloseTo(expectedEndingCash, 2);
    expect(portBody.data.total_value).toBeCloseTo(expectedEndingCash, 2);

    await expect
      .poll(async () => parseCurrency(await headerTotalValue(page).innerText()))
      .toBeCloseTo(expectedEndingCash, 1);
    guard.assertNoRuntimeErrors();
  });

  test('T1-FA4-05: trade execution is instant market fill with no blocking confirmation modal', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    let dialogSeen = false;
    page.on('dialog', async (d) => {
      dialogSeen = true;
      await d.dismiss();
    });

    const { status } = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 1,
      side: 'buy',
    });
    expect(status).toBe(200);
    expect(dialogSeen).toBe(false);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA4-01: oversell more shares than held (hold 5, sell 6) is rejected', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);

    const oversell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 6,
      side: 'sell',
    });
    expect(oversell.status).toBe(400);
    expect(oversell.body.status).toBe(false);
    expect(oversell.body.data).toBeNull();
    await expect(tradeError(page)).toBeVisible();

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.find((p) => p.ticker === 'AAPL')?.quantity).toBeCloseTo(5, 6);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA4-02: selling unheld ticker AAPL returns 400 and leaves cash unchanged', async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const sell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 1,
      side: 'sell',
    });
    expect(sell.status).toBe(400);
    expect(sell.body.status).toBe(false);
    expect(sell.body.data).toBeNull();

    await expect(tradeError(page)).toBeVisible();
    expect(parseCurrency(await headerCash(page).innerText())).toBeCloseTo(10000, 2);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA4-03: selling zero or negative quantity while holding shares is rejected cleanly', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 5, side: 'buy' })).status,
    ).toBe(200);

    for (const invalidQty of ['0', '-2']) {
      await setTradeTicker(page, 'AAPL');
      await tradeQuantityInput(page).fill(invalidQty).catch(() => undefined);
      const sellBtn = tradeSellButton(page);
      if (await sellBtn.isEnabled()) {
        await sellBtn.click();
        await page.waitForTimeout(200);
      }
    }

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions.find((p) => p.ticker === 'AAPL')?.quantity).toBeCloseTo(5, 6);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA4-04: fractional sell leaving remainder (buy 1.5, sell 0.75) preserves avg_cost', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    const buy = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 1.5,
      side: 'buy',
    });
    expect(buy.status).toBe(200);
    const origAvg = (buy.body.data as TradeResponseData).position!.avg_cost;

    const sell = await executeTradeViaUi(page, {
      ticker: 'AAPL',
      quantity: 0.75,
      side: 'sell',
    });
    expect(sell.status).toBe(200);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    const pos = portBody.data.positions.find((p) => p.ticker === 'AAPL');
    expect(pos?.quantity).toBeCloseTo(0.75, 6);
    expect(pos?.avg_cost).toBeCloseTo(origAvg, 4);
    guard.assertNoRuntimeErrors();
  });

  test('T2-FA4-05: exact fractional full liquidation (0.1234) deletes position via <= 1e-8 rule', async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);
    await gotoTerminal(page);

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 0.1234, side: 'buy' })).status,
    ).toBe(200);
    await expect(positionRow(page, 'AAPL')).toBeVisible();

    expect(
      (await executeTradeViaUi(page, { ticker: 'AAPL', quantity: 0.1234, side: 'sell' })).status,
    ).toBe(200);

    await expect(positionRow(page, 'AAPL')).toHaveCount(0);
    await expect(heatmapTile(page, 'AAPL')).toHaveCount(0);

    const portRes = await request.get('/api/portfolio');
    const portBody = (await portRes.json()) as ApiEnvelope<PortfolioDto>;
    expect(portBody.data.positions).toEqual([]);
    guard.assertNoRuntimeErrors();
  });
});
