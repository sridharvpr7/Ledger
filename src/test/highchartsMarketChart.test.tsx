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
    expect(screen.getByText(`${exchange} · Highcharts Stock`)).toBeInTheDocument();
    expect(screen.getByText('Stock chart')).toBeInTheDocument();
    expect(screen.getByText('Highcharts license setup required')).toBeInTheDocument();
    expect(document.querySelector('tv-advanced-chart')).toBeNull();
    expect(document.querySelector('iframe[src*="tradingview"]')).toBeNull();
  });

  it('keeps the chart gated and empty until a licensed provider is configured', () => {
    render(<HighchartsMarketChart symbol="NSE:NIFTY" title="NIFTY 50" exchange="NSE" />);
    expect(screen.getByText('Highcharts license setup required')).toBeInTheDocument();
    expect(document.querySelector('svg')).toBeNull();
  });
});
