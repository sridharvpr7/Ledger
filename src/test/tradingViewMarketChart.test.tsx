import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it.each([
    ['BSE:SENSEX', 'SENSEX', 'BSE'],
    ['NSE:NIFTY', 'NIFTY 50', 'NSE'],
  ] as const)('renders %s in a hosted TradingView iframe', (symbol, title, exchange) => {
    render(<TradingViewMarketChart symbol={symbol} title={title} exchange={exchange} />);

    const frame = screen.getByTitle(`${title} ${exchange} TradingView market chart`) as HTMLIFrameElement;
    const url = new URL(frame.src);

    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe(symbol);
    expect(url.searchParams.get('interval')).toBe('D');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('Embedded chart')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart on TradingView' })).toHaveAttribute(
      'href',
      `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`,
    );
  });
});
