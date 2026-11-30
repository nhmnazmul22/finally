import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePriceStream } from '@/hooks/usePriceStream';
import type { PriceTick } from '@/lib/types';

class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: MockEventSource[] = [];

  readonly url: string;
  readyState = MockEventSource.CONNECTING;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  close = vi.fn(() => {
    this.readyState = MockEventSource.CLOSED;
  });

  private listeners = new Map<string, Set<(ev: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: Event) => void) {
    const set = this.listeners.get(type) ?? new Set<(ev: Event) => void>();
    set.add(cb);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, cb: (ev: Event) => void) {
    this.listeners.get(type)?.delete(cb);
  }

  emitNamed(type: string, data: unknown) {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const cb of this.listeners.get(type) ?? []) {
      cb(event);
    }
  }

  emitOpen() {
    this.readyState = MockEventSource.OPEN;
    this.onopen?.(new Event('open'));
  }

  emitError(nextReadyState: number) {
    this.readyState = nextReadyState;
    this.onerror?.(new Event('error'));
  }
}

describe('usePriceStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockEventSource.instances = [];
    vi.stubGlobal('EventSource', MockEventSource);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tracks connected, reconnecting, and disconnected states and delivers batches in one call', () => {
    const onPriceBatch = vi.fn();
    const { result, unmount } = renderHook(() =>
      usePriceStream({ onPriceBatch, staleDisconnectMs: 5000 }),
    );

    expect(MockEventSource.instances).toHaveLength(1);
    const es = MockEventSource.instances[0];
    expect(es.url).toBe('/api/stream/prices');
    expect(result.current.connectionStatus).toBe('reconnecting');

    act(() => {
      es.emitNamed('ping', {});
    });
    expect(result.current.connectionStatus).toBe('connected');

    const batch: PriceTick[] = [
      {
        ticker: 'AAPL',
        price: 190.5,
        previous_price: 190.1,
        change: 0.4,
        change_percent: 0.21,
        timestamp: '2026-11-29T10:00:00.000Z',
      },
    ];
    act(() => {
      es.emitNamed('price_update', batch);
    });
    expect(onPriceBatch).toHaveBeenCalledTimes(1);
    expect(onPriceBatch).toHaveBeenCalledWith(batch);

    act(() => {
      es.emitError(MockEventSource.CONNECTING);
    });
    expect(result.current.connectionStatus).toBe('reconnecting');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.connectionStatus).toBe('disconnected');

    act(() => {
      es.emitOpen();
    });
    expect(result.current.connectionStatus).toBe('connected');

    act(() => {
      es.emitError(MockEventSource.CLOSED);
    });
    expect(result.current.connectionStatus).toBe('disconnected');

    unmount();
    expect(es.close).toHaveBeenCalledTimes(1);
  });
});
