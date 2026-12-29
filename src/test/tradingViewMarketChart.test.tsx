import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it('does not render an unsupported NSE iframe and links to the NIFTY chart', () => {
    render(<TradingViewMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    expect(screen.queryByTitle('NIFTY 50 NSE TradingView market chart')).not.toBeInTheDocument();
    expect(screen.getByText('TradingView\'s free embedded widgets do not currently list NSE as a supported exchange. Open NIFTY 50 directly on TradingView instead of showing an unavailable embedded chart.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open NIFTY 50 chart' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=NSE%3ANIFTY',
    );
    expect(screen.getByText('TradingView link')).toBeInTheDocument();
  });

  it('continues to render the supported BSE symbol in a hosted TradingView iframe', () => {
    render(<TradingViewMarketChart symbol="BSE:SENSEX" title="SENSEX" exchange="BSE" />);

    const frame = screen.getByTitle('SENSEX BSE TradingView market chart') as HTMLIFrameElement;
    const url = new URL(frame.src);

    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe('BSE:SENSEX');
    expect(url.searchParams.get('interval')).toBe('D');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('Embedded chart')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart on TradingView' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=BSE%3ASENSEX',
    );
  });
});
