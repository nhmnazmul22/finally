'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatSidebar } from '@/components/ChatSidebar';
import { Header } from '@/components/Header';
import { MainChart } from '@/components/MainChart';
import { PnlChart } from '@/components/PnlChart';
import { PortfolioHeatmap } from '@/components/PortfolioHeatmap';
import { PositionsTable } from '@/components/PositionsTable';
import { TradeBar } from '@/components/TradeBar';
import { WatchlistPanel } from '@/components/WatchlistPanel';
import { usePriceStream } from '@/hooks/usePriceStream';
import {
  fetchChatHistory,
  fetchPortfolio,
  fetchPortfolioHistory,
  fetchWatchlist,
  resetPortfolio,
} from '@/lib/api';
import type {
  ChatMessageRow,
  ChatProcessResponse,
  LivePortfolioSummary,
  PortfolioSnapshot,
  PortfolioSummary,
  PositionItem,
  PriceTick,
  WatchlistItem,
} from '@/lib/types';

function watchlistItemsToPriceMap(
  items: WatchlistItem[],
): Record<string, PriceTick> {
  const nowIso = new Date().toISOString();
  const map: Record<string, PriceTick> = {};
  for (const item of items) {
    map[item.ticker] = {
      ticker: item.ticker,
      price: item.price,
      previous_price: item.previous_price,
      change: item.change,
      change_percent: item.change_percent,
      timestamp: nowIso,
    };
  }
  return map;
}

