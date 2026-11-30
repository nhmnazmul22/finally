import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainChart } from '@/components/MainChart';
import { PnlChart } from '@/components/PnlChart';
import { WatchlistSparkline } from '@/components/WatchlistSparkline';
import * as api from '@/lib/api';

const mockState = vi.hoisted(() => {
  const createSeries = () => ({
    setData: vi.fn(),
    update: vi.fn(),
    applyOptions: vi.fn(),
    createPriceLine: vi.fn(),
  });
  const createChartMock = (
    seriesList: Array<ReturnType<typeof createSeries>>,
    chartList: Array<{
      addSeries: ReturnType<typeof vi.fn>;
      timeScale: ReturnType<typeof vi.fn>;
      resize: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    }>,
  ) => {
    const series = createSeries();
    seriesList.push(series);
    const chart = {
      addSeries: vi.fn(() => series),
      timeScale: vi.fn(() => ({ fitContent: vi.fn() })),
      resize: vi.fn(),
      remove: vi.fn(),
    };
    chartList.push(chart);
    return chart;
  };

  const seriesInstances: Array<ReturnType<typeof createSeries>> = [];
  const chartInstances: Array<{
    addSeries: ReturnType<typeof vi.fn>;
    timeScale: ReturnType<typeof vi.fn>;
    resize: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  }> = [];

  return {
    seriesInstances,
    chartInstances,
    createChartInstance: () => createChartMock(seriesInstances, chartInstances),
    reset() {
      seriesInstances.length = 0;
      chartInstances.length = 0;
    },
  };
});

vi.mock('lightweight-charts', () => ({
  AreaSeries: 'AreaSeries',
  LineSeries: 'LineSeries',
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Hidden: 0, Normal: 1 },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
  createChart: vi.fn(() => mockState.createChartInstance()),
}));

describe('Lightweight Charts v5 components', () => {
  const disconnectSpy = vi.fn();
  const observeSpy = vi.fn();

  beforeEach(() => {
    mockState.reset();
    disconnectSpy.mockReset();
    observeSpy.mockReset();

    class SpyResizeObserver {
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }
    vi.stubGlobal('ResizeObserver', SpyResizeObserver);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('MainChart mounts v5 AreaSeries, deduplicates same-second history, clamps live updates, and cleans up', async () => {
    vi.spyOn(api, 'fetchPriceHistory').mockResolvedValue([
      { ticker: 'AAPL', price: 189.5, timestamp: '2026-11-29T10:00:00.200Z' },
      { ticker: 'AAPL', price: 189.9, timestamp: '2026-11-29T10:00:00.800Z' },
      { ticker: 'AAPL', price: 190.2, timestamp: '2026-11-29T10:00:01.000Z' },
    ]);

    const { rerender, unmount } = render(
      <MainChart ticker="AAPL" latestTick={null} />,
    );

    const chart = mockState.chartInstances[0];
    const series = mockState.seriesInstances[0];
    expect(chart.addSeries).toHaveBeenCalledWith('AreaSeries', expect.any(Object));
    expect(observeSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(series.setData).toHaveBeenCalledTimes(1));
    const seeded = series.setData.mock.calls[0][0] as Array<{
      time: number;
      value: number;
    }>;
    expect(seeded).toHaveLength(2);
    expect(seeded[0].time).toBeLessThan(seeded[1].time);
    expect(seeded[0].value).toBe(189.9);

    // Out-of-order SSE tick is clamped so time >= lastTime
    rerender(
      <MainChart
        ticker="AAPL"
        latestTick={{
          ticker: 'AAPL',
          price: 190.6,
          previous_price: 190.2,
          change: 0.4,
          change_percent: 0.21,
          timestamp: '2026-11-29T09:59:55.000Z',
        }}
      />,
    );

    expect(series.update).toHaveBeenCalledWith({
      time: seeded[1].time,
      value: 190.6,
    });

    unmount();
    expect(chart.remove).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('PnlChart mounts AreaSeries with $10k baseline and sets ascending snapshot data', () => {
    const { unmount } = render(
      <PnlChart
        snapshots={[
          { id: '1', total_value: 10000, recorded_at: '2026-11-29T10:00:00.000Z' },
          { id: '2', total_value: 10125, recorded_at: '2026-11-29T10:00:30.000Z' },
        ]}
      />,
    );

    const chart = mockState.chartInstances[0];
    const series = mockState.seriesInstances[0];
    expect(chart.addSeries).toHaveBeenCalledWith('AreaSeries', expect.any(Object));
    expect(series.createPriceLine).toHaveBeenCalledWith(
      expect.objectContaining({ price: 10000 }),
    );
    expect(series.setData).toHaveBeenCalledTimes(1);
    const data = series.setData.mock.calls[0][0] as Array<{ time: number; value: number }>;
    expect(data).toHaveLength(2);
    expect(data[0].time).toBeLessThan(data[1].time);

    unmount();
    expect(chart.remove).toHaveBeenCalledTimes(1);
  });

  it('WatchlistSparkline mounts LineSeries, seeds values, and increments time on live SSE tick', () => {
    const { rerender, unmount } = render(
      <WatchlistSparkline
        ticker="NVDA"
        values={[130.1, 130.4, 130.9]}
        isPositive={true}
      />,
    );

    const chart = mockState.chartInstances[0];
    const series = mockState.seriesInstances[0];
    expect(chart.addSeries).toHaveBeenCalledWith('LineSeries', expect.any(Object));
    expect(series.setData).toHaveBeenCalledTimes(1);
    const initial = series.setData.mock.calls[0][0] as Array<{ time: number; value: number }>;
    const lastTime = initial[initial.length - 1].time;

    rerender(
      <WatchlistSparkline
        ticker="NVDA"
        values={[130.1, 130.4, 130.9]}
        isPositive={true}
        latestTick={{
          ticker: 'NVDA',
          price: 131.5,
          previous_price: 130.9,
          change: 0.6,
          change_percent: 0.46,
          timestamp: '2026-11-29T10:00:02.000Z',
        }}
      />,
    );

    expect(series.update).toHaveBeenCalledWith({
      time: lastTime + 1,
      value: 131.5,
    });

    unmount();
    expect(chart.remove).toHaveBeenCalledTimes(1);
  });
});
