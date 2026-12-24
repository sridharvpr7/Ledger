import { QuoteCache } from '../cache/quoteCache.js';
import type { MarketDataProvider, MarketExchange, MarketQuote } from '../types.js';

export interface PollerSubscription {
  symbol: string;
  exchange: MarketExchange;
}

export interface PolledQuoteResult {
  quote: MarketQuote | null;
  receivedAt: string | null;
  stale: boolean;
  status: 'ok' | 'stale' | 'disabled' | 'error';
  error?: string;
}

export function isQuoteStale(quote: MarketQuote, nowMs = Date.now(), maxAgeMs = 30 * 60_000): boolean {
  const ts = Date.parse(quote.timestamp);
  if (!Number.isFinite(ts) || ts > nowMs + 5_000) return true;
  return nowMs - ts > maxAgeMs;
}

/**
 * Backend scheduler/poller for 15-minute delayed NSE and BSE quotes.
 * - Independent NSE and BSE enablement flags.
 * - Refuses to poll unless provider.isEnabled && licenseApproved are both true.
 * - Caches validated quotes and flags stale quotes.
 */
export class DelayedQuotePoller {
  private readonly subscriptions = new Map<string, PollerSubscription>();
  private readonly receivedAtMap = new Map<string, string>();
  private nseEnabled = false;
  private bseEnabled = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly provider: MarketDataProvider,
    private readonly cache: QuoteCache,
    private readonly options: {
      licenseApproved: boolean;
      intervalMs?: number;
      staleAfterMs?: number;
    },
  ) {}

  setExchangeEnabled(exchange: MarketExchange, enabled: boolean): void {
    if (exchange === 'NSE') this.nseEnabled = enabled;
    if (exchange === 'BSE') this.bseEnabled = enabled;
  }

  isExchangeEnabled(exchange: MarketExchange): boolean {
    return exchange === 'NSE' ? this.nseEnabled : this.bseEnabled;
  }

  subscribe(symbol: string, exchange: MarketExchange): void {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    this.subscriptions.set(`${exchange}:${clean}`, { symbol: clean, exchange });
  }

  unsubscribe(symbol: string, exchange: MarketExchange): void {
    this.subscriptions.delete(`${exchange}:${symbol.trim().toUpperCase()}`);
  }

  getActiveSubscriptions(): PollerSubscription[] {
    return Array.from(this.subscriptions.values()).filter((sub) =>
      this.isExchangeEnabled(sub.exchange),
    );
  }

  async pollOnce(nowMs = Date.now()): Promise<Map<string, PolledQuoteResult>> {
    const results = new Map<string, PolledQuoteResult>();

    if (!this.provider.isEnabled || !this.options.licenseApproved) {
      for (const sub of this.getActiveSubscriptions()) {
        results.set(`${sub.exchange}:${sub.symbol}`, {
          quote: null,
          receivedAt: null,
          stale: true,
          status: 'disabled',
          error: 'Market data provider is not enabled or licensed.',
        });
      }
      return results;
    }

    const maxAgeMs = this.options.staleAfterMs ?? 30 * 60_000;
    for (const sub of this.getActiveSubscriptions()) {
      const key = `${sub.exchange}:${sub.symbol}`;
      const cached = this.cache.get(sub.symbol, sub.exchange, nowMs);
      if (cached) {
        const stale = isQuoteStale(cached, nowMs, maxAgeMs);
        results.set(key, {
          quote: cached,
          receivedAt: this.receivedAtMap.get(key) ?? null,
          stale,
          status: stale ? 'stale' : 'ok',
        });
        continue;
      }

      if (!this.cache.canRequestUpstream(sub.symbol, sub.exchange, nowMs)) {
        results.set(key, {
          quote: null,
          receivedAt: null,
          stale: true,
          status: 'error',
          error: 'Rate limit active for symbol.',
        });
        continue;
      }

      try {
        const quote = await this.provider.getQuote(sub.symbol, sub.exchange);
        this.cache.set(quote, nowMs);
        const receivedAt = new Date(nowMs).toISOString();
        this.receivedAtMap.set(key, receivedAt);
        const stale = isQuoteStale(quote, nowMs, maxAgeMs);
        results.set(key, {
          quote,
          receivedAt,
          stale,
          status: stale ? 'stale' : 'ok',
        });
      } catch (err) {
        results.set(key, {
          quote: null,
          receivedAt: null,
          stale: true,
          status: 'error',
          error: err instanceof Error ? err.message : 'Quote fetch failed',
        });
      }
    }

    return results;
  }

  start(): boolean {
    if (!this.provider.isEnabled || !this.options.licenseApproved || this.timer) {
      return false;
    }
    const intervalMs = this.options.intervalMs ?? 15 * 60_000;
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
    return true;
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
