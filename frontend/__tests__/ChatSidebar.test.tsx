import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from '@/components/ChatSidebar';
import * as api from '@/lib/api';

describe('ChatSidebar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads chat history, shows loading state, renders filled/rejected badges, and notifies refresh', async () => {
    const historySpy = vi.spyOn(api, 'fetchChatHistory').mockResolvedValue([
      {
        id: 'm1',
        role: 'assistant',
        content: 'Welcome to FinAlly Copilot.',
        actions: null,
        created_at: '2026-11-29T09:59:00.000Z',
      },
    ]);

    let resolveChat!: (value: Awaited<ReturnType<typeof api.sendChatMessage>>) => void;
    const sendSpy = vi.spyOn(api, 'sendChatMessage').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveChat = resolve;
        }),
    );

    const onActionsExecuted = vi.fn();

    render(
      <ChatSidebar
        isOpen={true}
        onToggle={vi.fn()}
        onActionsExecuted={onActionsExecuted}
      />,
    );

    await waitFor(() => expect(historySpy).toHaveBeenCalledWith(50));
    expect(await screen.findByText('Welcome to FinAlly Copilot.')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('chat-input'), {
      target: { value: 'Buy 10 AAPL and 500 TSLA' },
    });
    fireEvent.submit(screen.getByTestId('chat-form'));

    expect(sendSpy).toHaveBeenCalledWith('Buy 10 AAPL and 500 TSLA');
    expect(screen.getByTestId('chat-loading')).toBeInTheDocument();

    resolveChat({
      message: 'Executed AAPL order; TSLA order was rejected.',
      trades: [
        { ticker: 'AAPL', side: 'buy', quantity: 10 },
        { ticker: 'TSLA', side: 'buy', quantity: 500 },
      ],
      execution_results: [
        {
          ticker: 'AAPL',
          side: 'buy',
          quantity: 10,
          status: 'filled',
          price: 190.2,
          reason: null,
        },
        {
          ticker: 'TSLA',
          side: 'buy',
          quantity: 500,
          status: 'rejected',
          price: null,
          reason: 'Insufficient cash',
        },
      ],
      watchlist_changes: [{ ticker: 'AMD', action: 'add', status: 'applied', reason: null }],
    });

    await waitFor(() =>
      expect(screen.queryByTestId('chat-loading')).not.toBeInTheDocument(),
    );

    const filledBadge = screen.getByTestId('chat-execution-pill-AAPL-filled');
    expect(filledBadge).toHaveAttribute('data-status', 'filled');
    expect(filledBadge).toHaveTextContent('FILLED BUY 10 AAPL @ $190.20');

    const rejectedBadge = screen.getByTestId('chat-execution-pill-TSLA-rejected');
    expect(rejectedBadge).toHaveAttribute('data-status', 'rejected');
    expect(rejectedBadge).toHaveTextContent('REJECTED BUY 500 TSLA - Insufficient cash');

    expect(screen.getByTestId('chat-watchlist-pill-AMD')).toHaveTextContent('+ AMD');
    expect(onActionsExecuted).toHaveBeenCalledTimes(1);
  });
});
