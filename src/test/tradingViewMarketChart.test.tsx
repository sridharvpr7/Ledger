import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TradingViewMarketChart } from '../components/market/TradingViewMarketChart';

describe('TradingViewMarketChart', () => {
  it('renders the supported BSE SENSEX chart in a hosted iframe', () => {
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
  });

  it('does not render a broken NSE iframe and provides a direct TradingView link', () => {
    render(<TradingViewMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);

    expect(screen.queryByTitle('NIFTY 50 NSE TradingView market chart')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'NSE chart embedding is not supported by TradingView widgets',
    );
    expect(screen.getByText('TradingView link')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full chart on TradingView' })).toHaveAttribute(
      'href',
      'https://www.tradingview.com/chart/?symbol=NSE%3ANIFTY',
    );
  });
});
