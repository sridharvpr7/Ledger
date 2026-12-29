import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it.each([
    { symbol: 'NSE:NIFTY' as const, title: 'NIFTY 50' as const, exchange: 'NSE' as const },
    { symbol: 'BSE:SENSEX' as const, title: 'SENSEX' as const, exchange: 'BSE' as const },
  ])('renders the $exchange chart in a hosted iframe for $symbol', ({ symbol, title, exchange }) => {
    render(<TradingViewMarketChart symbol={symbol} title={title} exchange={exchange} />);

    const frame = screen.getByTitle(`${title} ${exchange} TradingView market chart`) as HTMLIFrameElement;
    const url = new URL(frame.src);

    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe(symbol);
    expect(url.searchParams.get('interval')).toBe('D');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
  });
});
