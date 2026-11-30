import { expect, type APIRequestContext, type Dialog, type Locator, type Page } from '@playwright/test';

export const DEFAULT_WATCHLIST = [
  'AAPL',
  'GOOGL',
  'MSFT',
  'AMZN',
  'TSLA',
  'NVDA',
  'META',
  'JPM',
  'V',
  'NFLX',
] as const;

export const NON_DEFAULT_SIMULATOR_TICKERS = [
  'AMD',
  'INTC',
  'DIS',
  'PYPL',
  'BA',
  'CSCO',
  'PEP',
  'KO',
  'XOM',
  'WMT',
] as const;

export const SIMULATOR_UNIVERSE = [
  ...DEFAULT_WATCHLIST,
  ...NON_DEFAULT_SIMULATOR_TICKERS,
] as const;

export interface ApiEnvelope<T = unknown> {
  status: boolean;
  message: string;
  data: T;
}

export interface PriceTick {
  ticker: string;
  price: number;
  previous_price: number;
  change: number;
  change_percent: number;
  timestamp: string;
}

export interface PriceHistoryPoint {
  ticker: string;
  price: number;
  timestamp: string;
}

export interface WatchlistItem {
  ticker: string;
  price: number;
  previous_price: number;
  change: number;
  change_percent: number;
  sparkline: number[];
}

export interface PositionDto {
  id?: string;
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number;
  market_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
}

export interface PortfolioDto {
  cash_balance: number;
  total_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
  positions: PositionDto[];
}

export interface TradeExecutionResult {
  ticker: string;
  side: 'buy' | 'sell';
  quantity: number;
  status: 'filled' | 'rejected';
  price: number | null;
  reason: string | null;
}

export interface WatchlistChangeResult {
  ticker: string;
  action: 'add' | 'remove';
  status?: 'applied' | 'rejected';
  reason?: string | null;
}

export interface ChatResponseDto {
  message: string;
  trades: Array<{ ticker: string; side: 'buy' | 'sell'; quantity: number }>;
  execution_results: TradeExecutionResult[];
  watchlist_changes: WatchlistChangeResult[];
}

export interface ChatMessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions: {
    trades?: Array<{ ticker: string; side: 'buy' | 'sell'; quantity: number }>;
    execution_results?: TradeExecutionResult[];
    watchlist_changes?: WatchlistChangeResult[];
  } | null;
  created_at: string;
}

export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected' | 'unknown';

export interface ErrorGuard {
  pageErrors: string[];
  consoleErrors: string[];
  allowNetworkAbortErrors: (allow: boolean) => void;
  assertNoRuntimeErrors: () => void;
}

/**
 * Resets portfolio cash ($10,000), positions, trades, snapshots, and default 10-ticker watchlist.
 * Note: Per PROJECT.md, resetPortfolioInDb does NOT clear chat_messages.
 */
export async function resetAppState(request: APIRequestContext): Promise<{
  cash_balance: number;
  total_value: number;
  positions: unknown[];
}> {
  const response = await request.post('/api/portfolio/reset');
  expect(response.status(), 'POST /api/portfolio/reset status').toBe(200);
  const body = (await response.json()) as ApiEnvelope<{
    cash_balance: number;
    total_value: number;
    positions: unknown[];
  }>;
  expect(body.status, 'reset envelope status').toBe(true);
  expect(body.data.cash_balance).toBeCloseTo(10000, 2);
  expect(body.data.positions).toEqual([]);
  return body.data;
}

/**
 * Navigates to the FinAlly terminal without using 'networkidle', because the live
 * /api/stream/prices EventSource connection stays open indefinitely.
 */
export async function gotoTerminal(page: Page, path = '/'): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(headerCash(page)).toBeVisible({ timeout: 15_000 });
}

/**
 * Attaches listeners for uncaught page errors and console.error messages.
 * Allows ignoring expected ERR_INTERNET_DISCONNECTED / EventSource errors during intentional SSE abort tests.
 */
