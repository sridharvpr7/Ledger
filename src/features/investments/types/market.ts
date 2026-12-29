export type MarketExchange = 'NSE' | 'BSE';

export type MarketDataType = 'delayed' | 'live' | 'eod' | 'simulated';

export type MarketDataMode = 'not_configured' | 'delayed' | 'live' | 'eod' | 'simulated';

export interface InvestmentTrackingSettings {
  mutualFundsEnabled: boolean;
  nseEnabled: boolean;
  bseEnabled: boolean;
  tradingViewEnabled?: boolean;
  marketApiEnabled?: boolean;
}

export const DEFAULT_INVESTMENT_TRACKING_SETTINGS: InvestmentTrackingSettings = {
  mutualFundsEnabled: true,
  nseEnabled: false,
  bseEnabled: false,
  tradingViewEnabled: true,
  marketApiEnabled: false,
};

export interface MarketQuote {
  symbol: string;
  exchange: MarketExchange;
  price: number;
  previousClose?: number;
  open?: number;
  high?: number;
  low?: number;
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
  readonly isConfigured: boolean;
  getQuote(symbol: string, exchange: MarketExchange): Promise<MarketQuote>;
  getHistoricalData(
    symbol: string,
    exchange: MarketExchange,
    from: string,
    to: string,
  ): Promise<HistoricalPrice[]>;
  searchSymbols(query: string): Promise<MarketSymbol[]>;
}

export interface MutualFundScheme {
  schemeCode: string;
  schemeName: string;
  amc: string;
  category: string;
  isinGrowth?: string;
  isinReinvestment?: string;
  nav: number;
  navDate: string;
}

export type MutualFundTxKind = 'purchase' | 'sip' | 'additional_purchase' | 'redemption';
export type StockTxKind = 'buy' | 'sell';

export interface InvestmentTxRecord {
  id: string;
  investmentId?: string;
  assetClass: 'mutual_fund' | 'stock';
  kind: MutualFundTxKind | StockTxKind;
  name: string;
  symbolOrCode: string;
  exchange?: MarketExchange;
  units: number;
  pricePerUnit: number;
  fees: number;
  totalAmount: number;
  txDate: string;
  notes?: string;
}

export interface WatchlistItem {
  id: string;
  symbol: string;
  name: string;
  exchange: MarketExchange;
  addedAt: string;
}

export function getDataTypeLabel(dataType: MarketDataType, delayMinutes?: number): string {
  switch (dataType) {
    case 'live':
      return 'Live data';
    case 'delayed':
      return `${delayMinutes ?? 15}-min delayed`;
    case 'eod':
      return 'End of day';
    case 'simulated':
      return 'Simulated data';
  }
}
