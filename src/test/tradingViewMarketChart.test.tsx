import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

afterEach(() => {
  cleanup();
  document.head.querySelectorAll('script[src="https://www.tradingview-widget.com/w/en/tv-advanced-chart.js"]').forEach((script) => script.remove());
});

describe('TradingViewMarketChart', () => {
  it.each([
    ['BSE:SENSEX', 'SENSEX', 'BSE'],
    ['NSE:NIFTY', 'NIFTY 50', 'NSE'],
  ] as const)('configures the Advanced Chart widget for %s', (symbol, title, exchange) => {
    render(<TradingViewMarketChart symbol={symbol} title={title} exchange={exchange} />);

    const host = screen.getByLabelText(`${title} ${exchange} TradingView chart`);
    const chart = host.querySelector('tv-advanced-chart');

    expect(chart).not.toBeNull();
    expect(chart).toHaveAttribute('symbol', symbol);
    expect(chart).toHaveAttribute('interval', 'D');
    expect(chart).toHaveAttribute('timezone', 'Asia/Kolkata');
    expect(chart).toHaveAttribute('theme', 'dark');
    expect(chart).toHaveAttribute('allow-symbol-change', 'false');
    expect(document.head.querySelector('script[type="module"][src="https://www.tradingview-widget.com/w/en/tv-advanced-chart.js"]')).not.toBeNull();
    expect(screen.getByText('Embedded chart')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart on TradingView' })).toHaveAttribute(
      'href',
      `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`,
    );
  });
});