export function attachErrorGuards(page: Page): ErrorGuard {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  let ignoreNetworkAborts = false;

  page.on('pageerror', (err) => {
    pageErrors.push(err.message || String(err));
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (
      ignoreNetworkAborts &&
      (/ERR_INTERNET_DISCONNECTED|ERR_FAILED|Failed to load resource|EventSource|net::ERR_/i.test(
        text,
      ) ||
        /400|404/.test(text))
    ) {
      return;
    }
    if (/status of 400|status of 404/i.test(text)) {
      // Browsers log HTTP 400/404 responses to console during intentional validation tests.
      return;
    }
    consoleErrors.push(text);
  });

  return {
    pageErrors,
    consoleErrors,
    allowNetworkAbortErrors: (allow: boolean) => {
      ignoreNetworkAborts = allow;
    },
    assertNoRuntimeErrors: () => {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console runtime errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

/**
 * Verifies a TradingView Lightweight Charts <canvas> is mounted and painted with non-zero size.
 */
export async function expectCanvasRendered(
  containerOrCanvas: Locator,
  minW = 20,
  minH = 12,
): Promise<void> {
  const tagName = await containerOrCanvas
    .first()
    .evaluate((el) => el.tagName.toLowerCase())
    .catch(() => '');
  const canvas =
    tagName === 'canvas'
      ? containerOrCanvas.first()
      : containerOrCanvas.locator('canvas').first();

  await expect(canvas).toBeVisible({ timeout: 10_000 });
  await expect
    .poll(
      async () => {
        const box = await canvas.boundingBox();
        return Boolean(box && box.width >= minW && box.height >= minH);
      },
      { timeout: 10_000, message: `Canvas should render at least ${minW}x${minH}` },
    )
    .toBe(true);
}

export function parseCurrency(text: string): number {
  const match = text.match(/[+-]?\$?[\d,]+(?:\.\d+)?/);
  if (!match) {
    throw new Error(`Could not parse currency from "${text}"`);
  }
  const cleaned = match[0].replace(/[$,]/g, '');
  const value = Number.parseFloat(cleaned);
  if (Number.isNaN(value)) {
    throw new Error(`Could not parse currency from "${text}"`);
  }
  return value;
}

/* -------------------------------------------------------------------------- */
/* Exact data-testid & Semantic Locators (Aligned with frontend/components)   */
/* -------------------------------------------------------------------------- */

export function headerTotalValue(page: Page): Locator {
  return page.getByTestId('header-total-value');
}

export function headerCash(page: Page): Locator {
  return page.getByTestId('header-cash-balance');
}

export function connectionStatus(page: Page): Locator {
  return page.getByTestId('connection-status-dot');
}

export function resetButton(page: Page): Locator {
  return page.getByTestId('header-reset-button');
}

export function watchlistPanel(page: Page): Locator {
  return page.getByTestId('watchlist-panel');
}

export function watchlistRow(page: Page, ticker: string): Locator {
  return page.getByTestId(`watchlist-row-${ticker.toUpperCase()}`);
}

export function watchlistAddInput(page: Page): Locator {
  return page.getByTestId('watchlist-add-input');
}

export function watchlistAddButton(page: Page): Locator {
  return page.getByTestId('watchlist-add-button');
}

export function watchlistRemoveButton(page: Page, ticker: string): Locator {
  return page.getByTestId(`watchlist-remove-${ticker.toUpperCase()}`);
}

export function watchlistError(page: Page): Locator {
  return page.getByTestId('watchlist-error');
}

export function mainChart(page: Page): Locator {
  return page.getByTestId('main-chart-panel');
}

export function mainChartContainer(page: Page): Locator {
  return page.getByTestId('main-chart-container');
}

export function mainChartTitle(page: Page): Locator {
  return page.getByTestId('main-chart-ticker');
}

export function mainChartPrice(page: Page): Locator {
  return page.getByTestId('main-chart-price');
}

export function pnlChart(page: Page): Locator {
  return page.getByTestId('pnl-chart-panel');
}

export function pnlChartContainer(page: Page): Locator {
  return page.getByTestId('pnl-chart-container');
}

export function portfolioHeatmap(page: Page): Locator {
  return page.getByTestId('portfolio-heatmap');
}

export function heatmapTile(page: Page, ticker: string): Locator {
  return page.getByTestId(`heatmap-tile-${ticker.toUpperCase()}`);
}

export function positionsTable(page: Page): Locator {
  return page.getByTestId('positions-table-panel');
}

export function positionRow(page: Page, ticker: string): Locator {
  return page.getByTestId(`position-row-${ticker.toUpperCase()}`);
}

export function positionQty(page: Page, ticker: string): Locator {
  return page.getByTestId(`position-qty-${ticker.toUpperCase()}`);
}

export function tradeBar(page: Page): Locator {
  return page.getByTestId('trade-bar-form');
}

export function tradeTickerInput(page: Page): Locator {
  return page.getByTestId('trade-ticker-input');
}

export function tradeQuantityInput(page: Page): Locator {
  return page.getByTestId('trade-quantity-input');
}

export function tradeBuyButton(page: Page): Locator {
  return page.getByTestId('trade-buy-button');
}

export function tradeSellButton(page: Page): Locator {
  return page.getByTestId('trade-sell-button');
}

export function tradeError(page: Page): Locator {
  return page.locator('[data-testid="trade-feedback"][data-status="error"]');
}

export function chatSidebar(page: Page): Locator {
  return page.getByTestId('chat-sidebar');
}

export function chatToggleButton(page: Page): Locator {
  return page.getByTestId('chat-toggle-button');
}

export function chatInput(page: Page): Locator {
  return page.getByTestId('chat-input');
}

export function chatSendButton(page: Page): Locator {
  return page.getByTestId('chat-submit-button');
}

export function chatLoading(page: Page): Locator {
  return page.getByTestId('chat-loading');
}

export function chatAssistantMessages(page: Page): Locator {
  return page.getByTestId('chat-message-assistant');
}

export function chatExecutionBadges(page: Page): Locator {
  return page.locator('[data-testid^="chat-execution-pill-"]');
}

export function chatWatchlistBadges(page: Page): Locator {
  return page.locator('[data-testid^="chat-watchlist-pill-"]');
}

/* -------------------------------------------------------------------------- */
/* High-Level UI Workflows                                                    */
/* -------------------------------------------------------------------------- */

export async function addTickerViaUi(
  page: Page,
  ticker: string,
): Promise<{ status: number; body: ApiEnvelope<unknown> }> {
  const input = watchlistAddInput(page);
  await input.fill(ticker);
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/api/watchlist') && res.request().method() === 'POST',
  );
  await watchlistAddButton(page).click();
  const res = await responsePromise;
  const body = (await res.json()) as ApiEnvelope<unknown>;
  return { status: res.status(), body };
}

export async function removeTickerViaUi(
  page: Page,
  ticker: string,
): Promise<{ status: number; body: ApiEnvelope<unknown> }> {
  const upper = ticker.toUpperCase();
  const responsePromise = page.waitForResponse(
    (res) =>
      res.url().includes(`/api/watchlist/${upper}`) && res.request().method() === 'DELETE',
  );
  await watchlistRemoveButton(page, upper).click();
  const res = await responsePromise;
  const body = (await res.json()) as ApiEnvelope<unknown>;
  return { status: res.status(), body };
}

export async function setTradeTicker(page: Page, ticker: string): Promise<void> {
  const tickerInput = tradeTickerInput(page);
  const tagName = await tickerInput.evaluate((el) => el.tagName.toLowerCase());
  if (tagName === 'select') {
    await tickerInput.selectOption(ticker);
  } else {
    await tickerInput.fill(ticker);
  }
}

export async function executeTradeViaUi(
  page: Page,
  params: { ticker: string; quantity: string | number; side: 'buy' | 'sell' },
): Promise<{ status: number; body: ApiEnvelope<unknown> }> {
  await setTradeTicker(page, params.ticker);
  await tradeQuantityInput(page).fill(String(params.quantity));

  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/api/portfolio/trade') && res.request().method() === 'POST',
  );
  if (params.side === 'buy') {
    await tradeBuyButton(page).click();
  } else {
    await tradeSellButton(page).click();
  }
  const res = await responsePromise;
  const body = (await res.json()) as ApiEnvelope<unknown>;
  return { status: res.status(), body };
}

export async function sendChatViaUi(
  page: Page,
  message: string,
): Promise<{ status: number; body: ApiEnvelope<ChatResponseDto> }> {
  const input = chatInput(page);
  await input.fill(message);
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/api/chat') && res.request().method() === 'POST',
  );
  await chatSendButton(page).click();
  const res = await responsePromise;
  const body = (await res.json()) as ApiEnvelope<ChatResponseDto>;
  return { status: res.status(), body };
}

