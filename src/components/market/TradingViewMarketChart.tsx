import { useEffect, useRef } from 'react';

interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

/**
 * Uses TradingView's official Advanced Chart embed. TradingView hosts the
 * chart in its own iframe and controls the underlying market-data availability.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.replaceChildren();
    const widgetRoot = document.createElement('div');
    widgetRoot.className = 'tradingview-widget-container__widget';
    widgetRoot.style.width = '100%';
    widgetRoot.style.height = '100%';

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.async = true;
    script.text = JSON.stringify({
      autosize: true,
      symbol,
      interval: 'D',
      timezone: 'Asia/Kolkata',
      theme: 'dark',
      style: '1',
      locale: 'en',
      allow_symbol_change: false,
      hide_top_toolbar: false,
      hide_legend: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    });

    container.append(widgetRoot, script);
    return () => container.replaceChildren();
  }, [symbol]);

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{exchange} · TradingView</p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          Embedded chart
        </span>
      </div>
      <div ref={containerRef} className="tradingview-widget-container w-full" style={{ height: 360, minHeight: 320 }} />
    </section>
  );
}
