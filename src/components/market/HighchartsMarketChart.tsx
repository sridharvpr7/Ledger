interface MarketIndex {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

const INVESTING_NIFTY_EMBED_URL =
  'https://tvc4.forexpros.com/init.php?family_prefix=tvc4&pair_ID=17940&interval=300&width=900&height=480&lang_ID=1&timezone_ID=20';

/**
 * Uses Investing.com's verified legacy chart embed for the NIFTY 50 cash
 * index. The BSE SENSEX continues to use its existing TradingView embed.
 */
export function HighchartsMarketChart({ symbol, title, exchange }: MarketIndex) {
  const isNifty = exchange === 'NSE';
  const params = new URLSearchParams({
    symbol,
    interval: '5',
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
  const chartUrl = isNifty ? INVESTING_NIFTY_EMBED_URL : tradingViewUrl;
  const fullChartUrl = isNifty
    ? 'https://in.investing.com/indices/s-p-cnx-nifty-chart'
    : `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;
  const provider = isNifty ? 'Investing.com' : 'TradingView';

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} market chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{exchange} · {provider}</p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          5-minute chart
        </span>
      </div>
      <iframe
        title={`${title} ${exchange} ${provider} market chart`}
        src={chartUrl}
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
            ? 'Investing.com market data may be delayed or indicative. The legacy embed timezone was observed as UTC-5 in browser verification; check the chart timezone control for local display.'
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