export async function triggerResetViaUi(page: Page): Promise<void> {
  const dialogHandler = async (dialog: Dialog) => {
    await dialog.accept();
  };
  page.once('dialog', dialogHandler);
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/api/portfolio/reset') && res.request().method() === 'POST',
  );
  try {
    await resetButton(page).click();
    // Support optional modal confirmation dialog if UI renders one for Reset
    const confirmBtn = page
      .getByRole('dialog')
      .getByRole('button', { name: /confirm|reset|yes/i })
      .first();
    if (await confirmBtn.isVisible({ timeout: 500 }).catch(() => false)) {
      await confirmBtn.click();
    }
    const res = await responsePromise;
    expect(res.status()).toBe(200);
  } finally {
    page.off('dialog', dialogHandler);
  }
}

export async function getConnectionState(locator: Locator): Promise<ConnectionState> {
  return locator.evaluate((el) => {
    const attr = (
      el.getAttribute('data-status') ||
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      el.textContent ||
      ''
    ).toLowerCase();
    const cls = (el.className || '').toString().toLowerCase();
    const combined = `${attr} ${cls}`;

    if (/\breconnecting\b|\byellow\b|\bamber\b|bg-yellow|bg-amber/.test(combined)) {
      return 'reconnecting';
    }
    if (/\bdisconnected\b|\boffline\b|\bred\b|bg-red/.test(combined)) {
      return 'disconnected';
    }
    if (/\bconnected\b|\blive\b|\bgreen\b|\bonline\b|bg-green|bg-emerald/.test(combined)) {
      return 'connected';
    }

    const bg = getComputedStyle(el).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (match) {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      if (g > 150 && r < 140) return 'connected';
      if (r > 180 && g > 140 && b < 100) return 'reconnecting';
      if (r > 180 && g < 100) return 'disconnected';
    }
    return 'unknown';
  });
}