export default function TerminalPage() {
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [pricesByTicker, setPricesByTicker] = useState<Record<string, PriceTick>>({});
  const [flashByTicker, setFlashByTicker] = useState<Record<string, 'up' | 'down'>>({});
  const [selectedTicker, setSelectedTicker] = useState<string>('AAPL');
  const [selectionNonce, setSelectionNonce] = useState<number>(0);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [portfolioHistory, setPortfolioHistory] = useState<PortfolioSnapshot[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageRow[]>([]);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(true);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const pricesByTickerRef = useRef<Record<string, PriceTick>>({});
  pricesByTickerRef.current = pricesByTicker;

  const flashTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const selectTicker = useCallback((ticker: string) => {
    setSelectedTicker(ticker);
    setSelectionNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetchWatchlist().catch(() => [] as WatchlistItem[]),
      fetchPortfolio().catch(() => null),
      fetchPortfolioHistory('1d', 100).catch(() => [] as PortfolioSnapshot[]),
      fetchChatHistory(50).catch(() => [] as ChatMessageRow[]),
    ]).then(([wl, pf, history, chat]) => {
      if (cancelled) return;

      setWatchlist(wl);
      setPricesByTicker((prev) => {
        const seeded = watchlistItemsToPriceMap(wl);
        const next: Record<string, PriceTick> = {};
        for (const item of wl) {
          next[item.ticker] = prev[item.ticker] ?? seeded[item.ticker];
        }
        return next;
      });
      if (wl.length > 0 && !wl.some((item) => item.ticker === 'AAPL')) {
        setSelectedTicker(wl[0].ticker);
      }
      if (pf) {
        setPortfolio(pf);
      }
      setPortfolioHistory(history);
      setChatMessages(chat);
    });

    const snapshotInterval = setInterval(() => {
      fetchPortfolioHistory('1d', 100)
        .then((history) => {
          if (!cancelled) {
            setPortfolioHistory(history);
          }
        })
        .catch(() => {
          // Keep existing snapshots if periodic refresh fails
        });
    }, 30_000);

    return () => {
      cancelled = true;
      clearInterval(snapshotInterval);
    };
  }, []);

  const handlePriceBatch = useCallback((ticks: PriceTick[]) => {
    if (ticks.length === 0) return;

    const tickMap = new Map<string, PriceTick>();
    const nextFlashes: Record<string, 'up' | 'down'> = {};
    const prevPrices = pricesByTickerRef.current;

    for (const tick of ticks) {
      tickMap.set(tick.ticker, tick);
      const prevPrice = prevPrices[tick.ticker]?.price ?? tick.previous_price;
      if (tick.price > prevPrice) {
        nextFlashes[tick.ticker] = 'up';
      } else if (tick.price < prevPrice) {
        nextFlashes[tick.ticker] = 'down';
      }
    }

    setPricesByTicker((prev) => {
      const updated = { ...prev };
      for (const tick of ticks) {
        updated[tick.ticker] = tick;
      }
      return updated;
    });

    setWatchlist((prev) =>
      prev.map((item) => {
        const tick = tickMap.get(item.ticker);
        if (!tick) return item;
        return {
          ...item,
          price: tick.price,
          previous_price: tick.previous_price,
          change: tick.change,
          change_percent: tick.change_percent,
        };
      }),
    );

    const flashEntries = Object.entries(nextFlashes);
    if (flashEntries.length > 0) {
      setFlashByTicker((prev) => ({ ...prev, ...nextFlashes }));

      for (const [ticker] of flashEntries) {
        const existingTimer = flashTimersRef.current.get(ticker);
        if (existingTimer) {
          clearTimeout(existingTimer);
        }
        const timer = setTimeout(() => {
          flashTimersRef.current.delete(ticker);
          setFlashByTicker((prev) => {
            if (!(ticker in prev)) return prev;
            const copy = { ...prev };
            delete copy[ticker];
            return copy;
          });
        }, 500);
        flashTimersRef.current.set(ticker, timer);
      }
    }
  }, []);

  const { connectionStatus } = usePriceStream({
    onPriceBatch: handlePriceBatch,
  });

  const watchedTickers = useMemo(
    () => new Set(watchlist.map((item) => item.ticker)),
    [watchlist],
  );

  const livePortfolio: LivePortfolioSummary = useMemo(() => {
    if (!portfolio) {
      return {
        cash_balance: 10000,
        total_value: 10000,
        total_positions_value: 0,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
        positions: [],
      };
    }

    let totalPositionsValue = 0;
    let totalCostBasis = 0;

    const livePositions: PositionItem[] = portfolio.positions
      .filter((pos) => pos.quantity > 1e-8)
      .map((pos) => {
        const tick = watchedTickers.has(pos.ticker)
          ? pricesByTicker[pos.ticker]
          : undefined;
        const currentPrice = tick ? tick.price : pos.current_price;
        const marketValue = pos.quantity * currentPrice;
        const costBasis = pos.quantity * pos.avg_cost;
        const unrealizedPnl = (currentPrice - pos.avg_cost) * pos.quantity;
        const unrealizedPnlPercent =
          pos.avg_cost > 0 ? ((currentPrice - pos.avg_cost) / pos.avg_cost) * 100 : 0;

        totalPositionsValue += marketValue;
        totalCostBasis += costBasis;

        return {
          ...pos,
          current_price: currentPrice,
          market_value: marketValue,
          unrealized_pnl: unrealizedPnl,
          unrealized_pnl_percent: unrealizedPnlPercent,
        };
      });

    const totalValue = portfolio.cash_balance + totalPositionsValue;
    const totalUnrealizedPnl = totalPositionsValue - totalCostBasis;
    const totalUnrealizedPnlPercent =
      totalCostBasis > 0 ? (totalUnrealizedPnl / totalCostBasis) * 100 : 0;

    return {
      cash_balance: portfolio.cash_balance,
      total_value: totalValue,
      total_positions_value: totalPositionsValue,
      unrealized_pnl: totalUnrealizedPnl,
      unrealized_pnl_percent: totalUnrealizedPnlPercent,
      positions: livePositions,
    };
  }, [portfolio, pricesByTicker, watchedTickers]);

  const refreshWatchlist = useCallback(async () => {
    const updated = await fetchWatchlist();
    const activeTickers = new Set(updated.map((item) => item.ticker));

    const prunedRef: Record<string, PriceTick> = {};
    for (const [ticker, tick] of Object.entries(pricesByTickerRef.current)) {
      if (activeTickers.has(ticker)) {
        prunedRef[ticker] = tick;
      }
    }
    pricesByTickerRef.current = prunedRef;

    setWatchlist(updated);
    setPricesByTicker((prev) => {
      const seeded = watchlistItemsToPriceMap(updated);
      const next: Record<string, PriceTick> = {};
      for (const item of updated) {
        next[item.ticker] = prev[item.ticker] ?? seeded[item.ticker];
      }
      return next;
    });
    setSelectedTicker((current) => {
      if (updated.length === 0) return current;
      if (activeTickers.has(current)) return current;
      return updated[0].ticker;
    });
  }, []);

  const refreshPortfolioAndSnapshots = useCallback(async () => {
    const [pf, history] = await Promise.all([
      fetchPortfolio(),
      fetchPortfolioHistory('1d', 100),
    ]);
    setPortfolio(pf);
    setPortfolioHistory(history);
  }, []);

  const handleResetPortfolio = useCallback(async () => {
    setIsResetting(true);
    try {
      await resetPortfolio();
      const [pf, wl, history] = await Promise.all([
        fetchPortfolio(),
        fetchWatchlist(),
        fetchPortfolioHistory('1d', 100),
      ]);
      setPortfolio(pf);
      setWatchlist(wl);
      setPricesByTicker(watchlistItemsToPriceMap(wl));
      setPortfolioHistory(history);
      if (wl.length > 0) {
        const nextTicker = wl.some((item) => item.ticker === 'AAPL')
          ? 'AAPL'
          : wl[0].ticker;
        setSelectedTicker(nextTicker);
        setSelectionNonce((n) => n + 1);
      }
    } finally {
      setIsResetting(false);
    }
  }, []);

  const handleChatActionsExecuted = useCallback(
    async (response: ChatProcessResponse) => {
      const hasTrades = (response.execution_results?.length ?? 0) > 0;
      const hasWatchlistChanges = (response.watchlist_changes?.length ?? 0) > 0;
      if (!hasTrades && !hasWatchlistChanges) return;

      const tasks: Promise<unknown>[] = [refreshPortfolioAndSnapshots()];
      if (hasWatchlistChanges) {
        tasks.push(refreshWatchlist());
      }
      await Promise.all(tasks);
    },
    [refreshPortfolioAndSnapshots, refreshWatchlist],
  );

  const selectedWatchlistItem = useMemo(
    () => watchlist.find((item) => item.ticker === selectedTicker) ?? null,
    [watchlist, selectedTicker],
  );

  return (
    <div className="flex min-h-screen flex-col bg-terminal-bg text-terminal-text lg:h-screen lg:overflow-hidden">
      <Header
        totalValue={livePortfolio.total_value}
        cashBalance={livePortfolio.cash_balance}
        unrealizedPnl={livePortfolio.unrealized_pnl}
        unrealizedPnlPercent={livePortfolio.unrealized_pnl_percent}
        connectionStatus={connectionStatus}
        onResetPortfolio={handleResetPortfolio}
        isResetting={isResetting}
        isChatOpen={isChatOpen}
        onToggleChat={() => setIsChatOpen((open) => !open)}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-[260px] w-full shrink-0 lg:h-full lg:w-[295px] xl:w-[320px]">
          <WatchlistPanel
            items={watchlist}
            selectedTicker={selectedTicker}
            flashByTicker={flashByTicker}
            pricesByTicker={pricesByTicker}
            onSelectTicker={selectTicker}
            onWatchlistChanged={refreshWatchlist}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="terminal-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
            <MainChart
              ticker={selectedTicker}
              latestTick={pricesByTicker[selectedTicker] ?? null}
              watchlistItem={selectedWatchlistItem}
            />

            <div className="grid grid-cols-1 border-b border-terminal-border md:grid-cols-2">
              <PortfolioHeatmap
                positions={livePortfolio.positions}
                onSelectTicker={selectTicker}
              />
              <PnlChart snapshots={portfolioHistory} />
            </div>

            <PositionsTable
              positions={livePortfolio.positions}
              selectedTicker={selectedTicker}
              onSelectTicker={selectTicker}
            />
          </div>

          <TradeBar
            selectedTicker={selectedTicker}
            selectionNonce={selectionNonce}
            onTradeSuccess={refreshPortfolioAndSnapshots}
          />
        </div>

        <ChatSidebar
          isOpen={isChatOpen}
          onToggle={() => setIsChatOpen((open) => !open)}
          messages={chatMessages}
          onMessagesChange={setChatMessages}
          onActionsExecuted={handleChatActionsExecuted}
        />
      </main>
    </div>
  );
}
