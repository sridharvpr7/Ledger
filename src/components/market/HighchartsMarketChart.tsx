interface MarketIndex {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

// The NSE spot index and NSE-listed alternatives are unavailable in
// TradingView's public widgetembed. NASDAQ:INDY is a verified, renderable
// iShares ETF that tracks the Nifty 50; it is a proxy, not the spot index.
const NIFTY_EMBED_SYMBOL = 'NASDAQ:INDY';

export function HighchartsMarketChart({ symbol, title, exchange }: MarketIndex) {
  const isNifty = exchange === 'NSE';
  const chartSymbol = isNifty ? NIFTY_EMBED_SYMBOL : symbol;
  const params = new URLSearchParams({
    symbol: chartSymbol,
    interval: isNifty ? '5' : 'D',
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
  const tradingViewUrl = `https://www.tradingview.com/widgetembed/?${params.toString()}`;
  const fullChartUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(chartSymbol)}`;
  const provider = 'TradingView';

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} market chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
            {isNifty ? 'NIFTY 50 proxy · NASDAQ:INDY · TradingView' : `${exchange} · ${provider}`}
          </p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          {isNifty ? '5-minute · 15m delayed' : 'Daily chart'}
        </span>
      </div>
      <iframe
        title={isNifty
          ? 'NIFTY 50 iShares India 50 ETF proxy NSE TradingView market chart'
          : `${title} ${exchange} ${provider} market chart`}
        src={tradingViewUrl}
        className="block w-full rounded-lg"
        style={{ height: 420, minHeight: 360, border: 0, background: 'var(--field)' }}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="clipboard-write; fullscreen"
        allowFullScreen
      />
      <div className="flex items-start justify-between gap-2 pt-2">
        <p className="text-[10px] leading-4" style={{ color: 'var(--muted)' }}>
          {isNifty
            ? 'Uses NASDAQ:INDY (iShares India 50 ETF), a USD-priced US-listed fund that tracks the Nifty 50 — not the NSE spot index. Quotes are delayed by 15 minutes and US trading hours differ from NSE.'
            : 'Market quotes may be delayed or require a TradingView account or eligible exchange-data subscription.'}
        </p>
        <a
          href={fullChartUrl}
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
