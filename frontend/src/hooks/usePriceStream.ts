'use client';

import { useEffect, useRef, useState } from 'react';
import type { ConnectionStatus, PriceTick } from '@/lib/types';

export interface UsePriceStreamOptions {
  url?: string;
  onPriceBatch: (ticks: PriceTick[]) => void;
  staleDisconnectMs?: number;
}

export interface UsePriceStreamResult {
  connectionStatus: ConnectionStatus;
}

export function usePriceStream({
  url = '/api/stream/prices',
  onPriceBatch,
  staleDisconnectMs = 30_000,
}: UsePriceStreamOptions): UsePriceStreamResult {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('reconnecting');
  const onPriceBatchRef = useRef(onPriceBatch);

  useEffect(() => {
    onPriceBatchRef.current = onPriceBatch;
  }, [onPriceBatch]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    let isDisposed = false;
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const clearDisconnectTimer = () => {
      if (disconnectTimer !== null) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
    };

    const markConnected = () => {
      if (isDisposed) return;
      clearDisconnectTimer();
      setConnectionStatus('connected');
    };

    const es = new EventSource(url);

    const handleOpen = () => {
      markConnected();
    };

    const handlePing = () => {
      markConnected();
    };

    const handlePriceUpdate = (event: MessageEvent) => {
      markConnected();
      try {
        const parsed: unknown = JSON.parse(String(event.data));
        if (Array.isArray(parsed)) {
          onPriceBatchRef.current(parsed as PriceTick[]);
        }
      } catch {
        // Ignore malformed payloads on the stream
      }
    };

    const handleError = () => {
      if (isDisposed) return;
      if (es.readyState === EventSource.CLOSED) {
        clearDisconnectTimer();
        setConnectionStatus('disconnected');
        return;
      }

      setConnectionStatus('reconnecting');
      if (disconnectTimer === null && staleDisconnectMs > 0) {
        disconnectTimer = setTimeout(() => {
          if (!isDisposed) {
            setConnectionStatus('disconnected');
          }
        }, staleDisconnectMs);
      }
    };

    es.onopen = handleOpen;
    es.onerror = handleError;
    es.addEventListener('ping', handlePing);
    es.addEventListener('price_update', handlePriceUpdate as EventListener);

    return () => {
      isDisposed = true;
      clearDisconnectTimer();
      es.onopen = null;
      es.onerror = null;
      es.removeEventListener('ping', handlePing);
      es.removeEventListener('price_update', handlePriceUpdate as EventListener);
      es.close();
    };
  }, [url, staleDisconnectMs]);

  return { connectionStatus };
}
