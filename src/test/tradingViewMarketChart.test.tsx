import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it('renders the BSE SENSEX chart in a TradingView iframe', () => {
    render(<TradingViewMarketChart symbol="BSE:SENSEX" title="SENSEX" exchange="BSE" />);

    const frame = screen.getByTitle('SENSEX BSE TradingView market chart') as HTMLIFrameElement;
    const url = new URL(frame.src);

    expect(url.origin).toBe('https://www.tradingview.com');
    expect(url.pathname).toBe('/widgetembed/');
    expect(url.searchParams.get('symbol')).toBe('BSE:SENSEX');
    expect(url.searchParams.get('interval')).toBe('D');
    expect(url.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('allowfullscreen');
    expect(screen.getByText('Embedded chart')).toBeInTheDocument();
    expect(screen.getByText('BSE · TradingView')).toBeInTheDocument();
  });

  it('embeds the NSE NIFTY technical chart through Quantsapp', () => {
    render(<TradingViewMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    const frame = screen.getByTitle('NIFTY 50 NSE Quantsapp market chart') as HTMLIFrameElement;
    expect(frame.src).toBe('https://iframe.quantsapp.com/technical-chart/NIFTY');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    expect(screen.getByText('Embedded chart')).toBeInTheDocument();
    expect(screen.getByText('NSE · Quantsapp')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart on Quantsapp' })).toHaveAttribute(
      'href',
      'https://www.quantsapp.com/',
    );
  });
});
