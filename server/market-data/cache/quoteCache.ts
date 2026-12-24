import type { MarketQuote } from '../types.js';

interface CacheEntry {
  quote: MarketQuote;
  expiresAt: number;
}

export class QuoteCache {
  private readonly store = new Map<string, CacheEntry>();
  private readonly lastRequestByKey = new Map<string, number>();

  constructor(
    private readonly ttlMs = 60_000,
    private readonly minThrottleMs = 2_000,
  ) {}

  get(symbol: string, exchange: string, now = Date.now()): MarketQuote | null {
    const key = `${exchange}:${symbol.toUpperCase()}`;
    const entry = this.store.get(key);
    if (!entry) return null;
    if (now > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.quote;
  }

  set(quote: MarketQuote, now = Date.now()): void {
    const key = `${quote.exchange}:${quote.symbol.toUpperCase()}`;
    this.store.set(key, {
      quote,
      expiresAt: now + this.ttlMs,
    });
  }

  canRequestUpstream(symbol: string, exchange: string, now = Date.now()): boolean {
    const key = `${exchange}:${symbol.toUpperCase()}`;
    const last = this.lastRequestByKey.get(key) ?? 0;
    if (now - last < this.minThrottleMs) return false;
    this.lastRequestByKey.set(key, now);
    return true;
  }

  size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
    this.lastRequestByKey.clear();
  }
}
