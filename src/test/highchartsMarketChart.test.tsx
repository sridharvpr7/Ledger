import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HighchartsMarketChart } from '../components/market/HighchartsMarketChart';

describe('market chart iframe', () => {
  it('embeds the renderable iShares India 50 ETF proxy for the NIFTY 50 card', () => {
    render(<HighchartsMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    const frame = screen.getByTitle(
      'NIFTY 50 iShares India 50 ETF proxy NSE TradingView market chart',
    ) as HTMLIFrameElement;
    const url = new URL(frame.src);
    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe('NASDAQ:INDY');
    expect(url.searchParams.get('interval')).toBe('5');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText(/NIFTY 50 proxy · NASDAQ:INDY · TradingView/)).toBeInTheDocument();
    expect(screen.getByText('5-minute · 15m delayed')).toBeInTheDocument();
    expect(screen.getByText(/not the NSE spot index/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=NASDAQ%3AINDY',
    );
  });

  it('uses the supported daily TradingView chart for BSE SENSEX', () => {
    render(<HighchartsMarketChart symbol="BSE:SENSEX" title="SENSEX" exchange="BSE" />);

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
    expect(screen.getByText('BSE · TradingView')).toBeInTheDocument();
    expect(screen.getByText('Daily chart')).toBeInTheDocument();
    expect(screen.getByText(/Market quotes may be delayed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=BSE%3ASENSEX',
    );
  });
});
