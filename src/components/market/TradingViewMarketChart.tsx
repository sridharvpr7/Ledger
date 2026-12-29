interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

/**
 * Use GoCharting's public NIFTY 50 terminal inside an iframe for NSE.
 * GoCharting renders historical candles publicly, while its real-time feed
 * prompts users to sign in/upgrade. BSE remains on its existing TradingView
 * hosted widget. Provider headers must still permit third-party framing.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const chartUrl = exchange === 'NSE'
    ? 'https://gocharting.com/terminal?ticker=NSE:NIFTY'
    : `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;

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
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
            {exchange} · {exchange === 'NSE' ? 'GoCharting' : 'TradingView'}
          </p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          Embedded chart
        </span>
      </div>

      <iframe
        title={`${title} ${exchange} market chart`}
        src={exchange === 'NSE' ? chartUrl : embedUrl}
        className="block w-full rounded-lg"
        style={{ height: exchange === 'NSE' ? 440 : 360, minHeight: 320, border: 0, background: 'var(--field)' }}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="clipboard-write; fullscreen"
        allowFullScreen
      />

      <div className="flex items-start justify-between gap-2 pt-2">
        {exchange === 'NSE' && (
          <p className="text-[10px] leading-4" style={{ color: 'var(--muted)' }}>
            Historical chart is publicly visible. GoCharting may require sign-in or an eligible plan for real-time market data.
          </p>
        )}
        <a
          href={chartUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-[11px] font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
        >
          Open full chart
        </a>
      </div>
    </section>
  );
}
