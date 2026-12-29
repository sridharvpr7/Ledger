interface TradingViewMarketChartProps {
  symbol: 'NSE:NIFTY' | 'BSE:SENSEX';
  title: 'NIFTY 50' | 'SENSEX';
  exchange: 'NSE' | 'BSE';
}

/**
 * BSE SENSEX uses TradingView's public embed. TradingView's free widget
 * market list does not currently expose NSE, so NIFTY uses Quantsapp's
 * documented NSE/BSE technical-chart iframe instead.
 */
export function TradingViewMarketChart({ symbol, title, exchange }: TradingViewMarketChartProps) {
  const isNse = exchange === 'NSE';
  const provider = isNse ? 'Quantsapp' : 'TradingView';
  const embedUrl = isNse
    ? 'https://iframe.quantsapp.com/technical-chart/NIFTY'
    : (() => {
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
        return `https://www.tradingview.com/widgetembed/?${params.toString()}`;
      })();

  return (
    <section className="ledger-card overflow-hidden p-3 sm:p-4" aria-label={`${title} ${exchange} chart`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{exchange} · {provider}</p>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          Embedded chart
        </span>
      </div>
      <iframe
        title={`${title} ${exchange} ${provider} market chart`}
        src={embedUrl}
        className="block w-full rounded-lg"
        style={{ height: 360, minHeight: 320, border: 0, background: 'var(--field)' }}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-forms"
        allow="clipboard-write; fullscreen"
        allowFullScreen
      />
      <div className="flex justify-end pt-2">
        <a
          href={isNse ? 'https://www.quantsapp.com/' : `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
        >
          Open full chart on {provider}
        </a>
      </div>
    </section>
  );
}
