import type {
  HistoricalPrice,
  MarketDataProvider,
  MarketExchange,
  MarketQuote,
  MarketSymbol,
} from '../../types.js';

export class MockMarketProvider implements MarketDataProvider {
  readonly name = 'mock';
  readonly isEnabled = true;

  async getQuote(symbol: string, exchange: MarketExchange): Promise<MarketQuote> {
    const clean = symbol.trim().toUpperCase();
    return {
      symbol: clean,
      exchange,
      price: exchange === 'NSE' ? 1510.25 : 1509.8,
      previousClose: 1498.0,
      change: 12.25,
      changePercent: 0.82,
      timestamp: new Date().toISOString(),
      source: 'Mock (Simulated)',
      delayMinutes: 15,
      dataType: 'simulated',
    };
  }

  async getHistoricalData(
    _symbol: string,
    _exchange: MarketExchange,
    from: string,
    to: string,
  ): Promise<HistoricalPrice[]> {
    return [
      { date: from, open: 1480, high: 1500, low: 1475, close: 1492, volume: 100000 },
      { date: to, open: 1498, high: 1515, low: 1490, close: 1510.25, volume: 125000 },
    ];
  }

  async searchSymbols(query: string): Promise<MarketSymbol[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const items: MarketSymbol[] = [
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'NSE' },
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'BSE' },
      { symbol: 'RELIANCE', name: 'Reliance Industries Limited', exchange: 'NSE' },
    ];
    return items.filter((s) => s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }
}
