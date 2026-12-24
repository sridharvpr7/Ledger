import type {
  HistoricalPrice,
  MarketDataMode,
  MarketDataProvider,
  MarketExchange,
  MarketQuote,
  MarketSymbol,
} from '../types/market';

export class ProviderUnavailableError extends Error {
  readonly code = 'PROVIDER_UNAVAILABLE';
  constructor(message = 'Authorized market data provider is not configured or enabled.') {
    super(message);
    this.name = 'ProviderUnavailableError';
  }
}

/**
 * Default safe provider when TrueData API access or licensing is not yet enabled.
 * Never fabricates live market prices.
 */
export class UnavailableMarketProvider implements MarketDataProvider {
  readonly name = 'unconfigured';
  readonly isConfigured = false;

  async getQuote(_symbol: string, _exchange: MarketExchange): Promise<MarketQuote> {
    throw new ProviderUnavailableError();
  }

  async getHistoricalData(
    _symbol: string,
    _exchange: MarketExchange,
    _from: string,
    _to: string,
  ): Promise<HistoricalPrice[]> {
    throw new ProviderUnavailableError();
  }

  async searchSymbols(_query: string): Promise<MarketSymbol[]> {
    return [];
  }
}

/**
 * Development & test-only simulated provider.
 * Always marks quotes with dataType: 'simulated' and is never activated in production.
 */
export class MockMarketProvider implements MarketDataProvider {
  readonly name = 'mock-simulated';
  readonly isConfigured = true;

  private readonly quotes: Record<string, MarketQuote> = {
    'NSE:INFY': {
      symbol: 'INFY',
      exchange: 'NSE',
      price: 1510.25,
      previousClose: 1498.0,
      change: 12.25,
      changePercent: 0.82,
      timestamp: '2026-12-24T15:15:00+05:30',
      source: 'Simulated (dev/test)',
      delayMinutes: 15,
      dataType: 'simulated',
    },
    'BSE:INFY': {
      symbol: 'INFY',
      exchange: 'BSE',
      price: 1509.8,
      previousClose: 1497.5,
      change: 12.3,
      changePercent: 0.82,
      timestamp: '2026-12-24T15:15:00+05:30',
      source: 'Simulated (dev/test)',
      delayMinutes: 15,
      dataType: 'simulated',
    },
  };

  async getQuote(symbol: string, exchange: MarketExchange): Promise<MarketQuote> {
    const key = `${exchange}:${symbol.trim().toUpperCase()}`;
    const q = this.quotes[key];
    if (!q) {
      throw new ProviderUnavailableError(`No simulated quote for ${key}`);
    }
    return q;
  }

  async getHistoricalData(
    _symbol: string,
    _exchange: MarketExchange,
    from: string,
    to: string,
  ): Promise<HistoricalPrice[]> {
    return [
      { date: from, open: 1480, high: 1500, low: 1475, close: 1492, volume: 120000 },
      { date: to, open: 1498, high: 1515, low: 1490, close: 1510.25, volume: 145000 },
    ];
  }

  async searchSymbols(query: string): Promise<MarketSymbol[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const catalog: MarketSymbol[] = [
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'NSE' },
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'BSE' },
      { symbol: 'TCS', name: 'Tata Consultancy Services', exchange: 'NSE' },
    ];
    return catalog.filter(
      (item) => item.symbol.toLowerCase().includes(q) || item.name.toLowerCase().includes(q),
    );
  }
}

export function getConfiguredMarketDataMode(): MarketDataMode {
  const mode = (import.meta.env.VITE_MARKET_DATA_MODE as string | undefined)?.toLowerCase();
  if (mode === 'delayed' || mode === 'live' || mode === 'eod' || mode === 'simulated') {
    return mode;
  }
  return 'not_configured';
}

export function getMarketDataProvider(): MarketDataProvider {
  return new UnavailableMarketProvider();
}
