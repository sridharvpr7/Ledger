import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HighchartsMarketChart } from '../components/market/HighchartsMarketChart';

describe('HighchartsMarketChart', () => {
  it.each([
    ['NSE:NIFTY', 'NIFTY 50', 'NSE'],
    ['BSE:SENSEX', 'SENSEX', 'BSE'],
  ] as const)('renders the Highcharts Stock shell for %s without inventing market data', (symbol, title, exchange) => {
    render(<HighchartsMarketChart symbol={symbol} title={title} exchange={exchange} />);

    expect(screen.getByRole('region', { name: `${title} ${exchange} Highcharts Stock chart` })).toBeInTheDocument();
    expect(screen.getByText('Highcharts Stock')).toBeInTheDocument();
    expect(screen.getByText('Stock chart')).toBeInTheDocument();
    expect(screen.getByText('Highcharts license setup required')).toBeInTheDocument();
    expect(document.querySelector('tv-advanced-chart')).toBeNull();
    expect(document.querySelector('iframe[src*="tradingview"]')).toBeNull();
  });

  it('does not show fabricated candles when no licensed data endpoint is configured', () => {
    render(<HighchartsMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);
    expect(screen.getByText(/no sample prices are shown/i)).toBeInTheDocument();
  });
});
