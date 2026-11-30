'use client';

import { MessageSquare, RotateCcw } from 'lucide-react';
import { formatCurrency, formatPercent, formatSignedCurrency } from '@/lib/formatters';
import type { ConnectionStatus } from '@/lib/types';

export interface HeaderProps {
  totalValue: number;
  cashBalance: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  connectionStatus: ConnectionStatus;
  onResetPortfolio: () => Promise<void> | void;
  isResetting?: boolean;
  isChatOpen: boolean;
  onToggleChat: () => void;
}

const STATUS_CONFIG: Record<
  ConnectionStatus,
  { dotClass: string; label: string; textClass: string }
> = {
  connected: {
    dotClass: 'bg-gain',
    label: 'Live',
    textClass: 'text-gain',
  },
  reconnecting: {
    dotClass: 'bg-accent-yellow animate-pulse',
    label: 'Reconnecting',
    textClass: 'text-accent-yellow',
  },
  disconnected: {
    dotClass: 'bg-loss',
    label: 'Disconnected',
    textClass: 'text-loss',
  },
};

export function Header({
  totalValue,
  cashBalance,
  unrealizedPnl,
  unrealizedPnlPercent,
  connectionStatus,
  onResetPortfolio,
  isResetting = false,
  isChatOpen,
  onToggleChat,
}: HeaderProps) {
  const statusInfo = STATUS_CONFIG[connectionStatus];
  const pnlColorClass =
    unrealizedPnl > 0
      ? 'text-gain'
      : unrealizedPnl < 0
        ? 'text-loss'
        : 'text-terminal-text';

  return (
    <header
      data-testid="terminal-header"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-terminal-border bg-terminal-surface px-4 py-2.5"
    >
      <div className="flex items-center gap-3">
        <div className="flex items-baseline gap-2">
          <span className="text-lg font-bold tracking-tight text-accent-yellow">
            FinAlly
          </span>
          <span className="hidden text-xs text-terminal-muted sm:inline">
            AI Trading Workstation
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 rounded border border-terminal-border bg-terminal-bg px-2 py-1 text-xs"
          title={`Stream status: ${statusInfo.label}`}
        >
          <span
            data-testid="connection-status-dot"
            data-status={connectionStatus}
            aria-label={`Connection status: ${connectionStatus}`}
            className={`inline-block h-2 w-2 rounded-full ${statusInfo.dotClass}`}
          />
          <span className={`font-medium ${statusInfo.textClass}`}>
            {statusInfo.label}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-5">
        <div className="flex flex-col">
          <span className="text-[11px] text-terminal-muted">Total Value</span>
          <span
            data-testid="header-total-value"
            aria-label="Total Portfolio Value"
            className="font-mono text-sm font-semibold tabular-nums text-terminal-text"
          >
            {formatCurrency(totalValue)}
          </span>
        </div>

        <div className="flex flex-col">
          <span className="text-[11px] text-terminal-muted">Cash Balance</span>
          <span
            data-testid="header-cash-balance"
            aria-label="Cash Balance"
            className="font-mono text-sm font-semibold tabular-nums text-terminal-text"
          >
            {formatCurrency(cashBalance)}
          </span>
        </div>

        <div className="flex flex-col">
          <span className="text-[11px] text-terminal-muted">Unrealized P&amp;L</span>
          <span
            data-testid="header-unrealized-pnl"
            aria-label="Total Unrealized P&L"
            className={`font-mono text-sm font-semibold tabular-nums ${pnlColorClass}`}
          >
            {formatSignedCurrency(unrealizedPnl)} ({formatPercent(unrealizedPnlPercent)})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="header-reset-button"
            aria-label="Reset Portfolio"
            disabled={isResetting}
            onClick={() => void onResetPortfolio()}
            className="inline-flex items-center gap-1.5 rounded border border-terminal-border bg-terminal-bg px-2.5 py-1.5 text-xs font-medium text-terminal-text transition-colors hover:border-accent-yellow hover:text-accent-yellow disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isResetting ? 'Resetting...' : 'Reset'}</span>
          </button>

          <button
            type="button"
            data-testid="header-chat-toggle"
            aria-label={isChatOpen ? 'Hide AI chat' : 'Show AI chat'}
            onClick={onToggleChat}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isChatOpen
                ? 'border-brand-blue bg-brand-blue/15 text-brand-blue'
                : 'border-terminal-border bg-terminal-bg text-terminal-muted hover:text-terminal-text'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">AI Copilot</span>
          </button>
        </div>
      </div>
    </header>
  );
}
