import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HighchartsMarketChart } from '../components/market/HighchartsMarketChart';

describe('market chart iframe', () => {
  it.each([
    ['NSE:NIFTY', 'NIFTY 50', 'NSE'],
    ['BSE:SENSEX', 'SENSEX', 'BSE'],
  ] as const)('embeds the TradingView 5-minute chart for %s', (symbol, title, exchange) => {
    render(<HighchartsMarketChart symbol={symbol} title={title} exchange={exchange} />);

    const frame = screen.getByTitle(`${title} ${exchange} TradingView market chart`) as HTMLIFrameElement;
    const url = new URL(frame.src);
    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe(symbol);
    expect(url.searchParams.get('interval')).toBe('5');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText(`${exchange} · TradingView`)).toBeInTheDocument();
    expect(screen.getByText(/Market quotes may be delayed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`,
    );
  });
});
