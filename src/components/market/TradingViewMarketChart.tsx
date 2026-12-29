interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

/**
 * TradingView's free hosted widgets do not list NSE among supported exchanges.
 * Keep the working BSE embed, and provide an honest TradingView link for NSE
 * rather than rendering a broken "symbol isn't available" iframe.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const chartUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;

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
          {exchange === 'NSE' ? 'TradingView link' : 'Embedded chart'}
        </span>
      </div>

      {exchange === 'NSE' ? (
        <div
          className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg px-5 py-8 text-center"
          style={{ background: 'var(--field)' }}
        >
          <h4 className="text-base font-semibold">NSE chart opens on TradingView</h4>
          <p className="max-w-sm text-xs leading-5" style={{ color: 'var(--muted)' }}>
            TradingView's free embedded widgets do not currently list NSE as a supported exchange.
            Open NIFTY 50 directly on TradingView instead of showing an unavailable embedded chart.
          </p>
          <a
            href={chartUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ background: 'var(--accent)', color: 'white' }}
          >
            Open NIFTY 50 chart
          </a>
        </div>
      ) : (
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
      )}

      {exchange !== 'NSE' && (
        <div className="flex justify-end pt-2">
          <a
            href={chartUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-medium hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            Open full chart on TradingView
          </a>
        </div>
      )}
    </section>
  );
}
