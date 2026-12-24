import type {
  HistoricalPrice,
  MarketDataProvider,
  MarketDataType,
  MarketExchange,
  MarketQuote,
  MarketSymbol,
} from '../../types.js';

export interface TrueDataConfig {
  userId?: string;
  password?: string;
  apiEnabled: boolean;
  licenseApproved: boolean;
  mode: 'delayed' | 'live' | 'eod';
  delayMinutes: number;
}

export class TrueDataDisabledError extends Error {
  readonly code = 'TRUEDATA_DISABLED';
  constructor(
    message = 'TrueData market data is disabled until API access (TRUEDATA_API_ENABLED=true) and licensing (TRUEDATA_LICENSE_APPROVED=true) are confirmed.',
  ) {
    super(message);
    this.name = 'TrueDataDisabledError';
  }
}

export interface TrueDataRawQuotePayload {
  symbol?: string;
  exchange?: string;
  ltp?: number | string;
  prev_close?: number | string;
  timestamp?: string;
}

/**
 * Validates and normalizes a documented TrueData quote payload into MarketQuote.
 * Rejects invalid or missing prices rather than fabricating values.
 */
export function parseTrueDataQuoteResponse(
  raw: TrueDataRawQuotePayload,
  exchange: MarketExchange,
  dataType: MarketDataType,
  delayMinutes?: number,
): MarketQuote {
  const symbol = (raw.symbol ?? '').trim().toUpperCase();
  const price = Number(raw.ltp);
  const previousClose = raw.prev_close !== undefined ? Number(raw.prev_close) : undefined;

  if (!symbol || !Number.isFinite(price) || price <= 0) {
    throw new Error('Invalid TrueData quote payload: missing valid symbol or ltp.');
  }

  const validPrev =
    typeof previousClose === 'number' && Number.isFinite(previousClose) && previousClose > 0
      ? previousClose
      : undefined;

  const change = validPrev !== undefined ? Number((price - validPrev).toFixed(2)) : undefined;
  const changePercent =
    validPrev !== undefined && change !== undefined
      ? Number(((change / validPrev) * 100).toFixed(2))
      : undefined;

  return {
    symbol,
    exchange,
    price,
    previousClose: validPrev,
    change,
    changePercent,
    timestamp: raw.timestamp && !Number.isNaN(Date.parse(raw.timestamp)) ? raw.timestamp : new Date().toISOString(),
    source: 'TrueData',
    delayMinutes: dataType === 'delayed' ? delayMinutes ?? 15 : undefined,
    dataType,
  };
}

/**
 * TrueData adapter.
 * Credentials are strictly server-side and never sent to clients.
 * Remains disabled unless both TRUEDATA_API_ENABLED and TRUEDATA_LICENSE_APPROVED are true.
 */
export class TrueDataProvider implements MarketDataProvider {
  readonly name = 'truedata';
  readonly isEnabled: boolean;

  constructor(config: TrueDataConfig) {
    this.isEnabled = Boolean(
      config.apiEnabled &&
        config.licenseApproved &&
        config.userId?.trim() &&
        config.password?.trim(),
    );
  }

  private assertEnabled(): void {
    if (!this.isEnabled) {
      throw new TrueDataDisabledError();
    }
  }

  async getQuote(_symbol: string, _exchange: MarketExchange): Promise<MarketQuote> {
    this.assertEnabled();
    // Upstream REST/WebSocket call should be wired here once TrueData API credentials & endpoints
    // for the approved subscription tier are configured.
    throw new Error('TrueData upstream endpoint is not wired in this environment.');
  }

  async getHistoricalData(
    _symbol: string,
    _exchange: MarketExchange,
    _from: string,
    _to: string,
  ): Promise<HistoricalPrice[]> {
    this.assertEnabled();
    throw new Error('TrueData historical endpoint is not wired in this environment.');
  }

  async searchSymbols(_query: string): Promise<MarketSymbol[]> {
    this.assertEnabled();
    return [];
  }
}
