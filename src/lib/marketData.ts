export type QuoteStatus = 'live' | 'delayed' | 'close' | 'stale' | 'unavailable';
export type Exchange = 'NSE' | 'BSE';

export interface MarketQuote {
  instrumentId: string;
  symbol: string;
  exchange: Exchange;
  lastPrice: number;
  previousClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  source: string;
  exchangeTimestamp: string;
  receivedTimestamp: string;
  status: QuoteStatus;
}

export interface StockQuoteProvider {
  getStockQuote(instrumentId: string): Promise<MarketQuote | null>;
}
export interface IndexQuoteProvider {
  getIndexQuote(index: 'NIFTY_50' | 'SENSEX'): Promise<MarketQuote | null>;
}
export interface HistoricalDataProvider {
  getHistory(instrumentId: string, from: string, to: string): Promise<MarketQuote[]>;
}
export interface MutualFundNavProvider {
  searchSchemes(query: string): Promise<{ code: string; name: string; nav: number; date: string }[]>;
}
export interface MarketDataProvider extends StockQuoteProvider, IndexQuoteProvider, HistoricalDataProvider {}

// A feed must explicitly report live status. Age can downgrade it, never upgrade it.
export function quoteStatusAt(quote: MarketQuote, now: number, maxAgeMs: number): QuoteStatus {
  const timestamp = Date.parse(quote.exchangeTimestamp);
  if (!Number.isFinite(timestamp) || !Number.isFinite(now) || maxAgeMs < 0) return 'unavailable';
  if (quote.status === 'live' && (timestamp > now || now - timestamp > maxAgeMs)) return 'stale';
  return quote.status;
}
