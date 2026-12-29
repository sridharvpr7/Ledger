interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

/**
 * TradingView's public widget market list currently includes BSE (EOD), but
 * does not list NSE. Only embed symbols from supported widget markets; never
 * leave a known-unavailable iframe in the dashboard.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const isWidgetMarketSupported = exchange === 'BSE';
  const params = new URLSearchParams({
    symbol,
    interval: 'D',
    timezone: 'Asia/Kolkata',
    theme: 'dark',
    style: '1',
    locale: 'en',
    hidesidetoolbar: '0',
    symboledit: '0',
    saveimage: '0',
    hideideas: '1',
    hide_top_toolbar: '0',
    allow_symbol_change: '0',
    withdateranges: '1',
    details: '0',
    hotlist: '0',
    calendar: '0',
    show_popup_button: '0',
  });
  const embedUrl = `https://www.tradingview.com/widgetembed/?${params.toString()}`;

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{exchange} · TradingView</p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          {isWidgetMarketSupported ? 'Embedded chart' : 'TradingView link'}
        </span>
      </div>
      {isWidgetMarketSupported ? (
        <iframe
          title={`${title} ${exchange} TradingView market chart`}
          src={embedUrl}
          className="block w-full rounded-lg"
          style={{ height: 360, minHeight: 320, border: 0, background: 'var(--field)' }}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="clipboard-write; fullscreen"
          allowFullScreen
        />
      ) : (
        <div
          className="flex flex-col items-start justify-center gap-2 rounded-lg px-4 py-8"
          style={{ minHeight: 320, background: 'var(--field)' }}
          role="status"
        >
          <p className="text-sm font-semibold">NSE chart embedding is not supported by TradingView widgets</p>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            TradingView's published widget market list currently includes BSE, but not NSE.
            Open the NIFTY 50 chart directly on TradingView instead.
          </p>
        </div>
      )}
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
