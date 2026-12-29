import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it('embeds the public GoCharting NIFTY 50 chart for NSE', () => {
    render(<TradingViewMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    const frame = screen.getByTitle('NIFTY 50 NSE market chart') as HTMLIFrameElement;
    expect(frame.src).toBe('https://gocharting.com/terminal?ticker=NSE:NIFTY');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('NSE · GoCharting')).toBeInTheDocument();
    expect(screen.getByText(/Historical chart is publicly visible/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      'https://gocharting.com/terminal?ticker=NSE:NIFTY',
    );
  });

  it('keeps the supported BSE symbol in the TradingView hosted iframe', () => {
    render(<TradingViewMarketChart symbol="BSE:SENSEX" title="SENSEX" exchange="BSE" />);

    const frame = screen.getByTitle('SENSEX BSE market chart') as HTMLIFrameElement;
    const url = new URL(frame.src);

    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe('BSE:SENSEX');
    expect(url.searchParams.get('interval')).toBe('D');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('BSE · TradingView')).toBeInTheDocument();
  });
});
