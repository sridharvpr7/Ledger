export type MarketExchange = 'NSE' | 'BSE';
export type MarketDataType = 'delayed' | 'live' | 'eod' | 'simulated';

export interface MarketQuote {
  symbol: string;
  exchange: MarketExchange;
  price: number;
  previousClose?: number;
  change?: number;
  changePercent?: number;
  timestamp: string;
  source: string;
  delayMinutes?: number;
  dataType: MarketDataType;
}

export interface HistoricalPrice {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MarketSymbol {
  symbol: string;
  name: string;
  exchange: MarketExchange;
  isin?: string;
}

export interface MarketDataProvider {
  readonly name: string;
  readonly isEnabled: boolean;
  getQuote(symbol: string, exchange: MarketExchange): Promise<MarketQuote>;
  getHistoricalData(
    symbol: string,
    exchange: MarketExchange,
    from: string,
    to: string,
  ): Promise<HistoricalPrice[]>;
  searchSymbols(query: string): Promise<MarketSymbol[]>;
}

export interface ProviderHealth {
  provider: string;
  enabled: boolean;
  licenseApproved: boolean;
  mode: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  cacheEntries: number;
}
