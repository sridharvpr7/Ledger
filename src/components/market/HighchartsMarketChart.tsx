import { useEffect, useRef } from 'react';

type MarketIndex = {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
};

type HighchartsStockApi = {
  stockChart: (container: HTMLElement, options: Record<string, unknown>) => { destroy: () => void };
};

declare global {
  interface Window {
    Highcharts?: HighchartsStockApi;
  }
}

const HIGHSTOCK_SCRIPT = 'https://code.highcharts.com/stock/highstock.js';
let highstockLoad: Promise<void> | null = null;

function loadHighstock(): Promise<void> {
  if (window.Highcharts?.stockChart) return Promise.resolve();
  if (highstockLoad) return highstockLoad;

  const pending = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${HIGHSTOCK_SCRIPT}"]`);
    const script = existing ?? document.createElement('script');
    const onLoad = () => window.Highcharts?.stockChart
      ? resolve()
      : reject(new Error('Highcharts Stock loaded without its stockChart API.'));
    const onError = () => reject(new Error('Unable to load Highcharts Stock.'));
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!existing) {
      script.src = HIGHSTOCK_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  highstockLoad = pending.catch((error: unknown) => {
    highstockLoad = null;
    throw error;
  });

  return highstockLoad;
}

/**
 * Highcharts Stock presentation for the two Indian benchmark indices.
 * No prices are fabricated: the chart remains in an explicit no-feed state
 * until an approved NSE/BSE OHLCV endpoint is connected.
 */
export function HighchartsMarketChart({ symbol, title, exchange }: MarketIndex) {
  const containerRef = useRef<HTMLDivElement>(null);
  const licenseConfirmed = import.meta.env.VITE_HIGHCHARTS_LICENSE_CONFIRMED === 'true';

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !licenseConfirmed) return;

    let disposed = false;
    let chart: { destroy: () => void } | undefined;

    loadHighstock().then(() => {
      if (disposed || !container || !window.Highcharts) return;
      chart = window.Highcharts.stockChart(container, {
        chart: {
          backgroundColor: '#090b14',
          height: 340,
          style: { fontFamily: 'Inter, sans-serif' },
        },
        title: { text: title, style: { color: '#f4f2ff', fontSize: '14px' } },
        subtitle: {
          text: 'Market data feed not connected',
          style: { color: '#a7a3b8' },
        },
        rangeSelector: {
          selected: 0,
          buttons: [
            { type: 'day', count: 1, text: '1D' },
            { type: 'week', count: 1, text: '1W' },
            { type: 'month', count: 1, text: '1M' },
            { type: 'month', count: 3, text: '3M' },
            { type: 'year', count: 1, text: '1Y' },
            { type: 'all', text: 'All' },
          ],
          buttonTheme: { fill: '#171827', stroke: '#343348', style: { color: '#c9c3e8' } },
          inputStyle: { color: '#c9c3e8' },
          labelStyle: { color: '#a7a3b8' },
        },
        navigator: { enabled: true },
        scrollbar: { enabled: true },
        xAxis: { labels: { style: { color: '#a7a3b8' } }, lineColor: '#343348' },
        yAxis: {
          labels: { style: { color: '#a7a3b8' } },
          gridLineColor: '#242638',
          title: { text: 'Index points', style: { color: '#a7a3b8' } },
        },
        legend: { enabled: false },
        credits: { enabled: false },
        tooltip: { backgroundColor: '#171827', style: { color: '#f4f2ff' } },
        series: [{
          type: 'candlestick',
          name: title,
          data: [],
          color: '#ef626c',
          upColor: '#20b894',
          lineColor: '#ef626c',
          upLineColor: '#20b894',
        }],
      });
    }).catch(() => {
      if (!disposed && container) {
        container.dataset.chartError = 'true';
      }
    });

    return () => {
      disposed = true;
      chart?.destroy();
    };
  }, [licenseConfirmed, symbol, title]);

  // No approved OHLCV provider is wired yet; never hide this state via an env flag.
  const dataReady = false;

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} Highcharts Stock chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{exchange} · Highcharts Stock</p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          Stock chart
        </span>
      </div>
      <div className="relative w-full overflow-hidden rounded-lg" style={{ minHeight: 340, background: '#090b14' }}>
        <div ref={containerRef} className="w-full" style={{ minHeight: 340 }} aria-label={`${title} ${exchange} Highcharts Stock chart`} />
        {(!licenseConfirmed || !dataReady) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-5 text-center"
            style={{ background: 'rgba(9, 11, 20, 0.94)' }}>
            <strong className="text-sm text-white">{!licenseConfirmed ? 'Highcharts license setup required' : 'Market data feed not connected'}</strong>
            <p className="max-w-md text-xs" style={{ color: '#a7a3b8' }}>
              {!licenseConfirmed
                ? 'Configure VITE_HIGHCHARTS_LICENSE_CONFIRMED only after the correct Highcharts Stock license is in place.'
                : `${symbol} chart is ready for OHLCV data. Connect an approved NSE/BSE market-data provider to display real candles; no sample prices are shown.`}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
