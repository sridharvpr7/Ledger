import { useEffect, useRef } from 'react';

interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

const TRADINGVIEW_ADVANCED_CHART_SCRIPT =
  'https://www.tradingview-widget.com/w/en/tv-advanced-chart.js';

/**
 * Use TradingView's current Advanced Chart web component rather than the legacy
 * /widgetembed/ endpoint. The legacy embed currently rejects NSE:NIFTY even
 * though the full TradingView chart supports it.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const chartHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;

    const chart = document.createElement('tv-advanced-chart');
    const attributes: Record<string, string> = {
      symbol,
      interval: 'D',
      timezone: 'Asia/Kolkata',
      theme: 'dark',
      style: '1',
      locale: 'en',
      'allow-symbol-change': 'false',
      withdateranges: 'true',
      'hide-side-toolbar': 'false',
      'hide-top-toolbar': 'false',
      'hide-volume': 'false',
      autosize: 'true',
    };

    Object.entries(attributes).forEach(([name, value]) => chart.setAttribute(name, value));
    chart.style.display = 'block';
    chart.style.width = '100%';
    chart.style.height = '360px';
    const placeholder = document.createElement('div');
    placeholder.className = 'flex h-full items-center justify-center text-xs';
    placeholder.textContent = `Loading ${title} chart…`;
    chart.appendChild(placeholder);

    host.replaceChildren(chart);

    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${TRADINGVIEW_ADVANCED_CHART_SCRIPT}"]`,
    );
    if (!script) {
      script = document.createElement('script');
      script.type = 'module';
      script.src = TRADINGVIEW_ADVANCED_CHART_SCRIPT;
      document.head.appendChild(script);
    }

    return () => {
      host.replaceChildren();
    };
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
      <div
        ref={chartHostRef}
        className="w-full overflow-hidden rounded-lg"
        style={{ height: 360, minHeight: 320, background: 'var(--field)' }}
        aria-label={`${title} ${exchange} TradingView chart`}
      >
        <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--muted)' }}>
          Loading {title} chart…
        </div>
      </div>
      <div className="flex justify-end pt-2">
        <a
          href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
        >
          Open full chart on TradingView
        </a>
      </div>
    </section>
  );
}
