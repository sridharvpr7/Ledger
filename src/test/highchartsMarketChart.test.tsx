import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HighchartsMarketChart } from '../components/market/HighchartsMarketChart';

describe('market chart iframe', () => {
  it('embeds the Investing.com NIFTY 50 cash index chart at a 5-minute interval', () => {
    render(<HighchartsMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    const frame = screen.getByTitle('NIFTY 50 NSE Investing.com market chart') as HTMLIFrameElement;
    const url = new URL(frame.src);
    expect(url.origin).toBe('https://tvc4.forexpros.com');
    expect(url.pathname).toBe('/init.php');
    expect(url.searchParams.get('family_prefix')).toBe('tvc4');
    expect(url.searchParams.get('pair_ID')).toBe('17940');
    expect(url.searchParams.get('interval')).toBe('300');
    expect(url.searchParams.get('timezone_ID')).toBe('20');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('NSE · Investing.com')).toBeInTheDocument();
    expect(screen.getByText(/legacy embed timezone was observed as UTC-5/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      'https://in.investing.com/indices/s-p-cnx-nifty-chart',
    );
  });

  it('keeps the existing TradingView 5-minute chart for BSE SENSEX', () => {
    render(<HighchartsMarketChart symbol="BSE:SENSEX" title="SENSEX" exchange="BSE" />);

    const frame = screen.getByTitle('SENSEX BSE TradingView market chart') as HTMLIFrameElement;
    const url = new URL(frame.src);
    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe('BSE:SENSEX');
    expect(url.searchParams.get('interval')).toBe('5');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(url.searchParams.get('theme')).toBe('dark');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('BSE · TradingView')).toBeInTheDocument();
    expect(screen.getByText(/Market quotes may be delayed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=BSE%3ASENSEX',
    );
  });
});