export async function waitForConnectionState(
  page: Page,
  expected: ConnectionState[],
  timeout = 20_000,
): Promise<ConnectionState> {
  const dot = connectionStatus(page);
  await expect(dot).toBeVisible({ timeout: 10_000 });
  let latest: ConnectionState = 'unknown';
  await expect
    .poll(
      async () => {
        latest = await getConnectionState(dot);
        return expected.includes(latest);
      },
      {
        timeout,
        intervals: [200, 400, 800],
        message: `Expected connection status in [${expected.join(', ')}], last seen: ${latest}`,
      },
    )
    .toBe(true);
  return latest;
}

export interface ParsedSseEvent {
  event: string;
  data: unknown;
}

/**
 * Connects directly to /api/stream/prices using Node fetch() and collects named SSE events.
 */
export async function readSseEvents(
  baseURL: string,
  options: {
    durationMs?: number;
    stopWhen?: (events: ParsedSseEvent[]) => boolean;
  } = {},
): Promise<{ status: number; contentType: string | null; events: ParsedSseEvent[] }> {
  const durationMs = options.durationMs ?? 4_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), durationMs);
  const events: ParsedSseEvent[] = [];
  let status = 0;
  let contentType: string | null = null;

  try {
    const res = await fetch(new URL('/api/stream/prices', baseURL).toString(), {
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    });
    status = res.status;
    contentType = res.headers.get('content-type');
    if (!res.body) {
      return { status, contentType, events };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of chunk.split(/\r?\n/)) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) continue;
        const raw = dataLines.join('\n');
        let parsed: unknown = raw;
        try {
          parsed = JSON.parse(raw);
        } catch {
          // keep raw string
        }
        events.push({ event: eventName, data: parsed });
        if (options.stopWhen && options.stopWhen(events)) {
          controller.abort();
          break;
        }
      }
      if (controller.signal.aborted) break;
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
  } finally {
    clearTimeout(timer);
  }

  return { status, contentType, events };
}
